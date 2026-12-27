import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_DELIVERY_STATUSES,
  NOTIFICATION_EVENTS,
  type ApprovalDto,
  type NotificationChannel,
  type NotificationDeliveryStatus,
  type NotificationEventType,
  type NotificationLogDto,
  type NotificationPayloadDto,
  type NotificationSettingsDto,
  type PushSubscriptionDto,
  type RunKind,
  type WebhookDto,
} from "@muse/shared";
import {
  notificationLogs,
  notificationSettings,
  notificationWebhooks,
  pushSubscriptions,
} from "../db/schema.js";

export type WebhookRow = typeof notificationWebhooks.$inferSelect;
export type SubscriptionRow = typeof pushSubscriptions.$inferSelect;
export type SettingsRow = typeof notificationSettings.$inferSelect;
export type LogRow = typeof notificationLogs.$inferSelect;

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

export function isNotificationEvent(value: string): value is NotificationEventType {
  return (NOTIFICATION_EVENTS as readonly string[]).includes(value);
}

export function isChannel(value: string): value is NotificationChannel {
  return (NOTIFICATION_CHANNELS as readonly string[]).includes(value);
}

export function isDeliveryStatus(
  value: string,
): value is NotificationDeliveryStatus {
  return (NOTIFICATION_DELIVERY_STATUSES as readonly string[]).includes(value);
}

export function toSettingsDto(row: SettingsRow): NotificationSettingsDto {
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

export function toSubscriptionDto(row: SubscriptionRow): PushSubscriptionDto {
  return {
    id: row.id,
    endpoint: row.endpoint,
    enabled: row.enabled,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export function parseHeaderNames(raw: string | null): string[] {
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

export function toWebhookDto(row: WebhookRow): WebhookDto {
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

export function toLogDto(row: LogRow): NotificationLogDto {
  return {
    id: row.id,
    channel: isChannel(row.channel) ? row.channel : "webhook",
    event:
      isNotificationEvent(row.event) || row.event === "test" ? row.event : "test",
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

export function buildApprovalDeepLink(
  approval: Pick<ApprovalDto, "id" | "threadId" | "runId">,
): string {
  if (approval.threadId) {
    return buildThreadDeepLink({
      threadId: approval.threadId,
      runId: approval.runId,
      approvalId: approval.id,
    });
  }
  return `/sentinel?approval=${encodeURIComponent(approval.id)}`;
}

export function interpolateTemplate(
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

export function webhookCompatibleBody(
  payload: NotificationPayloadDto,
): Record<string, unknown> {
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

export function defaultWebhookBody(
  payload: NotificationPayloadDto,
  template: string | null,
): string {
  if (template && template.trim().length > 0) {
    return interpolateTemplate(template, payload);
  }
  return JSON.stringify(webhookCompatibleBody(payload));
}

export function buildNotificationPayload(
  input: NotificationDispatchInput,
  now: Date,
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
    createdAt: now.toISOString(),
  };
}

export function buildApprovalCreatedDispatch(
  approval: ApprovalDto,
): NotificationDispatchInput {
  const body = `${approval.actionKind} ${approval.target} ${approval.method} is waiting for your decision.`;
  return {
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
  };
}

export function buildWaitingTakeoverDispatch(input: {
  runId: string;
  threadId: string;
}): NotificationDispatchInput {
  return {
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
  };
}

export function buildBudgetExceededDispatch(input: {
  runId: string;
  threadId: string;
  message: string;
}): NotificationDispatchInput {
  return {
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
  };
}

export function buildRunCompletedDispatch(input: {
  runId: string;
  threadId: string;
  summary?: string | null;
  routineId?: string | null;
  routineName?: string | null;
  runKind?: RunKind;
}): NotificationDispatchInput {
  const summary = input.summary?.trim();
  const hasSummary = Boolean(summary && summary.length > 0);
  if (input.routineId) {
    const routineLabel = input.routineName?.trim() || input.routineId;
    return {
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
    };
  }
  return {
    event: "run_completed",
    title:
      input.runKind === "heartbeat" ? "Heartbeat completed" : "Run completed",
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
  };
}

export function buildRoutinePausedDispatch(input: {
  routineId: string;
  routineName: string;
  threadId: string;
  reason: string;
  message: string;
}): NotificationDispatchInput {
  return {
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
  };
}
