import { z } from "zod";
import { forgetPlanCreateRequestSchema } from "@muse/shared";
import {
  pickString,
  summaryFromResult,
  toolErrorMessage,
} from "../agent/tool-utils.js";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { ForgetService } from "./forget-service.js";

export const FORGET_TOOL_NAMES = {
  plan: "forget_plan",
  confirm: "forget_confirm",
  cancel: "forget_cancel",
} as const;

const forgetConfirmParamsSchema = z.object({
  planId: z.string().trim().min(1).max(200).optional(),
  id: z.string().trim().min(1).max(200).optional(),
  expectedTotalCount: z.number().int().min(0).optional(),
});

const forgetCancelParamsSchema = z.object({
  planId: z.string().trim().min(1).max(200).optional(),
  id: z.string().trim().min(1).max(200).optional(),
});

function formatZodIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Invalid arguments";
  const path = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
  return `${path}${issue.message}`;
}

export function createForgetAgentTools(service: ForgetService): AgentTool[] {
  const planTool: AgentTool = {
    name: FORGET_TOOL_NAMES.plan,
    description:
      "Phase 1 (strictly read-only dry-run): scan across Muse domains (memories, Side Chat threads, messages, non-core custom system files, artifacts, goals, feed, ideas, routines, event_hooks) for items matching query, pin exact target IDs into a pending Forget Plan with per-domain counts, and return the preview without deleting anything. Never targets Main Chat or immutable core System Files.",
    paramsSchema: forgetPlanCreateRequestSchema,
    buildAction(params): SentinelAction {
      return {
        kind: "tool",
        target: "forget",
        method: FORGET_TOOL_NAMES.plan,
        access: "read",
        params,
      };
    },
    describeStep(params, result) {
      const query = pickString(params, ["query"]);
      return summaryFromResult(
        result,
        query ? `生成遗忘预览计划「${query}」` : "生成跨领域遗忘预览计划",
      );
    },
    async execute(params, context) {
      const parsed = forgetPlanCreateRequestSchema.safeParse(params);
      if (!parsed.success) {
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${formatZodIssue(parsed.error)}`,
        );
      }
      try {
        const plan = await service.createPlan({
          ...parsed.data,
          threadId: context.threadId,
          runId: context.runId,
        });
        return {
          plan,
          summary: `已生成遗忘预览计划（${plan.id}），共命中 ${plan.totalCount} 条记录（尚未删除，需主人审批后通过 forget_confirm 确认执行）。`,
        };
      } catch (error) {
        throw new ToolExecutionError(
          toolErrorMessage(error, { includeCode: true }),
        );
      }
    },
  };

  const confirmTool: AgentTool = {
    name: FORGET_TOOL_NAMES.confirm,
    description:
      "Phase 2 (HIGH-IMPACT, Sentinel ask): execute permanent deletion ONLY on the exact pinned target IDs of a pending Forget Plan created by forget_plan. Pass expectedTotalCount to guard against mismatch.",
    paramsSchema: forgetConfirmParamsSchema,
    buildAction(params): SentinelAction {
      const planId = pickString(params, ["planId", "id"]);
      return {
        kind: "tool",
        target: "forget",
        method: FORGET_TOOL_NAMES.confirm,
        access: "write",
        ...(planId ? { path: planId } : {}),
        params,
      };
    },
    describeStep(params, result) {
      const id = pickString(params, ["planId", "id"]);
      return summaryFromResult(
        result,
        id ? `确认执行遗忘计划（${id}）` : "确认执行遗忘计划",
      );
    },
    async execute(params) {
      const parsed = forgetConfirmParamsSchema.safeParse(params);
      if (!parsed.success) {
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${formatZodIssue(parsed.error)}`,
        );
      }
      const planId = parsed.data.planId ?? parsed.data.id;
      if (!planId) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: planId is required");
      }
      try {
        const plan = await service.confirmPlan(
          planId,
          parsed.data.expectedTotalCount !== undefined
            ? { expectedTotalCount: parsed.data.expectedTotalCount }
            : undefined,
        );
        return {
          plan,
          summary: `已执行遗忘计划（${plan.id}），共永久删除 ${plan.totalDeleted ?? 0} 条记录。`,
        };
      } catch (error) {
        throw new ToolExecutionError(
          toolErrorMessage(error, { includeCode: true }),
        );
      }
    },
  };

  const cancelTool: AgentTool = {
    name: FORGET_TOOL_NAMES.cancel,
    description:
      "Cancel a pending Forget Plan without deleting any data.",
    paramsSchema: forgetCancelParamsSchema,
    buildAction(params): SentinelAction {
      return {
        kind: "tool",
        target: "forget",
        method: FORGET_TOOL_NAMES.cancel,
        access: "write",
        params,
      };
    },
    describeStep(params, result) {
      const id = pickString(params, ["planId", "id"]);
      return summaryFromResult(
        result,
        id ? `取消遗忘计划（${id}）` : "取消遗忘计划",
      );
    },
    async execute(params) {
      const parsed = forgetCancelParamsSchema.safeParse(params);
      if (!parsed.success) {
        throw new ToolExecutionError(
          `INVALID_ARGUMENTS: ${formatZodIssue(parsed.error)}`,
        );
      }
      const planId = parsed.data.planId ?? parsed.data.id;
      if (!planId) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: planId is required");
      }
      try {
        const plan = service.cancelPlan(planId);
        return {
          plan,
          summary: `已取消遗忘计划（${plan.id}），未删除任何数据。`,
        };
      } catch (error) {
        throw new ToolExecutionError(
          toolErrorMessage(error, { includeCode: true }),
        );
      }
    },
  };

  return [planTool, confirmTool, cancelTool];
}
