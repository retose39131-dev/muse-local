import { z } from "zod";
import { isValidIanaTimeZone } from "./timezone.js";

export const DEFAULT_EVENT_HOOK_CRON = "*/30 * * * *";
export const DEFAULT_EVENT_HOOK_FAILURE_THRESHOLD = 5;
export const MAX_EVENT_HOOK_FAILURE_THRESHOLD = 50;
export const MAX_EVENT_HOOK_NAME_LENGTH = 120;
export const MAX_EVENT_HOOK_URL_LENGTH = 4_096;
export const MAX_EVENT_HOOK_SCRIPT_PATH_LENGTH = 500;
export const MAX_EVENT_HOOK_CRON_LENGTH = 120;
export const MAX_EVENT_HOOK_INSTRUCTION_LENGTH = 20_000;
export const MAX_EVENT_HOOK_BODY_LENGTH = 32_768;
export const MAX_EVENT_HOOK_SEEN_IDS = 500;
export const EVENT_HOOK_FETCH_TOOL_NAME = "event_hook_fetch";
export const EVENT_HOOK_POLICY_DOMAIN = "tool.hooks";

export const EVENT_HOOK_KINDS = ["http", "script"] as const;
export type EventHookKind = (typeof EVENT_HOOK_KINDS)[number];

export const EVENT_HOOK_SCRIPT_COMMANDS = ["node", "python3", "bash"] as const;
export type EventHookScriptCommand =
  (typeof EVENT_HOOK_SCRIPT_COMMANDS)[number];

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
  "completed",
] as const;
export type EventHookPauseReason = (typeof EVENT_HOOK_PAUSE_REASONS)[number];

export const EVENT_HOOK_EVENT_KINDS = [
  "baseline_seeded",
  "triggered",
  "failed",
  "blocked",
] as const;
export type EventHookEventKind = (typeof EVENT_HOOK_EVENT_KINDS)[number];

export const EVENT_HOOK_DRY_RUN_DECISIONS = [
  "silent",
  "wake",
  "baseline_seeded",
  "waiting_approval",
  "blocked",
  "failed",
] as const;
export type EventHookDryRunDecision =
  (typeof EVENT_HOOK_DRY_RUN_DECISIONS)[number];

// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const INVALID_SCRIPT_PATH_MESSAGE =
  "Script path must be a safe relative workspace path without '..', leading '/', backslashes, or control characters";

const httpUrlCheckSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_EVENT_HOOK_URL_LENGTH)
  .url()
  .refine((value) => /^https?:\/\//i.test(value));

export function isValidEventHookHttpUrl(value: string): boolean {
  return httpUrlCheckSchema.safeParse(value).success;
}

export function isSafeEventHookScriptPath(value: string): boolean {
  if (typeof value !== "string") return false;
  if (CONTROL_CHAR_RE.test(value)) return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_EVENT_HOOK_SCRIPT_PATH_LENGTH) {
    return false;
  }
  if (
    trimmed.startsWith("/") ||
    trimmed.startsWith("~") ||
    trimmed.startsWith("-") ||
    trimmed.includes("\\")
  ) {
    return false;
  }
  const segments = trimmed.split("/");
  if (segments.length === 0) return false;
  for (const segment of segments) {
    if (!segment || segment === "." || segment === "..") return false;
  }
  return true;
}

const optionalUrlSchema = z
  .string()
  .trim()
  .max(MAX_EVENT_HOOK_URL_LENGTH, "URL is too long")
  .nullable()
  .optional();

const optionalScriptPathSchema = z
  .string()
  .max(MAX_EVENT_HOOK_SCRIPT_PATH_LENGTH, "Script path is too long")
  .nullable()
  .optional();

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

