import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { McpTransportError } from "./protocol.js";

export const MAX_STDIO_STDERR_CHARS = 4_000;

export interface StdioFramedChunk {
  lines: string[];
  rest: string;
}

export function extractStdioLines(
  buffer: string,
  chunk: string,
): StdioFramedChunk {
  const combined = `${buffer}${chunk}`;
  const lines: string[] = [];
  let start = 0;
  let newlineIndex = combined.indexOf("\n");
  while (newlineIndex !== -1) {
    const line = combined.slice(start, newlineIndex).trim();
    if (line) lines.push(line);
    start = newlineIndex + 1;
    newlineIndex = combined.indexOf("\n", start);
  }
  return { lines, rest: combined.slice(start) };
}

export function appendStderrChunk(
  buffer: string,
  chunk: string,
  maxChars = MAX_STDIO_STDERR_CHARS,
): string {
  return `${buffer}${chunk}`.slice(-maxChars);
}

export function buildStdioEnv(env: Record<string, string>): NodeJS.ProcessEnv {
  return { ...process.env, ...env };
}

export function formatStdioExitDetail(input: {
  code: number | null;
  signal: NodeJS.Signals | null;
  stderr: string;
  error?: Error;
}): string {
  if (input.error) {
    return `MCP stdio process failed: ${input.error.message}`;
  }
  const stderr = input.stderr.trim();
  return `MCP stdio process exited (code ${input.code ?? "null"}, signal ${
    input.signal ?? "none"
  })${stderr ? `: ${stderr.slice(-500)}` : ""}`;
}

export function waitForStdioSpawn(
  child: ChildProcessWithoutNullStreams,
  timeoutMs: number,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(
        new McpTransportError(
          "MCP_STDIO_START_TIMEOUT",
          `MCP stdio command did not start within ${timeoutMs}ms`,
        ),
      );
    }, timeoutMs);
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
}

export async function shutdownStdioProcess(
  child: ChildProcessWithoutNullStreams,
): Promise<void> {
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
}
