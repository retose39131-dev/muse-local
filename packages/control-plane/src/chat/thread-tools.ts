import { z } from "zod";
import { MAX_MESSAGE_LENGTH } from "@muse/shared";
import type { AgentTool } from "../agent/tools.js";
import { summaryFromResult } from "../agent/tool-utils.js";
import {
  CHAT_READ_MESSAGES_ALIAS,
  THREAD_TOOL_NAMES,
  buildPostToThreadTool,
  buildReadThreadMessagesTool,
  buildUpdateThreadTool,
  optionalThreadTitleSchema,
  resolveArchivedFilter,
  runThreadToolOp,
  threadAction,
  type ThreadToolsChat,
} from "./thread-tool-builders.js";

export { THREAD_TOOL_NAMES, type ThreadToolsChat } from "./thread-tool-builders.js";

export function createThreadAgentTools(chat: ThreadToolsChat): AgentTool[] {
  const createSideChat: AgentTool = {
    name: THREAD_TOOL_NAMES.createSideChat,
    description:
      "Create a new Side Chat Thread immediately (persisted and broadcast to the sidebar). Optionally pin it, seed it with an initialMessage, and start a Run (startRun defaults to false; pass startRun: true to immediately start a Run).",
    paramsSchema: z.object({
      title: optionalThreadTitleSchema,
      pinned: z.boolean().optional(),
      initialMessage: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH).optional(),
      initial_message: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH).optional(),
      startRun: z.boolean().optional(),
      start_run: z.boolean().optional(),
    }),
    buildAction(params) {
      return threadAction("create_side_chat", "write", params);
    },
    describeStep(params, result) {
      const title = typeof params.title === "string" ? params.title : "";
      return summaryFromResult(
        result,
        title ? `创建旁聊「${title}」` : "创建旁聊",
      );
    },
    async execute(params) {
      const title = typeof params.title === "string" ? params.title : undefined;
      const pinned = typeof params.pinned === "boolean" ? params.pinned : undefined;
      const thread = runThreadToolOp(() => chat.createSideThread(title, { pinned }));
      const initialMessage =
        typeof params.initialMessage === "string"
          ? params.initialMessage
          : typeof params.initial_message === "string"
            ? params.initial_message
            : null;
      let message: unknown = null;
      let run: unknown = null;
      if (initialMessage) {
        const startRunRaw =
          typeof params.startRun === "boolean"
            ? params.startRun
            : typeof params.start_run === "boolean"
              ? params.start_run
              : false;
        if (startRunRaw) {
          const sent = runThreadToolOp(() =>
            chat.sendOwnerMessage(thread.id, initialMessage),
          );
          message = sent.message;
          run = sent.run;
        } else {
          const appended = runThreadToolOp(() =>
            chat.appendMessageToThread({
              threadId: thread.id,
              content: initialMessage,
              role: "owner",
            }),
          );
          message = appended.message;
        }
      }
      const label = thread.title ?? "New side chat";
      const summary = initialMessage
        ? run
          ? `已创建旁聊「${label}」并启动任务`
          : `已创建旁聊「${label}」并写入初始消息`
        : `已创建旁聊「${label}」`;
      return { thread, message, run, summary };
    },
  };

  const listThreads: AgentTool = {
    name: THREAD_TOOL_NAMES.listThreads,
    description:
      "List Threads (Main Chat and Side Chats) with optional keyword, archive and kind filters.",
    paramsSchema: z.object({
      q: z.string().trim().max(200).optional(),
      query: z.string().trim().max(200).optional(),
      archived: z
        .union([z.enum(["active", "archived", "all"]), z.boolean()])
        .optional(),
      includeArchived: z.boolean().optional(),
      kind: z.enum(["main", "side"]).optional(),
    }),
    buildAction(params) {
      return threadAction("list_threads", "read", params);
    },
    describeStep(_params, result) {
      if (
        result &&
        typeof result === "object" &&
        Array.isArray((result as Record<string, unknown>).threads)
      ) {
        return `找到 ${
          ((result as Record<string, unknown>).threads as unknown[]).length
        } 个对话`;
      }
      return "列出对话";
    },
    async execute(params) {
      const q =
        typeof params.q === "string"
          ? params.q
          : typeof params.query === "string"
            ? params.query
            : undefined;
      const archived = resolveArchivedFilter(params);
      const threads = chat.listThreads({
        ...(q ? { q } : {}),
        archived,
        ...(params.kind === "main" || params.kind === "side"
          ? { kind: params.kind }
          : {}),
      });
      return {
        threads,
        count: threads.length,
        summary: `找到 ${threads.length} 个对话`,
      };
    },
  };

  return [
    createSideChat,
    listThreads,
    buildPostToThreadTool(chat),
    buildUpdateThreadTool(chat),
    buildReadThreadMessagesTool(chat),
    buildReadThreadMessagesTool(chat, { name: CHAT_READ_MESSAGES_ALIAS, alias: true }),
  ];
}
