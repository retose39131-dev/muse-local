import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_DELIVERY_STATUSES,
  NOTIFICATION_EVENTS,
  type NotificationChannel,
  type NotificationDeliveryStatus,
  type NotificationEventType,
  type NotificationLogDto,
  type NotificationSettingsDto,
  type PushSubscriptionDto,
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
