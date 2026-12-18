/**
 * Small, dependency-free UTC Cron parser used by the Routine scheduler.
 * Supports standard five-field expressions, named months/weekdays and the
 * common @hourly/@daily/@weekly/@monthly macros.
 */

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

export function validateCronExpression(expression: string): void {
  const parsed = parseCron(expression);
  if (nextCronOccurrenceFromParsed(parsed, new Date()) === null) {
    throw new CronExpressionError("Cron expression never matches a calendar date");
  }
}

function dayMatches(parsed: ParsedCron, date: Date): boolean {
  if (!parsed.months.has(date.getUTCMonth() + 1)) return false;
  const domMatch = parsed.daysOfMonth.has(date.getUTCDate());
  const dowMatch = parsed.daysOfWeek.has(date.getUTCDay());
  if (parsed.domWildcard && parsed.dowWildcard) return true;
  if (parsed.domWildcard) return dowMatch;
  if (parsed.dowWildcard) return domMatch;
  // Traditional Vixie cron semantics: when both day fields are restricted,
  // either matching is sufficient.
  return domMatch || dowMatch;
}

function nextCronOccurrenceFromParsed(
  parsed: ParsedCron,
  after: Date,
): Date | null {
  const start = new Date(after.getTime());
  start.setUTCSeconds(0, 0);
  start.setUTCMinutes(start.getUTCMinutes() + 1);

  const limitYear = start.getUTCFullYear() + 8;
  const cursor = new Date(start.getTime());
  // Iterate calendar days and only scan matching hours/minutes to stay fast
  // even for sparse schedules such as yearly jobs.
  while (cursor.getUTCFullYear() <= limitYear) {
    if (dayMatches(parsed, cursor)) {
      const dayStart = Date.UTC(
        cursor.getUTCFullYear(),
        cursor.getUTCMonth(),
        cursor.getUTCDate(),
      );
      for (let hour = cursor.getUTCHours(); hour < 24; hour += 1) {
        if (!parsed.hours.has(hour)) continue;
        for (const minute of [...parsed.minutes].sort((a, b) => a - b)) {
          const candidateMs = dayStart + hour * 3_600_000 + minute * 60_000;
          if (candidateMs < start.getTime()) continue;
          return new Date(candidateMs);
        }
      }
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    cursor.setUTCHours(0, 0, 0, 0);
  }
  return null;
}

export function nextCronOccurrence(
  expression: string,
  after: Date,
): Date | null {
  return nextCronOccurrenceFromParsed(parseCron(expression), after);
}

export interface CronScheduleDescription {
  expression: string;
  valid: boolean;
  error?: string;
}

export function describeCronExpression(
  expression: string,
): CronScheduleDescription {
  try {
    validateCronExpression(expression);
    return { expression: expression.trim(), valid: true };
  } catch (error) {
    return {
      expression,
      valid: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
