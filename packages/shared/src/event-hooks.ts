import { z } from "zod";
import { isValidIanaTimeZone } from "./timezone.js";

export const DEFAULT_EVENT_HOOK_CRON = "*/30 * * * *";
export const DEFAULT_EVENT_HOOK_FAILURE_THRESHOLD = 5;
export const MAX_EVENT_HOOK_FAILURE_THRESHOLD = 50;
export const MAX_EVENT_HOOK_NAME_LENGTH = 120;
export const MAX_EVENT_HOOK_URL_LENGTH = 4_096;
export const MAX_EVENT_HOOK_CRON_LENGTH = 120;
export const MAX_EVENT_HOOK_INSTRUCTION_LENGTH = 20_000;
export const MAX_EVENT_HOOK_BODY_LENGTH = 32_768;
export const MAX_EVENT_HOOK_SEEN_IDS = 500;
export const EVENT_HOOK_FETCH_TOOL_NAME = "event_hook_fetch";
export const EVENT_HOOK_POLICY_DOMAIN = "tool.hooks";

export const EVENT_HOOK_METHODS = ["GET", "HEAD", "POST"] as const;
export type EventHookMethod = (typeof EVENT_HOOK_METHODS)[number];

export const EVENT_HOOK_EXTRACT_MODES = [
  "json_items",
  "rss_atom",
  "json_value",
  "text_hash",
] as const;
export type EventHookExtractMode = (typeof EVENT_HOOK_EXTRACT_MODES)[number];

export const EVENT_HOOK_ACTION_MODES = ["run", "notify"] as const;
export type EventHookActionMode = (typeof EVENT_HOOK_ACTION_MODES)[number];

export const EVENT_HOOK_BASELINE_STATUSES = ["unseeded", "seeded"] as const;
export type EventHookBaselineStatus =
  (typeof EVENT_HOOK_BASELINE_STATUSES)[number];

export const EVENT_HOOK_STATUSES = [
  "baseline_seeded",
  "no_change",
  "triggered",
  "waiting_approval",
  "approval_denied",
  "approval_expired",
  "blocked",
  "failed",
] as const;
export type EventHookStatus = (typeof EVENT_HOOK_STATUSES)[number];

export const EVENT_HOOK_PAUSE_REASONS = [
  "owner",
  "consecutive_failures",
  "budget_limit",
] as const;
export type EventHookPauseReason = (typeof EVENT_HOOK_PAUSE_REASONS)[number];

export const EVENT_HOOK_EVENT_KINDS = [
  "baseline_seeded",
  "triggered",
  "failed",
  "blocked",
] as const;
export type EventHookEventKind = (typeof EVENT_HOOK_EVENT_KINDS)[number];

const httpUrlSchema = z
  .string()
  .trim()
  .min(1, "URL is required")
  .max(MAX_EVENT_HOOK_URL_LENGTH, "URL is too long")
  .url("URL must be a valid http or https URL")
  .refine(
    (value) => /^https?:\/\//i.test(value),
    "URL must be a valid http or https URL",
  );

const optionalShortText = (max: number) =>
  z.string().trim().max(max).nullable().optional();

const hookHeadersSchema = z
  .record(
    z.string().trim().min(1).max(100),
    z.string().trim().max(2_000),
  )
  .refine((value) => Object.keys(value).length <= 20, "At most 20 custom headers are allowed")
  .nullable()
  .optional();

const hookTimezoneSchema = z
  .string()
  .trim()
  .min(1, "Timezone is required")
  .max(100, "Timezone is too long")
  .refine(isValidIanaTimeZone, "Timezone must be a valid IANA timezone")
  .nullable()
  .optional();

const failureThresholdSchema = z
  .number()
  .int("Failure threshold must be an integer")
  .min(1, "Failure threshold must be at least 1")
  .max(MAX_EVENT_HOOK_FAILURE_THRESHOLD, "Failure threshold is too large");

export const eventHookCreateRequestSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Event Hook name is required")
    .max(MAX_EVENT_HOOK_NAME_LENGTH, "Event Hook name is too long"),
  url: httpUrlSchema,
  method: z.enum(EVENT_HOOK_METHODS).optional(),
  headers: hookHeadersSchema,
  body: z.string().max(MAX_EVENT_HOOK_BODY_LENGTH).nullable().optional(),
  cronExpression: z
    .string()
    .trim()
    .min(1, "Cron expression is required")
    .max(MAX_EVENT_HOOK_CRON_LENGTH, "Cron expression is too long")
    .optional(),
  schedule: z
    .string()
    .trim()
    .min(1)
    .max(MAX_EVENT_HOOK_CRON_LENGTH)
    .optional(),
  timezone: hookTimezoneSchema,
  extractMode: z.enum(EVENT_HOOK_EXTRACT_MODES).optional(),
  itemsPath: optionalShortText(300),
  idField: optionalShortText(200),
  titleField: optionalShortText(200),
  urlField: optionalShortText(200),
  urlTemplate: optionalShortText(1_000),
  summaryField: optionalShortText(200),
  regexMatch: optionalShortText(500),
  actionMode: z.enum(EVENT_HOOK_ACTION_MODES).optional(),
  instruction: z.string().trim().max(MAX_EVENT_HOOK_INSTRUCTION_LENGTH).optional(),
  threadId: z.string().trim().min(1).max(200).optional(),
  seedOnFirstRun: z.boolean().optional(),
  enabled: z.boolean().optional(),
  failureThreshold: failureThresholdSchema.optional(),
});

