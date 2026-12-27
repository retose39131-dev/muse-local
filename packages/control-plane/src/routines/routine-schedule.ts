import {
  DEFAULT_OWNER_TIMEZONE,
  DEFAULT_ROUTINE_FAILURE_THRESHOLD,
  ROUTINE_PAUSE_REASONS,
  ROUTINE_SCHEDULE_TYPES,
  isValidIanaTimeZone,
  resolveLocalDateTimeInTimeZone,
  type RoutineCreateRequest,
  type RoutineDto,
  type RoutinePauseReason,
  type RoutineScheduleType,
  type RoutineUpdateRequest,
} from "@muse/shared";
import type { routines } from "../db/schema.js";
import { AppError } from "../errors.js";
import { CronExpressionError, nextCronOccurrence } from "./cron.js";

export type RoutineRow = typeof routines.$inferSelect;

export function isPauseReason(
  value: string | null,
): value is RoutinePauseReason {
  return (
    value !== null &&
    (ROUTINE_PAUSE_REASONS as readonly string[]).includes(value)
  );
}

export function normalizeScheduleType(
  value: string | null,
): RoutineScheduleType {
  return value !== null &&
    (ROUTINE_SCHEDULE_TYPES as readonly string[]).includes(value)
    ? (value as RoutineScheduleType)
    : "cron";
}

export function parseRunAt(raw: string, timeZone: string): number {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "runAt timestamp is required for one-shot Reminders",
    );
  }
  const hasExplicitZone = /(?:[zZ]|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  if (!hasExplicitZone) {
    const local = resolveLocalDateTimeInTimeZone(trimmed, timeZone);
    if (!local) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `runAt must be a valid ISO 8601 timestamp or local datetime in ${timeZone}`,
      );
    }
    return local.getTime();
  }
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "runAt must be a valid ISO 8601 timestamp",
    );
  }
  return parsed;
}

export function validateTimezone(timezone: string | null): void {
  if (timezone !== null && !isValidIanaTimeZone(timezone)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `Invalid IANA timezone: ${timezone}`,
    );
  }
}

export function resolveRoutineTimezone(
  timezone: string | null | undefined,
  ownerTimezone: string | null | undefined,
): string {
  return timezone ?? ownerTimezone ?? DEFAULT_OWNER_TIMEZONE;
}

export function computeNextRunAt(
  cronExpression: string,
  after: Date,
  timezone: string,
): number {
  try {
    const next = nextCronOccurrence(cronExpression, after, timezone);
    if (!next) {
      throw new AppError(
        400,
        "INVALID_CRON",
        "Cron expression never matches a calendar date",
      );
    }
    return next.getTime();
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof CronExpressionError) {
      throw new AppError(400, "INVALID_CRON", error.message);
    }
    throw error;
  }
}

export function resolveEnableNextRunAt(
  row: RoutineRow,
  now: Date,
  timezone: string,
): number {
  if (normalizeScheduleType(row.scheduleType) === "once") {
    if (row.completedAt !== null) {
      throw new AppError(
        400,
        "REMINDER_COMPLETED",
        "Completed Reminders must set a new runAt before re-enabling",
      );
    }
    if (row.runAt === null) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "runAt timestamp is required for one-shot Reminders",
      );
    }
    return row.runAt;
  }
  if (!row.cronExpression) {
    throw new AppError(400, "VALIDATION_ERROR", "Cron expression is required");
  }
  return computeNextRunAt(row.cronExpression, now, timezone);
}

