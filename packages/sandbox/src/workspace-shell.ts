import { spawn, type ChildProcess } from "node:child_process";
import type {
  SandboxProxyAuth,
  SandboxShellExecResult,
} from "@muse/shared";
import {
  createAbortError,
  ensureWorkspaceRoot,
  SandboxWorkspaceError,
} from "./workspace-paths.js";

const PROXY_ENV_KEYS = [
  "HTTP_PROXY",
  "http_proxy",
  "HTTPS_PROXY",
  "https_proxy",
] as const;

export function embedProxyCredentials(
  rawUrl: string,
  proxyAuth: SandboxProxyAuth,
): string {
  try {
    new URL(rawUrl);
  } catch {
    return rawUrl;
  }
  const match = /^([a-z][a-z0-9+.-]*:\/\/)(?:[^/?#@]*@)?([^/?#]+)(.*)$/i.exec(
    rawUrl,
  );
  if (!match) return rawUrl;
  const [, scheme, authority, rest] = match;
  if (!scheme || !authority) return rawUrl;
  return `${scheme}${encodeURIComponent(proxyAuth.username)}:${encodeURIComponent(proxyAuth.password)}@${authority}${rest ?? ""}`;
}

export function buildShellEnvironment(
  root: string,
  proxyAuth?: SandboxProxyAuth,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    MUSE_WORKSPACE_ROOT: root,
  };
  if (!proxyAuth) return env;
  for (const key of PROXY_ENV_KEYS) {
    const current = env[key]?.trim();
    if (!current) continue;
    env[key] = embedProxyCredentials(current, proxyAuth);
  }
  return env;
}

export function scrubProxySecret(text: string, proxyAuth?: SandboxProxyAuth): string {
  if (!proxyAuth || text.length === 0) return text;
  const secrets = new Set([
    proxyAuth.password,
    encodeURIComponent(proxyAuth.password),
  ]);
  let result = text;
  for (const secret of secrets) {
    if (secret.length === 0) continue;
    if (result.includes(secret)) {
      result = result.split(secret).join("[redacted]");
    }
  }
  return result;
}

export function killTrackedProcessGroups(processGroups: Set<number>): void {
  for (const groupId of processGroups) {
    try {
      if (process.platform !== "win32") {
        process.kill(-groupId, "SIGKILL");
      } else {
        process.kill(groupId, "SIGKILL");
      }
    } catch {
      // Process group already exited.
    }
  }
  processGroups.clear();
}

export interface ExecuteWorkspaceShellOptions {
  root: string;
  command: string;
  timeoutMs: number;
  maxOutputBytes: number;
  proxyAuth?: SandboxProxyAuth;
  signal?: AbortSignal;
  processGroups: Set<number>;
}

export async function executeWorkspaceShell(
  options: ExecuteWorkspaceShellOptions,
): Promise<SandboxShellExecResult> {
  if (options.signal?.aborted) throw createAbortError();
  const trimmed = options.command.trim();
  if (trimmed.length === 0) {
    throw new SandboxWorkspaceError(
      "INVALID_COMMAND",
      "Command must not be empty",
      400,
    );
  }
  const realRoot = await ensureWorkspaceRoot(options.root);
  const startedAt = Date.now();
  const proxyAuth = options.proxyAuth;
  const shellEnvironment = buildShellEnvironment(realRoot, proxyAuth);
  const stdoutChunks: Buffer[] = [];
  const stderrChunks: Buffer[] = [];
  let capturedBytes = 0;
  let truncated = false;
  let timedOut = false;
  let settled = false;

  return await new Promise<SandboxShellExecResult>((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn("/bin/bash", ["-c", trimmed], {
        cwd: realRoot,
        detached: process.platform !== "win32",
        env: shellEnvironment,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      reject(
        new SandboxWorkspaceError(
          "EXEC_FAILED",
          scrubProxySecret(
            error instanceof Error ? error.message : String(error),
            proxyAuth,
          ),
          500,
        ),
      );
      return;
    }

    if (child.pid) {
      options.processGroups.add(child.pid);
    }

    const killTree = () => {
      if (!child.pid) return;
      try {
        if (process.platform !== "win32") {
          process.kill(-child.pid, "SIGKILL");
        } else {
          child.kill("SIGKILL");
        }
      } catch {
        try {
          child.kill("SIGKILL");
        } catch {
          // Process already exited.
        }
      }
    };

    let timer: ReturnType<typeof setTimeout> | null = null;
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
    };

    const capture = (target: Buffer[], chunk: Buffer) => {
      const remaining = options.maxOutputBytes - capturedBytes;
      if (remaining <= 0) {
        truncated = true;
        return;
      }
      if (chunk.byteLength > remaining) {
        truncated = true;
        target.push(chunk.subarray(0, remaining));
        capturedBytes += remaining;
        return;
      }
      target.push(chunk);
      capturedBytes += chunk.byteLength;
    };

    child.stdout?.on("data", (chunk: Buffer) => capture(stdoutChunks, chunk));
    child.stderr?.on("data", (chunk: Buffer) => capture(stderrChunks, chunk));

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      killTree();
      reject(createAbortError());
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      killTree();
    }, options.timeoutMs);

    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        new SandboxWorkspaceError(
          "EXEC_FAILED",
          `Unable to start command: ${scrubProxySecret(error.message, proxyAuth)}`,
          500,
        ),
      );
    });

    child.once("close", (code, signal) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (child.pid) {
        let groupAlive = false;
        try {
          if (process.platform !== "win32") {
            process.kill(-child.pid, 0);
          } else {
            process.kill(child.pid, 0);
          }
          groupAlive = true;
        } catch {
          groupAlive = false;
        }
        if (!groupAlive) options.processGroups.delete(child.pid);
      }
      resolve({
        command: trimmed,
        exitCode: timedOut ? null : code,
        signal: signal ?? null,
        stdout: scrubProxySecret(
          Buffer.concat(stdoutChunks).toString("utf8"),
          proxyAuth,
        ),
        stderr: scrubProxySecret(
          Buffer.concat(stderrChunks).toString("utf8"),
          proxyAuth,
        ),
        timedOut,
        truncated,
        durationMs: Math.max(0, Date.now() - startedAt),
      });
    });
  });
}
