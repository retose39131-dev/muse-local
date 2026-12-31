import type { SandboxProxyAuth, SandboxShellExecResult } from "@muse/shared";
import { SandboxRpcError, type SandboxClientLike } from "./client.js";
import {
  MUSE_EDIT_TOOL_ALIAS,
  SANDBOX_TOOL_DEFINITIONS,
  SANDBOX_TOOL_NAMES,
  runCommandArgsSchema,
  deleteFileArgsSchema,
  editFileArgsSchema,
  globArgsSchema,
  listDirArgsSchema,
  moveFileArgsSchema,
  readFileArgsSchema,
  writeFileArgsSchema,
} from "./tool-schemas.js";

export const MAX_TOOL_INPUT_SUMMARY_LENGTH = 1_000;
export const MAX_TOOL_OUTPUT_CHARS = 16_000;

export interface SandboxToolExecution {
  ok: boolean;
  output: string;
  error: string | null;
}

export function summarizeToolInput(input: unknown): string {
  let serialized: string;
  try {
    serialized = JSON.stringify(input ?? {});
  } catch {
    serialized = String(input);
  }
  if (serialized.length > MAX_TOOL_INPUT_SUMMARY_LENGTH) {
    return `${serialized.slice(0, MAX_TOOL_INPUT_SUMMARY_LENGTH)}…`;
  }
  return serialized;
}

