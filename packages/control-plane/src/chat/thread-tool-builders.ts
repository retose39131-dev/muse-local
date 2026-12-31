import { z } from "zod";
import {
  MAX_MESSAGE_LENGTH,
  MAX_THREAD_TITLE_LENGTH,
  type ChatMessageDto,
  type MainChatStateResponse,
  type SendMessageResponse,
  type ThreadArchiveFilter,
  type ThreadDto,
  type ThreadKind,
  type ThreadUpdateRequest,
} from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import {
  pickString,
  summaryFromResult,
  toolErrorMessage as errorMessage,
} from "../agent/tool-utils.js";
import type { SentinelAction } from "../sentinel/policy.js";

export const THREAD_TOOL_NAMES = {
  createSideChat: "create_side_chat",
  listThreads: "list_threads",
  postToThread: "post_to_thread",
  updateThread: "update_thread",
  readThreadMessages: "read_thread_messages",
} as const;

export const CHAT_READ_MESSAGES_ALIAS = "chat_read_messages";

export interface ThreadToolsChat {
  createSideThread(
    title?: string,
    options?: { pinned?: boolean },
  ): ThreadDto;
  sendOwnerMessage(threadId: string, content: string): SendMessageResponse;
  appendMessageToThread(input: {
    threadId: string;
    content: string;
    role: "owner" | "assistant";
  }): { thread: ThreadDto; message: ChatMessageDto };
  listThreads(filter?: {
    q?: string;
    archived?: ThreadArchiveFilter;
    kind?: ThreadKind;
  }): ThreadDto[];
  getThreadState(threadId: string): MainChatStateResponse;
  updateThread(threadId: string, request: ThreadUpdateRequest): ThreadDto;
}

export const optionalThreadTitleSchema = z
  .string()
  .trim()
  .min(1, "Thread title cannot be empty")
  .max(MAX_THREAD_TITLE_LENGTH, "Thread title is too long")
  .optional();

export function threadAction(
  method: string,
  access: "read" | "write",
  params: Record<string, unknown>,
): SentinelAction {
  return {
    kind: "tool",
    target: "thread",
    method,
    params,
    access,
  };
}

export function runThreadToolOp<T>(op: () => T): T {
  try {
    return op();
  } catch (error) {
    throw new ToolExecutionError(errorMessage(error));
  }
}

export function resolveArchivedFilter(
  params: Record<string, unknown>,
): ThreadArchiveFilter {
  if (params.includeArchived || params.archived === true) return "all";
  if (params.archived === false) return "active";
  if (params.archived === "archived" || params.archived === "all") {
    return params.archived;
  }
  return "active";
}

export function buildPostToThreadTool(chat: ThreadToolsChat): AgentTool {
  return {
    name: THREAD_TOOL_NAMES.postToThread,
    description:
      "Post a message into an existing Thread. By default the message is appended as an assistant update without starting a Run; set role to owner and startRun to true to trigger the Assistant in that Thread.",
    paramsSchema: z.object({
      threadId: z.string().trim().min(1).max(200).optional(),
      thread_id: z.string().trim().min(1).max(200).optional(),
      id: z.string().trim().min(1).max(200).optional(),
      content: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH).optional(),
      message: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH).optional(),
      role: z.enum(["assistant", "owner"]).optional(),
      startRun: z.boolean().optional(),
    }),
    buildAction(params) {
      return threadAction("post_to_thread", "write", params);
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "向对话发送消息");
    },
    async execute(params) {
      const threadId = pickString(params, ["threadId", "thread_id", "id"]);
      const content = pickString(params, ["content", "message"]);
      if (!threadId) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: threadId is required");
      }
      if (!content) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: content is required");
      }
      const role = params.role === "owner" ? "owner" : "assistant";
      if (role === "owner" && params.startRun === true) {
        return runThreadToolOp(() => {
          const sent = chat.sendOwnerMessage(threadId, content);
          return {
            thread: chat.getThreadState(threadId).thread,
            message: sent.message,
            run: sent.run,
            summary: `已向对话发送消息并启动任务`,
          };
        });
      }
      return runThreadToolOp(() => {
        const appended = chat.appendMessageToThread({
          threadId,
          content,
          role,
        });
        return {
          ...appended,
          summary: `已向对话「${
            appended.thread.title ?? appended.thread.id
          }」发送消息`,
        };
      });
    },
  };
}

