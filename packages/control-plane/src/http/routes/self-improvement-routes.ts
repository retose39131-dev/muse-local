import type { Hono } from "hono";
import { z } from "zod";
import {
  selfImprovementRunRequestSchema,
  selfImprovementSettingsUpdateSchema,
  type SelfImprovementRunListResponse,
  type SelfImprovementRunResponse,
  type SelfImprovementSettingsResponse,
} from "@muse/shared";
import type { SelfImprovementService } from "../../self-improvement/service.js";
import {
  apiError,
  readOptionalValidatedBody,
  readValidatedBody,
  type MuseAppEnv,
} from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

const runsLimitQuerySchema = z.coerce.number().int().min(1).max(200);

export interface SelfImprovementRouteDeps {
  selfImprovement: SelfImprovementService;
}

export function registerSelfImprovementRoutes(
  app: Hono<MuseAppEnv>,
  deps: SelfImprovementRouteDeps,
): void {
  const { selfImprovement } = deps;
  registerNoStorePaths(app, [
    "/api/self-improvement",
    "/api/self-improvement/*",
  ]);

  app.get("/api/self-improvement/settings", (c) => {
    const body: SelfImprovementSettingsResponse = {
      settings: selfImprovement.getSettings(),
    };
    return c.json(body, 200);
  });

  app.put("/api/self-improvement/settings", async (c) => {
    const parsed = await readValidatedBody(
      c,
      selfImprovementSettingsUpdateSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: SelfImprovementSettingsResponse = {
      settings: selfImprovement.updateSettings(parsed.data),
    };
    return c.json(body, 200);
  });

  app.get("/api/self-improvement/runs", (c) => {
    const limitParam = c.req.query("limit");
    let limit = 30;
    if (limitParam !== undefined && limitParam !== "") {
      const parsed = runsLimitQuerySchema.safeParse(limitParam);
      if (!parsed.success) {
        return apiError(
          c,
          400,
          "VALIDATION_ERROR",
          "limit must be an integer between 1 and 200",
        );
      }
      limit = parsed.data;
    }
    const body: SelfImprovementRunListResponse = {
      runs: selfImprovement.listRuns(limit),
    };
    return c.json(body, 200);
  });

  app.post("/api/self-improvement/run", async (c) => {
    const parsed = await readOptionalValidatedBody(
      c,
      selfImprovementRunRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const run = await selfImprovement.runNow({
      trigger: "manual",
      ...(parsed.data.tasks !== undefined ? { tasks: parsed.data.tasks } : {}),
    });
    const body: SelfImprovementRunResponse = { run };
    return c.json(body, 201);
  });
}