function clampText(text: string, max = MAX_TOOL_OUTPUT_CHARS): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n…[output truncated for storage]`;
}

function formatShellResult(result: SandboxShellExecResult): string {
  const lines = [
    `exitCode: ${result.exitCode === null ? "null" : result.exitCode}`,
    `timedOut: ${result.timedOut}`,
    `truncated: ${result.truncated}`,
    `durationMs: ${result.durationMs}`,
  ];
  if (result.signal) lines.push(`signal: ${result.signal}`);
  lines.push("stdout:", result.stdout);
  if (result.stderr.length > 0) {
    lines.push("stderr:", result.stderr);
  }
  return lines.join("\n");
}

function describeError(error: unknown): string {
  if (error instanceof SandboxRpcError) {
    return `${error.code}: ${error.message}`;
  }
  if (error instanceof Error) {
    const code =
      "code" in error && typeof (error as { code?: unknown }).code === "string"
        ? (error as { code: string }).code
        : null;
    return code ? `${code}: ${error.message}` : error.message;
  }
  return String(error);
}

export class SandboxToolRunner {
  readonly definitions = SANDBOX_TOOL_DEFINITIONS;
  private readonly sandbox: SandboxClientLike;

  constructor(sandbox: SandboxClientLike) {
    this.sandbox = sandbox;
  }

  async execute(
    toolName: string,
    rawInput: unknown,
    options: { signal?: AbortSignal; proxyAuth?: SandboxProxyAuth } = {},
  ): Promise<SandboxToolExecution> {
    const { signal, proxyAuth } = options;
    try {
      switch (toolName) {
        case SANDBOX_TOOL_NAMES.listDir: {
          const parsed = listDirArgsSchema.safeParse(rawInput);
          if (!parsed.success) {
            return this.failure(
              `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
            );
          }
          const result = await this.sandbox.listDirectory(parsed.data.path, {
            signal,
          });
          const lines = [
            `path: ${result.path}`,
            `entries (${result.entries.length}):`,
          ];
          for (const entry of result.entries) {
            const suffix =
              entry.kind === "directory"
                ? "/"
                : entry.size !== null
                  ? ` (${entry.kind}, ${entry.size} bytes)`
                  : ` (${entry.kind})`;
            lines.push(`- ${entry.name}${suffix}`);
          }
          return { ok: true, output: clampText(lines.join("\n")), error: null };
        }
        case SANDBOX_TOOL_NAMES.readFile: {
          const parsed = readFileArgsSchema.safeParse(rawInput);
          if (!parsed.success) {
            return this.failure(
              `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
            );
          }
          const result = await this.sandbox.readFile(parsed.data.path, {
            signal,
          });
          const content = result.truncated
            ? `${result.content}\n[truncated: file is ${result.size} bytes]`
            : result.content;
          return { ok: true, output: clampText(content), error: null };
        }
        case SANDBOX_TOOL_NAMES.writeFile: {
          const parsed = writeFileArgsSchema.safeParse(rawInput);
          if (!parsed.success) {
            return this.failure(
              `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
            );
          }
          const result = await this.sandbox.writeFile(
            parsed.data.path,
            parsed.data.content,
            { signal },
          );
          return {
            ok: true,
            output: `Wrote ${result.bytesWritten} bytes to ${result.path}`,
            error: null,
          };
        }
        case SANDBOX_TOOL_NAMES.editFile:
        case MUSE_EDIT_TOOL_ALIAS: {
          const parsed = editFileArgsSchema.safeParse(rawInput);
          if (!parsed.success) {
            return this.failure(
              `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
            );
          }
          if (typeof this.sandbox.editFile !== "function") {
            return this.failure(
              "SANDBOX_UNAVAILABLE: Sandbox does not expose file edit",
            );
          }
          const result = await this.sandbox.editFile(
            parsed.data.path,
            {
              target: parsed.data.target,
              replacement: parsed.data.replacement,
              ...(parsed.data.replaceAll !== undefined
                ? { replaceAll: parsed.data.replaceAll }
                : {}),
            },
            { signal },
          );
          return {
            ok: true,
            output: `Edited ${result.path}: ${result.replacements} replacement(s) (lines ${result.firstChangedLine}-${result.lastChangedLine}, ${result.bytesWritten} bytes)`,
            error: null,
          };
        }
        case SANDBOX_TOOL_NAMES.deleteFile: {
          const parsed = deleteFileArgsSchema.safeParse(rawInput);
          if (!parsed.success) {
            return this.failure(
              `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
            );
          }
          if (typeof this.sandbox.deleteFile !== "function") {
            return this.failure(
              "SANDBOX_UNAVAILABLE: Sandbox does not expose file delete",
            );
          }
          const result = await this.sandbox.deleteFile(parsed.data.path, {
            signal,
          });
          return {
            ok: true,
            output: result.deleted
              ? `Deleted ${result.path}`
              : `File ${result.path} was not found`,
            error: null,
          };
        }
        case SANDBOX_TOOL_NAMES.moveFile: {
          const parsed = moveFileArgsSchema.safeParse(rawInput);
          if (!parsed.success) {
            return this.failure(
              `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
            );
          }
          if (typeof this.sandbox.moveFile !== "function") {
            return this.failure(
              "SANDBOX_UNAVAILABLE: Sandbox does not expose file move",
            );
          }
          const result = await this.sandbox.moveFile(
            parsed.data.from,
            parsed.data.to,
            { signal },
          );
          return {
            ok: true,
            output: `Moved ${result.from} to ${result.to}`,
            error: null,
          };
        }
        case SANDBOX_TOOL_NAMES.glob: {
          const parsed = globArgsSchema.safeParse(rawInput);
          if (!parsed.success) {
            return this.failure(
              `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
            );
          }
          if (typeof this.sandbox.glob !== "function") {
            return this.failure(
              "SANDBOX_UNAVAILABLE: Sandbox does not expose glob",
            );
          }
          const result = await this.sandbox.glob(
            parsed.data.pattern,
            parsed.data.path,
            { signal },
          );
          return {
            ok: true,
            output: clampText(
              [
                `path: ${result.path}`,
                `pattern: ${result.pattern}`,
                `matches (${result.matches.length}):`,
                ...result.matches,
              ].join("\n"),
            ),
            error: null,
          };
        }
        case SANDBOX_TOOL_NAMES.runCommand: {
          const parsed = runCommandArgsSchema.safeParse(rawInput);
          if (!parsed.success) {
            return this.failure(
              `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
            );
          }
          const result = await this.sandbox.runShell(parsed.data.command, {
            ...(parsed.data.timeoutMs !== undefined
              ? { timeoutMs: parsed.data.timeoutMs }
              : {}),
            ...(proxyAuth ? { proxyAuth } : {}),
            signal,
          });
          const output = clampText(formatShellResult(result));
          if (result.timedOut) {
            return {
              ok: false,
              output,
              error: `Command timed out (limit ${parsed.data.timeoutMs ?? "Sandbox default"})`,
            };
          }
          return { ok: true, output, error: null };
        }
        default:
          return this.failure(`UNKNOWN_TOOL: ${toolName}`);
      }
    } catch (error) {
      if (
        error instanceof Error &&
        (error.name === "AbortError" || signal?.aborted)
      ) {
        throw error;
      }
      const message = describeError(error);
      return { ok: false, output: "", error: message };
    }
  }

  private failure(error: string): SandboxToolExecution {
    return { ok: false, output: "", error };
  }
}
