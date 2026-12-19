import {
  formatDateTimeLocalInput,
  getZonedDateTimeParts,
  isValidIanaTimeZone,
  resolveLocalDateTimeInTimeZone,
} from "@muse/shared";
import { localeCode, type Locale } from "./i18n";

export const COMMON_OWNER_TIMEZONES = [
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Asia/Kolkata",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
  "UTC",
] as const;

export function buildOwnerTimezoneOptions(
  ...currentZones: Array<string | null | undefined>
): string[] {
  const zones = new Set<string>(COMMON_OWNER_TIMEZONES);
  for (const zone of currentZones) {
    const trimmed = zone?.trim();
    if (trimmed) zones.add(trimmed);
  }
  return [...zones];
}

const WEEKDAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** Friendly localized description for common 5-field Cron expressions. */
export function describeCronSchedule(
  expression: string | null | undefined,
  locale: Locale = "zh-CN",
): string {
  const zh = locale === "zh-CN";
  const trimmed = (expression ?? "").trim();
  if (!trimmed) return "";
  const shortcut = trimmed.toLowerCase();
  if (shortcut === "@hourly") return zh ? "每小时" : "Every hour";
  if (shortcut === "@daily" || shortcut === "@midnight") {
    return zh ? "每天 0:00" : "Daily 0:00";
  }
  if (shortcut === "@weekly") return zh ? "每周日 0:00" : "Sundays 0:00";
  if (shortcut === "@monthly") return zh ? "每月 1 日 0:00" : "Monthly 1st 0:00";
  if (shortcut === "@yearly" || shortcut === "@annually") {
    return zh ? "每年 1 月 1 日 0:00" : "Yearly Jan 1 0:00";
  }
  const parts = trimmed.split(/\s+/);
  if (parts.length !== 5) return trimmed;
  const [minute, hour, dom, month, dow] = parts as [
    string,
    string,
    string,
    string,
    string,
  ];
  const everyMinutes = /^\*\/(\d+)$/.exec(minute);
  if (
    everyMinutes &&
    hour === "*" &&
    dom === "*" &&
    month === "*" &&
    dow === "*"
  ) {
    return zh
      ? `每${everyMinutes[1]}分钟`
      : `Every ${everyMinutes[1]} min`;
  }
  const everyHours = /^\*\/(\d+)$/.exec(hour);
  if (
    minute === "0" &&
    everyHours &&
    dom === "*" &&
    month === "*" &&
    dow === "*"
  ) {
    return zh ? `每${everyHours[1]}小时` : `Every ${everyHours[1]}h`;
  }
  if (
    /^\d+$/.test(minute) &&
    hour === "*" &&
    dom === "*" &&
    month === "*" &&
    dow === "*"
  ) {
    return zh
      ? `每小时第 ${Number(minute)} 分`
      : `Hourly at :${pad2(Number(minute))}`;
  }
  if (/^\d+$/.test(minute) && /^\d+$/.test(hour) && month === "*") {
    const time = zh
      ? `${Number(hour)}:${pad2(Number(minute))}`
      : `${pad2(Number(hour))}:${pad2(Number(minute))}`;
    if (dom === "*" && dow === "*") {
      return zh ? `每天 ${time}` : `Daily ${time}`;
    }
    if (dom === "*" && /^[0-7]$/.test(dow)) {
      const day = Number(dow) % 7;
      return zh
        ? `每${WEEKDAYS_ZH[day]} ${time}`
        : `Every ${WEEKDAYS_EN[day]} ${time}`;
    }
  }
  return trimmed;
}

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
    ? `${target.hour}:${pad2(target.minute)}`
    : `${pad2(target.hour)}:${pad2(target.minute)}`;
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
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(
    date.getDate(),
  )}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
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

/** Localized cadence label distinguishing recurring Routines from one-shots. */
export function describeRoutineCadence(
  scheduleType: "cron" | "once" | undefined,
  cronExpression: string | null | undefined,
  locale: Locale = "zh-CN",
): string {
  if (scheduleType === "once") return locale === "zh-CN" ? "一次" : "One-time";
  return describeCronSchedule(cronExpression, locale);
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
    return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
  }
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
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
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }
}
