import {
  DEFAULT_OWNER_TIMEZONE,
  ROUTINE_SCHEDULE_TYPES,
  isValidIanaTimeZone,
  resolveLocalDateTimeInTimeZone,
  type RoutineScheduleType,
} from "@muse/shared";
import type { routines } from "../db/schema.js";
import { AppError } from "../errors.js";
import { CronExpressionError, nextCronOccurrence } from "./cron.js";

export type RoutineRow = typeof routines.$inferSelect;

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
