import { z } from "zod";
import {
  selfImprovementRunRequestSchema,
  selfImprovementSettingsUpdateSchema,
} from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import { summaryFromResult } from "../agent/tool-utils.js";
import { AppError } from "../errors.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { SelfImprovementService } from "./service.js";

export const SELF_IMPROVEMENT_TOOL_NAMES = {
  status: "self_improvement_status",
  configure: "self_improvement_configure",
  run: "self_improvement_run",
} as const;

const statusParamsSchema = z.object({
  limit: z.number().int().min(1).max(50).optional(),
});

function agentAction(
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

function parseOrThrow<T>(schema: z.ZodType<T>, params: unknown): T {
  const parsed = schema.safeParse(params);
  if (!parsed.success) {
    throw new ToolExecutionError(
      `INVALID_ARGUMENTS: ${parsed.error.issues[0]?.message ?? "Invalid arguments"}`,
    );
  }
  return parsed.data;
}

function rethrowToolError(error: unknown): never {
  if (error instanceof ToolExecutionError) throw error;
  if (error instanceof AppError) {
    throw new ToolExecutionError(`${error.code}: ${error.message}`);
  }
  throw new ToolExecutionError(
    error instanceof Error ? error.message : String(error),
  );
}

export function createSelfImprovementTools(
  service: SelfImprovementService,
): AgentTool[] {
  const statusTool: AgentTool = {
    name: SELF_IMPROVEMENT_TOOL_NAMES.status,
    description:
      "Inspect autonomous self-improvement loop settings (enabled state, cadence, per-loop toggles, nextRunAt) and recent run history.",
    paramsSchema: statusParamsSchema,
    buildAction(params) {
      return agentAction(SELF_IMPROVEMENT_TOOL_NAMES.status, "read", params);
    },
    describeStep() {
      return "查询自主优化状态";
    },
    async execute(params) {
      const parsed = parseOrThrow(statusParamsSchema, params);
      try {
        const settings = service.getSettings();
        const recentRuns = service.listRuns(parsed.limit ?? 10);
        return {
          settings,
          recentRuns,
          summary: `自主优化${settings.enabled ? "已开启" : "已暂停"}（间隔 ${settings.intervalMinutes} 分钟），最近 ${recentRuns.length} 条记录`,
        };
      } catch (error) {
        rethrowToolError(error);
      }
    },
  };

  const configureTool: AgentTool = {
    name: SELF_IMPROVEMENT_TOOL_NAMES.configure,
    description:
      "Update autonomous self-improvement loop settings (enabled, intervalMinutes, and individual loop toggles for memory consolidation, people dossiers, feed/ideas curation, and skill review).",
    paramsSchema: selfImprovementSettingsUpdateSchema,
    buildAction(params) {
      return agentAction(SELF_IMPROVEMENT_TOOL_NAMES.configure, "write", params);
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "更新自主优化配置");
    },
    async execute(params) {
      const parsed = parseOrThrow(selfImprovementSettingsUpdateSchema, params);
      try {
        const settings = service.updateSettings(parsed);
        return {
          settings,
          summary: `已更新自主优化配置（${settings.enabled ? "已开启" : "已暂停"}，每 ${settings.intervalMinutes} 分钟）`,
        };
      } catch (error) {
        rethrowToolError(error);
      }
    },
  };

  const runTool: AgentTool = {
    name: SELF_IMPROVEMENT_TOOL_NAMES.run,
    description:
      "Run bounded background self-improvement loops immediately (memory_consolidation, people_dossiers, feed_ideas_curation, skill_review) and record a structured audit run.",
    paramsSchema: selfImprovementRunRequestSchema,
    buildAction(params) {
      return agentAction(SELF_IMPROVEMENT_TOOL_NAMES.run, "write", params);
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "执行自主优化巡检");
    },
    async execute(params, context) {
      const parsed = parseOrThrow(selfImprovementRunRequestSchema, params);
      try {
        const run = await service.runNow({
          trigger: "agent",
          ...(parsed.tasks !== undefined ? { tasks: parsed.tasks } : {}),
          signal: context.signal,
        });
        return {
          run,
          summary: run.summary ?? `自主优化执行完成（${run.status}）`,
        };
      } catch (error) {
        rethrowToolError(error);
      }
    },
  };

  return [statusTool, configureTool, runTool];
}
