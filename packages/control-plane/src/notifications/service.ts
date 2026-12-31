import {
  DEFAULT_OWNER_TIMEZONE,
  type ApprovalDto,
  type NotificationDeliveryDto,
  type NotificationEventType,
  type NotificationLogListResponse,
  type NotificationSettingsDto,
  type NotificationSettingsResponse,
  type NotificationSettingsUpdateRequest,
  type NotificationTestResponse,
  type PushSubscriptionDto,
  type PushSubscriptionRequest,
  type PushSubscriptionUpdateRequest,
  type RunKind,
  type VapidPublicKeyResponse,
  type WebhookCreateRequest,
  type WebhookDto,
  type WebhookTestResponse,
  type WebhookUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { AppError } from "../errors.js";
import type { Vault } from "../vault/vault.js";
import { AntiNoiseGate } from "./anti-noise.js";
import {
  NotificationDelivery,
  describeDeliveryError,
} from "./delivery.js";
import {
  buildApprovalCreatedDispatch,
  buildBudgetExceededDispatch,
  buildNotificationPayload,
  buildRoutinePausedDispatch,
  buildRunCompletedDispatch,
  buildWaitingTakeoverDispatch,
  type NotificationDispatchInput,
  type SettingsRow,
} from "./payload-builder.js";
import { NotificationStore } from "./store.js";
import { generateVapidKeyPair, type VapidKeyPair } from "./web-push.js";

export {
  isNoActionSummary,
  isWithinQuietHours,
} from "./anti-noise.js";
export {
  buildApprovalDeepLink,
  buildThreadDeepLink,
} from "./payload-builder.js";
export type { NotificationDispatchInput } from "./payload-builder.js";

const VAPID_SCOPE = "notification_vapid";
const VAPID_PUBLIC_NAME = "public_key";
const VAPID_PRIVATE_NAME = "private_key";
const VAPID_SUBJECT_NAME = "subject";

export interface NotificationServiceOptions {
  db: MuseDatabase;
  vault: Vault;
  clock: () => Date;
  fetchImpl?: typeof fetch;
  fetchTimeoutMs?: number;
  getOwnerTimezone?: () => string;
}

export class NotificationService {
  private readonly vault: Vault;
  private readonly clock: () => Date;
  private readonly store: NotificationStore;
  private readonly antiNoise: AntiNoiseGate;
  private readonly delivery: NotificationDelivery;
  private readonly pending = new Set<Promise<unknown>>();
  private vapid: VapidKeyPair;

  constructor(options: NotificationServiceOptions) {
    this.vault = options.vault;
    this.clock = options.clock;
    this.store = new NotificationStore({
      db: options.db,
      vault: options.vault,
      clock: options.clock,
    });
    this.antiNoise = new AntiNoiseGate({
      db: options.db,
      clock: options.clock,
      getOwnerTimezone:
        options.getOwnerTimezone ?? (() => DEFAULT_OWNER_TIMEZONE),
    });
    this.vapid = this.ensureVapidKeys();
    this.delivery = new NotificationDelivery({
      store: this.store,
      clock: options.clock,
      vapid: this.vapid,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      fetchTimeoutMs: options.fetchTimeoutMs ?? 5_000,
    });
  }

  private ensureVapidKeys(): VapidKeyPair {
    const publicKey = this.vault.getSecret(VAPID_SCOPE, VAPID_PUBLIC_NAME);
    const privateKey = this.vault.getSecret(VAPID_SCOPE, VAPID_PRIVATE_NAME);
    const subject =
      this.vault.getSecret(VAPID_SCOPE, VAPID_SUBJECT_NAME) ??
      "mailto:owner@muse.local";
    if (publicKey && privateKey) {
      return { publicKey, privateKey, subject };
    }
    const generated = generateVapidKeyPair(subject);
    this.vault.putSecret(VAPID_SCOPE, VAPID_PUBLIC_NAME, generated.publicKey);
    this.vault.putSecret(VAPID_SCOPE, VAPID_PRIVATE_NAME, generated.privateKey);
    this.vault.putSecret(VAPID_SCOPE, VAPID_SUBJECT_NAME, generated.subject);
    return generated;
  }

  getVapidPublicKey(): string {
    return this.vapid.publicKey;
  }

  getVapidResponse(): VapidPublicKeyResponse {
    return { vapidPublicKey: this.vapid.publicKey };
  }

  getSettings(): NotificationSettingsDto {
    return this.store.getSettings();
  }

  getSettingsResponse(): NotificationSettingsResponse {
    return {
      settings: this.getSettings(),
      vapidPublicKey: this.vapid.publicKey,
    };
  }

  updateSettings(
    request: NotificationSettingsUpdateRequest,
  ): NotificationSettingsResponse {
    this.store.updateSettings(request);
    return this.getSettingsResponse();
  }

  private eventEnabled(
    settings: SettingsRow,
    event: NotificationEventType,
  ): boolean {
    switch (event) {
      case "approval_created":
        return settings.approvalCreated;
      case "waiting_takeover":
        return settings.waitingTakeover;
      case "budget_exceeded":
        return settings.budgetExceeded;
      case "run_completed":
        return settings.runCompleted;
      case "routine_paused":
        return settings.routinePaused;
    }
  }

  // --- Push subscriptions -------------------------------------------------

  listSubscriptions(): PushSubscriptionDto[] {
    return this.store.listSubscriptions();
  }

  subscribe(input: PushSubscriptionRequest): PushSubscriptionDto {
    return this.store.subscribe(input);
  }

  updateSubscription(
    id: string,
    request: PushSubscriptionUpdateRequest,
  ): PushSubscriptionDto {
    return this.store.updateSubscription(id, request);
  }

  deleteSubscription(id: string): void {
    this.store.deleteSubscription(id);
  }

  unsubscribe(input: { id?: string; endpoint?: string }): void {
    this.store.unsubscribe(input);
  }

  // --- Webhooks -----------------------------------------------------------

  listWebhooks(): WebhookDto[] {
    return this.store.listWebhooks();
  }

  getWebhook(id: string): WebhookDto | null {
    return this.store.getWebhook(id);
  }

  createWebhook(request: WebhookCreateRequest): WebhookDto {
    return this.store.createWebhook(request);
  }

  updateWebhook(id: string, request: WebhookUpdateRequest): WebhookDto {
    return this.store.updateWebhook(id, request);
  }

  deleteWebhook(id: string): void {
    this.store.deleteWebhook(id);
  }

  // --- Logs ---------------------------------------------------------------

  listLogs(
    filter: {
      channel?: string;
      event?: string;
      status?: string;
      limit?: number;
    } = {},
  ): NotificationLogListResponse {
    return this.store.listLogs(filter);
  }

  // --- Delivery -----------------------------------------------------------

  /**
   * Dispatches a notification to all configured channels. Failures are logged
   * and returned in the result; this method never rejects.
   */
  async dispatch(
    input: NotificationDispatchInput,
  ): Promise<NotificationTestResponse> {
    const payload = buildNotificationPayload(input, this.clock());
    const deliveries: NotificationDeliveryDto[] = [];
    try {
      if (input.event !== "test") {
        const settings = this.store.getSettingsRow();
        if (!settings.enabled || !this.eventEnabled(settings, input.event)) {
          return { ok: true, deliveries, sent: 0, failed: 0 };
        }
        if (this.antiNoise.shouldSuppressDispatch(input, settings)) {
          return { ok: true, deliveries, sent: 0, failed: 0 };
        }
        if (settings.webPushEnabled) {
          const results = await Promise.all(
            this.store
              .listEnabledSubscriptionRows()
              .map((subscription) =>
                this.delivery.deliverPush(subscription, payload),
              ),
          );
          deliveries.push(...results);
        }
        if (settings.webhookEnabled) {
          const results = await Promise.all(
            this.store
              .listEnabledWebhookRows()
              .map((webhook) => this.delivery.deliverWebhook(webhook, payload)),
          );
          deliveries.push(...results);
        }
      } else {
        const results = await Promise.all([
          ...this.store
            .listEnabledSubscriptionRows()
            .map((subscription) =>
              this.delivery.deliverPush(subscription, payload),
            ),
          ...this.store
            .listEnabledWebhookRows()
            .map((webhook) => this.delivery.deliverWebhook(webhook, payload)),
        ]);
        deliveries.push(...results);
      }
    } catch (error) {
      // Even unexpected internal failures must not propagate to callers.
      this.store.appendLog({
        channel: "webhook",
        event: input.event,
        target: "internal",
        status: "failed",
        error: describeDeliveryError(error),
        deepLink: payload.deepLink,
        threadId: payload.threadId,
        runId: payload.runId,
        approvalId: payload.approvalId,
      });
    }
    const sent = deliveries.filter((delivery) => delivery.ok).length;
    const failed = deliveries.length - sent;
    return { ok: failed === 0, deliveries, sent, failed };
  }

  async sendTestPush(subscriptionId?: string): Promise<NotificationTestResponse> {
    let rows;
    if (subscriptionId) {
      const row = this.store.getSubscriptionRow(subscriptionId);
      if (!row) {
        throw new AppError(
          404,
          "SUBSCRIPTION_NOT_FOUND",
          `Push subscription ${subscriptionId} was not found`,
        );
      }
      rows = [row];
    } else {
      rows = this.store.listEnabledSubscriptionRows();
    }
    const payload = buildNotificationPayload(
      {
        event: "test",
        title: "Muse Local test notification",
        body: "Web Push is connected. You will be notified about Approvals, Takeover and Run updates.",
        deepLink: "/threads/main",
        threadId: "main",
      },
      this.clock(),
    );
    const deliveries = await Promise.all(
      rows.map((subscription) => this.delivery.deliverPush(subscription, payload)),
    );
    const sent = deliveries.filter((delivery) => delivery.ok).length;
    const failed = deliveries.length - sent;
    return { ok: failed === 0, deliveries, sent, failed };
  }

  async sendTestWebhook(webhookId: string): Promise<WebhookTestResponse> {
    const webhook = this.store.getWebhookRow(webhookId);
    if (!webhook) {
      throw new AppError(
        404,
        "WEBHOOK_NOT_FOUND",
        `Webhook ${webhookId} was not found`,
      );
    }
    const payload = buildNotificationPayload(
      {
        event: "test",
        title: "Muse Local test notification",
        body: "Your webhook is connected to Muse Local notifications.",
        deepLink: "/threads/main",
        threadId: "main",
      },
      this.clock(),
    );
    const delivery = await this.delivery.deliverWebhook(webhook, payload);
    return {
      ok: delivery.ok,
      statusCode: delivery.statusCode,
      error: delivery.error,
      delivery,
    };
  }

  // --- Convenience event builders ----------------------------------------

  async notifyApprovalCreated(approval: ApprovalDto): Promise<NotificationTestResponse> {
    return this.dispatch(buildApprovalCreatedDispatch(approval));
  }

  async notifyWaitingTakeover(input: {
    runId: string;
    threadId: string;
  }): Promise<NotificationTestResponse> {
    return this.dispatch(buildWaitingTakeoverDispatch(input));
  }

  async notifyBudgetExceeded(input: {
    runId: string;
    threadId: string;
    message: string;
  }): Promise<NotificationTestResponse> {
    return this.dispatch(buildBudgetExceededDispatch(input));
  }

  async notifyRunCompleted(input: {
    runId: string | null;
    threadId: string;
    summary?: string | null;
    routineId?: string | null;
    routineName?: string | null;
    runKind?: RunKind;
  }): Promise<NotificationTestResponse> {
    if (this.antiNoise.shouldSuppressBackgroundSummary(input)) {
      return { ok: true, deliveries: [], sent: 0, failed: 0 };
    }
    return this.dispatch(buildRunCompletedDispatch(input));
  }

  async notifyRoutinePaused(input: {
    routineId: string; routineName: string; threadId: string;
    reason: string; message: string; sourceKind?: "routine" | "event_hook";
  }): Promise<NotificationTestResponse> {
    return this.dispatch(buildRoutinePausedDispatch(input));
  }

  /** Tracks fire-and-forget notifications so shutdown/tests can await them. */
  track<T>(promise: Promise<T>): Promise<T> {
    const tracked = promise.catch(() => undefined) as Promise<unknown>;
    this.pending.add(tracked);
    void tracked.finally(() => {
      this.pending.delete(tracked);
    });
    return promise;
  }

  async flush(): Promise<void> {
    while (this.pending.size > 0) {
      await Promise.allSettled([...this.pending]);
    }
  }
}
