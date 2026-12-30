/**
 * Small, dependency-free Cron parser used by the Routine scheduler.
 * Supports standard five-field expressions, named months/weekdays and the
 * common @hourly/@daily/@weekly/@monthly macros. Occurrences are evaluated in
 * an IANA timezone using Intl.DateTimeFormat so daylight-saving transitions and
 * non-hour offsets are handled without external dependencies.
 */

import {
  getTimeZoneOffsetsForCivilDay,
  getZonedDateTimeParts,
  isValidIanaTimeZone,
  resolveZonedWallTime,
} from "@muse/shared";
import {
  CronExpressionError,
  parseCron,
  type ParsedCron,
} from "./cron-parser.js";

export { CronExpressionError } from "./cron-parser.js";

function assertValidTimeZone(timeZone: string): void {
  if (!isValidIanaTimeZone(timeZone)) {
    throw new CronExpressionError(`Invalid IANA timezone: ${timeZone}`);
  }
}

function dayMatchesLocal(
  parsed: ParsedCron,
  month: number,
  day: number,
  weekday: number,
): boolean {
  if (!parsed.months.has(month)) return false;
  const domMatch = parsed.daysOfMonth.has(day);
  const dowMatch = parsed.daysOfWeek.has(weekday);
  if (parsed.domWildcard && parsed.dowWildcard) return true;
  if (parsed.domWildcard) return dowMatch;
  if (parsed.dowWildcard) return domMatch;
  // Traditional Vixie cron semantics: when both day fields are restricted,
  // either matching is sufficient.
  return domMatch || dowMatch;
}

export function validateCronExpression(
  expression: string,
  timeZone = "UTC",
): void {
  const parsed = parseCron(expression);
  assertValidTimeZone(timeZone);
  if (nextCronOccurrenceFromParsed(parsed, new Date(), timeZone) === null) {
    throw new CronExpressionError("Cron expression never matches a calendar date");
  }
}

function nextCronOccurrenceFromParsed(
  parsed: ParsedCron,
  after: Date,
  timeZone: string,
): Date | null {
  const afterMs = after.getTime();
  if (Number.isNaN(afterMs)) {
    throw new CronExpressionError("Invalid reference date");
  }
  assertValidTimeZone(timeZone);
  const threshold = Math.floor(afterMs / 60_000) * 60_000 + 60_000;
  const startParts = getZonedDateTimeParts(after, timeZone);
  const sortedMinutes = [...parsed.minutes].sort((a, b) => a - b);
  const sortedHours = [...parsed.hours].sort((a, b) => a - b);
  const limitYear = startParts.year + 8;

  let cursor = Date.UTC(startParts.year, startParts.month - 1, startParts.day);
  while (true) {
    const civil = new Date(cursor);
    const year = civil.getUTCFullYear();
    if (year > limitYear) break;
    const month = civil.getUTCMonth() + 1;
    const day = civil.getUTCDate();
    const weekday = civil.getUTCDay();
    if (dayMatchesLocal(parsed, month, day, weekday)) {
      const offsets = getTimeZoneOffsetsForCivilDay(year, month, day, timeZone);
      const minOffset = Math.min(...offsets);
      for (const hour of sortedHours) {
        for (const minute of sortedMinutes) {
          const wallMs = Date.UTC(year, month - 1, day, hour, minute, 0);
          if (wallMs - minOffset < threshold) continue;
          const candidate = resolveZonedWallTime(
            { year, month, day, hour, minute, second: 0 },
            timeZone,
            offsets,
          );
          if (candidate !== null && candidate.getTime() >= threshold) {
            return candidate;
          }
        }
      }
    }
    cursor += 86_400_000;
  }
  return null;
}

export function nextCronOccurrence(
  expression: string,
  after: Date,
  timeZone = "UTC",
): Date | null {
  return nextCronOccurrenceFromParsed(parseCron(expression), after, timeZone);
}

export interface CronScheduleDescription {
  expression: string;
  valid: boolean;
  error?: string;
}

export function describeCronExpression(
  expression: string,
  timeZone = "UTC",
): CronScheduleDescription {
  try {
    validateCronExpression(expression, timeZone);
    return { expression: expression.trim(), valid: true };
  } catch (error) {
    return {
      expression,
      valid: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
