import type { Context, Hono } from "hono";
import {
  eventHookCreateRequestSchema,
  eventHookUpdateRequestSchema,
  type EventHookCheckResponse,
  type EventHookDryRunResponse,
  type EventHookEventsResponse,
  type EventHookListResponse,
  type EventHookResponse,
} from "@muse/shared";
import type { EventHookService } from "../../event-hooks/service.js";
import { apiError, readValidatedBody, type MuseAppEnv } from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface EventHookRouteDeps {
  eventHooks: EventHookService;
}

export function registerEventHookRoutes(
  app: Hono<MuseAppEnv>,
  deps: EventHookRouteDeps,
): void {
  const { eventHooks } = deps;
  registerNoStorePaths(app, ["/api/event-hooks", "/api/event-hooks/*"]);

  app.get("/api/event-hooks", (c) => {
    const body: EventHookListResponse = { hooks: eventHooks.list() };
    return c.json(body, 200);
  });

  app.post("/api/event-hooks", async (c) => {
    const parsed = await readValidatedBody(c, eventHookCreateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: EventHookResponse = { hook: eventHooks.create(parsed.data) };
    return c.json(body, 201);
  });

  app.get("/api/event-hooks/:hookId", (c) => {
    const hook = eventHooks.get(c.req.param("hookId"));
    if (!hook) {
      return apiError(
        c,
        404,
        "EVENT_HOOK_NOT_FOUND",
        `Event Hook ${c.req.param("hookId")} was not found`,
      );
    }
    const body: EventHookResponse = { hook };
    return c.json(body, 200);
  });

  const updateHook = async (c: Context): Promise<Response> => {
    const parsed = await readValidatedBody(c, eventHookUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: EventHookResponse = {
      hook: eventHooks.update(c.req.param("hookId") ?? "", parsed.data),
    };
    return c.json(body, 200);
  };

  app.put("/api/event-hooks/:hookId", updateHook);
  app.patch("/api/event-hooks/:hookId", updateHook);

  app.delete("/api/event-hooks/:hookId", (c) => {
    eventHooks.delete(c.req.param("hookId"));
    return c.body(null, 204);
  });

  app.post("/api/event-hooks/:hookId/enable", (c) => {
    const body: EventHookResponse = {
      hook: eventHooks.enable(c.req.param("hookId")),
    };
    return c.json(body, 200);
  });

  app.post("/api/event-hooks/:hookId/resume", (c) => {
    const body: EventHookResponse = {
      hook: eventHooks.enable(c.req.param("hookId")),
    };
    return c.json(body, 200);
  });

  app.post("/api/event-hooks/:hookId/pause", (c) => {
    const body: EventHookResponse = {
      hook: eventHooks.pause(c.req.param("hookId"), "owner"),
    };
    return c.json(body, 200);
  });

  const runCheck = async (c: Context): Promise<Response> => {
    const body: EventHookCheckResponse = await eventHooks.checkNow(
      c.req.param("hookId") ?? "",
    );
    return c.json(body, 200);
  };

  app.post("/api/event-hooks/:hookId/check", runCheck);
  app.post("/api/event-hooks/:hookId/run", runCheck);

  app.post("/api/event-hooks/:hookId/dry-run", async (c) => {
    const body: EventHookDryRunResponse = await eventHooks.dryRun(
      c.req.param("hookId"),
    );
    return c.json(body, 200);
  });

  app.get("/api/event-hooks/:hookId/events", (c) => {
    const rawLimit = c.req.query("limit");
    const limit = rawLimit ? Number(rawLimit) : 50;
    const body: EventHookEventsResponse = {
      events: eventHooks.listEvents(
        c.req.param("hookId"),
        Number.isFinite(limit) ? limit : 50,
      ),
    };
    return c.json(body, 200);
  });
}