export function buildUpdateThreadTool(chat: ThreadToolsChat): AgentTool {
  return {
    name: THREAD_TOOL_NAMES.updateThread,
    description: "Rename, pin/unpin or archive/unarchive a Side Chat Thread.",
    paramsSchema: z.object({
      threadId: z.string().trim().min(1).max(200).optional(),
      thread_id: z.string().trim().min(1).max(200).optional(),
      id: z.string().trim().min(1).max(200).optional(),
      title: optionalThreadTitleSchema,
      name: optionalThreadTitleSchema,
      pinned: z.boolean().optional(),
      archived: z.boolean().optional(),
    }),
    buildAction(params) {
      return threadAction("update_thread", "write", params);
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "更新对话");
    },
    async execute(params) {
      const threadId = pickString(params, ["threadId", "thread_id", "id"]);
      if (!threadId) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: threadId is required");
      }
      const title =
        typeof params.title === "string" && params.title.trim().length > 0
          ? params.title.trim()
          : typeof params.name === "string" && params.name.trim().length > 0
            ? params.name.trim()
            : undefined;
      if (
        title === undefined &&
        typeof params.pinned !== "boolean" &&
        typeof params.archived !== "boolean"
      ) {
        throw new ToolExecutionError(
          "INVALID_ARGUMENTS: at least one of title, pinned or archived is required",
        );
      }
      return runThreadToolOp(() => {
        const thread = chat.updateThread(threadId, {
          ...(title !== undefined ? { title } : {}),
          ...(typeof params.pinned === "boolean"
            ? { pinned: params.pinned }
            : {}),
          ...(typeof params.archived === "boolean"
            ? { archived: params.archived }
            : {}),
        });
        return {
          thread,
          summary: `已更新对话「${thread.title ?? thread.id}」`,
        };
      });
    },
  };
}

export function buildReadThreadMessagesTool(
  chat: ThreadToolsChat,
  options: { name?: string; alias?: boolean } = {},
): AgentTool {
  const name = options.name ?? THREAD_TOOL_NAMES.readThreadMessages;
  return {
    name,
    description: `${
      options.alias ? `Alias for ${THREAD_TOOL_NAMES.readThreadMessages}. ` : ""
    }Read display messages from any Thread (Main Chat or Side Chat) in chronological order. Supports limit (1–100, default 30) and beforeMessageId pagination.`,
    paramsSchema: z.object({
      threadId: z.string().trim().min(1).max(200).optional(),
      thread_id: z.string().trim().min(1).max(200).optional(),
      id: z.string().trim().min(1).max(200).optional(),
      limit: z.number().int().min(1).max(100).optional(),
      beforeMessageId: z.number().int().positive().optional(),
      before_message_id: z.number().int().positive().optional(),
    }),
    buildAction(params) {
      return threadAction("read_thread_messages", "read", params);
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "读取对话消息");
    },
    async execute(params) {
      const threadId = pickString(params, ["threadId", "thread_id", "id"]);
      if (!threadId) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: threadId is required");
      }
      const rawLimit =
        typeof params.limit === "number" && Number.isFinite(params.limit)
          ? Math.floor(params.limit)
          : 30;
      const limit = Math.max(1, Math.min(100, rawLimit));
      const beforeMessageId =
        typeof params.beforeMessageId === "number"
          ? params.beforeMessageId
          : typeof params.before_message_id === "number"
            ? params.before_message_id
            : undefined;
      return runThreadToolOp(() => {
        const state = chat.getThreadState(threadId);
        const ordered = [...state.messages].sort((a, b) => a.id - b.id);
        const totalCount = ordered.length;
        const eligible =
          beforeMessageId !== undefined
            ? ordered.filter((message) => message.id < beforeMessageId)
            : ordered;
        const hasMore = eligible.length > limit;
        const slice = eligible.slice(Math.max(0, eligible.length - limit));
        return {
          thread: state.thread,
          messages: slice,
          count: slice.length,
          totalCount,
          hasMore,
          summary: `读取对话「${state.thread.title ?? state.thread.id}」的 ${slice.length} 条消息`,
        };
      });
    },
  };
}