export const eventHookCreateRequestSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Event Hook name is required")
      .max(MAX_EVENT_HOOK_NAME_LENGTH, "Event Hook name is too long"),
    kind: z.enum(EVENT_HOOK_KINDS).optional(),
    url: optionalUrlSchema,
    scriptPath: optionalScriptPathSchema,
    scriptCommand: z.enum(EVENT_HOOK_SCRIPT_COMMANDS).nullable().optional(),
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
    disableAfterRun: z.boolean().optional(),
    enabled: z.boolean().optional(),
    failureThreshold: failureThresholdSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const kind = value.kind ?? "http";
    const rawUrl = typeof value.url === "string" ? value.url.trim() : "";
    const rawScriptPath =
      typeof value.scriptPath === "string" ? value.scriptPath : "";

    if (kind === "script") {
      if (!rawScriptPath.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["scriptPath"],
          message: "Script path is required for script Event Hooks",
        });
      } else if (!isSafeEventHookScriptPath(rawScriptPath)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["scriptPath"],
          message: INVALID_SCRIPT_PATH_MESSAGE,
        });
      }
      if (rawUrl.length > 0 && !isValidEventHookHttpUrl(rawUrl)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["url"],
          message: "URL must be a valid http or https URL",
        });
      }
      return;
    }

    if (!rawUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["url"],
        message: "URL is required",
      });
    } else if (!isValidEventHookHttpUrl(rawUrl)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["url"],
        message: "URL must be a valid http or https URL",
      });
    }
    if (
      rawScriptPath.trim().length > 0 &&
      !isSafeEventHookScriptPath(rawScriptPath)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["scriptPath"],
        message: INVALID_SCRIPT_PATH_MESSAGE,
      });
    }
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
    kind: z.enum(EVENT_HOOK_KINDS).optional(),
    url: optionalUrlSchema,
    scriptPath: optionalScriptPathSchema,
    scriptCommand: z.enum(EVENT_HOOK_SCRIPT_COMMANDS).nullable().optional(),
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
    disableAfterRun: z.boolean().optional(),
    enabled: z.boolean().optional(),
    failureThreshold: failureThresholdSchema.optional(),
    resetBaseline: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (!Object.values(value).some((entry) => entry !== undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "At least one Event Hook field must be provided",
      });
      return;
    }
    if (typeof value.url === "string") {
      const trimmedUrl = value.url.trim();
      if (trimmedUrl.length > 0 && !isValidEventHookHttpUrl(trimmedUrl)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["url"],
          message: "URL must be a valid http or https URL",
        });
      } else if (trimmedUrl.length === 0 && value.kind === "http") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["url"],
          message: "URL is required",
        });
      }
    } else if (value.url === null && value.kind === "http") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["url"],
        message: "URL is required",
      });
    }

    if (typeof value.scriptPath === "string") {
      if (value.scriptPath.trim().length > 0) {
        if (!isSafeEventHookScriptPath(value.scriptPath)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["scriptPath"],
            message: INVALID_SCRIPT_PATH_MESSAGE,
          });
        }
      } else if (value.kind === "script") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["scriptPath"],
          message: "Script path is required for script Event Hooks",
        });
      }
    } else if (value.scriptPath === null && value.kind === "script") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["scriptPath"],
        message: "Script path is required for script Event Hooks",
      });
    }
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
  kind: EventHookKind;
  url: string;
  scriptPath: string | null;
  scriptCommand: EventHookScriptCommand | null;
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
  disableAfterRun: boolean;
  baselineStatus: EventHookBaselineStatus;
  seenCount: number;
  lastDigest: string | null;
  lastSnapshot: unknown;
  enabled: boolean;
  consecutiveFailures: number;
  failureThreshold: number;
  pausedReason: EventHookPauseReason | null;
  backoffUntil: string | null;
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

export interface EventHookDryRunResponse {
  hook: EventHookDto;
  dryRun: true;
  decision: EventHookDryRunDecision;
  outcome: EventHookStatus;
  baselineCount: number;
  items: EventHookDetectedItem[];
  newItems: EventHookDetectedItem[];
  summary: string | null;
  stdout?: string | null;
  stderr?: string | null;
  statePreview?: unknown;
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
  dryRun: "event_hook_dry_run",
} as const;
