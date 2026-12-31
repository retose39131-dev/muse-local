import type { Context, Hono } from "hono";
import {
  heartbeatSettingsUpdateRequestSchema,
  ownerSettingsUpdateRequestSchema,
  searchSettingsUpdateRequestSchema,
  searchTestRequestSchema,
  type HeartbeatSettingsResponse,
  type OwnerSettingsResponse,
  type SearchSettingsResponse,
  type SearchTestResponse,
} from "@muse/shared";
import type { EventHookService } from "../../event-hooks/service.js";
import type { HeartbeatService } from "../../heartbeat/service.js";
import type { RoutineService } from "../../routines/service.js";
import type { OwnerSettingsService } from "../../settings/owner-settings.js";
import type { SearchSettingsService } from "../../web/search-settings.js";
import {
  readOptionalValidatedBody,
  readValidatedBody,
  type MuseAppEnv,
} from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface OwnerSettingsRouteDeps {
  searchSettings: SearchSettingsService;
  ownerSettings: OwnerSettingsService;
  routines: RoutineService;
  eventHooks?: EventHookService;
  heartbeat: HeartbeatService;
}

export function registerOwnerSettingsRoutes(
  app: Hono<MuseAppEnv>,
  deps: OwnerSettingsRouteDeps,
): void {
  const { searchSettings, ownerSettings, routines, eventHooks, heartbeat } = deps;
  registerNoStorePaths(app, [
    "/api/settings/search",
    "/api/settings/search/*",
    "/api/settings/owner",
    "/api/heartbeat/settings",
  ]);
  app.get("/api/settings/search", (c) => {
    const body: SearchSettingsResponse = searchSettings.getSettings();
    return c.json(body, 200);
  });

  app.put("/api/settings/search", async (c) => {
    const parsed = await readValidatedBody(
      c,
      searchSettingsUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: SearchSettingsResponse = searchSettings.update(parsed.data);
    return c.json(body, 200);
  });

  app.post("/api/settings/search/test", async (c) => {
    const parsed = await readOptionalValidatedBody(
      c,
      searchTestRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: SearchTestResponse = await searchSettings.test(parsed.data);
    return c.json(body, 200);
  });

  app.get("/api/settings/owner", (c) => {
    const body: OwnerSettingsResponse = ownerSettings.getSettings();
    return c.json(body, 200);
  });

  const updateOwnerSettings = async (c: Context): Promise<Response> => {
    const parsed = await readValidatedBody(c, ownerSettingsUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const settings = ownerSettings.updateSettings(parsed.data);
    routines.rescheduleAll();
    eventHooks?.rescheduleAll();
    const body: OwnerSettingsResponse = settings;
    return c.json(body, 200);
  };

  app.put("/api/settings/owner", updateOwnerSettings);

  const getHeartbeatSettings = (c: Context) => {
    const body: HeartbeatSettingsResponse = heartbeat.getSettings();
    return c.json(body, 200);
  };

  const updateHeartbeatSettings = async (c: Context) => {
    const parsed = await readValidatedBody(
      c,
      heartbeatSettingsUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: HeartbeatSettingsResponse = heartbeat.updateSettings(parsed.data);
    return c.json(body, 200);
  };

  app.get("/api/heartbeat/settings", getHeartbeatSettings);
  app.put("/api/heartbeat/settings", updateHeartbeatSettings);
}
