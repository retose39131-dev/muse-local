import type { Locale } from "./i18n";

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

export function padTwoDigits(value: number): string {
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
      : `Hourly at :${padTwoDigits(Number(minute))}`;
  }
  if (/^\d+$/.test(minute) && /^\d+$/.test(hour) && month === "*") {
    const time = zh
      ? `${Number(hour)}:${padTwoDigits(Number(minute))}`
      : `${padTwoDigits(Number(hour))}:${padTwoDigits(Number(minute))}`;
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

/** Localized cadence label distinguishing recurring Routines from one-shots. */
export function describeRoutineCadence(
  scheduleType: "cron" | "once" | undefined,
  cronExpression: string | null | undefined,
  locale: Locale = "zh-CN",
): string {
  if (scheduleType === "once") return locale === "zh-CN" ? "一次" : "One-time";
  return describeCronSchedule(cronExpression, locale);
}
