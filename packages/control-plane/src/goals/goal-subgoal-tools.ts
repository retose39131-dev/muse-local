import { z } from "zod";
import {
  goalProgressCreateRequestSchema,
  goalSubgoalCreateRequestSchema,
} from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import { summaryFromResult, toolErrorMessage } from "../agent/tool-utils.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { GoalSubgoalsService } from "./goal-subgoals-service.js";

export const GOAL_SUBGOAL_TOOL_NAMES = {
  addSubgoal: "goal_add_subgoal",
  toggleSubgoal: "goal_toggle_subgoal",
  deleteSubgoal: "goal_delete_subgoal",
  listSubgoals: "goal_list_subgoals",
  logProgress: "goal_log_progress",
  listProgress: "goal_list_progress",
} as const;

function goalAction(
  method: string,
  access: "read" | "write",
  params: Record<string, unknown>,
): SentinelAction {
  return { kind: "tool", target: "goal", method, params, access };
}

function parseOrThrow<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const path = first?.path.length ? `${first.path.join(".")}: ` : "";
    throw new ToolExecutionError(
      `INVALID_ARGUMENTS: ${path}${first?.message ?? "invalid parameters"}`,
    );
  }
  return parsed.data;
}

function resolveGoalId(params: { goalId?: string; id?: string }): string {
  const goalId = (params.goalId ?? params.id ?? "").trim();
  if (!goalId) {
    throw new ToolExecutionError("INVALID_ARGUMENTS: goalId is required");
  }
  return goalId;
}

const goalIdFields = {
  goalId: z.string().trim().min(1).max(200).optional(),
  id: z.string().trim().min(1).max(200).optional(),
};

const addSubgoalSchema = goalSubgoalCreateRequestSchema.extend(goalIdFields);
const toggleSubgoalSchema = z.object({
  ...goalIdFields,
  subgoalId: z.string().trim().min(1, "subgoalId is required").max(200),
  completed: z.boolean().optional(),
});
const deleteSubgoalSchema = z.object({
  ...goalIdFields,
  subgoalId: z.string().trim().min(1, "subgoalId is required").max(200),
});
const listSubgoalsSchema = z.object({ ...goalIdFields });
const logProgressSchema = goalProgressCreateRequestSchema
  .omit({ source: true })
  .extend(goalIdFields);
const listProgressSchema = z.object({
  ...goalIdFields,
  limit: z.number().int().min(1).max(500).optional(),
});

