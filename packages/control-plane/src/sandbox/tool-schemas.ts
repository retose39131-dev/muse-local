import { z } from "zod";
import {
  SANDBOX_MAX_COMMAND_LENGTH,
  SANDBOX_MAX_PATH_LENGTH,
} from "@muse/shared";
import type { LlmToolDefinition } from "../llm/gateway.js";

export const SANDBOX_TOOL_NAMES = {
  readFile: "sandbox_read_file",
  writeFile: "sandbox_write_file",
  editFile: "sandbox_edit_file",
  deleteFile: "sandbox_delete_file",
  moveFile: "sandbox_move_file",
  glob: "sandbox_glob",
  listDir: "sandbox_list_dir",
  runCommand: "sandbox_run_command",
} as const;

export const SANDBOX_READ_FILE_TOOL = SANDBOX_TOOL_NAMES.readFile;
export const SANDBOX_WRITE_FILE_TOOL = SANDBOX_TOOL_NAMES.writeFile;
export const SANDBOX_EDIT_FILE_TOOL = SANDBOX_TOOL_NAMES.editFile;
export const MUSE_EDIT_TOOL_ALIAS = "muse_edit";
export const SANDBOX_DELETE_FILE_TOOL = SANDBOX_TOOL_NAMES.deleteFile;
export const SANDBOX_MOVE_FILE_TOOL = SANDBOX_TOOL_NAMES.moveFile;
export const SANDBOX_GLOB_TOOL = SANDBOX_TOOL_NAMES.glob;
export const SANDBOX_LIST_DIR_TOOL = SANDBOX_TOOL_NAMES.listDir;
export const SANDBOX_RUN_COMMAND_TOOL = SANDBOX_TOOL_NAMES.runCommand;

const pathArgument = z
  .string()
  .min(1, "Path is required")
  .max(SANDBOX_MAX_PATH_LENGTH, "Path is too long");

export const readFileArgsSchema = z.object({ path: pathArgument });
export const writeFileArgsSchema = z.object({
  path: pathArgument,
  content: z.string(),
});
export const editFileArgsSchema = z.object({
  path: pathArgument,
  target: z.string().min(1, "Target is required"),
  replacement: z.string(),
  replaceAll: z.boolean().optional(),
});
export const deleteFileArgsSchema = z.object({ path: pathArgument });
export const moveFileArgsSchema = z.object({
  from: pathArgument,
  to: pathArgument,
});
export const globArgsSchema = z.object({
  pattern: z.string().trim().min(1, "Pattern is required").max(1_024),
  path: z.string().max(SANDBOX_MAX_PATH_LENGTH).optional().default("."),
});
export const listDirArgsSchema = z.object({
  path: z.string().max(SANDBOX_MAX_PATH_LENGTH).optional().default("."),
});
export const runCommandArgsSchema = z.object({
  command: z
    .string()
    .trim()
    .min(1, "Command is required")
    .max(SANDBOX_MAX_COMMAND_LENGTH, "Command is too long"),
  timeoutMs: z.number().int().positive().max(300_000).optional(),
});

export type SandboxToolName =
  (typeof SANDBOX_TOOL_NAMES)[keyof typeof SANDBOX_TOOL_NAMES];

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
    name: SANDBOX_TOOL_NAMES.editFile,
    description:
      "Surgically replace an exact text target inside an existing UTF-8 file in the isolated Sandbox workspace without rewriting unrelated lines. Fails if target matches 0 times or >1 times unless replaceAll is true.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Workspace-relative file path",
        },
        target: {
          type: "string",
          description: "Exact existing text to locate and replace",
        },
        replacement: {
          type: "string",
          description: "Replacement UTF-8 text",
        },
        replaceAll: {
          type: "boolean",
          description: "Set true to replace every occurrence when target appears multiple times",
        },
      },
      required: ["path", "target", "replacement"],
      additionalProperties: false,
    },
  },
  {
    name: SANDBOX_TOOL_NAMES.deleteFile,
    description:
      "Delete a file inside the isolated Sandbox workspace. Destructive deletes are Sensitive Write actions requiring Owner approval every time.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Workspace-relative file path to delete",
        },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: SANDBOX_TOOL_NAMES.moveFile,
    description:
      "Move or rename a file inside the isolated Sandbox workspace.",
    parameters: {
      type: "object",
      properties: {
        from: {
          type: "string",
          description: "Workspace-relative source file path",
        },
        to: {
          type: "string",
          description: "Workspace-relative destination path",
        },
      },
      required: ["from", "to"],
      additionalProperties: false,
    },
  },
  {
    name: SANDBOX_TOOL_NAMES.glob,
    description:
      "Find files in the Sandbox workspace matching a glob pattern such as **/*.md or reports/*.csv.",
    parameters: {
      type: "object",
      properties: {
        pattern: {
          type: "string",
          description: "Glob pattern relative to the search directory",
        },
        path: {
          type: "string",
          description: "Workspace-relative directory to search (defaults to '.')",
        },
      },
      required: ["pattern"],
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
