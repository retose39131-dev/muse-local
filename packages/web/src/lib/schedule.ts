import {
  formatDateTimeLocalInput,
  getZonedDateTimeParts,
  isValidIanaTimeZone,
  resolveLocalDateTimeInTimeZone,
} from "@muse/shared";
import { localeCode, type Locale } from "./i18n";
import { padTwoDigits } from "./schedule-cron";

export {
  COMMON_OWNER_TIMEZONES,
  buildOwnerTimezoneOptions,
  describeCronSchedule,
  describeRoutineCadence,
} from "./schedule-cron";

interface CivilParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function zonedParts(date: Date, timeZone?: string): CivilParts {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      ...(timeZone ? { timeZone } : {}),
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    formatter = new Intl.DateTimeFormat("en-US", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  }
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  for (const part of formatter.formatToParts(date)) {
    if (part.type === "year") year = Number(part.value);
    else if (part.type === "month") month = Number(part.value);
    else if (part.type === "day") day = Number(part.value);
    else if (part.type === "hour") hour = Number(part.value) % 24;
    else if (part.type === "minute") minute = Number(part.value);
  }
  return { year, month, day, hour, minute };
}

/**
 * Relative schedule label in the Owner timezone: "明天 8:30", "今天 19:00",
 * or a short date for farther slots.
 */
export function formatScheduleTime(
  iso: string | null | undefined,
  locale: Locale = "zh-CN",
  timeZone?: string | null,
  now: Date = new Date(),
): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const zh = locale === "zh-CN";
  const target = zonedParts(date, timeZone ?? undefined);
  const current = zonedParts(now, timeZone ?? undefined);
  const dayDifference = Math.round(
    (Date.UTC(target.year, target.month - 1, target.day) -
      Date.UTC(current.year, current.month - 1, current.day)) /
      86_400_000,
  );
  const time = zh
    ? `${target.hour}:${padTwoDigits(target.minute)}`
    : `${padTwoDigits(target.hour)}:${padTwoDigits(target.minute)}`;
  if (dayDifference === 0) return `${zh ? "今天" : "Today"} ${time}`;
  if (dayDifference === 1) return `${zh ? "明天" : "Tomorrow"} ${time}`;
  if (dayDifference === -1) return `${zh ? "昨天" : "Yesterday"} ${time}`;
  if (zh) return `${target.month}月${target.day}日 ${time}`;
  const monthName = new Intl.DateTimeFormat("en-US", {
    month: "short",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(target.year, target.month - 1, target.day)));
  return `${monthName} ${target.day} ${time}`;
}

/** Convert an ISO timestamp to a datetime-local input value in the Owner timezone. */
export function toDateTimeLocalInput(
  iso: string | null | undefined,
  timeZone?: string | null,
): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  if (timeZone) {
    try {
      return formatDateTimeLocalInput(date, timeZone);
    } catch {
      // Fall back to the browser timezone if the zone is unavailable.
    }
  }
  return `${date.getFullYear()}-${padTwoDigits(date.getMonth() + 1)}-${padTwoDigits(
    date.getDate(),
  )}T${padTwoDigits(date.getHours())}:${padTwoDigits(date.getMinutes())}`;
}

/**
 * Convert a datetime-local input value to an ISO timestamp, interpreting
 * timezone-less wall times in the Owner timezone when provided.
 */
export function fromDateTimeLocalInput(
  value: string,
  timeZone?: string | null,
): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (timeZone) {
    try {
      const resolved = resolveLocalDateTimeInTimeZone(trimmed, timeZone);
      return resolved ? resolved.toISOString() : null;
    } catch {
      // Fall back to the browser timezone if the zone is unavailable.
    }
  }
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function validTimeZone(timeZone?: string | null): string | null {
  const zone = timeZone?.trim();
  if (!zone) return null;
  return isValidIanaTimeZone(zone) ? zone : null;
}

/** Calendar day key (YYYY-MM-DD) in the Owner timezone. */
export function dateKeyInTimeZone(
  value: string | Date,
  timeZone?: string | null,
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const zone = validTimeZone(timeZone);
  if (zone) {
    const parts = getZonedDateTimeParts(date, zone);
    return `${parts.year}-${padTwoDigits(parts.month)}-${padTwoDigits(parts.day)}`;
  }
  return `${date.getFullYear()}-${padTwoDigits(date.getMonth() + 1)}-${padTwoDigits(date.getDate())}`;
}

/** Collapsible Activity section label in the Owner timezone. */
export function formatActivityDateLabel(
  dateKey: string,
  locale: Locale = "zh-CN",
  timeZone?: string | null,
  now: Date = new Date(),
): string {
  const zh = locale === "zh-CN";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey;
  const todayKey = dateKeyInTimeZone(now, timeZone);
  if (dateKey === todayKey) return zh ? "今天" : "Today";
  const parsed = new Date(`${dateKey}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return dateKey;
  const todayParsed = new Date(`${todayKey}T00:00:00.000Z`);
  const yesterdayKey = Number.isNaN(todayParsed.getTime())
    ? ""
    : new Date(todayParsed.getTime() - 86_400_000).toISOString().slice(0, 10);
  if (dateKey === yesterdayKey) return zh ? "昨天" : "Yesterday";
  const month = parsed.getUTCMonth() + 1;
  const day = parsed.getUTCDate();
  if (zh) return `${month}月${day}日`;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

/** Concise HH:MM timestamp in the Owner timezone (e.g. "19:57"). */
export function formatActivityTime(
  iso: string | null | undefined,
  locale: Locale = "zh-CN",
  timeZone?: string | null,
): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const zone = validTimeZone(timeZone);
  try {
    return new Intl.DateTimeFormat(localeCode(locale), {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      ...(zone ? { timeZone: zone } : {}),
    }).format(date);
  } catch {
    return `${padTwoDigits(date.getHours())}:${padTwoDigits(date.getMinutes())}`;
  }
}
