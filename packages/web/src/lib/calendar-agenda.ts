import { localeCode, type Locale } from "./i18n";

function parseCalendarDate(value: string | null): Date | null {
  if (!value) return null;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(dateOnly ? `${value}T00:00:00` : value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function isDateOnly(value: string | null): boolean {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function sameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatDay(date: Date, code: string): string {
  return new Intl.DateTimeFormat(code, {
    month: code === "zh-CN" ? "numeric" : "short",
    day: "numeric",
  }).format(date);
}

function formatDayAndTime(date: Date, code: string): string {
  return new Intl.DateTimeFormat(code, {
    month: code === "zh-CN" ? "numeric" : "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function formatTime(date: Date, code: string): string {
  return new Intl.DateTimeFormat(code, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatCalendarTimeRange(
  start: string | null,
  end: string | null,
  locale?: Locale,
): string {
  const code = localeCode(locale);
  if (!start && !end) return "";
  if (isDateOnly(start) && (!end || isDateOnly(end))) {
    const startDate = parseCalendarDate(start);
    const endDate = parseCalendarDate(end);
    if (!startDate) return start ?? "";
    const startLabel = formatDay(startDate, code);
    if (!endDate || start === end || sameLocalDay(startDate, endDate)) {
      return startLabel;
    }
    return `${startLabel} – ${formatDay(endDate, code)}`;
  }
  const startDate = parseCalendarDate(start);
  const endDate = parseCalendarDate(end);
  if (!startDate && !endDate) return start ?? end ?? "";
  if (!startDate) return formatDayAndTime(endDate!, code);
  if (!endDate) return formatDayAndTime(startDate, code);
  if (sameLocalDay(startDate, endDate)) {
    return `${formatDayAndTime(startDate, code)} – ${formatTime(
      endDate,
      code,
    )}`;
  }
  return `${formatDayAndTime(startDate, code)} – ${formatDayAndTime(
    endDate,
    code,
  )}`;
}

