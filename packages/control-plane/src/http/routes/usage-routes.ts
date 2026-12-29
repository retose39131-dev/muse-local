import type { Hono } from "hono";
import {
  budgetRelaxRequestSchema,
  budgetSettingsUpdateRequestSchema,
  type BudgetSettingsResponse,
  type UsageOverviewResponse,
  type UsageRecordListResponse,
} from "@muse/shared";
import type { ChatOrchestrator } from "../../chat/orchestrator.js";
import type { UsageService } from "../../usage/service.js";
import {
  apiError,
  readOptionalValidatedBody,
  readValidatedBody,
  type MuseAppEnv,
} from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface UsageRouteDeps {
  usage: UsageService;
  chat: ChatOrchestrator;
}

export function registerUsageRoutes(
  app: Hono<MuseAppEnv>,
  deps: UsageRouteDeps,
): void {
  const { usage, chat } = deps;
  registerNoStorePaths(app, ["/api/usage/*", "/api/runs/:runId/budget/relax"]);
  app.get("/api/usage/overview", (c) => {
    const body: UsageOverviewResponse = usage.getOverview();
    return c.json(body, 200);
  });

  app.get("/api/usage/budgets", (c) => {
    const body: BudgetSettingsResponse = { budget: usage.getBudgetSettings() };
    return c.json(body, 200);
  });

  app.put("/api/usage/budgets", async (c) => {
    const parsed = await readValidatedBody(c, budgetSettingsUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: BudgetSettingsResponse = {
      budget: usage.updateBudgetSettings(parsed.data),
    };
    return c.json(body, 200);
  });

  app.get("/api/usage/records", (c) => {
    const limitRaw = c.req.query("limit");
    const limit = limitRaw ? Number(limitRaw) : undefined;
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
      return apiError(
        c,
        400,
        "VALIDATION_ERROR",
        "limit must be a positive integer",
      );
    }
    const body: UsageRecordListResponse = {
      records: usage.listRecords({
        role: c.req.query("role") || undefined,
        threadId: c.req.query("threadId") || undefined,
        runId: c.req.query("runId") || undefined,
        limit,
      }),
    };
    return c.json(body, 200);
  });

  app.post("/api/runs/:runId/budget/relax", async (c) => {
    const parsed = await readOptionalValidatedBody(
      c,
      budgetRelaxRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    return c.json(chat.relaxRunBudget(c.req.param("runId"), parsed.data), 200);
  });
}
