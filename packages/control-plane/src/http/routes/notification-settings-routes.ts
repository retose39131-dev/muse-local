import type { Context, Hono } from "hono";
import {
  notificationSettingsUpdateRequestSchema,
  pushSubscriptionRequestSchema,
  pushSubscriptionUnsubscribeRequestSchema,
  pushSubscriptionUpdateRequestSchema,
  webhookCreateRequestSchema,
  webhookUpdateRequestSchema,
  type NotificationLogListResponse,
  type NotificationSettingsResponse,
  type NotificationTestResponse,
  type PushSubscriptionListResponse,
  type PushSubscriptionResponse,
  type VapidPublicKeyResponse,
  type WebhookListResponse,
  type WebhookResponse,
  type WebhookTestResponse,
} from "@muse/shared";
import type { NotificationService } from "../../notifications/service.js";
import {
  apiError,
  readValidatedBody,
  type MuseAppEnv,
} from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface NotificationSettingsRouteDeps {
  notifications: NotificationService;
}

export function registerNotificationSettingsRoutes(
  app: Hono<MuseAppEnv>,
  deps: NotificationSettingsRouteDeps,
): void {
  const { notifications } = deps;
  registerNoStorePaths(app, [
    "/api/notifications/settings",
    "/api/settings/notifications",
    "/api/notifications/vapid-public-key",
    "/api/notifications/subscriptions",
    "/api/notifications/subscriptions/*",
    "/api/notifications/test-push",
    "/api/notifications/test",
    "/api/notifications/logs",
    "/api/notifications/webhooks",
    "/api/notifications/webhooks/*",
    "/api/webhooks",
    "/api/webhooks/*",
  ]);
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
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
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
