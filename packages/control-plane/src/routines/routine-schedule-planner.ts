import {
  DEFAULT_ROUTINE_FAILURE_THRESHOLD,
  type RoutineCreateRequest,
  type RoutineScheduleType,
  type RoutineUpdateRequest,
} from "@muse/shared";
import { AppError } from "../errors.js";
import {
  computeNextRunAt,
  normalizeScheduleType,
  parseRunAt,
  resolveRoutineTimezone,
  validateTimezone,
  type RoutineRow,
} from "./routine-schedule-time.js";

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
  const effectiveTimezone = resolveRoutineTimezone(
    timezone,
    context.ownerTimezone,
  );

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

  const effectiveTimezone = resolveRoutineTimezone(
    nextTimezone,
    context.ownerTimezone,
  );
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