export function toRoutineDto(row: RoutineRow): RoutineDto {
  return {
    id: row.id,
    name: row.name,
    scheduleType: normalizeScheduleType(row.scheduleType),
    cronExpression: row.cronExpression?.trim() || null,
    runAt: row.runAt !== null ? new Date(row.runAt).toISOString() : null,
    timezone: row.timezone,
    instruction: row.instruction,
    threadId: row.threadId,
    enabled: row.enabled,
    consecutiveFailures: row.consecutiveFailures,
    failureThreshold: row.failureThreshold,
    pausedReason: isPauseReason(row.pausedReason) ? row.pausedReason : null,
    lastRunId: row.lastRunId,
    lastRunAt:
      row.lastRunAt !== null ? new Date(row.lastRunAt).toISOString() : null,
    lastStatus: row.lastStatus,
    lastError: row.lastError,
    nextRunAt:
      row.nextRunAt !== null ? new Date(row.nextRunAt).toISOString() : null,
    completedAt:
      row.completedAt !== null ? new Date(row.completedAt).toISOString() : null,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export function normalizePauseReason(
  value: string | undefined,
): RoutinePauseReason | undefined {
  if (value === undefined) return undefined;
  return isPauseReason(value) ? value : undefined;
}

export interface RoutineScheduleContext {
  now: Date;
  ownerTimezone: string;
  ensureThreadExists: (threadId: string) => void;
}

export interface RoutineCreatePlan {
  name: string;
  scheduleType: RoutineScheduleType;
  cronExpression: string | null;
  runAt: number | null;
  timezone: string | null;
  instruction: string;
  threadId: string;
  failureThreshold: number;
  nextRunAt: number;
}

export function planRoutineCreate(
  input: RoutineCreateRequest,
  context: RoutineScheduleContext,
): RoutineCreatePlan {
  const instruction = (input.instruction ?? input.prompt ?? "").trim();
  if (!instruction) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Routine instruction is required",
    );
  }
  const scheduleType: RoutineScheduleType =
    input.scheduleType ?? (input.runAt !== undefined ? "once" : "cron");
  const timezone = input.timezone?.trim() || null;
  validateTimezone(timezone);
  const threadId = (input.threadId ?? input.targetThreadId)?.trim() || "main";
  context.ensureThreadExists(threadId);
  const effectiveTimezone =
    timezone ?? context.ownerTimezone ?? DEFAULT_OWNER_TIMEZONE;

  let cronExpression: string | null = null;
  let runAt: number | null = null;
  let nextRunAt: number;
  if (scheduleType === "once") {
    if (input.runAt === undefined) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "runAt timestamp is required for one-shot Reminders",
      );
    }
    runAt = parseRunAt(input.runAt, effectiveTimezone);
    nextRunAt = runAt;
  } else {
    cronExpression = (input.cronExpression ?? input.schedule ?? "").trim();
    if (!cronExpression) {
      throw new AppError(400, "VALIDATION_ERROR", "Cron expression is required");
    }
    nextRunAt = computeNextRunAt(cronExpression, context.now, effectiveTimezone);
  }
  const failureThreshold =
    input.failureThreshold ??
    input.maxConsecutiveFailures ??
    DEFAULT_ROUTINE_FAILURE_THRESHOLD;
  return {
    name: input.name.trim(),
    scheduleType,
    cronExpression,
    runAt,
    timezone,
    instruction,
    threadId,
    failureThreshold,
    nextRunAt,
  };
}

export interface RoutineUpdatePlan {
  name: string;
  scheduleType: RoutineScheduleType;
  cronExpression: string | null;
  runAt: number | null;
  timezone: string | null;
  instruction: string;
  threadId: string;
  enabled: boolean;
  consecutiveFailures: number;
  failureThreshold: number;
  pausedReason: string | null;
  nextRunAt: number | null;
  completedAt: number | null;
}

