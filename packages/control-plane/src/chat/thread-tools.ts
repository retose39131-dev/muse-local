import { z } from "zod";
import {
  MAX_MESSAGE_LENGTH,
  MAX_THREAD_TITLE_LENGTH,
} from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { ChatOrchestrator } from "./orchestrator.js";
import {
  pickString,
  summaryFromResult,
  toolErrorMessage as errorMessage,
} from "../agent/tool-utils.js";

export const THREAD_TOOL_NAMES = {
  createSideChat: "create_side_chat",
  listThreads: "list_threads",
  postToThread: "post_to_thread",
  updateThread: "update_thread",
} as const;

const optionalTitle = z
  .string()
  .trim()
  .min(1, "Thread title cannot be empty")
  .max(MAX_THREAD_TITLE_LENGTH, "Thread title is too long")
  .optional();

function threadAction(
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

export function createThreadAgentTools(
  chat: ChatOrchestrator,
): AgentTool[] {
  const createSideChat: AgentTool = {
    name: THREAD_TOOL_NAMES.createSideChat,
    description:
      "Create a new Side Chat Thread immediately (persisted and broadcast to the sidebar). Optionally pin it, seed it with an initialMessage, and start a Run (startRun defaults to false; pass startRun: true to immediately start a Run).",
    paramsSchema: z.object({
      title: optionalTitle,
      pinned: z.boolean().optional(),
      initialMessage: z
        .string()
        .trim()
        .min(1)
        .max(MAX_MESSAGE_LENGTH)
        .optional(),
      initial_message: z
        .string()
        .trim()
        .min(1)
        .max(MAX_MESSAGE_LENGTH)
        .optional(),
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
      const title =
        typeof params.title === "string" ? params.title : undefined;
      const pinned =
        typeof params.pinned === "boolean" ? params.pinned : undefined;
      let thread;
      try {
        thread = chat.createSideThread(title, { pinned });
      } catch (error) {
        throw new ToolExecutionError(errorMessage(error));
      }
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
          try {
            const sent = chat.sendOwnerMessage(thread.id, initialMessage);
            message = sent.message;
            run = sent.run;
          } catch (error) {
            throw new ToolExecutionError(errorMessage(error));
          }
        } else {
          try {
            const appended = chat.appendMessageToThread({
              threadId: thread.id,
              content: initialMessage,
              role: "owner",
            });
            message = appended.message;
          } catch (error) {
            throw new ToolExecutionError(errorMessage(error));
          }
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
      const archived =
        params.includeArchived || params.archived === true
          ? "all"
          : params.archived === false
            ? "active"
            : params.archived === "archived" || params.archived === "all"
              ? params.archived
              : "active";
      const threads = chat.listThreads({
        ...(q ? { q } : {}),
        archived,
        ...(params.kind === "main" || params.kind === "side"
          ? { kind: params.kind }
          : {}),
      });
      return { threads, count: threads.length, summary: `找到 ${threads.length} 个对话` };
    },
  };

  const postToThread: AgentTool = {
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
        try {
          const sent = chat.sendOwnerMessage(threadId, content);
          return {
            thread: chat.getThreadState(threadId).thread,
            message: sent.message,
            run: sent.run,
            summary: `已向对话发送消息并启动任务`,
          };
        } catch (error) {
          throw new ToolExecutionError(errorMessage(error));
        }
      }
      try {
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
      } catch (error) {
        throw new ToolExecutionError(errorMessage(error));
      }
    },
  };

  const updateThread: AgentTool = {
    name: THREAD_TOOL_NAMES.updateThread,
    description:
      "Rename, pin/unpin or archive/unarchive a Side Chat Thread.",
    paramsSchema: z.object({
      threadId: z.string().trim().min(1).max(200).optional(),
      thread_id: z.string().trim().min(1).max(200).optional(),
      id: z.string().trim().min(1).max(200).optional(),
      title: optionalTitle,
      name: optionalTitle,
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
      try {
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
      } catch (error) {
        throw new ToolExecutionError(errorMessage(error));
      }
    },
  };

  return [createSideChat, listThreads, postToThread, updateThread];
}
