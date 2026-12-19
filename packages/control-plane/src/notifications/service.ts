import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, lt } from "drizzle-orm";
import {
  DEFAULT_OWNER_TIMEZONE,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_DELIVERY_STATUSES,
  NOTIFICATION_EVENTS,
  type ApprovalDto,
  type NotificationChannel,
  type NotificationDeliveryDto,
  type NotificationDeliveryStatus,
  type NotificationEventType,
  type NotificationLogDto,
  type NotificationLogListResponse,
  type NotificationPayloadDto,
  type NotificationSettingsDto,
  type NotificationSettingsResponse,
  type NotificationSettingsUpdateRequest,
  type NotificationTestResponse,
  type PushSubscriptionDto,
  type RunKind,
  type PushSubscriptionRequest,
  type PushSubscriptionUpdateRequest,
  type VapidPublicKeyResponse,
  type WebhookCreateRequest,
  type WebhookDto,
  type WebhookTestResponse,
  type WebhookUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import {
  notificationDedups,
  notificationLogs,
  notificationSettings,
  notificationWebhooks,
  pushSubscriptions,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import type { Vault } from "../vault/vault.js";
import {
  generateVapidKeyPair,
  sendWebPush,
  type VapidKeyPair,
} from "./web-push.js";

const VAPID_SCOPE = "notification_vapid";
const VAPID_PUBLIC_NAME = "public_key";
const VAPID_PRIVATE_NAME = "private_key";
const VAPID_SUBJECT_NAME = "subject";
const WEBHOOK_SECRET_SCOPE = "notification_webhook";

type WebhookRow = typeof notificationWebhooks.$inferSelect;
type SubscriptionRow = typeof pushSubscriptions.$inferSelect;
type SettingsRow = typeof notificationSettings.$inferSelect;
type LogRow = typeof notificationLogs.$inferSelect;

export interface NotificationServiceOptions {
  db: MuseDatabase;
  vault: Vault;
  clock: () => Date;
  fetchImpl?: typeof fetch;
  fetchTimeoutMs?: number;
  getOwnerTimezone?: () => string;
}

export interface NotificationDispatchInput {
  event: NotificationEventType | "test";
  title: string;
  body: string;
  deepLink?: string;
  threadId?: string | null;
  runId?: string | null;
  approvalId?: string | null;
  actionKind?: string | null;
  target?: string | null;
  method?: string | null;
}

function isNotificationEvent(value: string): value is NotificationEventType {
  return (NOTIFICATION_EVENTS as readonly string[]).includes(value);
}

function isChannel(value: string): value is NotificationChannel {
  return (NOTIFICATION_CHANNELS as readonly string[]).includes(value);
}

function isDeliveryStatus(value: string): value is NotificationDeliveryStatus {
  return (NOTIFICATION_DELIVERY_STATUSES as readonly string[]).includes(value);
}

function toSettingsDto(row: SettingsRow): NotificationSettingsDto {
  return {
    enabled: row.enabled,
    webPushEnabled: row.webPushEnabled,
    webhookEnabled: row.webhookEnabled,
    events: {
      approvalCreated: row.approvalCreated,
      waitingTakeover: row.waitingTakeover,
      budgetExceeded: row.budgetExceeded,
      runCompleted: row.runCompleted,
      routinePaused: row.routinePaused,
    },
    quietHoursEnabled: row.quietHoursEnabled,
    quietStart: row.quietStart,
    quietEnd: row.quietEnd,
    dedupWindowMinutes: row.dedupWindowMinutes,
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

const QUIET_HOURS_BYPASS_EVENTS = new Set<NotificationEventType>([
  "approval_created",
  "waiting_takeover",
  "budget_exceeded",
]);

function parseClockMinutes(raw: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function clockMinutesInZone(now: Date, timezone: string): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  let hour = 0;
  let minute = 0;
  for (const part of formatter.formatToParts(now)) {
    if (part.type === "hour") hour = Number(part.value) % 24;
    else if (part.type === "minute") minute = Number(part.value);
  }
  return hour * 60 + minute;
}

/** Returns true when the given instant falls inside the local quiet window. */
export function isWithinQuietHours(
  now: Date,
  timezone: string,
  quietStart: string,
  quietEnd: string,
): boolean {
  const start = parseClockMinutes(quietStart);
  const end = parseClockMinutes(quietEnd);
  if (start === null || end === null || start === end) return false;
  let current: number;
  try {
    current = clockMinutesInZone(now, timezone);
  } catch {
    current = clockMinutesInZone(now, "UTC");
  }
  return start < end
    ? current >= start && current < end
    : current >= start || current < end;
}

/** Anti-noise gate for empty or explicit no-action background summaries. */
export function isNoActionSummary(summary: string | null | undefined): boolean {
  const text = (summary ?? "").trim();
  if (!text) return true;
  if (/\bNO_ACTION\b/i.test(text)) return true;
  const stripped = text
    .replace(/\[(?:NO_ACTION|NO_OP|SILENT)\]/gi, "")
    .trim();
  if (!stripped) return true;
  const noActionBody =
    "(?:no actionable (?:findings|items|updates|changes|progress)|nothing (?:to report|actionable|new)|no action (?:needed|required)|all clear|无实质进展|无需处理|暂无(?:实质)?(?:进展|更新|事项))";
  const anchored = new RegExp(
    `^(?:(?:heartbeat|routine|run|check-?in)\\s+(?:completed\\s+)?(?:with\\s+)?|(?:巡检|心跳)[^:：]{0,20}[:：]\\s*)?${noActionBody}(?:\\s*(?:today|right now|currently|for now|目前|现在))?[\\s.!。！]*$`,
    "i",
  );
  return anchored.test(text);
}

function toSubscriptionDto(row: SubscriptionRow): PushSubscriptionDto {
  return {
    id: row.id,
    endpoint: row.endpoint,
    enabled: row.enabled,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

function parseHeaderNames(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === "string");
    }
  } catch {
    // Ignore malformed metadata.
  }
  return [];
}

function toWebhookDto(row: WebhookRow): WebhookDto {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    enabled: row.enabled,
    template: row.template,
    headerNames: parseHeaderNames(row.headerNames),
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

function toLogDto(row: LogRow): NotificationLogDto {
  return {
    id: row.id,
    channel: isChannel(row.channel) ? row.channel : "webhook",
    event: isNotificationEvent(row.event) || row.event === "test" ? row.event : "test",
    target: row.target,
    status: isDeliveryStatus(row.status) ? row.status : "failed",
    statusCode: row.statusCode,
    error: row.error,
    deepLink: row.deepLink,
    threadId: row.threadId,
    runId: row.runId,
    approvalId: row.approvalId,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

export function buildThreadDeepLink(input: {
  threadId?: string | null;
  runId?: string | null;
  approvalId?: string | null;
}): string {
  const threadId = input.threadId?.trim() || "main";
  const params = new URLSearchParams();
  if (input.runId) params.set("run", input.runId);
  if (input.approvalId) params.set("approval", input.approvalId);
  const query = params.toString();
  return `/threads/${encodeURIComponent(threadId)}${query ? `?${query}` : ""}`;
}

export function buildApprovalDeepLink(approval: Pick<ApprovalDto, "id" | "threadId" | "runId">): string {
  if (approval.threadId) {
    return buildThreadDeepLink({
      threadId: approval.threadId,
      runId: approval.runId,
      approvalId: approval.id,
    });
  }
  return `/sentinel?approval=${encodeURIComponent(approval.id)}`;
}

function interpolateTemplate(
  template: string,
  payload: NotificationPayloadDto,
): string {
  const values: Record<string, string> = {
    event: payload.event,
    title: payload.title,
    body: payload.body,
    deepLink: payload.deepLink,
    url: payload.deepLink,
    threadId: payload.threadId ?? "",
    runId: payload.runId ?? "",
    approvalId: payload.approvalId ?? "",
    createdAt: payload.createdAt,
  };
  return template.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (match, key: string) => {
    if (Object.prototype.hasOwnProperty.call(values, key)) {
      return values[key] ?? "";
    }
    return match;
  });
}

function webhookCompatibleBody(payload: NotificationPayloadDto): Record<string, unknown> {
  return {
    ...payload,
    // Compatibility aliases for Bark, ntfy and other generic receivers.
    message: payload.body,
    text: payload.body,
    url: payload.deepLink,
    click: payload.deepLink,
    data: payload,
  };
}

function defaultWebhookBody(
  payload: NotificationPayloadDto,
  template: string | null,
): string {
  if (template && template.trim().length > 0) {
    return interpolateTemplate(template, payload);
  }
  return JSON.stringify(webhookCompatibleBody(payload));
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return "Notification request timed out";
    }
    return error.message;
  }
  return String(error);
}

export class NotificationService {
  private readonly db: MuseDatabase;
  private readonly vault: Vault;
  private readonly clock: () => Date;
  private readonly fetchImpl?: typeof fetch;
  private readonly fetchTimeoutMs: number;
  private readonly getOwnerTimezone: () => string;
  private readonly pending = new Set<Promise<unknown>>();
  private vapid: VapidKeyPair;

  constructor(options: NotificationServiceOptions) {
    this.db = options.db;
    this.vault = options.vault;
    this.clock = options.clock;
    this.fetchImpl = options.fetchImpl;
    this.fetchTimeoutMs = options.fetchTimeoutMs ?? 5_000;
    this.getOwnerTimezone =
      options.getOwnerTimezone ?? (() => DEFAULT_OWNER_TIMEZONE);
    this.vapid = this.ensureVapidKeys();
  }

  private nowMs(): number {
    return this.clock().getTime();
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

  private getSettingsRow(): SettingsRow {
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

  getSettingsResponse(): NotificationSettingsResponse {
    return {
      settings: this.getSettings(),
      vapidPublicKey: this.vapid.publicKey,
    };
  }

  updateSettings(
    request: NotificationSettingsUpdateRequest,
  ): NotificationSettingsResponse {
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
        approvalCreated:
          events.approvalCreated ?? current.approvalCreated,
        waitingTakeover:
          events.waitingTakeover ?? current.waitingTakeover,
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
    return this.db
      .select()
      .from(pushSubscriptions)
      .orderBy(desc(pushSubscriptions.updatedAt))
      .all()
      .map(toSubscriptionDto);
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
    const row = this.db
      .select()
      .from(notificationWebhooks)
      .where(eq(notificationWebhooks.id, id))
      .get();
    return row ? toWebhookDto(row) : null;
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

  private readWebhookHeaders(webhookId: string): Record<string, string> {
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
    const row = this.db
      .select()
      .from(notificationWebhooks)
      .where(eq(notificationWebhooks.id, id))
      .get();
    if (!row) throw new Error("Unable to persist webhook");
    return toWebhookDto(row);
  }

  updateWebhook(id: string, request: WebhookUpdateRequest): WebhookDto {
    const existing = this.db
      .select()
      .from(notificationWebhooks)
      .where(eq(notificationWebhooks.id, id))
      .get();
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
    const row = this.db
      .select()
      .from(notificationWebhooks)
      .where(eq(notificationWebhooks.id, id))
      .get();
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

  private appendLog(input: {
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
  }): void {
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
    if (filter.event && (isNotificationEvent(filter.event) || filter.event === "test")) {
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

  // --- Delivery -----------------------------------------------------------

  private buildPayload(
    input: NotificationDispatchInput,
  ): NotificationPayloadDto {
    const threadId = input.threadId ?? null;
    const runId = input.runId ?? null;
    const approvalId = input.approvalId ?? null;
    const deepLink =
      input.deepLink ??
      (approvalId && !threadId
        ? `/sentinel?approval=${encodeURIComponent(approvalId)}`
        : buildThreadDeepLink({ threadId, runId, approvalId }));
    return {
      event: input.event,
      title: input.title,
      body: input.body,
      deepLink,
      threadId,
      runId,
      approvalId,
      createdAt: this.clock().toISOString(),
    };
  }

  private async deliverPush(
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
      const now = this.nowMs();
      this.db
        .update(pushSubscriptions)
        .set({ lastSuccessAt: now })
        .where(eq(pushSubscriptions.id, subscription.id))
        .run();
      this.appendLog({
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
      const message = errorMessage(error);
      const now = this.nowMs();
      try {
        this.db
          .update(pushSubscriptions)
          .set({ lastFailureAt: now })
          .where(eq(pushSubscriptions.id, subscription.id))
          .run();
      } catch {
        // Ignore bookkeeping errors.
      }
      this.appendLog({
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

  private async deliverWebhook(
    webhook: WebhookRow,
    payload: NotificationPayloadDto,
  ): Promise<NotificationDeliveryDto> {
    try {
      const headers = this.readWebhookHeaders(webhook.id);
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
      this.appendLog({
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
      const message = errorMessage(error);
      this.appendLog({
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

  private dedupKey(input: NotificationDispatchInput): string {
    const urgent =
      input.event !== "test" && QUIET_HOURS_BYPASS_EVENTS.has(input.event);
    const parts = [
      input.event,
      input.threadId ?? "",
      urgent ? input.approvalId ?? "" : "",
      urgent ? input.runId ?? "" : "",
      input.title.trim(),
      input.body.trim(),
    ];
    return createHash("sha256").update(parts.join("\u0000")).digest("hex");
  }

  private isDuplicateWithinWindow(key: string, windowMinutes: number): boolean {
    if (windowMinutes <= 0) return false;
    const row = this.db
      .select()
      .from(notificationDedups)
      .where(eq(notificationDedups.key, key))
      .get();
    if (!row) return false;
    return this.nowMs() - row.lastDispatchedAt < windowMinutes * 60_000;
  }

  private markDispatched(key: string): void {
    const now = this.nowMs();
    this.db
      .delete(notificationDedups)
      .where(lt(notificationDedups.updatedAt, now - 7 * 86_400_000))
      .run();
    this.db
      .insert(notificationDedups)
      .values({ key, lastDispatchedAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: notificationDedups.key,
        set: { lastDispatchedAt: now, updatedAt: now },
      })
      .run();
  }

  /**
   * Dispatches a notification to all configured channels. Failures are logged
   * and returned in the result; this method never rejects.
   */
  async dispatch(
    input: NotificationDispatchInput,
  ): Promise<NotificationTestResponse> {
    const payload = this.buildPayload(input);
    const deliveries: NotificationDeliveryDto[] = [];
    try {
      if (input.event !== "test") {
        const settings = this.getSettingsRow();
        if (!settings.enabled || !this.eventEnabled(settings, input.event)) {
          return { ok: true, deliveries, sent: 0, failed: 0 };
        }
        if (
          settings.quietHoursEnabled &&
          !QUIET_HOURS_BYPASS_EVENTS.has(input.event) &&
          isWithinQuietHours(
            this.clock(),
            this.getOwnerTimezone(),
            settings.quietStart,
            settings.quietEnd,
          )
        ) {
          return { ok: true, deliveries, sent: 0, failed: 0 };
        }
        if (settings.dedupWindowMinutes > 0) {
          const key = this.dedupKey(input);
          if (this.isDuplicateWithinWindow(key, settings.dedupWindowMinutes)) {
            return { ok: true, deliveries, sent: 0, failed: 0 };
          }
          this.markDispatched(key);
        }
        if (settings.webPushEnabled) {
          const subscriptions = this.db
            .select()
            .from(pushSubscriptions)
            .where(eq(pushSubscriptions.enabled, true))
            .all();
          const results = await Promise.all(
            subscriptions.map((subscription) =>
              this.deliverPush(subscription, payload),
            ),
          );
          deliveries.push(...results);
        }
        if (settings.webhookEnabled) {
          const webhooks = this.db
            .select()
            .from(notificationWebhooks)
            .where(eq(notificationWebhooks.enabled, true))
            .all();
          const results = await Promise.all(
            webhooks.map((webhook) => this.deliverWebhook(webhook, payload)),
          );
          deliveries.push(...results);
        }
      } else {
        const subscriptions = this.db
          .select()
          .from(pushSubscriptions)
          .where(eq(pushSubscriptions.enabled, true))
          .all();
        const webhooks = this.db
          .select()
          .from(notificationWebhooks)
          .where(eq(notificationWebhooks.enabled, true))
          .all();
        const results = await Promise.all([
          ...subscriptions.map((subscription) =>
            this.deliverPush(subscription, payload),
          ),
          ...webhooks.map((webhook) => this.deliverWebhook(webhook, payload)),
        ]);
        deliveries.push(...results);
      }
    } catch (error) {
      // Even unexpected internal failures must not propagate to callers.
      this.appendLog({
        channel: "webhook",
        event: input.event,
        target: "internal",
        status: "failed",
        error: errorMessage(error),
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
    const rows = subscriptionId
      ? this.db
          .select()
          .from(pushSubscriptions)
          .where(eq(pushSubscriptions.id, subscriptionId))
          .all()
      : this.db
          .select()
          .from(pushSubscriptions)
          .where(eq(pushSubscriptions.enabled, true))
          .all();
    if (subscriptionId && rows.length === 0) {
      throw new AppError(
        404,
        "SUBSCRIPTION_NOT_FOUND",
        `Push subscription ${subscriptionId} was not found`,
      );
    }
    const payload = this.buildPayload({
      event: "test",
      title: "Muse Local test notification",
      body: "Web Push is connected. You will be notified about Approvals, Takeover and Run updates.",
      deepLink: "/threads/main",
      threadId: "main",
    });
    const deliveries = await Promise.all(
      rows.map((subscription) => this.deliverPush(subscription, payload)),
    );
    const sent = deliveries.filter((delivery) => delivery.ok).length;
    const failed = deliveries.length - sent;
    return { ok: failed === 0, deliveries, sent, failed };
  }

  async sendTestWebhook(webhookId: string): Promise<WebhookTestResponse> {
    const webhook = this.db
      .select()
      .from(notificationWebhooks)
      .where(eq(notificationWebhooks.id, webhookId))
      .get();
    if (!webhook) {
      throw new AppError(
        404,
        "WEBHOOK_NOT_FOUND",
        `Webhook ${webhookId} was not found`,
      );
    }
    const payload = this.buildPayload({
      event: "test",
      title: "Muse Local test notification",
      body: "Your webhook is connected to Muse Local notifications.",
      deepLink: "/threads/main",
      threadId: "main",
    });
    const delivery = await this.deliverWebhook(webhook, payload);
    return {
      ok: delivery.ok,
      statusCode: delivery.statusCode,
      error: delivery.error,
      delivery,
    };
  }

  // --- Convenience event builders ----------------------------------------

  async notifyApprovalCreated(approval: ApprovalDto): Promise<NotificationTestResponse> {
    const body = `${approval.actionKind} ${approval.target} ${approval.method} is waiting for your decision.`;
    return this.dispatch({
      event: "approval_created",
      title: "Approval needed",
      body,
      deepLink: buildApprovalDeepLink(approval),
      threadId: approval.threadId,
      runId: approval.runId,
      approvalId: approval.id,
      actionKind: approval.actionKind,
      target: approval.target,
      method: approval.method,
    });
  }

  async notifyWaitingTakeover(input: {
    runId: string;
    threadId: string;
  }): Promise<NotificationTestResponse> {
    return this.dispatch({
      event: "waiting_takeover",
      title: "Takeover requested",
      body: "Muse needs your help in the Live Browser to finish this Run.",
      deepLink: buildThreadDeepLink({
        threadId: input.threadId,
        runId: input.runId,
      }),
      threadId: input.threadId,
      runId: input.runId,
      approvalId: null,
    });
  }

  async notifyBudgetExceeded(input: {
    runId: string;
    threadId: string;
    message: string;
  }): Promise<NotificationTestResponse> {
    return this.dispatch({
      event: "budget_exceeded",
      title: "Budget limit reached",
      body: input.message,
      deepLink: buildThreadDeepLink({
        threadId: input.threadId,
        runId: input.runId,
      }),
      threadId: input.threadId,
      runId: input.runId,
      approvalId: null,
    });
  }

  async notifyRunCompleted(input: {
    runId: string;
    threadId: string;
    summary?: string | null;
    routineId?: string | null;
    routineName?: string | null;
    runKind?: RunKind;
  }): Promise<NotificationTestResponse> {
    const summary = input.summary?.trim();
    const background =
      Boolean(input.routineId) ||
      input.runKind === "routine" ||
      input.runKind === "heartbeat";
    if (background && isNoActionSummary(summary)) {
      return { ok: true, deliveries: [], sent: 0, failed: 0 };
    }
    const hasSummary = Boolean(summary && summary.length > 0);
    if (input.routineId) {
      const routineLabel = input.routineName?.trim() || input.routineId;
      return this.dispatch({
        event: "run_completed",
        title: "Routine completed",
        body: hasSummary
          ? `Routine “${routineLabel}” finished: ${summary!.slice(0, 220)}`
          : `Routine “${routineLabel}” finished.`,
        deepLink: buildThreadDeepLink({
          threadId: input.threadId,
          runId: input.runId,
        }),
        threadId: input.threadId,
        runId: input.runId,
        approvalId: null,
      });
    }
    return this.dispatch({
      event: "run_completed",
      title:
        input.runKind === "heartbeat"
          ? "Heartbeat completed"
          : "Run completed",
      body: hasSummary
        ? summary!.slice(0, 240)
        : "Muse finished the background Run.",
      deepLink: buildThreadDeepLink({
        threadId: input.threadId,
        runId: input.runId,
      }),
      threadId: input.threadId,
      runId: input.runId,
      approvalId: null,
    });
  }

  async notifyRoutinePaused(input: {
    routineId: string;
    routineName: string;
    threadId: string;
    reason: string;
    message: string;
  }): Promise<NotificationTestResponse> {
    return this.dispatch({
      event: "routine_paused",
      title: "Routine paused",
      body: `Routine “${input.routineName}” was paused (${input.reason}): ${input.message}`.slice(
        0,
        480,
      ),
      deepLink: `/routines?routine=${encodeURIComponent(input.routineId)}`,
      threadId: input.threadId,
      runId: null,
      approvalId: null,
    });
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
