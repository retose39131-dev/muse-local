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

export class CronExpressionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CronExpressionError";
  }
}

interface FieldSpec {
  min: number;
  max: number;
  names?: Record<string, number>;
}

const MONTH_NAMES: Record<string, number> = {
  JAN: 1,
  FEB: 2,
  MAR: 3,
  APR: 4,
  MAY: 5,
  JUN: 6,
  JUL: 7,
  AUG: 8,
  SEP: 9,
  OCT: 10,
  NOV: 11,
  DEC: 12,
};

const WEEKDAY_NAMES: Record<string, number> = {
  SUN: 0,
  MON: 1,
  TUE: 2,
  WED: 3,
  THU: 4,
  FRI: 5,
  SAT: 6,
};

const MACROS: Record<string, string> = {
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
  "@monthly": "0 0 1 * *",
  "@weekly": "0 0 * * 0",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@hourly": "0 * * * *",
};

interface ParsedCron {
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
  domWildcard: boolean;
  dowWildcard: boolean;
}

function parseValue(raw: string, spec: FieldSpec, fieldName: string): number {
  const token = raw.trim().toUpperCase();
  if (!token) {
    throw new CronExpressionError(`Empty value in ${fieldName} field`);
  }
  if (spec.names && token in spec.names) {
    return spec.names[token]!;
  }
  if (!/^\d+$/.test(token)) {
    throw new CronExpressionError(`Invalid ${fieldName} value: ${raw}`);
  }
  const value = Number(token);
  if (spec.max === 59 && fieldName === "day-of-week" && value === 7) {
    return 0;
  }
  if (value < spec.min || value > spec.max) {
    throw new CronExpressionError(
      `${fieldName} value ${value} is outside ${spec.min}-${spec.max}`,
    );
  }
  return value;
}

function parseField(
  raw: string,
  spec: FieldSpec,
  fieldName: string,
): { values: Set<number>; wildcard: boolean } {
  const source = raw.trim();
  if (!source) {
    throw new CronExpressionError(`Missing ${fieldName} field`);
  }
  const wildcard = source === "*";
  const values = new Set<number>();
  for (const part of source.split(",")) {
    const piece = part.trim();
    if (!piece) {
      throw new CronExpressionError(`Empty list entry in ${fieldName}`);
    }
    const slash = piece.split("/");
    if (slash.length > 2) {
      throw new CronExpressionError(`Invalid step in ${fieldName}: ${piece}`);
    }
    const rangePart = slash[0]!;
    const stepRaw = slash[1];
    let step = 1;
    if (stepRaw !== undefined) {
      if (!/^\d+$/.test(stepRaw) || Number(stepRaw) <= 0) {
        throw new CronExpressionError(`Invalid step in ${fieldName}: ${piece}`);
      }
      step = Number(stepRaw);
    }
    let start: number;
    let end: number;
    if (rangePart === "*") {
      start = spec.min;
      end = spec.max;
    } else if (rangePart.includes("-")) {
      const bounds = rangePart.split("-");
      if (bounds.length !== 2) {
        throw new CronExpressionError(`Invalid range in ${fieldName}: ${piece}`);
      }
      start = parseValue(bounds[0]!, spec, fieldName);
      end = parseValue(bounds[1]!, spec, fieldName);
      if (end < start) {
        throw new CronExpressionError(`Invalid descending range in ${fieldName}: ${piece}`);
      }
    } else {
      start = parseValue(rangePart, spec, fieldName);
      end = stepRaw !== undefined ? spec.max : start;
      if (spec.max === 59 && fieldName === "day-of-week" && rangePart.trim() === "7") {
        end = 0;
      }
    }
    for (let value = start; value <= end; value += step) {
      values.add(value === 7 && fieldName === "day-of-week" ? 0 : value);
    }
  }
  if (values.size === 0) {
    throw new CronExpressionError(`${fieldName} field matches no values`);
  }
  return { values, wildcard };
}

function parseCron(expression: string): ParsedCron {
  const trimmed = expression.trim();
  if (!trimmed) {
    throw new CronExpressionError("Cron expression cannot be empty");
  }
  const expanded = MACROS[trimmed.toLowerCase()] ?? trimmed;
  const fields = expanded.split(/\s+/);
  if (fields.length !== 5) {
    throw new CronExpressionError(
      "Cron expression must have 5 fields: minute hour day-of-month month day-of-week",
    );
  }
  const minutes = parseField(fields[0]!, { min: 0, max: 59 }, "minute");
  const hours = parseField(fields[1]!, { min: 0, max: 23 }, "hour");
  const daysOfMonth = parseField(
    fields[2]!,
    { min: 1, max: 31 },
    "day-of-month",
  );
  const months = parseField(
    fields[3]!,
    { min: 1, max: 12, names: MONTH_NAMES },
    "month",
  );
  const daysOfWeek = parseField(
    fields[4]!,
    { min: 0, max: 7, names: WEEKDAY_NAMES },
    "day-of-week",
  );
  return {
    minutes: minutes.values,
    hours: hours.values,
    daysOfMonth: daysOfMonth.values,
    months: months.values,
    daysOfWeek: daysOfWeek.values,
    domWildcard: daysOfMonth.wildcard,
    dowWildcard: daysOfWeek.wildcard,
  };
}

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
