import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import {
  McpTransportError,
  RequestTracker,
  buildServerRequestResponse,
  isJsonRpcRequest,
  parseJsonRpcMessage,
  type McpRequestOptions,
  type McpTransport,
} from "./protocol.js";

export interface StdioTransportOptions {
  command: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  timeoutMs?: number;
}

const MAX_STDERR_CHARS = 4_000;

/**
 * Local MCP transport managed by the Control Plane. The child process is
 * spawned without a shell, receives secrets only through its configured env,
 * and is always terminated with SIGTERM followed by SIGKILL on close.
 */
export class StdioTransport implements McpTransport {
  private readonly command: string;
  private readonly args: string[];
  private readonly env: Record<string, string>;
  private readonly cwd: string | undefined;
  private readonly timeoutMs: number;
  private readonly tracker: RequestTracker;
  private child: ChildProcessWithoutNullStreams | null = null;
  private stdoutBuffer = "";
  private stderrBuffer = "";
  private opened = false;
  private closed = false;
  private exited = false;
  private intentionalClose = false;
  onExit?: (info: {
    code: number | null;
    signal: string | null;
    detail: string;
  }) => void;

  constructor(options: StdioTransportOptions) {
    this.command = options.command;
    this.args = options.args ?? [];
    this.env = options.env ?? {};
    this.cwd = options.cwd;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.tracker = new RequestTracker({ timeoutMs: this.timeoutMs });
  }

  get pid(): number | null {
    return this.child?.pid ?? null;
  }

  private handleMessage(raw: string): void {
    const message = parseJsonRpcMessage(raw);
    if (!message) return;
    if (isJsonRpcRequest(message)) {
      this.writeRaw(JSON.stringify(buildServerRequestResponse(message)));
      return;
    }
    this.tracker.settle(message);
  }

  private writeRaw(payload: string): void {
    if (!this.child || this.exited || !this.child.stdin.writable) return;
    try {
      this.child.stdin.write(`${payload}\n`);
    } catch {
      // The exit handler reports the broken pipe.
    }
  }

  private handleExit(
    code: number | null,
    signal: NodeJS.Signals | null,
    error?: Error,
  ): void {
    if (this.exited) return;
    this.exited = true;
    this.opened = false;
    const stderr = this.stderrBuffer.trim();
    const detail = error
      ? `MCP stdio process failed: ${error.message}`
      : `MCP stdio process exited (code ${code ?? "null"}, signal ${
          signal ?? "none"
        })${stderr ? `: ${stderr.slice(-500)}` : ""}`;
    this.tracker.failAll(
      new McpTransportError("MCP_STDIO_EXITED", detail),
    );
    if (!this.intentionalClose) {
      this.onExit?.({ code, signal, detail });
    }
  }

  async open(): Promise<void> {
    if (this.opened && this.child && !this.exited) return;
    if (this.closed) {
      this.closed = false;
    }
    if (this.child && !this.exited) return;
    this.exited = false;
    this.intentionalClose = false;
    this.stdoutBuffer = "";
    this.stderrBuffer = "";

    const child = spawn(this.command, this.args, {
      cwd: this.cwd,
      env: { ...process.env, ...this.env },
      stdio: ["pipe", "pipe", "pipe"],
      shell: false,
    });
    this.child = child;

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      this.stdoutBuffer += chunk;
      let newlineIndex = this.stdoutBuffer.indexOf("\n");
      while (newlineIndex !== -1) {
        const line = this.stdoutBuffer.slice(0, newlineIndex).trim();
        this.stdoutBuffer = this.stdoutBuffer.slice(newlineIndex + 1);
        if (line) this.handleMessage(line);
        newlineIndex = this.stdoutBuffer.indexOf("\n");
      }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      this.stderrBuffer = `${this.stderrBuffer}${chunk}`.slice(
        -MAX_STDERR_CHARS,
      );
    });
    child.stdin.on("error", () => {
      // EPIPE is surfaced through process exit.
    });
    child.on("exit", (code, signal) => {
      this.handleExit(code, signal);
    });
    child.on("error", (error) => {
      this.handleExit(null, null, error);
    });

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(
          new McpTransportError(
            "MCP_STDIO_START_TIMEOUT",
            `MCP stdio command did not start within ${this.timeoutMs}ms`,
          ),
        );
      }, this.timeoutMs);
      timer.unref?.();
      const onSpawn = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const onError = (error: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(
          new McpTransportError(
            "MCP_STDIO_SPAWN_FAILED",
            `Unable to start MCP stdio command: ${error.message}`,
            { cause: error },
          ),
        );
      };
      child.once("spawn", onSpawn);
      child.once("error", onError);
    });
    this.opened = true;
  }

  async request(
    method: string,
    params?: unknown,
    options?: McpRequestOptions,
  ): Promise<unknown> {
    if (this.closed) {
      throw new McpTransportError(
        "MCP_TRANSPORT_CLOSED",
        "MCP stdio transport is closed",
      );
    }
    if (!this.child || this.exited) {
      throw new McpTransportError(
        "MCP_STDIO_EXITED",
        "MCP stdio process is not running",
      );
    }
    return this.tracker.request(method, params, options, (message) => {
      if (!this.child || this.exited) {
        throw new McpTransportError(
          "MCP_STDIO_EXITED",
          "MCP stdio process is not running",
        );
      }
      this.writeRaw(JSON.stringify(message));
    });
  }

  async notify(method: string, params?: unknown): Promise<void> {
    if (this.closed) {
      throw new McpTransportError(
        "MCP_TRANSPORT_CLOSED",
        "MCP stdio transport is closed",
      );
    }
    if (!this.child || this.exited) {
      throw new McpTransportError(
        "MCP_STDIO_EXITED",
        "MCP stdio process is not running",
      );
    }
    this.writeRaw(
      JSON.stringify({
        jsonrpc: "2.0",
        method,
        ...(params !== undefined ? { params } : {}),
      }),
    );
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.intentionalClose = true;
    this.opened = false;
    this.tracker.failAll(
      new McpTransportError(
        "MCP_TRANSPORT_CLOSED",
        "MCP stdio transport closed",
      ),
    );
    const child = this.child;
    this.child = null;
    if (!child || this.exited) {
      this.exited = true;
      return;
    }
    const exitPromise = new Promise<void>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolve();
        return;
      }
      child.once("exit", () => resolve());
    });
    try {
      child.stdin.end();
    } catch {
      // Ignore stdin cleanup failures.
    }
    try {
      child.kill("SIGTERM");
    } catch {
      // The process may already be gone.
    }
    const timeout = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 1_000);
      timer.unref?.();
    });
    await Promise.race([exitPromise, timeout]);
    if (child.exitCode === null && child.signalCode === null) {
      try {
        child.kill("SIGKILL");
      } catch {
        // Ignore kill failures.
      }
      await Promise.race([
        exitPromise,
        new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 500);
          timer.unref?.();
          void timer;
        }),
      ]);
    }
    this.exited = true;
  }
}
