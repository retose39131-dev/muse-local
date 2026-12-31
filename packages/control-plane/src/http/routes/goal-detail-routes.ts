import type { Hono } from "hono";
import {
  goalProgressCreateRequestSchema,
  goalSubgoalCreateRequestSchema,
  goalSubgoalUpdateRequestSchema,
  type GoalProgressListResponse,
  type GoalProgressResponse,
  type GoalResponse,
  type GoalSubgoalListResponse,
  type GoalSubgoalResponse,
} from "@muse/shared";
import type { GoalSubgoalsService } from "../../goals/goal-subgoals-service.js";
import { apiError, readValidatedBody, type MuseAppEnv } from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface GoalDetailRouteDeps {
  goalSubgoals: GoalSubgoalsService;
}

export function registerGoalDetailRoutes(
  app: Hono<MuseAppEnv>,
  deps: GoalDetailRouteDeps,
): void {
  const { goalSubgoals } = deps;
  registerNoStorePaths(app, [
    "/api/goals/:goalId/subgoals",
    "/api/goals/:goalId/subgoals/*",
    "/api/goals/:goalId/progress",
  ]);

  app.get("/api/goals/:goalId/subgoals", (c) => {
    const body: GoalSubgoalListResponse = {
      subgoals: goalSubgoals.listSubgoals(c.req.param("goalId")),
    };
    return c.json(body, 200);
  });

  app.post("/api/goals/:goalId/subgoals", async (c) => {
    const parsed = await readValidatedBody(c, goalSubgoalCreateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: GoalSubgoalResponse = goalSubgoals.addSubgoal(
      c.req.param("goalId"),
      parsed.data,
    );
    return c.json(body, 201);
  });

  app.patch("/api/goals/:goalId/subgoals/:subgoalId", async (c) => {
    const parsed = await readValidatedBody(c, goalSubgoalUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: GoalSubgoalResponse = goalSubgoals.updateSubgoal(
      c.req.param("goalId"),
      c.req.param("subgoalId"),
      parsed.data,
    );
    return c.json(body, 200);
  });

  app.delete("/api/goals/:goalId/subgoals/:subgoalId", (c) => {
    const body: GoalResponse = {
      goal: goalSubgoals.deleteSubgoal(
        c.req.param("goalId"),
        c.req.param("subgoalId"),
      ),
    };
    return c.json(body, 200);
  });

  app.get("/api/goals/:goalId/progress", (c) => {
    const rawLimit = c.req.query("limit");
    let limit = 100;
    if (rawLimit !== undefined && rawLimit !== "") {
      const parsed = Number(rawLimit);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 500) {
        return apiError(
          c,
          400,
          "VALIDATION_ERROR",
          "limit must be an integer between 1 and 500",
        );
      }
      limit = parsed;
    }
    const body: GoalProgressListResponse = {
      entries: goalSubgoals.listProgress(c.req.param("goalId"), limit),
    };
    return c.json(body, 200);
  });

  app.post("/api/goals/:goalId/progress", async (c) => {
    const parsed = await readValidatedBody(c, goalProgressCreateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: GoalProgressResponse = goalSubgoals.logProgress(
      c.req.param("goalId"),
      parsed.data,
    );
    return c.json(body, 201);
  });
}
