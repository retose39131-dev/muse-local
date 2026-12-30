/**
 * Pure field parsing and validation helpers for five-field Cron expressions
 * and common @hourly/@daily/@weekly/@monthly/@yearly macros.
 */

export class CronExpressionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CronExpressionError";
  }
}

export interface FieldSpec {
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

export interface ParsedCron {
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
  domWildcard: boolean;
  dowWildcard: boolean;
}

export function parseValue(
  raw: string,
  spec: FieldSpec,
  fieldName: string,
): number {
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
  if (value < spec.min || value > spec.max) {
    throw new CronExpressionError(
      `${fieldName} value ${value} is outside ${spec.min}-${spec.max}`,
    );
  }
  return value;
}

export function parseField(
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
        throw new CronExpressionError(
          `Invalid range in ${fieldName}: ${piece}`,
        );
      }
      start = parseValue(bounds[0]!, spec, fieldName);
      end = parseValue(bounds[1]!, spec, fieldName);
      if (end < start) {
        throw new CronExpressionError(
          `Invalid descending range in ${fieldName}: ${piece}`,
        );
      }
    } else {
      start = parseValue(rangePart, spec, fieldName);
      end = stepRaw !== undefined ? spec.max : start;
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

export function parseCron(expression: string): ParsedCron {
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
