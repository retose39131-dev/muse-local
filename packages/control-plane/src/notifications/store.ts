import { randomUUID } from "node:crypto";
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
import {
  notificationLogs,
  notificationSettings,
  notificationWebhooks,
  pushSubscriptions,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import type { Vault } from "../vault/vault.js";
import { parseClockMinutes } from "./anti-noise.js";
import {
  isChannel,
  isDeliveryStatus,
  isNotificationEvent,
  parseHeaderNames,
  toLogDto,
  toSettingsDto,
  toSubscriptionDto,
  toWebhookDto,
  type SubscriptionRow,
  type WebhookRow,
} from "./payload-builder.js";

const WEBHOOK_SECRET_SCOPE = "notification_webhook";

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
  private readonly vault: Vault;
  private readonly clock: () => Date;

  constructor(options: NotificationStoreOptions) {
    this.db = options.db;
    this.vault = options.vault;
    this.clock = options.clock;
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
    return this.db
      .select()
      .from(pushSubscriptions)
      .orderBy(desc(pushSubscriptions.updatedAt))
      .all()
      .map(toSubscriptionDto);
  }

  listEnabledSubscriptionRows(): SubscriptionRow[] {
    return this.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.enabled, true))
      .all();
  }

  getSubscriptionRow(id: string): SubscriptionRow | undefined {
    return this.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.id, id))
      .get();
  }

  subscribe(input: PushSubscriptionRequest): PushSubscriptionDto {
    const now = this.nowMs();
    const existing = this.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, input.endpoint))
      .get();
    if (existing) {
      this.db
        .update(pushSubscriptions)
        .set({
          p256dh: input.keys.p256dh,
          auth: input.keys.auth,
          expirationTime: input.expirationTime ?? null,
          userAgent: input.userAgent ?? existing.userAgent,
          enabled: true,
          updatedAt: now,
        })
        .where(eq(pushSubscriptions.id, existing.id))
        .run();
    } else {
      this.db
        .insert(pushSubscriptions)
        .values({
          id: randomUUID(),
          endpoint: input.endpoint,
          p256dh: input.keys.p256dh,
          auth: input.keys.auth,
          expirationTime: input.expirationTime ?? null,
          userAgent: input.userAgent ?? null,
          enabled: true,
          createdAt: now,
          updatedAt: now,
          lastSuccessAt: null,
          lastFailureAt: null,
        })
        .run();
    }
    const row = this.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, input.endpoint))
      .get();
    if (!row) throw new Error("Unable to persist push subscription");
    return toSubscriptionDto(row);
  }

  updateSubscription(
    id: string,
    request: PushSubscriptionUpdateRequest,
  ): PushSubscriptionDto {
    const existing = this.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.id, id))
      .get();
    if (!existing) {
      throw new AppError(
        404,
        "SUBSCRIPTION_NOT_FOUND",
        `Push subscription ${id} was not found`,
      );
    }
    this.db
      .update(pushSubscriptions)
      .set({ enabled: request.enabled, updatedAt: this.nowMs() })
      .where(eq(pushSubscriptions.id, id))
      .run();
    const row = this.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.id, id))
      .get();
    return toSubscriptionDto(row ?? existing);
  }

  deleteSubscription(id: string): void {
    const result = this.db
      .delete(pushSubscriptions)
      .where(eq(pushSubscriptions.id, id))
      .run();
    if (result.changes === 0) {
      throw new AppError(
        404,
        "SUBSCRIPTION_NOT_FOUND",
        `Push subscription ${id} was not found`,
      );
    }
  }

  unsubscribe(input: { id?: string; endpoint?: string }): void {
    if (input.id) {
      const existing = this.db
        .select()
        .from(pushSubscriptions)
        .where(eq(pushSubscriptions.id, input.id))
        .get();
      if (existing) {
        this.db
          .delete(pushSubscriptions)
          .where(eq(pushSubscriptions.id, input.id))
          .run();
      }
      return;
    }
    if (input.endpoint) {
      this.db
        .delete(pushSubscriptions)
        .where(eq(pushSubscriptions.endpoint, input.endpoint))
        .run();
    }
  }

  markPushSuccess(subscriptionId: string, nowMs: number): void {
    this.db
      .update(pushSubscriptions)
      .set({ lastSuccessAt: nowMs })
      .where(eq(pushSubscriptions.id, subscriptionId))
      .run();
  }

  markPushFailure(subscriptionId: string, nowMs: number): void {
    try {
      this.db
        .update(pushSubscriptions)
        .set({ lastFailureAt: nowMs })
        .where(eq(pushSubscriptions.id, subscriptionId))
        .run();
    } catch {
      // Ignore bookkeeping errors.
    }
  }

  // --- Webhooks -----------------------------------------------------------

  listWebhooks(): WebhookDto[] {
    return this.db
      .select()
      .from(notificationWebhooks)
      .orderBy(desc(notificationWebhooks.createdAt))
      .all()
      .map(toWebhookDto);
  }

  getWebhook(id: string): WebhookDto | null {
    const row = this.getWebhookRow(id);
    return row ? toWebhookDto(row) : null;
  }

  getWebhookRow(id: string): WebhookRow | undefined {
    return this.db
      .select()
      .from(notificationWebhooks)
      .where(eq(notificationWebhooks.id, id))
      .get();
  }

  listEnabledWebhookRows(): WebhookRow[] {
    return this.db
      .select()
      .from(notificationWebhooks)
      .where(eq(notificationWebhooks.enabled, true))
      .all();
  }

  private storeWebhookHeaders(
    webhookId: string,
    headers: Record<string, string> | undefined | null,
  ): string[] {
    if (!headers) {
      this.vault.deleteSecret(WEBHOOK_SECRET_SCOPE, webhookId);
      return [];
    }
    const entries = Object.entries(headers).filter(
      ([, value]) => value.length > 0,
    );
    if (entries.length === 0) {
      this.vault.deleteSecret(WEBHOOK_SECRET_SCOPE, webhookId);
      return [];
    }
    const normalized = Object.fromEntries(entries);
    this.vault.putSecret(
      WEBHOOK_SECRET_SCOPE,
      webhookId,
      JSON.stringify(normalized),
    );
    return Object.keys(normalized);
  }

  readWebhookHeaders(webhookId: string): Record<string, string> {
    const raw = this.vault.getSecret(WEBHOOK_SECRET_SCOPE, webhookId);
    if (!raw) return {};
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const result: Record<string, string> = {};
        for (const [key, value] of Object.entries(parsed)) {
          if (typeof value === "string") result[key] = value;
        }
        return result;
      }
    } catch {
      // Ignore malformed Vault payloads.
    }
    return {};
  }

  createWebhook(request: WebhookCreateRequest): WebhookDto {
    const id = randomUUID();
    const now = this.nowMs();
    const headerNames = this.storeWebhookHeaders(id, request.headers);
    this.db
      .insert(notificationWebhooks)
      .values({
        id,
        name: request.name.trim(),
        url: request.url.trim(),
        enabled: request.enabled ?? true,
        template: request.template?.length ? request.template : null,
        headerNames: JSON.stringify(headerNames),
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const row = this.getWebhookRow(id);
    if (!row) throw new Error("Unable to persist webhook");
    return toWebhookDto(row);
  }

  updateWebhook(id: string, request: WebhookUpdateRequest): WebhookDto {
    const existing = this.getWebhookRow(id);
    if (!existing) {
      throw new AppError(
        404,
        "WEBHOOK_NOT_FOUND",
        `Webhook ${id} was not found`,
      );
    }
    const now = this.nowMs();
    let headerNames = parseHeaderNames(existing.headerNames);
    if (request.headers !== undefined) {
      headerNames = this.storeWebhookHeaders(id, request.headers);
    }
    this.db
      .update(notificationWebhooks)
      .set({
        name: request.name?.trim() ?? existing.name,
        url: request.url?.trim() ?? existing.url,
        enabled: request.enabled ?? existing.enabled,
        template:
          request.template !== undefined
            ? request.template?.length
              ? request.template
              : null
            : existing.template,
        headerNames: JSON.stringify(headerNames),
        updatedAt: now,
      })
      .where(eq(notificationWebhooks.id, id))
      .run();
    const row = this.getWebhookRow(id);
    if (!row) throw new Error("Unable to update webhook");
    return toWebhookDto(row);
  }

  deleteWebhook(id: string): void {
    const result = this.db
      .delete(notificationWebhooks)
      .where(eq(notificationWebhooks.id, id))
      .run();
    if (result.changes === 0) {
      throw new AppError(
        404,
        "WEBHOOK_NOT_FOUND",
        `Webhook ${id} was not found`,
      );
    }
    this.vault.deleteSecret(WEBHOOK_SECRET_SCOPE, id);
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
