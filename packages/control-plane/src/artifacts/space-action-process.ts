import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { StringDecoder } from "node:string_decoder";
import { SPACE_ACTION_BOOTSTRAP_SCRIPT } from "./space-action-bootstrap.js";
import {
  SpaceActionExecutionError,
  type RunSpaceActionOptions,
  type RunSpaceActionResult,
} from "./space-action-contract.js";
import { dispatchSpaceRpc, type SpaceRpcInvocationState } from "./space-action-rpc.js";
import {
  formatErrorWithCode,
  getIsolatedActionCwd,
  isRecord,
} from "./space-action-utils.js";

const MAX_STDERR_BYTES = 16 * 1024;

export interface SpaceActionProcessLimits {
  timeoutMs: number;
  maxOutputBytes: number;
  maxRpcCalls: number;
}

export async function executeSpaceActionProcess(
  options: RunSpaceActionOptions,
  invocation: SpaceRpcInvocationState,
  limits: SpaceActionProcessLimits,
): Promise<RunSpaceActionResult> {
  const { timeoutMs, maxOutputBytes, maxRpcCalls } = limits;
  const maxTotalStdoutBytes = Math.max(maxOutputBytes * 4, 2 * 1024 * 1024);

  const channelToken = randomBytes(16).toString("hex");
  const invocationAbort = new AbortController();

  const child = spawn(
    process.execPath,
    [
      "--permission",
      "--no-addons",
      "--disable-proto=throw",
      "--max-old-space-size=64",
      "-e",
      SPACE_ACTION_BOOTSTRAP_SCRIPT,
    ],
    {
      env: {},
      cwd: getIsolatedActionCwd(),
      stdio: ["pipe", "pipe", "pipe"],
    },
  );

  let rpcCount = 0;
  let settled = false;
  let stderrBytes = 0;
  let stderrText = "";
  let totalStdoutBytes = 0;
  let stdoutLineBuffer = "";
  let stdoutLineBytes = 0;
  const stdoutDecoder = new StringDecoder("utf8");
  let rpcChain: Promise<void> = Promise.resolve();

  const killChild = () => {
    if (!child.killed && child.exitCode === null) {
      try {
        child.kill("SIGKILL");
      } catch {
        // Ignore already exited child.
      }
    }
  };

  const writeToChild = (payload: Record<string, unknown>): void => {
    if (child.stdin.destroyed || !child.stdin.writable) return;
    try {
      child.stdin.write(`${JSON.stringify(payload)}\n`);
    } catch {
      // Child closed stdin before receiving reply.
    }
  };

  return await new Promise<RunSpaceActionResult>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onExternalAbort: (() => void) | undefined;

    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer);
      if (onExternalAbort) {
        options.signal?.removeEventListener("abort", onExternalAbort);
      }
    };

    const finishResolve = (value: RunSpaceActionResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      killChild();
      resolve(value);
    };

    const finishReject = (error: Error) => {
      if (settled) return;
      settled = true;
      invocationAbort.abort();
      cleanup();
      killChild();
      if (invocation.stateMutated && error instanceof SpaceActionExecutionError) {
        error.stateMutated = true;
        error.state = invocation.latestState;
        error.stateUpdatedAt = invocation.latestStateUpdatedAt;
      }
      reject(error);
    };

    timer = setTimeout(() => {
      finishReject(
        new SpaceActionExecutionError(
          "SPACE_ACTION_TIMEOUT",
          `SPACE_ACTION_TIMEOUT: Space action timed out after ${timeoutMs}ms`,
        ),
      );
    }, timeoutMs);
    timer.unref?.();

    onExternalAbort = () => {
      finishReject(
        new SpaceActionExecutionError(
          "SPACE_ACTION_ABORTED",
          "SPACE_ACTION_ABORTED: Space action was aborted",
        ),
      );
    };
    if (options.signal) {
      if (options.signal.aborted) {
        onExternalAbort();
        return;
      }
      options.signal.addEventListener("abort", onExternalAbort, { once: true });
    }

    child.stdin.on("error", () => {
      // Ignore EPIPE when child exits or is killed.
    });

    child.on("error", (error) => {
      finishReject(
        new SpaceActionExecutionError(
          "SPACE_ACTION_SPAWN_FAILED",
          `SPACE_ACTION_SPAWN_FAILED: ${error.message}`,
        ),
      );
    });

    child.stderr.on("data", (chunk: Buffer) => {
      if (stderrBytes >= MAX_STDERR_BYTES) return;
      const remaining = MAX_STDERR_BYTES - stderrBytes;
      const slice =
        chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      stderrBytes += slice.length;
      stderrText += slice.toString("utf8");
    });

    const handleRpc = async (
      id: number,
      method: string,
      args: Record<string, unknown>,
    ): Promise<void> => {
      if (settled) return;
      rpcCount += 1;
      if (rpcCount > maxRpcCalls) {
        finishReject(
          new SpaceActionExecutionError(
            "SPACE_RPC_LIMIT_EXCEEDED",
            `SPACE_RPC_LIMIT_EXCEEDED: Space action exceeded maximum of ${maxRpcCalls} RPC calls`,
          ),
        );
        return;
      }

      try {
        const rpcResult = await dispatchSpaceRpc({
          id,
          method,
          args,
          options,
          state: invocation,
          signal: invocationAbort.signal,
        });
        const replyPayload = {
          type: "rpc_result",
          id,
          ok: true,
          result: rpcResult === undefined ? null : rpcResult,
        };
        const serializedReply = JSON.stringify(replyPayload);
        if (Buffer.byteLength(serializedReply, "utf8") > maxOutputBytes) {
          throw new SpaceActionExecutionError(
            "SPACE_ACTION_OUTPUT_TOO_LARGE",
            `SPACE_ACTION_OUTPUT_TOO_LARGE: RPC response exceeds maximum size of ${maxOutputBytes} bytes`,
          );
        }
        writeToChild(replyPayload);
      } catch (error) {
        const formatted = formatErrorWithCode(error);
        writeToChild({
          type: "rpc_result",
          id,
          ok: false,
          code: formatted.code,
          error: formatted.message,
        });
      }
    };

    const handleStdoutLine = (line: string): void => {
      if (settled || !line.trim()) return;
      if (Buffer.byteLength(line, "utf8") > maxOutputBytes) {
        finishReject(
          new SpaceActionExecutionError(
            "SPACE_ACTION_OUTPUT_TOO_LARGE",
            `SPACE_ACTION_OUTPUT_TOO_LARGE: Space action output exceeds ${maxOutputBytes} bytes`,
          ),
        );
        return;
      }

      let msg: unknown;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      if (!isRecord(msg) || msg.__muse_rpc !== channelToken) {
        return;
      }

      if (msg.type === "rpc") {
        const id = typeof msg.id === "number" ? msg.id : -1;
        const method = typeof msg.method === "string" ? msg.method : "";
        const args = isRecord(msg.args) ? msg.args : {};
        rpcChain = rpcChain.then(() => handleRpc(id, method, args));
      } else if (msg.type === "done") {
        rpcChain = rpcChain.then(() => {
          finishResolve({
            result: msg.result ?? null,
            stateMutated: invocation.stateMutated,
            ...(invocation.stateMutated
              ? {
                  state: invocation.latestState,
                  stateUpdatedAt: invocation.latestStateUpdatedAt,
                }
              : {}),
            emittedEvents: invocation.emittedEvents,
          });
        });
      } else if (msg.type === "error") {
        const code =
          typeof msg.code === "string" && msg.code.trim()
            ? msg.code.trim()
            : "SPACE_ACTION_ERROR";
        const message =
          typeof msg.message === "string" && msg.message.trim()
            ? msg.message.trim()
            : "Space action failed";
        const fullMessage = message.includes(code)
          ? message
          : `${code}: ${message}`;
        rpcChain = rpcChain.then(() => {
          finishReject(new SpaceActionExecutionError(code, fullMessage));
        });
      }
    };

    child.stdout.on("data", (chunk: Buffer) => {
      if (settled) return;
      totalStdoutBytes += chunk.length;
      if (totalStdoutBytes > maxTotalStdoutBytes) {
        finishReject(
          new SpaceActionExecutionError(
            "SPACE_ACTION_OUTPUT_TOO_LARGE",
            `SPACE_ACTION_OUTPUT_TOO_LARGE: Space action stdout exceeded ${maxTotalStdoutBytes} bytes`,
          ),
        );
        return;
      }

      stdoutLineBytes += chunk.length;
      const decoded = stdoutDecoder.write(chunk);
      stdoutLineBuffer += decoded;

      let nl = stdoutLineBuffer.indexOf("\n");
      if (nl === -1 && stdoutLineBytes > maxOutputBytes) {
        finishReject(
          new SpaceActionExecutionError(
            "SPACE_ACTION_OUTPUT_TOO_LARGE",
            `SPACE_ACTION_OUTPUT_TOO_LARGE: Space action output exceeds ${maxOutputBytes} bytes`,
          ),
        );
        return;
      }
      while (nl !== -1) {
        const line = stdoutLineBuffer.slice(0, nl);
        stdoutLineBuffer = stdoutLineBuffer.slice(nl + 1);
        stdoutLineBytes = Buffer.byteLength(stdoutLineBuffer, "utf8");
        handleStdoutLine(line);
        if (settled) return;
        nl = stdoutLineBuffer.indexOf("\n");
      }
    });

    child.on("close", (code, signal) => {
      if (settled) return;
      const tail = stdoutLineBuffer + stdoutDecoder.end();
      if (tail.trim()) {
        handleStdoutLine(tail);
      }
      rpcChain = rpcChain.then(() => {
        if (settled) return;
        const detail = stderrText.trim();
        finishReject(
          new SpaceActionExecutionError(
            "SPACE_ACTION_CRASHED",
            `SPACE_ACTION_CRASHED: Action process exited unexpectedly (code=${String(code)}, signal=${String(signal)})${detail ? `: ${detail.slice(0, 400)}` : ""}`,
          ),
        );
      });
    });

    writeToChild({
      type: "init",
      token: channelToken,
      code: options.code,
      input: options.input,
      artifact: {
        id: options.artifact.id,
        title: options.artifact.title,
        fileName: options.artifact.fileName,
        mimeType: options.artifact.mimeType,
      },
    });
  });
}
