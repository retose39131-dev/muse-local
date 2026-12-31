import { z } from "zod";
import type { SentinelAction } from "../sentinel/policy.js";
import { summaryFromResult, toolErrorMessage } from "./tool-utils.js";
import { ToolExecutionError, type AgentTool } from "./tools.js";
import {
  todoItemsListSchema,
  type TodoItem,
  type TodoStore,
} from "./todo-store.js";

export const TODO_TOOL_NAMES = {
  write: "todo_write",
  read: "todo_read",
} as const;

export interface TodoCounts {
  total: number;
  pending: number;
  in_progress: number;
  completed: number;
  cancelled: number;
}

function summarizeCounts(items: readonly TodoItem[]): TodoCounts {
  const counts: TodoCounts = {
    total: items.length,
    pending: 0,
    in_progress: 0,
    completed: 0,
    cancelled: 0,
  };
  for (const item of items) {
    counts[item.status] += 1;
  }
  return counts;
}

function todoAction(
  method: string,
  access: "read" | "write",
  params: Record<string, unknown>,
): SentinelAction {
  return {
    kind: "tool",
    target: "agent",
    method,
    access,
    params,
  };
}

const todoWriteParamsSchema = z.object({
  items: todoItemsListSchema,
});

const todoReadParamsSchema = z.object({
  threadId: z.string().trim().min(1).max(200).optional(),
});

export function createTodoAgentTools(store: TodoStore): AgentTool[] {
  const todoWrite: AgentTool = {
    name: TODO_TOOL_NAMES.write,
    description:
      "Replace the structured task checklist (up to 50 items) persisted for the current Thread. Use statuses: pending, in_progress, completed, cancelled.",
    paramsSchema: todoWriteParamsSchema,
    buildAction(params) {
      return todoAction(TODO_TOOL_NAMES.write, "write", params);
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "更新任务清单");
    },
    async execute(params, context) {
      const parsed = todoWriteParamsSchema.safeParse(params);
      if (!parsed.success) {
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid todo items"}`,
        );
      }
      try {
        const list = store.replace(context.threadId, parsed.data.items);
        const counts = summarizeCounts(list.items);
        return {
          threadId: list.threadId,
          items: list.items,
          updatedAt: list.updatedAt,
          counts,
          summary: `已更新任务清单（${counts.completed}/${counts.total} 已完成）`,
        };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  const todoRead: AgentTool = {
    name: TODO_TOOL_NAMES.read,
    description:
      "Read the structured task checklist persisted for the current Thread (or an explicitly specified threadId).",
    paramsSchema: todoReadParamsSchema,
    buildAction(params) {
      return todoAction(TODO_TOOL_NAMES.read, "read", params);
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "读取任务清单");
    },
    async execute(params, context) {
      const parsed = todoReadParamsSchema.safeParse(params);
      if (!parsed.success) {
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
        );
      }
      try {
        const targetThreadId = parsed.data.threadId ?? context.threadId;
        const list = store.get(targetThreadId);
        const counts = summarizeCounts(list.items);
        return {
          threadId: list.threadId,
          items: list.items,
          updatedAt: list.updatedAt,
          counts,
          summary: `当前共 ${counts.total} 项待办任务`,
        };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  return [todoWrite, todoRead];
}
