import { z } from "zod";
import {
  GOAL_CATEGORIES,
  GOAL_KINDS,
  GOAL_STATUSES,
  type GoalCreateRequest,
  type GoalUpdateRequest,
} from "@muse/shared";
import { ToolExecutionError, type AgentTool } from "../agent/tools.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { GoalService } from "./service.js";
import type { GoalSubgoalsService } from "./goal-subgoals-service.js";
import {
  GOAL_SUBGOAL_TOOL_NAMES,
  createGoalSubgoalAgentTools,
} from "./goal-subgoal-tools.js";
import { summaryFromResult, toolErrorMessage } from "../agent/tool-utils.js";

export const GOAL_TOOL_NAMES = {
  list: "list_goals",
  create: "create_goal",
  update: "update_goal",
  delete: "delete_goal",
  ...GOAL_SUBGOAL_TOOL_NAMES,
} as const;

function goalAction(
  method: string,
  access: "read" | "write",
  params: Record<string, unknown>,
): SentinelAction {
  return {
    kind: "tool",
    target: "goal",
    method,
    params,
    access,
  };
}

const nullableText = (max: number) =>
  z.string().trim().max(max).nullable().optional();

const statusInputSchema = z.preprocess((value) => {
  if (typeof value !== "string") return value;
  const normalized = value.trim().toLowerCase();
  if (normalized === "done") return "completed";
  if (normalized === "in_progress" || normalized === "in-progress") {
    return "active";
  }
  return normalized;
}, z.enum(GOAL_STATUSES));

export function createGoalAgentTools(
  goals: GoalService,
  subgoals?: GoalSubgoalsService,
): AgentTool[] {
  const listTool: AgentTool = {
    name: GOAL_TOOL_NAMES.list,
    description:
      "List the Owner's Goals and tracked items with optional status, kind and category filters.",
    paramsSchema: z.object({
      status: statusInputSchema.optional(),
      kind: z.enum(GOAL_KINDS).optional(),
      category: z.enum(GOAL_CATEGORIES).optional(),
    }),
    buildAction(params) {
      return goalAction("list_goals", "read", params);
    },
    describeStep(_params, result) {
      if (
        result &&
        typeof result === "object" &&
        Array.isArray((result as Record<string, unknown>).goals)
      ) {
        return `找到 ${
          ((result as Record<string, unknown>).goals as unknown[]).length
        } 个目标`;
      }
      return "列出目标";
    },
    async execute(params) {
      const filtered = goals.list().filter((goal) => {
        if (typeof params.status === "string" && goal.status !== params.status) {
          return false;
        }
        if (typeof params.kind === "string" && goal.kind !== params.kind) {
          return false;
        }
        if (
          typeof params.category === "string" &&
          goal.category !== params.category
        ) {
          return false;
        }
        return true;
      });
      return {
        goals: filtered,
        count: filtered.length,
        summary: `找到 ${filtered.length} 个目标`,
      };
    },
  };

  const createTool: AgentTool = {
    name: GOAL_TOOL_NAMES.create,
    description:
      "Create a Goal or tracked item for the Owner. Supports description, kind, category, status, check-in Cron and an optional linked Routine id.",
    paramsSchema: z.object({
      title: z.string().trim().min(1).max(200),
      description: nullableText(2_000),
      kind: z.enum(GOAL_KINDS).optional(),
      category: z.enum(GOAL_CATEGORIES).optional(),
      status: statusInputSchema.optional(),
      checkInCron: nullableText(120),
      routineId: nullableText(200),
    }),
    buildAction(params) {
      return goalAction("create_goal", "write", params);
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "创建目标");
    },
    async execute(params) {
      const title = typeof params.title === "string" ? params.title.trim() : "";
      if (!title) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: title is required");
      }
      try {
        const goal = goals.create(params as unknown as GoalCreateRequest);
        return { goal, summary: `已创建目标「${goal.title}」` };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  const updateTool: AgentTool = {
    name: GOAL_TOOL_NAMES.update,
    description:
      "Update a Goal: change title/description, switch status (active, paused, completed, archived), category, kind, check-in Cron or linked Routine id.",
    paramsSchema: z.object({
      goalId: z.string().trim().min(1).max(200).optional(),
      id: z.string().trim().min(1).max(200).optional(),
      title: z.string().trim().min(1).max(200).optional(),
      description: nullableText(2_000),
      kind: z.enum(GOAL_KINDS).optional(),
      category: z.enum(GOAL_CATEGORIES).optional(),
      status: statusInputSchema.optional(),
      checkInCron: nullableText(120),
      routineId: nullableText(200),
      progress: z.number().int().min(0).max(100).optional(),
    }),
    buildAction(params) {
      return goalAction("update_goal", "write", params);
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "更新目标");
    },
    async execute(params) {
      const goalId =
        typeof params.goalId === "string"
          ? params.goalId.trim()
          : typeof params.id === "string"
            ? params.id.trim()
            : "";
      if (!goalId) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: goalId is required");
      }
      const { goalId: _goalId, id: _id, ...patch } = params;
      if (Object.keys(patch).length === 0) {
        throw new ToolExecutionError(
          "INVALID_ARGUMENTS: at least one goal field must be updated",
        );
      }
      try {
        const goal = goals.update(
          goalId,
          patch as unknown as GoalUpdateRequest,
        );
        return { goal, summary: `已更新目标「${goal.title}」` };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  const deleteTool: AgentTool = {
    name: GOAL_TOOL_NAMES.delete,
    description:
      "Delete a Goal permanently and clean up its linked check-in Routine.",
    paramsSchema: z.object({
      goalId: z.string().trim().min(1).max(200).optional(),
      id: z.string().trim().min(1).max(200).optional(),
    }),
    buildAction(params) {
      return goalAction("delete_goal", "write", params);
    },
    describeStep(_params, result) {
      return summaryFromResult(result, "删除目标");
    },
    async execute(params) {
      const goalId =
        typeof params.goalId === "string"
          ? params.goalId.trim()
          : typeof params.id === "string"
            ? params.id.trim()
            : "";
      if (!goalId) {
        throw new ToolExecutionError("INVALID_ARGUMENTS: goalId is required");
      }
      try {
        goals.delete(goalId);
        return { deleted: true, goalId, summary: "已删除目标" };
      } catch (error) {
        throw new ToolExecutionError(toolErrorMessage(error));
      }
    },
  };

  return [
    listTool,
    createTool,
    updateTool,
    deleteTool,
    ...(subgoals ? createGoalSubgoalAgentTools(subgoals) : []),
  ];
}
