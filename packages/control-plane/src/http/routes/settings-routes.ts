import type { Context, Hono } from "hono";
import {
  DATA_RESET_CONFIRMATIONS,
  SERVICE_NAMES,
  assistantProfileUpdateRequestSchema,
  assistantSoulUpdateRequestSchema,
  budgetRelaxRequestSchema,
  budgetSettingsUpdateRequestSchema,
  dataResetRequestSchema,
  heartbeatSettingsUpdateRequestSchema,
  modelRouteRequestSchema,
  notificationSettingsUpdateRequestSchema,
  ownerSettingsUpdateRequestSchema,
  providerKeyRequestSchema,
  providerModelRequestSchema,
  pushSubscriptionRequestSchema,
  pushSubscriptionUnsubscribeRequestSchema,
  pushSubscriptionUpdateRequestSchema,
  searchSettingsUpdateRequestSchema,
  searchTestRequestSchema,
  customProviderCreateRequestSchema,
  customProviderUpdateRequestSchema,
  webhookCreateRequestSchema,
  webhookUpdateRequestSchema,
  type ActiveRunSummary,
  type AssistantProfileResponse,
  type AssistantSoulResponse,
  type AssistantStatusResponse,
  type BudgetSettingsResponse,
  type DataExportResponse,
  type DataResetResponse,
  type HeartbeatSettingsResponse,
  type ModelRouteResponse,
  type ModelSettingsResponse,
  type NotificationLogListResponse,
  type NotificationSettingsResponse,
  type NotificationTestResponse,
  type OwnerSettingsResponse,
  type SandboxReachability,
  type ProviderKeyResponse,
  type ProviderModelsFetchResponse,
  type ProviderTestResponse,
  type PushSubscriptionListResponse,
  type PushSubscriptionResponse,
  type SearchSettingsResponse,
  type SearchTestResponse,
  type SystemActivityResponse,
  type SystemOverviewResponse,
  type UsageOverviewResponse,
  type UsageRecordListResponse,
  type VapidPublicKeyResponse,
  type WebhookListResponse,
  type WebhookResponse,
  type WebhookTestResponse,
} from "@muse/shared";
import type { AssistantService } from "../../assistant/service.js";
import type { AuthService } from "../../auth/service.js";
import type { ChatOrchestrator } from "../../chat/orchestrator.js";
import type { DataControlsService } from "../../data-controls/service.js";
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
import {
  apiError,
  readOptionalValidatedBody,
  readValidatedBody,
  type MuseAppEnv,
} from "../context.js";

export interface SettingsRouteDeps {
  version: string;
  models: ModelSettingsService;
  assistant: AssistantService;
  systemFiles: SystemFilesService;
  searchSettings: SearchSettingsService;
  ownerSettings: OwnerSettingsService;
  routines: RoutineService;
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
  const {
    version,
    models,
    assistant,
    systemFiles,
    searchSettings,
    ownerSettings,
    routines,
    heartbeat,
    auth,
    chat,
    sentinel,
    dataControls,
    usage,
    notifications,
    sandboxClient,
  } = deps;
  app.get("/api/settings/models", (c) => {
    const body: ModelSettingsResponse = models.getSettings();
    return c.json(body, 200);
  });

