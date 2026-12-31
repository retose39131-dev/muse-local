import { z } from "zod";
import { MEMORY_CATEGORIES, type MemoryCategory } from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { MemoryService } from "./service.js";
import { normalizeMemoryContent } from "./memory-distill-parser.js";
import { pickString, summaryFromResult } from "../agent/tool-utils.js";

export const MEMORY_TOOL_NAMES = {
  search: "memory_search",
  save: "memory_save",
  forget: "memory_forget",
} as const;

const categorySchema = z.enum(MEMORY_CATEGORIES);

function previewMemoryContent(content: string): string {
  return content.length > 80 ? `${content.slice(0, 80)}…` : content;
}

function memoryAction(
  method: string,
  access: "read" | "write",
  params: Record<string, unknown>,
): SentinelAction {
  return {
    kind: "tool",
    target: "memory",
    method,
    params,
    access,
  };
}

export function createMemoryAgentTools(memory: MemoryService): AgentTool[] {
  const searchTool: AgentTool = {
    name: MEMORY_TOOL_NAMES.search,
    description:
      "Search the Owner's persistent Memory library shared across all Threads (FTS5 + substring search). Returns matching memories with ids, categories and content.",
    paramsSchema: z.object({
      query: z.string().trim().max(2_000).optional(),
      q: z.string().trim().max(2_000).optional(),
      keyword: z.string().trim().max(2_000).optional(),
      category: categorySchema.optional(),
      limit: z.number().int().min(1).max(50).optional(),
    }),
    buildAction(params) {
      return memoryAction("memory_search", "read", params);
    },
    describeStep(params, result) {
      const query = pickString(params, ["query", "q", "keyword"]);
      if (result && typeof result === "object") {
        const count = (result as Record<string, unknown>).count;
        if (typeof count === "number") {
          return query
            ? `找到 ${count} 条关于“${query}”的记忆结果`
            : `找到 ${count} 条记忆结果`;
        }
      }
      return query ? `搜索记忆：“${query}”` : "搜索记忆";
    },
    async execute(params) {
      const query = pickString(params, ["query", "q", "keyword"]);
      const category =
        typeof params.category === "string" &&
        (MEMORY_CATEGORIES as readonly string[]).includes(params.category)
          ? (params.category as MemoryCategory)
          : undefined;
      const limit = typeof params.limit === "number" ? params.limit : 10;
      const memories = memory.search(query, {
        limit,
        ...(category ? { category } : {}),
      });
      const summary = query
        ? `找到 ${memories.length} 条关于“${query}”的记忆结果`
        : `找到 ${memories.length} 条记忆结果`;
      return { query, count: memories.length, memories, summary };
    },
  };

  const saveTool: AgentTool = {
    name: MEMORY_TOOL_NAMES.save,
    description:
      "Persist ONLY durable, concise, atomic facts, preferences, rules, contacts, or goals about the Owner (1–2 crisp sentences, target <= 160 chars) into SQLite + FTS5, sync MEMORY.md, and broadcast a realtime update. NEVER save Artifact/Space specs or Artifact IDs (use list_artifacts), Routine definitions (use routine_list), transient web stats/snapshots, or temporary tool errors. Never store memory only in Sandbox files.",
    paramsSchema: z.object({
      content: z.string().trim().min(1).max(4_000),
      category: categorySchema.optional().default("fact"),
      pinned: z.boolean().optional(),
    }),
    buildAction(params) {
      return memoryAction("memory_save", "write", params);
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "保存记忆");
    },
    async execute(params, context) {
      const content = typeof params.content === "string" ? params.content : "";
      if (!content.trim()) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: content is required");
      }
      const category =
        typeof params.category === "string" &&
        (MEMORY_CATEGORIES as readonly string[]).includes(params.category)
          ? (params.category as MemoryCategory)
          : "fact";
      const normalized = normalizeMemoryContent(content);
      const existing = normalized
        ? memory
            .list()
            .find((entry) => normalizeMemoryContent(entry.content) === normalized)
        : undefined;
      if (existing) {
        const updated = memory.update(existing.id, {
          category: category !== "fact" ? category : existing.category,
          pinned: params.pinned === true ? true : existing.pinned,
        });
        return {
          memory: updated,
          deduplicated: true,
          summary: `已更新记忆：${previewMemoryContent(updated.content)}`,
        };
      }
      const created = memory.create({
        content,
        category,
        pinned: params.pinned === true,
        sourceThreadId: context.threadId,
        sourceRunId: context.runId,
      });
      return {
        memory: created,
        summary: `已保存记忆：${previewMemoryContent(created.content)}`,
      };
    },
  };

  const forgetTool: AgentTool = {
    name: MEMORY_TOOL_NAMES.forget,
    description:
      "Permanently forget Memory by id/memoryId or by keyword/query. Removes entries from SQLite and FTS5 and broadcasts a realtime update.",
    paramsSchema: z.object({
      id: z.number().int().min(1).optional(),
      memoryId: z.number().int().min(1).optional(),
      query: z.string().trim().min(1).max(2_000).optional(),
      q: z.string().trim().min(1).max(2_000).optional(),
      keyword: z.string().trim().min(1).max(2_000).optional(),
    }),
    buildAction(params) {
      return memoryAction("memory_forget", "write", params);
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "遗忘记忆");
    },
    async execute(params) {
      const id =
        typeof params.id === "number"
          ? params.id
          : typeof params.memoryId === "number"
            ? params.memoryId
            : null;
      const query = pickString(params, ["query", "q", "keyword"]);
      if (id === null && !query) {
        throw new ToolExecutionError(
          "INVALID_ARGUMENTS: provide either id or query",
        );
      }
      if (id !== null) {
        const existing = memory.get(id);
        if (!existing) {
          throw new ToolExecutionError(
            `MEMORY_NOT_FOUND: Memory ${id} was not found`,
          );
        }
        memory.delete(id);
        return {
          deleted: true,
          forgotten: [existing],
          memories: [existing],
          ids: [id],
          count: 1,
          forgottenCount: 1,
          summary: `已遗忘记忆 #${id}`,
        };
      }
      const matches = memory.search(query, { limit: 50 });
      for (const match of matches) {
        memory.delete(match.id);
      }
      return {
        deleted: true,
        forgotten: matches,
        memories: matches,
        ids: matches.map((item) => item.id),
        count: matches.length,
        forgottenCount: matches.length,
        summary:
          matches.length > 0
            ? `已遗忘 ${matches.length} 条关于“${query}”的记忆`
            : `没有找到关于“${query}”的记忆`,
      };
    },
  };

  return [searchTool, saveTool, forgetTool];
}
