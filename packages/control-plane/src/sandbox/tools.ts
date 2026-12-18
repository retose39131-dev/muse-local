import { z } from "zod";
import {
  SANDBOX_MAX_COMMAND_LENGTH,
  SANDBOX_MAX_PATH_LENGTH,
  type SandboxShellExecResult,
} from "@muse/shared";
import type { LlmToolDefinition } from "../llm/gateway.js";
import {
  ToolExecutionError,
  type AgentTool,
} from "../agent/tools.js";
import type { SentinelAction } from "../sentinel/policy.js";
import { SandboxRpcError, type SandboxClientLike } from "./client.js";

export const SANDBOX_TOOL_NAMES = {
  readFile: "sandbox_read_file",
  writeFile: "sandbox_write_file",
  listDir: "sandbox_list_dir",
  runCommand: "sandbox_run_command",
} as const;

export const SANDBOX_READ_FILE_TOOL = SANDBOX_TOOL_NAMES.readFile;
export const SANDBOX_WRITE_FILE_TOOL = SANDBOX_TOOL_NAMES.writeFile;
export const SANDBOX_LIST_DIR_TOOL = SANDBOX_TOOL_NAMES.listDir;
export const SANDBOX_RUN_COMMAND_TOOL = SANDBOX_TOOL_NAMES.runCommand;

export const MAX_TOOL_INPUT_SUMMARY_LENGTH = 1_000;
export const MAX_TOOL_OUTPUT_CHARS = 16_000;

const pathArgument = z
  .string()
  .min(1, "Path is required")
  .max(SANDBOX_MAX_PATH_LENGTH, "Path is too long");

const readArgsSchema = z.object({ path: pathArgument });
const writeArgsSchema = z.object({
  path: pathArgument,
  content: z.string(),
});
const listArgsSchema = z.object({
  path: z.string().max(SANDBOX_MAX_PATH_LENGTH).optional().default("."),
});
const commandArgsSchema = z.object({
  command: z
    .string()
    .trim()
    .min(1, "Command is required")
    .max(SANDBOX_MAX_COMMAND_LENGTH, "Command is too long"),
  timeoutMs: z.number().int().positive().max(300_000).optional(),
});

export const SANDBOX_TOOL_DEFINITIONS: LlmToolDefinition[] = [
  {
    name: SANDBOX_TOOL_NAMES.listDir,
    description:
      "List files and directories inside the isolated Sandbox workspace. Paths are relative to the workspace root.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Workspace-relative directory path (defaults to '.')",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: SANDBOX_TOOL_NAMES.readFile,
    description:
      "Read a UTF-8 text file from the isolated Sandbox workspace. Paths are relative to the workspace root.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Workspace-relative file path",
        },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: SANDBOX_TOOL_NAMES.writeFile,
    description:
      "Create or overwrite a UTF-8 text file inside the isolated Sandbox workspace. Paths are relative to the workspace root.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Workspace-relative file path",
        },
        content: {
          type: "string",
          description: "Complete UTF-8 file content to write",
        },
      },
      required: ["path", "content"],
      additionalProperties: false,
    },
  },
  {
    name: SANDBOX_TOOL_NAMES.runCommand,
    description:
      "Run a bash command inside the isolated Sandbox workspace. Commands are bounded by a timeout and output truncation limit.",
    parameters: {
      type: "object",
      properties: {
        command: {
          type: "string",
          description: "Bash command to execute in the workspace root",
        },
        timeoutMs: {
          type: "number",
          description: "Optional timeout in milliseconds",
        },
      },
      required: ["command"],
      additionalProperties: false,
    },
  },
];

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
    signal?: AbortSignal,
  ): Promise<SandboxToolExecution> {
    try {
      switch (toolName) {
        case SANDBOX_TOOL_NAMES.listDir: {
          const parsed = listArgsSchema.safeParse(rawInput);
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
          const parsed = readArgsSchema.safeParse(rawInput);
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
          const parsed = writeArgsSchema.safeParse(rawInput);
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
        case SANDBOX_TOOL_NAMES.runCommand: {
          const parsed = commandArgsSchema.safeParse(rawInput);
          if (!parsed.success) {
            return this.failure(
              `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
            );
          }
          const result = await this.sandbox.runShell(parsed.data.command, {
            ...(parsed.data.timeoutMs !== undefined
              ? { timeoutMs: parsed.data.timeoutMs }
              : {}),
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

type SandboxToolName =
  (typeof SANDBOX_TOOL_NAMES)[keyof typeof SANDBOX_TOOL_NAMES];

function createSandboxAction(
  toolName: SandboxToolName,
  params: Record<string, unknown>,
): SentinelAction {
  const path = typeof params.path === "string" ? params.path : null;
  return {
    kind: "tool",
    target: "sandbox",
    method: toolName,
    path,
    params,
    access:
      toolName === SANDBOX_TOOL_NAMES.readFile ||
      toolName === SANDBOX_TOOL_NAMES.listDir
        ? "read"
        : "write",
  };
}

/**
 * Exposes the Sandbox workspace RPC tools through the shared AgentTool
 * contract so the orchestrator can apply Sentinel policy decisions and
 * persist uniform RunStep records for every tool call.
 */
export function createSandboxAgentTools(
  sandbox: SandboxClientLike,
): AgentTool[] {
  const runner = new SandboxToolRunner(sandbox);
  const wrap = (
    name: SandboxToolName,
    description: string,
    paramsSchema: z.ZodType<Record<string, unknown>>,
  ): AgentTool => ({
    name,
    description,
    paramsSchema,
    buildAction(params) {
      return createSandboxAction(name, params);
    },
    async execute(params, context) {
      const execution = await runner.execute(name, params, context.signal);
      if (!execution.ok) {
        throw new ToolExecutionError(
          execution.error ?? `Sandbox tool ${name} failed`,
          execution.output,
        );
      }
      return execution.output;
    },
  });

  const definitions = new Map(
    SANDBOX_TOOL_DEFINITIONS.map((definition) => [definition.name, definition]),
  );
  const descriptionFor = (name: SandboxToolName): string =>
    definitions.get(name)?.description ?? name;

  return [
    wrap(
      SANDBOX_TOOL_NAMES.listDir,
      descriptionFor(SANDBOX_TOOL_NAMES.listDir),
      listArgsSchema,
    ),
    wrap(
      SANDBOX_TOOL_NAMES.readFile,
      descriptionFor(SANDBOX_TOOL_NAMES.readFile),
      readArgsSchema,
    ),
    wrap(
      SANDBOX_TOOL_NAMES.writeFile,
      descriptionFor(SANDBOX_TOOL_NAMES.writeFile),
      writeArgsSchema,
    ),
    wrap(
      SANDBOX_TOOL_NAMES.runCommand,
      descriptionFor(SANDBOX_TOOL_NAMES.runCommand),
      commandArgsSchema,
    ),
  ];
}
