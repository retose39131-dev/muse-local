import type { Hono } from "hono";
import { z } from "zod";
import {
  forgetConfirmRequestSchema,
  forgetPlanCreateRequestSchema,
  type ForgetPlanListResponse,
  type ForgetPlanResponse,
} from "@muse/shared";
import type { ForgetService } from "../../data-controls/forget-service.js";
import {
  apiError,
  readOptionalValidatedBody,
  readValidatedBody,
  type MuseAppEnv,
} from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface ForgetRouteDeps {
  forget: ForgetService;
}

const createForgetPlanBodySchema = forgetPlanCreateRequestSchema.extend({
  threadId: z.string().trim().min(1).max(200).nullable().optional(),
  runId: z.string().trim().min(1).max(200).nullable().optional(),
});

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export function registerForgetRoutes(
  app: Hono<MuseAppEnv>,
  deps: ForgetRouteDeps,
): void {
  const { forget } = deps;

  registerNoStorePaths(app, ["/api/forget/plans", "/api/forget/plans/*"]);

  app.get("/api/forget/plans", (c) => {
    const rawLimit = c.req.query("limit");
    const rawQuery =
      rawLimit !== undefined && rawLimit !== "" ? { limit: rawLimit } : {};
    const parsed = listQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      return apiError(c, 400, "VALIDATION_ERROR", "Query validation failed", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }
    const body: ForgetPlanListResponse = {
      plans: forget.listPlans(parsed.data.limit),
    };
    return c.json(body, 200);
  });

  app.post("/api/forget/plans", async (c) => {
    const parsed = await readValidatedBody(c, createForgetPlanBodySchema);
    if (!parsed.ok) return parsed.response;
    const body: ForgetPlanResponse = {
      plan: await forget.createPlan(parsed.data),
    };
    return c.json(body, 201);
  });

  app.get("/api/forget/plans/:planId", (c) => {
    const body: ForgetPlanResponse = {
      plan: forget.getPlan(c.req.param("planId")),
    };
    return c.json(body, 200);
  });

  app.post("/api/forget/plans/:planId/confirm", async (c) => {
    const parsed = await readOptionalValidatedBody(
      c,
      forgetConfirmRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: ForgetPlanResponse = {
      plan: await forget.confirmPlan(c.req.param("planId"), parsed.data),
    };
    return c.json(body, 200);
  });

  app.post("/api/forget/plans/:planId/cancel", (c) => {
    const body: ForgetPlanResponse = {
      plan: forget.cancelPlan(c.req.param("planId")),
    };
    return c.json(body, 200);
  });
}
