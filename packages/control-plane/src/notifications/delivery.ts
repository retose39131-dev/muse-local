import type {
  NotificationDeliveryDto,
  NotificationPayloadDto,
} from "@muse/shared";
import {
  defaultWebhookBody,
  type SubscriptionRow,
  type WebhookRow,
} from "./payload-builder.js";
import type { NotificationStore } from "./store.js";
import { sendWebPush, type VapidKeyPair } from "./web-push.js";

export interface NotificationDeliveryOptions {
  store: NotificationStore;
  clock: () => Date;
  vapid: VapidKeyPair;
  fetchImpl?: typeof fetch;
  fetchTimeoutMs: number;
}

export function describeDeliveryError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return "Notification request timed out";
    }
    return error.message;
  }
  return String(error);
}

/** Executes Web Push and Webhook transports and records their delivery logs. */
export class NotificationDelivery {
  private readonly store: NotificationStore;
  private readonly clock: () => Date;
  private readonly vapid: VapidKeyPair;
  private readonly fetchImpl?: typeof fetch;
  private readonly fetchTimeoutMs: number;

  constructor(options: NotificationDeliveryOptions) {
    this.store = options.store;
    this.clock = options.clock;
    this.vapid = options.vapid;
    this.fetchImpl = options.fetchImpl;
    this.fetchTimeoutMs = options.fetchTimeoutMs;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  async deliverPush(
    subscription: SubscriptionRow,
    payload: NotificationPayloadDto,
  ): Promise<NotificationDeliveryDto> {
    try {
      const result = await sendWebPush({
        subscription: {
          endpoint: subscription.endpoint,
          p256dh: subscription.p256dh,
          auth: subscription.auth,
        },
        payload: JSON.stringify(payload),
        vapid: this.vapid,
        ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {}),
        timeoutMs: this.fetchTimeoutMs,
        now: this.clock(),
      });
      this.store.markPushSuccess(subscription.id, this.nowMs());
      this.store.appendLog({
        channel: "web_push",
        event: payload.event,
        target: subscription.endpoint,
        status: "sent",
        statusCode: result.statusCode,
        deepLink: payload.deepLink,
        threadId: payload.threadId,
        runId: payload.runId,
        approvalId: payload.approvalId,
      });
      return {
        channel: "web_push",
        target: subscription.endpoint,
        ok: true,
        statusCode: result.statusCode,
        error: null,
      };
    } catch (error) {
      const message = describeDeliveryError(error);
      this.store.markPushFailure(subscription.id, this.nowMs());
      this.store.appendLog({
        channel: "web_push",
        event: payload.event,
        target: subscription.endpoint,
        status: "failed",
        error: message,
        deepLink: payload.deepLink,
        threadId: payload.threadId,
        runId: payload.runId,
        approvalId: payload.approvalId,
      });
      return {
        channel: "web_push",
        target: subscription.endpoint,
        ok: false,
        statusCode: null,
        error: message,
      };
    }
  }

  async deliverWebhook(
    webhook: WebhookRow,
    payload: NotificationPayloadDto,
  ): Promise<NotificationDeliveryDto> {
    try {
      const headers = this.store.readWebhookHeaders(webhook.id);
      const customKeys = new Set(
        Object.keys(headers).map((key) => key.toLowerCase()),
      );
      const template = webhook.template;
      const body = defaultWebhookBody(payload, template);
      const contentType = template
        ? template.trim().startsWith("{") || template.trim().startsWith("[")
          ? "application/json; charset=utf-8"
          : "text/plain; charset=utf-8"
        : "application/json; charset=utf-8";
      const requestHeaders: Record<string, string> = {
        "content-type": contentType,
        "user-agent": "Muse-Local-Notifications/0.1",
        ...headers,
      };
      if (!customKeys.has("content-type")) {
        requestHeaders["content-type"] = contentType;
      }
      if (!customKeys.has("user-agent")) {
        requestHeaders["user-agent"] = "Muse-Local-Notifications/0.1";
      }
      const fetchImpl = this.fetchImpl ?? fetch;
      const response = await fetchImpl(webhook.url, {
        method: "POST",
        headers: requestHeaders,
        body,
        signal: AbortSignal.timeout(this.fetchTimeoutMs),
      });
      const responseText = await response.text().catch(() => "");
      if (!response.ok) {
        throw new Error(
          `Webhook responded with HTTP ${response.status}${responseText ? `: ${responseText.slice(0, 200)}` : ""}`,
        );
      }
      this.store.appendLog({
        channel: "webhook",
        event: payload.event,
        target: webhook.url,
        status: "sent",
        statusCode: response.status,
        deepLink: payload.deepLink,
        threadId: payload.threadId,
        runId: payload.runId,
        approvalId: payload.approvalId,
      });
      return {
        channel: "webhook",
        target: webhook.url,
        ok: true,
        statusCode: response.status,
        error: null,
      };
    } catch (error) {
      const message = describeDeliveryError(error);
      this.store.appendLog({
        channel: "webhook",
        event: payload.event,
        target: webhook.url,
        status: "failed",
        error: message,
        deepLink: payload.deepLink,
        threadId: payload.threadId,
        runId: payload.runId,
        approvalId: payload.approvalId,
      });
      return {
        channel: "webhook",
        target: webhook.url,
        ok: false,
        statusCode: null,
        error: message,
      };
    }
  }
}
