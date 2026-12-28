import { and, desc, eq } from "drizzle-orm";
import type {
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationEventType,
  NotificationLogListResponse,
  NotificationSettingsDto,
  NotificationSettingsUpdateRequest,
  PushSubscriptionDto,
  PushSubscriptionRequest,
  PushSubscriptionUpdateRequest,
  WebhookCreateRequest,
  WebhookDto,
  WebhookUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { notificationLogs, notificationSettings } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { Vault } from "../vault/vault.js";
import { parseClockMinutes } from "./anti-noise.js";
import {
  isChannel,
  isDeliveryStatus,
  isNotificationEvent,
  toLogDto,
  toSettingsDto,
  type SubscriptionRow,
  type WebhookRow,
} from "./payload-builder.js";
import { PushSubscriptionStore } from "./push-subscription-store.js";
import { WebhookStore } from "./webhook-store.js";

export interface NotificationLogInput {
  channel: NotificationChannel;
  event: NotificationEventType | "test";
  target: string;
  status: NotificationDeliveryStatus;
  statusCode?: number | null;
  error?: string | null;
  deepLink?: string | null;
  threadId?: string | null;
  runId?: string | null;
  approvalId?: string | null;
}

export interface NotificationStoreOptions {
  db: MuseDatabase;
  vault: Vault;
  clock: () => Date;
}

/** Persistence adapter for notification settings, subscriptions, webhooks and logs. */
export class NotificationStore {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly subscriptions: PushSubscriptionStore;
  private readonly webhooks: WebhookStore;

  constructor(options: NotificationStoreOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.subscriptions = new PushSubscriptionStore({
      db: options.db,
      clock: options.clock,
    });
    this.webhooks = new WebhookStore({
      db: options.db,
      vault: options.vault,
      clock: options.clock,
    });
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  getSettingsRow() {
    const existing = this.db
      .select()
      .from(notificationSettings)
      .where(eq(notificationSettings.id, 1))
      .get();
    if (existing) return existing;
    const now = this.nowMs();
    this.db
      .insert(notificationSettings)
      .values({
        id: 1,
        enabled: true,
        webPushEnabled: true,
        webhookEnabled: true,
        approvalCreated: true,
        waitingTakeover: true,
        budgetExceeded: true,
        runCompleted: true,
        routinePaused: true,
        quietHoursEnabled: false,
        quietStart: "23:00",
        quietEnd: "08:00",
        dedupWindowMinutes: 5,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();
    const created = this.db
      .select()
      .from(notificationSettings)
      .where(eq(notificationSettings.id, 1))
      .get();
    if (!created) throw new Error("Unable to initialize notification settings");
    return created;
  }

  getSettings(): NotificationSettingsDto {
    return toSettingsDto(this.getSettingsRow());
  }

  updateSettings(request: NotificationSettingsUpdateRequest): void {
    const current = this.getSettingsRow();
    const events = request.events ?? {};
    for (const [label, value] of [
      ["quietStart", request.quietStart],
      ["quietEnd", request.quietEnd],
    ] as const) {
      if (value !== undefined && parseClockMinutes(value) === null) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          `${label} must use HH:MM between 00:00 and 23:59`,
        );
      }
    }
    this.db
      .update(notificationSettings)
      .set({
        enabled: request.enabled ?? current.enabled,
        webPushEnabled: request.webPushEnabled ?? current.webPushEnabled,
        webhookEnabled: request.webhookEnabled ?? current.webhookEnabled,
        approvalCreated: events.approvalCreated ?? current.approvalCreated,
        waitingTakeover: events.waitingTakeover ?? current.waitingTakeover,
        budgetExceeded: events.budgetExceeded ?? current.budgetExceeded,
        runCompleted: events.runCompleted ?? current.runCompleted,
        routinePaused: events.routinePaused ?? current.routinePaused,
        quietHoursEnabled:
          request.quietHoursEnabled ?? current.quietHoursEnabled,
        quietStart: request.quietStart?.trim() ?? current.quietStart,
        quietEnd: request.quietEnd?.trim() ?? current.quietEnd,
        dedupWindowMinutes:
          request.dedupWindowMinutes ?? current.dedupWindowMinutes,
        updatedAt: this.nowMs(),
      })
      .where(eq(notificationSettings.id, 1))
      .run();
  }

  // --- Push subscriptions -------------------------------------------------

  listSubscriptions(): PushSubscriptionDto[] {
    return this.subscriptions.listSubscriptions();
  }

  listEnabledSubscriptionRows(): SubscriptionRow[] {
    return this.subscriptions.listEnabledSubscriptionRows();
  }

  getSubscriptionRow(id: string): SubscriptionRow | undefined {
    return this.subscriptions.getSubscriptionRow(id);
  }

  subscribe(input: PushSubscriptionRequest): PushSubscriptionDto {
    return this.subscriptions.subscribe(input);
  }

  updateSubscription(
    id: string,
    request: PushSubscriptionUpdateRequest,
  ): PushSubscriptionDto {
    return this.subscriptions.updateSubscription(id, request);
  }

  deleteSubscription(id: string): void {
    this.subscriptions.deleteSubscription(id);
  }

  unsubscribe(input: { id?: string; endpoint?: string }): void {
    this.subscriptions.unsubscribe(input);
  }

  markPushSuccess(subscriptionId: string, nowMs: number): void {
    this.subscriptions.markPushSuccess(subscriptionId, nowMs);
  }

  markPushFailure(subscriptionId: string, nowMs: number): void {
    this.subscriptions.markPushFailure(subscriptionId, nowMs);
  }

  // --- Webhooks -----------------------------------------------------------

  listWebhooks(): WebhookDto[] {
    return this.webhooks.listWebhooks();
  }

  getWebhook(id: string): WebhookDto | null {
    return this.webhooks.getWebhook(id);
  }

  getWebhookRow(id: string): WebhookRow | undefined {
    return this.webhooks.getWebhookRow(id);
  }

  listEnabledWebhookRows(): WebhookRow[] {
    return this.webhooks.listEnabledWebhookRows();
  }

  readWebhookHeaders(webhookId: string): Record<string, string> {
    return this.webhooks.readWebhookHeaders(webhookId);
  }

  createWebhook(request: WebhookCreateRequest): WebhookDto {
    return this.webhooks.createWebhook(request);
  }

  updateWebhook(id: string, request: WebhookUpdateRequest): WebhookDto {
    return this.webhooks.updateWebhook(id, request);
  }

  deleteWebhook(id: string): void {
    this.webhooks.deleteWebhook(id);
  }

  // --- Logs ---------------------------------------------------------------

  appendLog(input: NotificationLogInput): void {
    try {
      this.db
        .insert(notificationLogs)
        .values({
          channel: input.channel,
          event: input.event,
          target: input.target,
          status: input.status,
          statusCode: input.statusCode ?? null,
          error: input.error ?? null,
          deepLink: input.deepLink ?? null,
          threadId: input.threadId ?? null,
          runId: input.runId ?? null,
          approvalId: input.approvalId ?? null,
          createdAt: this.nowMs(),
        })
        .run();
    } catch {
      // Logging must never break notification dispatch.
    }
  }

  listLogs(
    filter: {
      channel?: string;
      event?: string;
      status?: string;
      limit?: number;
    } = {},
  ): NotificationLogListResponse {
    const conditions = [];
    if (filter.channel && isChannel(filter.channel)) {
      conditions.push(eq(notificationLogs.channel, filter.channel));
    }
    if (
      filter.event &&
      (isNotificationEvent(filter.event) || filter.event === "test")
    ) {
      conditions.push(eq(notificationLogs.event, filter.event));
    }
    if (filter.status && isDeliveryStatus(filter.status)) {
      conditions.push(eq(notificationLogs.status, filter.status));
    }
    const limit = Math.min(500, Math.max(1, filter.limit ?? 100));
    const rows = this.db
      .select()
      .from(notificationLogs)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(notificationLogs.createdAt), desc(notificationLogs.id))
      .limit(limit)
      .all();
    return { logs: rows.map(toLogDto) };
  }
}
