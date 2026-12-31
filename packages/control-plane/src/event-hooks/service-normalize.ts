import { randomUUID } from "node:crypto";
import {
  DEFAULT_EVENT_HOOK_CRON,
  DEFAULT_EVENT_HOOK_FAILURE_THRESHOLD,
  MAIN_THREAD_ID,
  type EventHookCreateRequest,
  type EventHookKind,
  type EventHookScriptCommand,
  type EventHookUpdateRequest,
} from "@muse/shared";
import type { eventHooks } from "../db/schema.js";
import { AppError } from "../errors.js";
import {
  computeNextRunAt,
  resolveRoutineTimezone,
  validateTimezone,
} from "../routines/routine-schedule-time.js";
import { assertValidHookUrlSyntax } from "./fetcher.js";
import type { EventHookRow } from "./mapper.js";
import {
  assertSafeScriptPath,
  resolveScriptInterpreter,
} from "./script-runner.js";

const NESTED_QUANTIFIER_RE =
  /\([^)]*(?:\+|\*|\{\d*,\d*\})[^)]*\)\s*(?:\+|\*|\{\d*,\d*\})/;

export function validateEventHookRegex(
  pattern: string | null | undefined,
): string | null {
  if (!pattern || !pattern.trim()) return null;
  const trimmed = pattern.trim();
  if (NESTED_QUANTIFIER_RE.test(trimmed)) {
    throw new AppError(
      400,
      "INVALID_REGEX",
      "regexMatch pattern contains unsupported nested quantifiers",
    );
  }
  try {
    new RegExp(trimmed, "g");
    return trimmed;
  } catch (error) {
    throw new AppError(
      400,
      "INVALID_REGEX",
      `Invalid regexMatch pattern: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export function resolveValidatedEventHookTarget(input: {
  kind: EventHookKind;
  url: string | null | undefined;
  scriptPath: string | null | undefined;
  scriptCommand: EventHookScriptCommand | null | undefined;
}): {
  url: string;
  scriptPath: string | null;
  scriptCommand: EventHookScriptCommand | null;
} {
  const rawUrl = typeof input.url === "string" ? input.url.trim() : "";
  if (input.kind === "script") {
    const safeScriptPath = assertSafeScriptPath(input.scriptPath);
    resolveScriptInterpreter(safeScriptPath, input.scriptCommand ?? null);
    const validatedUrl = rawUrl
      ? assertValidHookUrlSyntax(rawUrl).toString()
      : "";
    return {
      url: validatedUrl,
      scriptPath: safeScriptPath,
      scriptCommand: input.scriptCommand ?? null,
    };
  }
  if (!rawUrl) {
    throw new AppError(400, "INVALID_URL", "Event Hook URL is required");
  }
  const validatedUrl = assertValidHookUrlSyntax(rawUrl).toString();
  return {
    url: validatedUrl,
    scriptPath: null,
    scriptCommand: null,
  };
}

export interface EventHookCreateContext {
  now: Date;
  ownerTimezone: () => string;
  assertThreadExists: (threadId: string) => void;
  writeHeaders: (
    hookId: string,
    headers: Record<string, string> | null,
  ) => string | null;
}

export function buildEventHookCreateRow(
  input: EventHookCreateRequest,
  context: EventHookCreateContext,
): EventHookRow {
  const now = context.now;
  const nowMs = now.getTime();
  const kind: EventHookKind = input.kind ?? "http";
  const target = resolveValidatedEventHookTarget({
    kind,
    url: input.url,
    scriptPath: input.scriptPath,
    scriptCommand: input.scriptCommand,
  });
  const cronExpression = (
    input.cronExpression ??
    input.schedule ??
    DEFAULT_EVENT_HOOK_CRON
  ).trim();
  let timezone: string | null = null;
  if (input.timezone !== undefined && input.timezone !== null) {
    validateTimezone(input.timezone);
    timezone = input.timezone.trim();
  }
  const nextCheckAt = computeNextRunAt(
    cronExpression,
    now,
    resolveRoutineTimezone(timezone, context.ownerTimezone()),
  );
  const threadId = input.threadId?.trim() || MAIN_THREAD_ID;
  context.assertThreadExists(threadId);
  const regexMatch = validateEventHookRegex(input.regexMatch);
  const enabled = input.enabled ?? true;
  const id = randomUUID();
  const headerNamesJson = context.writeHeaders(id, input.headers ?? null);
  return {
    id,
    name: input.name.trim(),
    kind,
    url: target.url,
    scriptPath: target.scriptPath,
    scriptCommand: target.scriptCommand,
    method: input.method ?? "GET",
    headers: headerNamesJson,
    body: input.body ?? null,
    cronExpression,
    timezone,
    extractMode: input.extractMode ?? "json_items",
    itemsPath: input.itemsPath?.trim() || null,
    idField: input.idField?.trim() || null,
    titleField: input.titleField?.trim() || null,
    urlField: input.urlField?.trim() || null,
    urlTemplate: input.urlTemplate?.trim() || null,
    summaryField: input.summaryField?.trim() || null,
    regexMatch,
    actionMode: input.actionMode ?? "run",
    instruction: input.instruction?.trim() ?? "",
    threadId,
    seedOnFirstRun: input.seedOnFirstRun ?? true,
    disableAfterRun: input.disableAfterRun ?? false,
    baselineStatus: "unseeded",
    seenIds: "[]",
    lastDigest: null,
    lastSnapshot: null,
    enabled,
    consecutiveFailures: 0,
    failureThreshold:
      input.failureThreshold ?? DEFAULT_EVENT_HOOK_FAILURE_THRESHOLD,
    pausedReason: enabled ? null : "owner",
    backoffUntil: null,
    pendingApprovalId: null,
    triggerCount: 0,
    lastCheckedAt: null,
    lastTriggeredAt: null,
    lastRunId: null,
    lastStatus: null,
    lastError: null,
    nextCheckAt,
    createdAt: nowMs,
    updatedAt: nowMs,
  };
}

export interface EventHookUpdateContext {
  id: string;
  now: Date;
  ownerTimezone: () => string;
  assertThreadExists: (threadId: string) => void;
  writeHeaders: (
    hookId: string,
    headers: Record<string, string> | null,
  ) => string | null;
}

export type EventHookUpdateValues = Partial<typeof eventHooks.$inferInsert>;

export interface EventHookUpdateDraft {
  values: EventHookUpdateValues;
  staleApprovalId: string | null;
  shouldCleanScriptState: boolean;
}

export function buildEventHookUpdateDraft(
  existing: EventHookRow,
  input: EventHookUpdateRequest,
  context: EventHookUpdateContext,
): EventHookUpdateDraft {
  const now = context.now;
  const nowMs = now.getTime();
  const nextKind: EventHookKind =
    input.kind ?? (existing.kind === "script" ? "script" : "http");
  const rawNextUrl = input.url !== undefined ? input.url : existing.url;
  const rawNextScriptPath =
    input.scriptPath !== undefined ? input.scriptPath : existing.scriptPath;
  const rawNextScriptCommand =
    input.scriptCommand !== undefined
      ? input.scriptCommand
      : (existing.scriptCommand as EventHookScriptCommand | null);
  const target = resolveValidatedEventHookTarget({
    kind: nextKind,
    url: rawNextUrl,
    scriptPath: rawNextScriptPath,
    scriptCommand: rawNextScriptCommand,
  });
  const nextMethod = input.method ?? existing.method;
  const nextCron = (
    input.cronExpression ??
    input.schedule ??
    existing.cronExpression
  ).trim();
  let nextTimezone = existing.timezone;
  if (input.timezone !== undefined) {
    if (input.timezone === null) {
      nextTimezone = null;
    } else {
      validateTimezone(input.timezone);
      nextTimezone = input.timezone.trim();
    }
  }
  const nextCheckAt = computeNextRunAt(
    nextCron,
    now,
    resolveRoutineTimezone(nextTimezone, context.ownerTimezone()),
  );
  const nextThreadId = input.threadId?.trim() || existing.threadId;
  if (nextThreadId !== existing.threadId) context.assertThreadExists(nextThreadId);
  const nextRegex =
    input.regexMatch !== undefined
      ? validateEventHookRegex(input.regexMatch)
      : existing.regexMatch;
  const nextEnabled = input.enabled ?? existing.enabled;
  const nextBody = input.body !== undefined ? input.body : existing.body;
  const headersChanged = input.headers !== undefined;
  const nextHeadersJson = headersChanged
    ? context.writeHeaders(context.id, input.headers ?? null)
    : existing.headers;
  const targetChanged =
    nextKind !== existing.kind ||
    target.url !== existing.url ||
    target.scriptPath !== existing.scriptPath ||
    target.scriptCommand !== existing.scriptCommand;
  const reset = input.resetBaseline === true || targetChanged;
  const shouldClearBackoff =
    (!existing.enabled && nextEnabled) || input.resetBaseline === true;
  const shouldCleanScriptState =
    input.resetBaseline === true || target.scriptPath !== existing.scriptPath;
  const invalidatePendingApproval =
    existing.pendingApprovalId !== null &&
    (targetChanged ||
      nextMethod !== existing.method ||
      headersChanged ||
      nextBody !== existing.body ||
      !nextEnabled);
  const staleApprovalId = invalidatePendingApproval
    ? existing.pendingApprovalId
    : null;
  const opt = (val: string | null | undefined, cur: string | null) =>
    val !== undefined ? val?.trim() || null : cur;

  return {
    values: {
      name: input.name !== undefined ? input.name.trim() : existing.name,
      kind: nextKind,
      url: target.url,
      scriptPath: target.scriptPath,
      scriptCommand: target.scriptCommand,
      method: nextMethod,
      headers: nextHeadersJson,
      body: nextBody,
      cronExpression: nextCron,
      timezone: nextTimezone,
      extractMode: input.extractMode ?? existing.extractMode,
      itemsPath: opt(input.itemsPath, existing.itemsPath),
      idField: opt(input.idField, existing.idField),
      titleField: opt(input.titleField, existing.titleField),
      urlField: opt(input.urlField, existing.urlField),
      urlTemplate: opt(input.urlTemplate, existing.urlTemplate),
      summaryField: opt(input.summaryField, existing.summaryField),
      regexMatch: nextRegex,
      actionMode: input.actionMode ?? existing.actionMode,
      instruction:
        input.instruction !== undefined
          ? input.instruction.trim()
          : existing.instruction,
      threadId: nextThreadId,
      seedOnFirstRun: input.seedOnFirstRun ?? existing.seedOnFirstRun,
      disableAfterRun: input.disableAfterRun ?? existing.disableAfterRun,
      failureThreshold: input.failureThreshold ?? existing.failureThreshold,
      enabled: nextEnabled,
      pausedReason: nextEnabled ? null : existing.pausedReason ?? "owner",
      ...(shouldClearBackoff ? { backoffUntil: null } : {}),
      ...(invalidatePendingApproval ? { pendingApprovalId: null } : {}),
      ...(reset
        ? {
            baselineStatus: "unseeded",
            seenIds: "[]",
            lastDigest: null,
            lastSnapshot: null,
          }
        : {}),
      nextCheckAt,
      updatedAt: nowMs,
    },
    staleApprovalId,
    shouldCleanScriptState,
  };
}