export type EventHookCreateRequest = z.infer<typeof eventHookCreateRequestSchema>;

export const eventHookUpdateRequestSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Event Hook name is required")
      .max(MAX_EVENT_HOOK_NAME_LENGTH, "Event Hook name is too long")
      .optional(),
    url: httpUrlSchema.optional(),
    method: z.enum(EVENT_HOOK_METHODS).optional(),
    headers: hookHeadersSchema,
    body: z.string().max(MAX_EVENT_HOOK_BODY_LENGTH).nullable().optional(),
    cronExpression: z
      .string()
      .trim()
      .min(1)
      .max(MAX_EVENT_HOOK_CRON_LENGTH)
      .optional(),
    schedule: z
      .string()
      .trim()
      .min(1)
      .max(MAX_EVENT_HOOK_CRON_LENGTH)
      .optional(),
    timezone: hookTimezoneSchema,
    extractMode: z.enum(EVENT_HOOK_EXTRACT_MODES).optional(),
    itemsPath: optionalShortText(300),
    idField: optionalShortText(200),
    titleField: optionalShortText(200),
    urlField: optionalShortText(200),
    urlTemplate: optionalShortText(1_000),
    summaryField: optionalShortText(200),
    regexMatch: optionalShortText(500),
    actionMode: z.enum(EVENT_HOOK_ACTION_MODES).optional(),
    instruction: z.string().trim().max(MAX_EVENT_HOOK_INSTRUCTION_LENGTH).optional(),
    threadId: z.string().trim().min(1).max(200).optional(),
    seedOnFirstRun: z.boolean().optional(),
    enabled: z.boolean().optional(),
    failureThreshold: failureThresholdSchema.optional(),
    resetBaseline: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((entry) => entry !== undefined), {
    message: "At least one Event Hook field must be provided",
  });

export type EventHookUpdateRequest = z.infer<typeof eventHookUpdateRequestSchema>;

export interface EventHookDetectedItem {
  id: string;
  title: string | null;
  url: string | null;
  summary: string | null;
  publishedAt?: string | null;
}

export interface EventHookDto {
  id: string;
  name: string;
  url: string;
  method: EventHookMethod;
  headerNames: string[];
  body: string | null;
  cronExpression: string;
  timezone: string | null;
  extractMode: EventHookExtractMode;
  itemsPath: string | null;
  idField: string | null;
  titleField: string | null;
  urlField: string | null;
  urlTemplate: string | null;
  summaryField: string | null;
  regexMatch: string | null;
  actionMode: EventHookActionMode;
  instruction: string;
  threadId: string;
  seedOnFirstRun: boolean;
  baselineStatus: EventHookBaselineStatus;
  seenCount: number;
  lastDigest: string | null;
  lastSnapshot: unknown;
  enabled: boolean;
  consecutiveFailures: number;
  failureThreshold: number;
  pausedReason: EventHookPauseReason | null;
  pendingApprovalId: string | null;
  triggerCount: number;
  lastCheckedAt: string | null;
  lastTriggeredAt: string | null;
  lastRunId: string | null;
  lastStatus: EventHookStatus | null;
  lastError: string | null;
  nextCheckAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EventHookEventDto {
  id: number;
  hookId: string;
  kind: EventHookEventKind;
  newItemCount: number;
  items: EventHookDetectedItem[];
  runId: string | null;
  summary: string | null;
  createdAt: string;
}

export interface EventHookCheckResponse {
  hook: EventHookDto;
  outcome: EventHookStatus;
  baselineCount: number;
  newItems: EventHookDetectedItem[];
  runId: string | null;
  approvalId: string | null;
  error: string | null;
}

export interface EventHookListResponse {
  hooks: EventHookDto[];
}

export interface EventHookResponse {
  hook: EventHookDto;
}

export interface EventHookEventsResponse {
  events: EventHookEventDto[];
}

export const EVENT_HOOK_TOOL_NAMES = {
  create: "event_hook_create",
  list: "event_hook_list",
  update: "event_hook_update",
  delete: "event_hook_delete",
  enable: "event_hook_enable",
  pause: "event_hook_pause",
  check: "event_hook_check",
} as const;
