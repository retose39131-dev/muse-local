import type { Hono } from "hono";
import {
  subagentListQuerySchema,
  type BackgroundSubagentListResponse,
  type BackgroundSubagentResponse,
} from "@muse/shared";
import type { BackgroundSubagentService } from "../../chat/background-subagent-service.js";
import { apiError, type MuseAppEnv } from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface SubagentRouteDeps {
  backgroundSubagents: BackgroundSubagentService;
}

export function registerSubagentRoutes(
  app: Hono<MuseAppEnv>,
  deps: SubagentRouteDeps,
): void {
  const { backgroundSubagents } = deps;
  registerNoStorePaths(app, ["/api/subagents", "/api/subagents/*"]);

  app.get("/api/subagents", (c) => {
    const rawQuery: Record<string, string> = {};
    const threadId = c.req.query("threadId");
    if (threadId !== undefined && threadId !== "") rawQuery.threadId = threadId;
    const status = c.req.query("status");
    if (status !== undefined && status !== "") rawQuery.status = status;
    const limit = c.req.query("limit");
    if (limit !== undefined && limit !== "") rawQuery.limit = limit;

    const parsed = subagentListQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      return apiError(
        c,
        400,
        "VALIDATION_ERROR",
        "Query validation failed",
        {
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
      );
    }

    const body: BackgroundSubagentListResponse = {
      subagents: backgroundSubagents.list(parsed.data),
    };
    return c.json(body, 200);
  });

  app.get("/api/subagents/:subagentId", (c) => {
    const body: BackgroundSubagentResponse = {
      subagent: backgroundSubagents.get(c.req.param("subagentId")),
    };
    return c.json(body, 200);
  });

  app.post("/api/subagents/:subagentId/cancel", (c) => {
    const body: BackgroundSubagentResponse = {
      subagent: backgroundSubagents.cancel(c.req.param("subagentId")),
    };
    return c.json(body, 200);
  });
}
