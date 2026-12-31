import {
  EVENT_HOOK_ACTION_MODES,
  EVENT_HOOK_BASELINE_STATUSES,
  EVENT_HOOK_EVENT_KINDS,
  EVENT_HOOK_EXTRACT_MODES,
  EVENT_HOOK_KINDS,
  EVENT_HOOK_METHODS,
  EVENT_HOOK_PAUSE_REASONS,
  EVENT_HOOK_POLICY_DOMAIN,
  EVENT_HOOK_SCRIPT_COMMANDS,
  EVENT_HOOK_STATUSES,
  type EventHookActionMode,
  type EventHookBaselineStatus,
  type EventHookDetectedItem,
  type EventHookDto,
  type EventHookEventDto,
  type EventHookEventKind,
  type EventHookExtractMode,
  type EventHookKind,
  type EventHookMethod,
  type EventHookPauseReason,
  type EventHookScriptCommand,
  type EventHookStatus,
} from "@muse/shared";
import type { eventHookEvents, eventHooks } from "../db/schema.js";
import { formatEventHookSourceName } from "../sentinel/approval-provenance.js";
import type { SentinelAction } from "../sentinel/policy.js";

export type EventHookRow = typeof eventHooks.$inferSelect;
export type EventHookEventRow = typeof eventHookEvents.$inferSelect;

function pickEnum<T extends string>(
  value: string | null | undefined,
  allowed: readonly T[],
  fallback: T,
): T {
  return value && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function pickNullableEnum<T extends string>(
  value: string | null | undefined,
  allowed: readonly T[],
): T | null {
  return value && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

export function parseSeenIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((entry): entry is string => typeof entry === "string");
    }
  } catch {
    // Ignore malformed stored cursor state.
  }
  return [];
}

export function parseHookHeaderNames(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
    }
    if (parsed && typeof parsed === "object") {
      return Object.keys(parsed as Record<string, unknown>);
    }
  } catch {
    // Ignore malformed stored header metadata.
  }
  return [];
}

function parseJsonOrNull(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export function toEventHookDto(row: EventHookRow): EventHookDto {
  const seenIds = parseSeenIds(row.seenIds);
  return {
    id: row.id,
    name: row.name,
    kind: pickEnum<EventHookKind>(row.kind, EVENT_HOOK_KINDS, "http"),
    url: row.url,
    scriptPath: row.scriptPath,
    scriptCommand: pickNullableEnum<EventHookScriptCommand>(
      row.scriptCommand,
      EVENT_HOOK_SCRIPT_COMMANDS,
    ),
    method: pickEnum<EventHookMethod>(row.method, EVENT_HOOK_METHODS, "GET"),
    headerNames: parseHookHeaderNames(row.headers),
    body: row.body,
    cronExpression: row.cronExpression,
    timezone: row.timezone,
    extractMode: pickEnum<EventHookExtractMode>(
      row.extractMode,
      EVENT_HOOK_EXTRACT_MODES,
      "json_items",
    ),
    itemsPath: row.itemsPath,
    idField: row.idField,
    titleField: row.titleField,
    urlField: row.urlField,
    urlTemplate: row.urlTemplate,
    summaryField: row.summaryField,
    regexMatch: row.regexMatch,
    actionMode: pickEnum<EventHookActionMode>(
      row.actionMode,
      EVENT_HOOK_ACTION_MODES,
      "run",
    ),
    instruction: row.instruction,
    threadId: row.threadId,
    seedOnFirstRun: row.seedOnFirstRun,
    disableAfterRun: row.disableAfterRun,
    baselineStatus: pickEnum<EventHookBaselineStatus>(
      row.baselineStatus,
      EVENT_HOOK_BASELINE_STATUSES,
      "unseeded",
    ),
    seenCount: seenIds.length,
    lastDigest: row.lastDigest,
    lastSnapshot: parseJsonOrNull(row.lastSnapshot),
    enabled: row.enabled,
    consecutiveFailures: row.consecutiveFailures,
    failureThreshold: row.failureThreshold,
    pausedReason: pickNullableEnum<EventHookPauseReason>(
      row.pausedReason,
      EVENT_HOOK_PAUSE_REASONS,
    ),
    backoffUntil:
      row.backoffUntil !== null ? new Date(row.backoffUntil).toISOString() : null,
    pendingApprovalId: row.pendingApprovalId,
    triggerCount: row.triggerCount,
    lastCheckedAt:
      row.lastCheckedAt !== null ? new Date(row.lastCheckedAt).toISOString() : null,
    lastTriggeredAt:
      row.lastTriggeredAt !== null
        ? new Date(row.lastTriggeredAt).toISOString()
        : null,
    lastRunId: row.lastRunId,
    lastStatus: pickNullableEnum<EventHookStatus>(
      row.lastStatus,
      EVENT_HOOK_STATUSES,
    ),
    lastError: row.lastError,
    nextCheckAt:
      row.nextCheckAt !== null ? new Date(row.nextCheckAt).toISOString() : null,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export function toEventHookEventDto(row: EventHookEventRow): EventHookEventDto {
  let items: EventHookDetectedItem[] = [];
  try {
    const parsed: unknown = JSON.parse(row.items);
    if (Array.isArray(parsed)) {
      items = parsed as EventHookDetectedItem[];
    }
  } catch {
    items = [];
  }
  return {
    id: row.id,
    hookId: row.hookId,
    kind: pickEnum<EventHookEventKind>(
      row.kind,
      EVENT_HOOK_EVENT_KINDS,
      "triggered",
    ),
    newItemCount: row.newItemCount,
    items,
    runId: row.runId,
    summary: row.summary,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

export function buildHookScriptAction(row: EventHookRow): SentinelAction {
  return {
    kind: "tool",
    target: "event_hook_script",
    method: "event_hook_script",
    path: row.scriptPath,
    params: {
      operation: "event_hook_script",
      policyDomain: EVENT_HOOK_POLICY_DOMAIN,
      hookId: row.id,
      eventHookId: row.id,
      eventHookName: formatEventHookSourceName(row.name),
      scriptPath: row.scriptPath,
      scriptCommand: row.scriptCommand,
    },
    access: "write",
    client: "hook",
  };
}

export function buildHookHttpAction(row: EventHookRow): SentinelAction {
  let host = "invalid-url";
  let path: string | null = null;
  try {
    const parsed = new URL(row.url);
    host = parsed.hostname;
    path = `${parsed.pathname}${parsed.search}`;
  } catch {
    // Keep fallback host.
  }
  const method = pickEnum<EventHookMethod>(row.method, EVENT_HOOK_METHODS, "GET");
  return {
    kind: "http",
    target: host,
    method,
    path,
    params: {
      url: row.url,
      operation: "event_hook",
      policyDomain: EVENT_HOOK_POLICY_DOMAIN,
      hookId: row.id,
      eventHookId: row.id,
      eventHookName: formatEventHookSourceName(row.name),
    },
    access: method === "POST" ? "write" : "read",
    client: "hook",
  };
}

export function buildHookAction(row: EventHookRow): SentinelAction {
  return row.kind === "script"
    ? buildHookScriptAction(row)
    : buildHookHttpAction(row);
}