  app.post("/api/settings/models/providers", async (c) => {
    const parsed = await readValidatedBody(
      c,
      customProviderCreateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const provider = models.createCustomProvider(parsed.data);
    const body: ProviderKeyResponse = { provider };
    return c.json(body, 201);
  });

  app.put("/api/settings/models/providers/:provider", async (c) => {
    const providerId = c.req.param("provider");
    if (models.isCustomProvider(providerId)) {
      const parsed = await readValidatedBody(
        c,
        customProviderUpdateRequestSchema,
      );
      if (!parsed.ok) return parsed.response;
      const provider = models.updateCustomProvider(providerId, parsed.data);
      const body: ProviderKeyResponse = { provider };
      return c.json(body, 200);
    }
    const parsed = await readValidatedBody(c, providerKeyRequestSchema);
    if (!parsed.ok) return parsed.response;
    const provider = models.setProviderKey(providerId, parsed.data.apiKey);
    const body: ProviderKeyResponse = { provider };
    return c.json(body, 200);
  });

  app.delete("/api/settings/models/providers/:provider", (c) => {
    const providerId = c.req.param("provider");
    const provider = models.isCustomProvider(providerId)
      ? models.deleteCustomProvider(providerId)
      : models.deleteProviderKey(providerId);
    const body: ProviderKeyResponse = { provider };
    return c.json(body, 200);
  });

  app.post("/api/settings/models/providers/:provider/test", async (c) => {
    const outcome = await models.testProvider(c.req.param("provider"));
    const body: ProviderTestResponse = outcome;
    return c.json(body, 200);
  });

  app.post(
    "/api/settings/models/providers/:provider/models/fetch",
    async (c) => {
      const outcome = await models.fetchProviderModels(c.req.param("provider"));
      const body: ProviderModelsFetchResponse = outcome;
      return c.json(body, 200);
    },
  );

  app.post("/api/settings/models/providers/:provider/models", async (c) => {
    const parsed = await readValidatedBody(c, providerModelRequestSchema);
    if (!parsed.ok) return parsed.response;
    const provider = models.addProviderModel(
      c.req.param("provider"),
      parsed.data.model,
    );
    const body: ProviderKeyResponse = { provider };
    return c.json(body, 200);
  });

  app.delete("/api/settings/models/providers/:provider/models", async (c) => {
    const parsed = await readValidatedBody(c, providerModelRequestSchema);
    if (!parsed.ok) return parsed.response;
    const provider = models.removeProviderModel(
      c.req.param("provider"),
      parsed.data.model,
    );
    const body: ProviderKeyResponse = { provider };
    return c.json(body, 200);
  });

  const readAssistantStatus = (): AssistantStatusResponse =>
    assistant.getStatusResponse({
      activeRuns: chat.listActiveRunSummaries(),
      pendingApprovals: sentinel.listApprovals({ status: "pending" }).length,
    });

  app.get("/api/settings/assistant", (c) => {
    const body: AssistantProfileResponse = {
      profile: assistant.getProfile(),
    };
    return c.json(body, 200);
  });

  app.put("/api/settings/assistant", async (c) => {
    const parsed = await readValidatedBody(
      c,
      assistantProfileUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: AssistantProfileResponse = {
      profile: assistant.updateProfile(parsed.data),
    };
    return c.json(body, 200);
  });

  app.get("/api/assistant/profile", (c) => {
    const body: AssistantProfileResponse = {
      profile: assistant.getProfile(),
    };
    return c.json(body, 200);
  });

  app.patch("/api/assistant/profile", async (c) => {
    const parsed = await readValidatedBody(
      c,
      assistantProfileUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: AssistantProfileResponse = {
      profile: assistant.updateProfile(parsed.data),
    };
    return c.json(body, 200);
  });

  app.get("/api/assistant/status", (c) => {
    const body = readAssistantStatus();
    return c.json(body, 200);
  });

  app.get("/api/assistant/avatar", (c) => {
    const avatar = assistant.getAvatar();
    if (!avatar) {
      return apiError(c, 404, "AVATAR_NOT_FOUND", "No custom avatar is stored");
    }
    return c.body(new Uint8Array(avatar.bytes), 200, {
      "content-type": avatar.mimeType,
      "content-length": String(avatar.bytes.byteLength),
      "cache-control": "no-store",
    });
  });

  app.get("/api/assistant/soul", (c) => {
    const body: AssistantSoulResponse = assistant.getSoul();
    return c.json(body, 200);
  });

  app.put("/api/assistant/soul", async (c) => {
    const parsed = await readValidatedBody(c, assistantSoulUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: AssistantSoulResponse = assistant.updateSoul(
      parsed.data.soulMarkdown,
    );
    systemFiles.syncSoulFromAssistant();
    return c.json(body, 200);
  });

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

  app.put("/api/settings/models/routes/:role", async (c) => {
    const parsed = await readValidatedBody(c, modelRouteRequestSchema);
    if (!parsed.ok) return parsed.response;
    const route = models.setRoute(
      c.req.param("role"),
      parsed.data.provider,
      parsed.data.model,
    );
    const body: ModelRouteResponse = { route };
    return c.json(body, 200);
  });

  app.get("/api/system/overview", async (c) => {
    const owner = c.get("owner");
    let sandbox: SandboxReachability;
    if (!sandboxClient.isConfigured()) {
      sandbox = { status: "not_configured" };
    } else {
      const outcome = await sandboxClient.health();
      sandbox = outcome.ok
        ? {
            status: "online",
            version: outcome.health.version,
            latencyMs: outcome.latencyMs,
          }
        : { status: "unreachable", detail: outcome.detail };
    }

    const assistantStatus = readAssistantStatus();
    const body: SystemOverviewResponse = {
      service: SERVICE_NAMES.controlPlane,
      version,
      owner: auth.toProfile(owner),
      vault: { unlocked: true, algorithm: "aes-256-gcm" },
      sandbox,
      assistant: {
        status: assistantStatus.status,
        profile: assistantStatus.profile,
      },
    };
    return c.json(body, 200);
  });


  app.get("/api/system/activity", (c) => {
    const pending = sentinel.listApprovals({ status: "pending" });
    const activeRuns: ActiveRunSummary[] = chat.listActiveRunSummaries();
    const body: SystemActivityResponse = {
      pendingApprovals: pending.length,
      activeRuns,
    };
    return c.json(body, 200);
  });

  app.get("/api/data/export", async (c) => {
    const owner = c.get("owner");
    const body: DataExportResponse = await dataControls.buildExport(
      auth.toProfile(owner),
    );
    return c.json(body, 200);
  });

  app.post("/api/data/reset", async (c) => {
    const parsed = await readValidatedBody(c, dataResetRequestSchema);
    if (!parsed.ok) return parsed.response;
    if (
      !(DATA_RESET_CONFIRMATIONS as readonly string[]).includes(
        parsed.data.confirmation,
      )
    ) {
      return apiError(
        c,
        400,
        "VALIDATION_ERROR",
        `Type ${DATA_RESET_CONFIRMATIONS.join(" or ")} to confirm resetting Muse`,
      );
    }
    const body: DataResetResponse = await dataControls.resetAll();
    return c.json(body, 200);
  });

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
    if (
      limit !== undefined &&
      (!Number.isInteger(limit) || limit < 1)
    ) {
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

  const getNotificationSettings = (c: Context<MuseAppEnv>) => {
    const body: NotificationSettingsResponse =
      notifications.getSettingsResponse();
    return c.json(body, 200);
  };

  const updateNotificationSettings = async (c: Context<MuseAppEnv>) => {
    const parsed = await readValidatedBody(
      c,
      notificationSettingsUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body = notifications.updateSettings(parsed.data);
    return c.json(body, 200);
  };

  app.get("/api/notifications/settings", getNotificationSettings);
  app.put("/api/notifications/settings", updateNotificationSettings);
  app.get("/api/settings/notifications", getNotificationSettings);
  app.put("/api/settings/notifications", updateNotificationSettings);

  app.get("/api/notifications/vapid-public-key", (c) => {
    const body: VapidPublicKeyResponse = notifications.getVapidResponse();
    return c.json(body, 200);
  });

  app.get("/api/notifications/subscriptions", (c) => {
    const body: PushSubscriptionListResponse = {
      subscriptions: notifications.listSubscriptions(),
    };
    return c.json(body, 200);
  });

  app.post("/api/notifications/subscriptions", async (c) => {
    const parsed = await readValidatedBody(c, pushSubscriptionRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: PushSubscriptionResponse = {
      subscription: notifications.subscribe(parsed.data),
    };
    return c.json(body, 201);
  });

  app.post("/api/notifications/subscriptions/unsubscribe", async (c) => {
    const parsed = await readValidatedBody(
      c,
      pushSubscriptionUnsubscribeRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    notifications.unsubscribe(parsed.data);
    return c.body(null, 204);
  });

  app.patch("/api/notifications/subscriptions/:subscriptionId", async (c) => {
    const parsed = await readValidatedBody(
      c,
      pushSubscriptionUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: PushSubscriptionResponse = {
      subscription: notifications.updateSubscription(
        c.req.param("subscriptionId"),
        parsed.data,
      ),
    };
    return c.json(body, 200);
  });

  app.delete("/api/notifications/subscriptions/:subscriptionId", (c) => {
    notifications.deleteSubscription(c.req.param("subscriptionId"));
    return c.body(null, 204);
  });

  app.post("/api/notifications/test-push", async (c) => {
    const text = await c.req.text();
    let subscriptionId: string | undefined;
    if (text.trim().length > 0) {
      try {
        const raw: unknown = JSON.parse(text);
        if (raw && typeof raw === "object" && !Array.isArray(raw)) {
          const value = (raw as Record<string, unknown>).subscriptionId;
          if (typeof value === "string" && value.trim()) {
            subscriptionId = value.trim();
          }
        }
      } catch {
        return apiError(
          c,
          400,
          "INVALID_JSON",
          "Request body must be valid JSON",
        );
      }
    }
    const body: NotificationTestResponse =
      await notifications.sendTestPush(subscriptionId);
    return c.json(body, 200);
  });

  app.post("/api/notifications/test", async (c) => {
    const body: NotificationTestResponse = await notifications.dispatch({
      event: "test",
      title: "Muse Local test notification",
      body: "Your notification channels are connected.",
      deepLink: "/threads/main",
      threadId: "main",
    });
    return c.json(body, 200);
  });

  app.get("/api/notifications/logs", (c) => {
    const limitRaw = c.req.query("limit");
    const limit = limitRaw ? Number(limitRaw) : undefined;
    if (
      limit !== undefined &&
      (!Number.isInteger(limit) || limit < 1)
    ) {
      return apiError(
        c,
        400,
        "VALIDATION_ERROR",
        "limit must be a positive integer",
      );
    }
    const body: NotificationLogListResponse = notifications.listLogs({
      channel: c.req.query("channel") || undefined,
      event: c.req.query("event") || undefined,
      status: c.req.query("status") || undefined,
      limit,
    });
    return c.json(body, 200);
  });

  const registerWebhookRoutes = (prefix: string): void => {
    app.get(prefix, (c) => {
      const body: WebhookListResponse = {
        webhooks: notifications.listWebhooks(),
      };
      return c.json(body, 200);
    });

    app.post(prefix, async (c) => {
      const parsed = await readValidatedBody(c, webhookCreateRequestSchema);
      if (!parsed.ok) return parsed.response;
      const body: WebhookResponse = {
        webhook: notifications.createWebhook(parsed.data),
      };
      return c.json(body, 201);
    });

    app.put(`${prefix}/:webhookId`, async (c) => {
      const parsed = await readValidatedBody(c, webhookUpdateRequestSchema);
      if (!parsed.ok) return parsed.response;
      const body: WebhookResponse = {
        webhook: notifications.updateWebhook(
          c.req.param("webhookId"),
          parsed.data,
        ),
      };
      return c.json(body, 200);
    });

    app.delete(`${prefix}/:webhookId`, (c) => {
      notifications.deleteWebhook(c.req.param("webhookId"));
      return c.body(null, 204);
    });

    app.post(`${prefix}/:webhookId/test`, async (c) => {
      const body: WebhookTestResponse = await notifications.sendTestWebhook(
        c.req.param("webhookId"),
      );
      return c.json(body, 200);
    });
  };

  registerWebhookRoutes("/api/notifications/webhooks");
  registerWebhookRoutes("/api/webhooks");
}
