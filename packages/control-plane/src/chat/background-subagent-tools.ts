import { z } from "zod";
import {
  subagentListQuerySchema,
  subagentSpawnParamsSchema,
} from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import { AppError } from "../errors.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { BackgroundSubagentService } from "./background-subagent-service.js";
import { compactTaskLabel } from "./presentation.js";

export const BACKGROUND_SUBAGENT_TOOL_NAMES = {
  spawn: "subagent_spawn",
  list: "subagent_list",
  get: "subagent_get",
  cancel: "subagent_cancel",
} as const;

const subagentIdParamsSchema = z.object({
  id: z.string().trim().min(1).max(200).optional(),
  subagentId: z.string().trim().min(1).max(200).optional(),
});

function agentAction(
  method: string,
  params: Record<string, unknown>,
  access: "read" | "write",
): SentinelAction {
  return {
    kind: "tool",
    target: "agent",
    method,
    access,
    params,
  };
}

function extractSubagentId(params: Record<string, unknown>): string {
  if (typeof params.id === "string" && params.id.trim().length > 0) {
    return params.id.trim();
  }
  if (
    typeof params.subagentId === "string" &&
    params.subagentId.trim().length > 0
  ) {
    return params.subagentId.trim();
  }
  return "";
}

function parseRequiredSubagentId(params: Record<string, unknown>): string {
  const parsed = subagentIdParamsSchema.safeParse(params);
  if (!parsed.success) {
    throw new ToolExecutionError(
      `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
    );
  }
  const id = parsed.data.id ?? parsed.data.subagentId;
  if (!id) {
    throw new ToolExecutionError(
      "INVALID_ARGUMENTS: id or subagentId is required",
    );
  }
  return id;
}

export function createBackgroundSubagentTools(
  service: BackgroundSubagentService,
): AgentTool[] {
  const spawnTool: AgentTool = {
    name: BACKGROUND_SUBAGENT_TOOL_NAMES.spawn,
    description:
      "Spawn a background Sub-agent that executes asynchronously in its own isolated Run without blocking the current Run (default background=true). Set background=false to run an inline synchronous Sub-agent within the current Run.",
    paramsSchema: subagentSpawnParamsSchema,
    buildAction(params) {
      return agentAction(BACKGROUND_SUBAGENT_TOOL_NAMES.spawn, params, "write");
    },
    describeStep(params) {
      const explicitLabel =
        typeof params.label === "string" ? params.label.trim() : "";
      const taskLabel =
        explicitLabel || compactTaskLabel(String(params.task ?? ""), 24);
      return params.background === false
        ? `派发子智能体：${taskLabel}`
        : `派发后台子智能体：${taskLabel}`;
    },
    async execute(params, context) {
      const parsed = subagentSpawnParamsSchema.safeParse(params);
      if (!parsed.success) {
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
        );
      }
      const background = parsed.data.background ?? true;
      if (!background && context.runSubagent) {
        return context.runSubagent({
          task: parsed.data.task,
          ...(parsed.data.label !== undefined
            ? { label: parsed.data.label }
            : {}),
        });
      }
      let subagent: ReturnType<BackgroundSubagentService["spawn"]>;
      try {
        subagent = service.spawn({
          threadId: context.threadId,
          parentRunId: context.runId,
          task: parsed.data.task,
          ...(parsed.data.label !== undefined ? { label: parsed.data.label } : {}),
          ...(parsed.data.kind !== undefined ? { kind: parsed.data.kind } : {}),
          ...(parsed.data.handoff !== undefined
            ? { handoffMode: parsed.data.handoff }
            : {}),
          ...(parsed.data.timeoutMs !== undefined
            ? { timeoutMs: parsed.data.timeoutMs }
            : {}),
        });
      } catch (error) {
        if (error instanceof AppError) {
          throw new ToolExecutionError(`${error.code}: ${error.message}`);
        }
        throw error;
      }
      return {
        id: subagent.id,
        subagentId: subagent.id,
        status: subagent.status,
        label: subagent.label,
        background: true,
        handoffMode: subagent.handoffMode,
        summary: `已在后台启动子智能体「${subagent.label}」（${subagent.id}），当前状态：${subagent.status}。`,
      };
    },
  };

  const listTool: AgentTool = {
    name: BACKGROUND_SUBAGENT_TOOL_NAMES.list,
    description:
      "List background Sub-agents for the current Thread (or pass threadId='all' to list across all Threads), optionally filtered by status and limit.",
    paramsSchema: subagentListQuerySchema,
    buildAction(params) {
      return agentAction(BACKGROUND_SUBAGENT_TOOL_NAMES.list, params, "read");
    },
    describeStep(params) {
      const status = typeof params.status === "string" ? params.status.trim() : "";
      return status
        ? `查询后台子智能体列表（${status}）`
        : "查询后台子智能体列表";
    },
    async execute(params, context) {
      const parsed = subagentListQuerySchema.safeParse(params);
      if (!parsed.success) {
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
        );
      }
      const requestedThread = parsed.data.threadId;
      const threadId =
        requestedThread === "all"
          ? undefined
          : requestedThread ?? context.threadId;
      return {
        subagents: service.list({
          ...(threadId !== undefined ? { threadId } : {}),
          ...(parsed.data.status !== undefined
            ? { status: parsed.data.status }
            : {}),
          ...(parsed.data.limit !== undefined
            ? { limit: parsed.data.limit }
            : {}),
        }),
      };
    },
  };

  const getTool: AgentTool = {
    name: BACKGROUND_SUBAGENT_TOOL_NAMES.get,
    description:
      "Get the full status, summary, result, token usage, and handoff metadata of a background Sub-agent by id or subagentId.",
    paramsSchema: subagentIdParamsSchema,
    buildAction(params) {
      return agentAction(BACKGROUND_SUBAGENT_TOOL_NAMES.get, params, "read");
    },
    describeStep(params) {
      const id = extractSubagentId(params);
      return id ? `查看后台子智能体状态（${id}）` : "查看后台子智能体状态";
    },
    async execute(params) {
      return service.get(parseRequiredSubagentId(params));
    },
  };

  const cancelTool: AgentTool = {
    name: BACKGROUND_SUBAGENT_TOOL_NAMES.cancel,
    description:
      "Cancel a queued or running background Sub-agent by id or subagentId.",
    paramsSchema: subagentIdParamsSchema,
    buildAction(params) {
      return agentAction(
        BACKGROUND_SUBAGENT_TOOL_NAMES.cancel,
        params,
        "write",
      );
    },
    describeStep(params) {
      const id = extractSubagentId(params);
      return id ? `取消后台子智能体（${id}）` : "取消后台子智能体";
    },
    async execute(params) {
      return service.cancel(parseRequiredSubagentId(params));
    },
  };

  return [spawnTool, listTool, getTool, cancelTool];
}
