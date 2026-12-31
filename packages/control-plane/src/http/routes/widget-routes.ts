import type { Hono } from "hono";
import type { ChatWidgetListResponse, ChatWidgetResponse } from "@muse/shared";
import type { ChatWidgetService } from "../../widgets/service.js";
import type { MuseAppEnv } from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface WidgetRouteDeps {
  widgets: ChatWidgetService;
}

export function registerWidgetRoutes(
  app: Hono<MuseAppEnv>,
  deps: WidgetRouteDeps,
): void {
  const { widgets } = deps;
  registerNoStorePaths(app, [
    "/api/threads/:threadId/widgets",
    "/api/widgets/*",
  ]);

  app.get("/api/threads/:threadId/widgets", (c) => {
    const runId = c.req.query("runId")?.trim() || undefined;
    const body: ChatWidgetListResponse = {
      widgets: widgets.list({
        threadId: c.req.param("threadId"),
        ...(runId ? { runId } : {}),
      }),
    };
    return c.json(body, 200);
  });

  app.get("/api/widgets/:widgetId", (c) => {
    const body: ChatWidgetResponse = {
      widget: widgets.get(c.req.param("widgetId")),
    };
    return c.json(body, 200);
  });

  app.delete("/api/widgets/:widgetId", (c) => {
    widgets.delete(c.req.param("widgetId"));
    return c.body(null, 204);
  });
}
