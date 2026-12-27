import { localeCode, type Locale } from "./i18n";

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isDateOnly(value: string | null): value is string {
  return typeof value === "string" && DATE_ONLY_RE.test(value);
}

function parseDateOnlyUtc(value: string): Date | null {
  const match = DATE_ONLY_RE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return Number.isNaN(date.getTime()) ? null : date;
}

function addUtcDays(date: Date, delta: number): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + delta),
  );
}

function parseCalendarDate(value: string | null): Date | null {
  if (!value) return null;
  if (isDateOnly(value)) return parseDateOnlyUtc(value);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function safeFormat(
  date: Date,
  code: string,
  options: Intl.DateTimeFormatOptions,
): string {
  try {
    return new Intl.DateTimeFormat(code, options).format(date);
  } catch {
    const { timeZone: _ignored, ...rest } = options;
    return new Intl.DateTimeFormat(code, rest).format(date);
  }
}

function dayKeyInZone(date: Date, timeZone?: string): string {
  return safeFormat(date, "en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  });
}

function formatDay(date: Date, code: string, timeZone?: string): string {
  return safeFormat(date, code, {
    month: code === "zh-CN" ? "numeric" : "short",
    day: "numeric",
    ...(timeZone ? { timeZone } : {}),
  });
}

function formatDayAndTime(date: Date, code: string, timeZone?: string): string {
  return safeFormat(date, code, {
    month: code === "zh-CN" ? "numeric" : "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    ...(timeZone ? { timeZone } : {}),
  });
}

function formatTime(date: Date, code: string, timeZone?: string): string {
  return safeFormat(date, code, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    ...(timeZone ? { timeZone } : {}),
  });
}

export function formatCalendarTimeRange(
  start: string | null,
  end: string | null,
  locale?: Locale,
  timeZone?: string,
): string {
  const code = localeCode(locale);
  const allDayLabel = code === "zh-CN" ? "全天" : "All day";
  if (!start && !end) return "";
  if (isDateOnly(start) && (!end || isDateOnly(end))) {
    const startDate = parseDateOnlyUtc(start);
    const rawEndDate = end ? parseDateOnlyUtc(end) : null;
    if (!startDate) return start;
    // Google Calendar v3 all-day events use an exclusive end.date (next day).
    const inclusiveEnd =
      rawEndDate && rawEndDate.getTime() > startDate.getTime()
        ? addUtcDays(rawEndDate, -1)
        : rawEndDate;
    const startLabel = formatDay(startDate, code, "UTC");
    if (!inclusiveEnd || inclusiveEnd.getTime() <= startDate.getTime()) {
      return `${startLabel} · ${allDayLabel}`;
    }
    return `${startLabel} – ${formatDay(inclusiveEnd, code, "UTC")} · ${allDayLabel}`;
  }
  const startDate = parseCalendarDate(start);
  const endDate = parseCalendarDate(end);
  if (!startDate && !endDate) return start ?? end ?? "";
  if (!startDate) return formatDayAndTime(endDate!, code, timeZone);
  if (!endDate) return formatDayAndTime(startDate, code, timeZone);
  if (dayKeyInZone(startDate, timeZone) === dayKeyInZone(endDate, timeZone)) {
    return `${formatDayAndTime(startDate, code, timeZone)} – ${formatTime(
      endDate,
      code,
      timeZone,
    )}`;
  }
  return `${formatDayAndTime(startDate, code, timeZone)} – ${formatDayAndTime(
    endDate,
    code,
    timeZone,
  )}`;
}
