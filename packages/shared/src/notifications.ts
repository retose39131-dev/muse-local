import { z } from "zod";

export const NOTIFICATION_EVENTS = [
  "approval_created",
  "waiting_takeover",
  "budget_exceeded",
  "run_completed",
  "routine_paused",
] as const;

export type NotificationEventType = (typeof NOTIFICATION_EVENTS)[number];

export const NOTIFICATION_CHANNELS = ["web_push", "webhook"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_DELIVERY_STATUSES = [
  "sent",
  "failed",
  "skipped",
] as const;
export type NotificationDeliveryStatus =
  (typeof NOTIFICATION_DELIVERY_STATUSES)[number];

const eventPreferenceShape = {
  approvalCreated: z.boolean().optional(),
  waitingTakeover: z.boolean().optional(),
  budgetExceeded: z.boolean().optional(),
  runCompleted: z.boolean().optional(),
  routinePaused: z.boolean().optional(),
};

const clockTimeSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must use HH:MM (00:00-23:59)");

export const notificationSettingsUpdateRequestSchema = z
  .object({
    enabled: z.boolean().optional(),
    webPushEnabled: z.boolean().optional(),
    webhookEnabled: z.boolean().optional(),
    events: z.object(eventPreferenceShape).optional(),
    quietHoursEnabled: z.boolean().optional(),
    quietStart: clockTimeSchema.optional(),
    quietEnd: clockTimeSchema.optional(),
    dedupWindowMinutes: z.number().int().min(0).max(1440).optional(),
  })
  .refine(
    (value) =>
      value.enabled !== undefined ||
      value.webPushEnabled !== undefined ||
      value.webhookEnabled !== undefined ||
      value.events !== undefined ||
      value.quietHoursEnabled !== undefined ||
      value.quietStart !== undefined ||
      value.quietEnd !== undefined ||
      value.dedupWindowMinutes !== undefined,
    { message: "At least one notification setting must be provided" },
  );

export type NotificationSettingsUpdateRequest = z.infer<
  typeof notificationSettingsUpdateRequestSchema
>;

export interface NotificationEventPreferencesDto {
  approvalCreated: boolean;
  waitingTakeover: boolean;
  budgetExceeded: boolean;
  runCompleted: boolean;
  routinePaused: boolean;
}

export interface NotificationSettingsDto {
  enabled: boolean;
  webPushEnabled: boolean;
  webhookEnabled: boolean;
  events: NotificationEventPreferencesDto;
  quietHoursEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  dedupWindowMinutes: number;
  updatedAt: string;
}

export interface NotificationSettingsResponse {
  settings: NotificationSettingsDto;
  vapidPublicKey: string;
}

export interface VapidPublicKeyResponse {
  vapidPublicKey: string;
}

const pushKeySchema = z
  .string()
  .trim()
  .min(1, "Push subscription key is required")
  .max(1024);

export const pushSubscriptionRequestSchema = z.object({
  endpoint: z.string().trim().url("Push endpoint must be a valid URL").max(2048),
  keys: z.object({
    p256dh: pushKeySchema,
    auth: pushKeySchema,
  }),
  expirationTime: z.number().finite().nullable().optional(),
  userAgent: z.string().max(500).optional(),
});

export type PushSubscriptionRequest = z.infer<
  typeof pushSubscriptionRequestSchema
>;

export const pushSubscriptionUpdateRequestSchema = z
  .object({
    enabled: z.boolean(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });

export type PushSubscriptionUpdateRequest = z.infer<
  typeof pushSubscriptionUpdateRequestSchema
>;

export interface PushSubscriptionDto {
  id: string;
  endpoint: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PushSubscriptionListResponse {
  subscriptions: PushSubscriptionDto[];
}

export interface PushSubscriptionResponse {
  subscription: PushSubscriptionDto;
}

export const pushSubscriptionUnsubscribeRequestSchema = z
  .object({
    id: z.string().trim().min(1).optional(),
    endpoint: z.string().trim().url().max(2048).optional(),
  })
  .refine((value) => Boolean(value.id || value.endpoint), {
    message: "Either id or endpoint is required",
  });

export type PushSubscriptionUnsubscribeRequest = z.infer<
  typeof pushSubscriptionUnsubscribeRequestSchema
>;

const webhookHeaderMapSchema = z
  .record(
    z
      .string()
      .trim()
      .min(1)
      .max(200)
      .regex(/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/, "Invalid HTTP header name"),
    z.string().max(4000),
  )
  .refine((value) => Object.keys(value).length <= 50, {
    message: "At most 50 custom headers are supported",
  });

const webhookUrlSchema = z
  .string()
  .trim()
  .url("Webhook URL must be a valid URL")
  .max(2048)
  .refine(
    (value) => /^https?:\/\//i.test(value),
    "Webhook URL must use http or https",
  );

export const webhookCreateRequestSchema = z.object({
  name: z.string().trim().min(1, "Webhook name is required").max(120),
  url: webhookUrlSchema,
  enabled: z.boolean().optional(),
  template: z.string().max(10_000).nullable().optional(),
  headers: webhookHeaderMapSchema.optional(),
});

export type WebhookCreateRequest = z.infer<typeof webhookCreateRequestSchema>;

export const webhookUpdateRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    url: webhookUrlSchema.optional(),
    enabled: z.boolean().optional(),
    template: z.string().max(10_000).nullable().optional(),
    headers: webhookHeaderMapSchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });

export type WebhookUpdateRequest = z.infer<typeof webhookUpdateRequestSchema>;

export interface WebhookDto {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  template: string | null;
  headerNames: string[];
  createdAt: string;
  updatedAt: string;
}

export interface WebhookListResponse {
  webhooks: WebhookDto[];
}

export interface WebhookResponse {
  webhook: WebhookDto;
}

export interface NotificationPayloadDto {
  event: NotificationEventType | "test";
  title: string;
  body: string;
  deepLink: string;
  threadId: string | null;
  runId: string | null;
  approvalId: string | null;
  createdAt: string;
}

export interface NotificationDeliveryDto {
  channel: NotificationChannel;
  target: string;
  ok: boolean;
  statusCode: number | null;
  error: string | null;
}

export interface NotificationTestResponse {
  ok: boolean;
  deliveries: NotificationDeliveryDto[];
  sent: number;
  failed: number;
}

export interface WebhookTestResponse {
  ok: boolean;
  statusCode: number | null;
  error: string | null;
  delivery: NotificationDeliveryDto | null;
}

export interface NotificationLogDto {
  id: number;
  channel: NotificationChannel;
  event: NotificationEventType | "test";
  target: string;
  status: NotificationDeliveryStatus;
  statusCode: number | null;
  error: string | null;
  deepLink: string | null;
  threadId: string | null;
  runId: string | null;
  approvalId: string | null;
  createdAt: string;
}

export interface NotificationLogListResponse {
  logs: NotificationLogDto[];
}
