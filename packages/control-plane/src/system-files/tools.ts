import { z } from "zod";
import {
  normalizeSystemFileName,
} from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { SystemFilesService } from "./service.js";
import { pickString, summaryFromResult, toolErrorMessage } from "../agent/tool-utils.js";

export const SYSTEM_FILE_TOOL_NAMES = {
  list: "list_system_files",
  read: "read_system_file",
  update: "update_system_file",
} as const;

function resolveSystemFileName(raw: string) {
  const matched = normalizeSystemFileName(raw);
  if (matched) return matched;
  throw new ToolExecutionError(
    `INVALID_SYSTEM_FILE: "${raw}" is not a known System File`,
  );
}

function systemFileAction(
  method: string,
  access: "read" | "write",
  params: Record<string, unknown>,
): SentinelAction {
  const file = pickString(params, ["path", "name", "file", "fileName"]);
  return {
    kind: "tool",
    target: "system_file",
    method,
    path: file || null,
    params: { ...params, ...(file ? { file } : {}) },
    access,
  };
}

export function createSystemFileAgentTools(
  systemFiles: SystemFilesService,
): AgentTool[] {
  const listTool: AgentTool = {
    name: SYSTEM_FILE_TOOL_NAMES.list,
    description:
      "List the core System Files (SOUL.md, IDENTITY.md, USER.md, MEMORY.md, HEARTBEAT.md, PROACTIVE_PREFERENCES.md, AGENTS.md, TOOLS.md) and workspace entries with metadata.",
    paramsSchema: z.object({}),
    buildAction(params) {
      return systemFileAction("list_system_files", "read", params);
    },
    describeStep(_params, result) {
      if (
        result &&
        typeof result === "object" &&
        Array.isArray((result as Record<string, unknown>).files)
      ) {
        return `列出 ${
          ((result as Record<string, unknown>).files as unknown[]).length
        } 个系统文件`;
      }
      return "列出系统文件";
    },
    async execute() {
      const result = await systemFiles.list();
      return {
        ...result,
        count: result.files.length,
        summary: `列出 ${result.files.length} 个系统文件`,
      };
    },
  };

  const readTool: AgentTool = {
    name: SYSTEM_FILE_TOOL_NAMES.read,
    description:
      "Read the full Markdown content and metadata of a System File such as USER.md, SOUL.md or HEARTBEAT.md.",
    paramsSchema: z.object({
      path: z.string().trim().max(4_096).optional(),
      name: z.string().trim().max(4_096).optional(),
      file: z.string().trim().max(4_096).optional(),
      fileName: z.string().trim().max(4_096).optional(),
    }),
    buildAction(params) {
      return systemFileAction("read_system_file", "read", params);
    },
    describeStep(params, result) {
      const file = pickString(params, ["path", "name", "file", "fileName"]);
      return summaryFromResult(
        result,
        file ? `读取系统文件 ${file}` : "读取系统文件",
      );
    },
    async execute(params) {
      const raw = pickString(params, ["path", "name", "file", "fileName"]);
      if (!raw) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: path is required");
      }
      const name = resolveSystemFileName(raw);
      try {
        const content = await systemFiles.getContent(name);
        return {
          ...content,
          file: content.name,
          summary: `读取系统文件 ${content.name}`,
        };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  const updateTool: AgentTool = {
    name: SYSTEM_FILE_TOOL_NAMES.update,
    description:
      "Update a System File using mode replace (default) or append. Updating HEARTBEAT.md, USER.md, MEMORY.md, PROACTIVE_PREFERENCES.md or TOOLS.md is allowed and audited; updating protected core persona files SOUL.md, IDENTITY.md or AGENTS.md requires Owner approval via Sentinel.",
    paramsSchema: z.object({
      path: z.string().trim().max(4_096).optional(),
      name: z.string().trim().max(4_096).optional(),
      file: z.string().trim().max(4_096).optional(),
      fileName: z.string().trim().max(4_096).optional(),
      content: z.string().max(1_000_000).optional(),
      mode: z.enum(["replace", "append"]).optional(),
    }),
    buildAction(params) {
      return systemFileAction("update_system_file", "write", params);
    },
    describeStep(params, result) {
      const file = pickString(params, ["path", "name", "file", "fileName"]);
      const mode = params.mode === "append" ? "append" : "replace";
      return summaryFromResult(
        result,
        file ? `更新系统文件 ${file}（${mode}）` : "更新系统文件",
      );
    },
    async execute(params) {
      const raw = pickString(params, ["path", "name", "file", "fileName"]);
      if (!raw) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: path is required");
      }
      if (typeof params.content !== "string") {
        throw new ToolExecutionError("INVALID_ARGUMENTS: content is required");
      }
      const name = resolveSystemFileName(raw);
      const mode = params.mode === "append" ? "append" : "replace";
      try {
        let nextContent = params.content;
        if (mode === "append") {
          const existing = await systemFiles.getContent(name);
          const prefix =
            existing.content.length > 0 && !existing.content.endsWith("\n")
              ? `${existing.content}\n`
              : existing.content;
          nextContent = `${prefix}${params.content}`;
        }
        const saved = await systemFiles.saveContent(name, nextContent);
        return {
          ...saved,
          file: saved.name,
          mode,
          summary: `已更新系统文件 ${saved.name}（${mode}）`,
        };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  return [listTool, readTool, updateTool];
}