export function planRoutineUpdate(
  existing: RoutineRow,
  input: RoutineUpdateRequest,
  context: RoutineScheduleContext,
): RoutineUpdatePlan {
  const now = context.now;
  const nowMs = now.getTime();
  const threadId =
    (input.threadId ?? input.targetThreadId)?.trim() ?? existing.threadId;
  if (threadId !== existing.threadId) context.ensureThreadExists(threadId);
  const nextInstruction =
    input.instruction !== undefined
      ? input.instruction.trim()
      : input.prompt !== undefined
        ? input.prompt.trim()
        : existing.instruction;
  if (!nextInstruction) {
    throw new AppError(400, "VALIDATION_ERROR", "Routine instruction is required");
  }
  const nextTimezone =
    input.timezone !== undefined
      ? input.timezone?.trim() || null
      : existing.timezone;
  validateTimezone(nextTimezone);

  const existingType = normalizeScheduleType(existing.scheduleType);
  const nextType: RoutineScheduleType =
    input.scheduleType !== undefined
      ? input.scheduleType
      : input.runAt !== undefined
        ? "once"
        : input.cronExpression !== undefined || input.schedule !== undefined
          ? "cron"
          : existingType;

  const effectiveTimezone =
    nextTimezone ?? context.ownerTimezone ?? DEFAULT_OWNER_TIMEZONE;
  let nextCron: string | null = existing.cronExpression;
  let nextRunAtValue: number | null = existing.runAt;
  if (nextType === "once") {
    nextCron = null;
    if (input.runAt !== undefined) {
      if (input.runAt === null) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "runAt timestamp is required for one-shot Reminders",
        );
      }
      nextRunAtValue = parseRunAt(input.runAt, effectiveTimezone);
    }
    if (nextRunAtValue === null) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "runAt timestamp is required for one-shot Reminders",
      );
    }
  } else {
    nextRunAtValue = null;
    if (input.cronExpression !== undefined || input.schedule !== undefined) {
      nextCron = (input.cronExpression ?? input.schedule ?? "").trim();
    }
    if (!nextCron) {
      throw new AppError(400, "VALIDATION_ERROR", "Cron expression is required");
    }
    // Validate even when the Routine is currently paused.
    computeNextRunAt(nextCron, now, effectiveTimezone);
  }

  const scheduleChanged =
    nextType !== existingType ||
    (nextType === "once"
      ? nextRunAtValue !== existing.runAt
      : nextCron !== existing.cronExpression);
  const timezoneChanged = nextTimezone !== existing.timezone;
  const rescheduledOneShot =
    nextType === "once" &&
    (existingType !== "once" || nextRunAtValue !== existing.runAt);

  const nextCompletedAt =
    nextType === "once"
      ? rescheduledOneShot
        ? null
        : existing.completedAt
      : null;

  let enabled = input.enabled ?? existing.enabled;
  let pausedReason = existing.pausedReason;
  let consecutiveFailures = existing.consecutiveFailures;

  const reschedulingCompleted =
    existing.completedAt !== null &&
    (rescheduledOneShot || nextType === "cron");
  if (reschedulingCompleted && input.enabled === undefined) {
    enabled = true;
    pausedReason = null;
    consecutiveFailures = 0;
  }

  let nextRunAt: number | null;
  if (nextType === "once") {
    if (nextCompletedAt !== null) {
      if (input.enabled === true) {
        throw new AppError(
          400,
          "REMINDER_COMPLETED",
          "Completed Reminders must set a new runAt before re-enabling",
        );
      }
      enabled = false;
      nextRunAt = null;
    } else {
      nextRunAt = nextRunAtValue;
    }
  } else if (
    scheduleChanged ||
    timezoneChanged ||
    existing.enabled === false ||
    existing.nextRunAt === null ||
    existing.nextRunAt <= nowMs
  ) {
    nextRunAt = computeNextRunAt(nextCron!, now, effectiveTimezone);
  } else {
    nextRunAt = existing.nextRunAt;
  }

  if (!enabled) {
    if (input.enabled === false && existing.enabled) {
      pausedReason = "owner";
    }
  } else if (existing.enabled === false || input.enabled === true) {
    pausedReason = null;
    consecutiveFailures = 0;
  }

  return {
    name: input.name?.trim() ?? existing.name,
    scheduleType: nextType,
    cronExpression: nextCron,
    runAt: nextRunAtValue,
    timezone: nextTimezone,
    instruction: nextInstruction,
    threadId,
    enabled,
    consecutiveFailures,
    failureThreshold:
      input.failureThreshold ??
      input.maxConsecutiveFailures ??
      existing.failureThreshold,
    pausedReason,
    nextRunAt,
    completedAt: nextCompletedAt,
  };
}
