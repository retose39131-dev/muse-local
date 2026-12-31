import type { Hono } from "hono";
import type { AssistantService } from "../../assistant/service.js";
import type { AuthService } from "../../auth/service.js";
import type { ChatOrchestrator } from "../../chat/orchestrator.js";
import type { DataControlsService } from "../../data-controls/service.js";
import type { EventHookService } from "../../event-hooks/service.js";
import type { HeartbeatService } from "../../heartbeat/service.js";
import type { ModelSettingsService } from "../../llm/settings.js";
import type { NotificationService } from "../../notifications/service.js";
import type { RoutineService } from "../../routines/service.js";
import type { SandboxClientLike } from "../../sandbox/client.js";
import type { SentinelService } from "../../sentinel/service.js";
import type { OwnerSettingsService } from "../../settings/owner-settings.js";
import type { SystemFilesService } from "../../system-files/service.js";
import type { UsageService } from "../../usage/service.js";
import type { SearchSettingsService } from "../../web/search-settings.js";
import type { MuseAppEnv } from "../context.js";
import { registerAssistantSettingsRoutes } from "./assistant-settings-routes.js";
import { registerDataControlsRoutes } from "./data-controls-routes.js";
import { registerLlmSettingsRoutes } from "./llm-settings-routes.js";
import { registerNotificationSettingsRoutes } from "./notification-settings-routes.js";
import { registerOwnerSettingsRoutes } from "./owner-settings-routes.js";
import { registerSystemRoutes } from "./system-routes.js";
import { registerUsageRoutes } from "./usage-routes.js";

export interface SettingsRouteDeps {
  version: string;
  models: ModelSettingsService;
  assistant: AssistantService;
  systemFiles: SystemFilesService;
  searchSettings: SearchSettingsService;
  ownerSettings: OwnerSettingsService;
  routines: RoutineService;
  eventHooks?: EventHookService;
  heartbeat: HeartbeatService;
  auth: AuthService;
  chat: ChatOrchestrator;
  sentinel: SentinelService;
  dataControls: DataControlsService;
  usage: UsageService;
  notifications: NotificationService;
  sandboxClient: SandboxClientLike;
}

export function registerSettingsRoutes(
  app: Hono<MuseAppEnv>,
  deps: SettingsRouteDeps,
): void {
  registerLlmSettingsRoutes(app, { models: deps.models });
  registerAssistantSettingsRoutes(app, {
    assistant: deps.assistant,
    systemFiles: deps.systemFiles,
    chat: deps.chat,
    sentinel: deps.sentinel,
  });
  registerOwnerSettingsRoutes(app, {
    searchSettings: deps.searchSettings, ownerSettings: deps.ownerSettings,
    routines: deps.routines, eventHooks: deps.eventHooks, heartbeat: deps.heartbeat,
  });
  registerSystemRoutes(app, {
    version: deps.version,
    assistant: deps.assistant,
    auth: deps.auth,
    chat: deps.chat,
    sentinel: deps.sentinel,
    sandboxClient: deps.sandboxClient,
  });
  registerDataControlsRoutes(app, {
    auth: deps.auth,
    dataControls: deps.dataControls,
  });
  registerUsageRoutes(app, {
    usage: deps.usage,
    chat: deps.chat,
  });
  registerNotificationSettingsRoutes(app, {
    notifications: deps.notifications,
  });
}
