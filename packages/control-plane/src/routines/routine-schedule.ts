import {
  ROUTINE_PAUSE_REASONS,
  type RoutineDto,
  type RoutinePauseReason,
} from "@muse/shared";
import { AppError } from "../errors.js";
import {
  computeNextRunAt,
  normalizeScheduleType,
  type RoutineRow,
} from "./routine-schedule-time.js";

export {
  computeNextRunAt,
  normalizeScheduleType,
  parseRunAt,
  resolveRoutineTimezone,
  validateTimezone,
  type RoutineRow,
} from "./routine-schedule-time.js";
export {
  planRoutineCreate,
  planRoutineUpdate,
  type RoutineCreatePlan,
  type RoutineScheduleContext,
  type RoutineUpdatePlan,
} from "./routine-schedule-planner.js";

export function isPauseReason(
  value: string | null,
): value is RoutinePauseReason {
  return (
    value !== null &&
    (ROUTINE_PAUSE_REASONS as readonly string[]).includes(value)
  );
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