export function createGoalSubgoalAgentTools(
  subgoals: GoalSubgoalsService,
): AgentTool[] {
  const addSubgoalTool: AgentTool = {
    name: GOAL_SUBGOAL_TOOL_NAMES.addSubgoal,
    description:
      "Add a subgoal checklist item under a Goal and recalculate the Goal's completion percentage.",
    paramsSchema: addSubgoalSchema,
    buildAction: (params) =>
      goalAction(GOAL_SUBGOAL_TOOL_NAMES.addSubgoal, "write", params),
    describeStep: (_params, result) => summaryFromResult(result, "添加子目标"),
    async execute(params) {
      const data = parseOrThrow(addSubgoalSchema, params);
      const goalId = resolveGoalId(data);
      try {
        const result = subgoals.addSubgoal(goalId, {
          title: data.title,
          sortOrder: data.sortOrder,
        });
        return {
          ...result,
          summary: `已为目标「${result.goal.title}」添加子目标「${result.subgoal.title}」（进度 ${result.goal.progress}%）`,
        };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  const toggleSubgoalTool: AgentTool = {
    name: GOAL_SUBGOAL_TOOL_NAMES.toggleSubgoal,
    description:
      "Mark a Goal subgoal completed or incomplete (omitting completed toggles its current state) and recalculate Goal progress.",
    paramsSchema: toggleSubgoalSchema,
    buildAction: (params) =>
      goalAction(GOAL_SUBGOAL_TOOL_NAMES.toggleSubgoal, "write", params),
    describeStep: (_params, result) => summaryFromResult(result, "更新子目标状态"),
    async execute(params) {
      const data = parseOrThrow(toggleSubgoalSchema, params);
      const goalId = resolveGoalId(data);
      try {
        const nextCompleted =
          data.completed !== undefined
            ? data.completed
            : !subgoals.getSubgoal(goalId, data.subgoalId).completed;
        const result = subgoals.updateSubgoal(goalId, data.subgoalId, {
          completed: nextCompleted,
        });
        return {
          ...result,
          summary: `已将子目标「${result.subgoal.title}」标记为${
            result.subgoal.completed ? "已完成" : "未完成"
          }（目标进度 ${result.goal.progress}%）`,
        };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  const deleteSubgoalTool: AgentTool = {
    name: GOAL_SUBGOAL_TOOL_NAMES.deleteSubgoal,
    description:
      "Delete a subgoal from a Goal and recalculate the Goal's completion percentage.",
    paramsSchema: deleteSubgoalSchema,
    buildAction: (params) =>
      goalAction(GOAL_SUBGOAL_TOOL_NAMES.deleteSubgoal, "write", params),
    describeStep: (_params, result) => summaryFromResult(result, "删除子目标"),
    async execute(params) {
      const data = parseOrThrow(deleteSubgoalSchema, params);
      const goalId = resolveGoalId(data);
      try {
        const goal = subgoals.deleteSubgoal(goalId, data.subgoalId);
        return {
          deleted: true,
          goalId,
          subgoalId: data.subgoalId,
          goal,
          summary: `已删除子目标（目标进度 ${goal.progress}%）`,
        };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  const listSubgoalsTool: AgentTool = {
    name: GOAL_SUBGOAL_TOOL_NAMES.listSubgoals,
    description: "List all subgoals for a Goal ordered by sortOrder and creation time.",
    paramsSchema: listSubgoalsSchema,
    buildAction: (params) =>
      goalAction(GOAL_SUBGOAL_TOOL_NAMES.listSubgoals, "read", params),
    describeStep: (_params, result) => summaryFromResult(result, "列出子目标"),
    async execute(params) {
      const data = parseOrThrow(listSubgoalsSchema, params);
      const goalId = resolveGoalId(data);
      try {
        const items = subgoals.listSubgoals(goalId);
        return {
          goalId,
          subgoals: items,
          count: items.length,
          summary: `找到 ${items.length} 个子目标`,
        };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  const logProgressTool: AgentTool = {
    name: GOAL_SUBGOAL_TOOL_NAMES.logProgress,
    description:
      "Record a dated progress entry for a Goal (optional YYYY-MM-DD entryDate, deltaPercent, progressPercent, or subgoalId) and stamp lastCheckInAt.",
    paramsSchema: logProgressSchema,
    buildAction: (params) =>
      goalAction(GOAL_SUBGOAL_TOOL_NAMES.logProgress, "write", params),
    describeStep: (_params, result) => summaryFromResult(result, "记录目标进展"),
    async execute(params, context) {
      const data = parseOrThrow(logProgressSchema, params);
      const goalId = resolveGoalId(data);
      try {
        const result = subgoals.logProgress(goalId, {
          entryDate: data.entryDate,
          note: data.note,
          deltaPercent: data.deltaPercent,
          progressPercent: data.progressPercent,
          subgoalId: data.subgoalId,
          source: "agent",
          runId: context.runId,
        });
        return {
          ...result,
          summary: `已记录目标「${result.goal.title}」在 ${result.entry.entryDate} 的进展（当前进度 ${result.goal.progress}%）`,
        };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  const listProgressTool: AgentTool = {
    name: GOAL_SUBGOAL_TOOL_NAMES.listProgress,
    description:
      "List dated progress entries for a Goal ordered newest first.",
    paramsSchema: listProgressSchema,
    buildAction: (params) =>
      goalAction(GOAL_SUBGOAL_TOOL_NAMES.listProgress, "read", params),
    describeStep: (_params, result) => summaryFromResult(result, "查看目标进展记录"),
    async execute(params) {
      const data = parseOrThrow(listProgressSchema, params);
      const goalId = resolveGoalId(data);
      try {
        const entries = subgoals.listProgress(goalId, data.limit);
        return {
          goalId,
          entries,
          count: entries.length,
          summary: `找到 ${entries.length} 条进展记录`,
        };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  return [
    addSubgoalTool,
    toggleSubgoalTool,
    deleteSubgoalTool,
    listSubgoalsTool,
    logProgressTool,
    listProgressTool,
  ];
}
