import { localeCode, type Locale } from "./i18n";

function toDate(value: string | Date): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Long Chinese relative time used by approval history ("22小时前"). */
export function formatRelativeZh(
  iso: string | null | undefined,
  now: Date = new Date(),
): string {
  if (!iso) return "";
  const date = toDate(iso);
  if (!date) return "";
  const diffSeconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));
  if (diffSeconds < 60) return "刚刚";
  const minutes = Math.floor(diffSeconds / 60);
  if (minutes < 60) return `${minutes}分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}天前`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}个月前`;
  return `${Math.floor(months / 12)}年前`;
}

/** Compact relative age used by Side Chat rows ("1m", "3h", "2d"). */
export function formatRelativeShort(
  iso: string | null | undefined,
  now: Date = new Date(),
): string {
  if (!iso) return "";
  const date = toDate(iso);
  if (!date) return "";
  const diffSeconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));
  if (diffSeconds < 3600) {
    return `${Math.max(1, Math.floor(diffSeconds / 60))}m`;
  }
  const hours = Math.floor(diffSeconds / 3600);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo`;
  return `${Math.floor(months / 12)}y`;
}

/** Modified-time label matching the System Files table ("7h", "周日", "12月11日"). */
export function formatFileModifiedLabel(
  iso: string | null | undefined,
  now: Date = new Date(),
  locale: Locale = "zh-CN",
): string {
  if (!iso) return "—";
  const date = toDate(iso);
  if (!date) return "—";
  const diffSeconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));
  if (diffSeconds < 3600) {
    return `${Math.max(1, Math.floor(diffSeconds / 60))}m`;
  }
  const hours = Math.floor(diffSeconds / 3600);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) {
    return new Intl.DateTimeFormat(locale === "zh-CN" ? "zh-CN" : "en-US", {
      weekday: "short",
      timeZone: "UTC",
    }).format(date);
  }
  return new Intl.DateTimeFormat(locale === "zh-CN" ? "zh-CN" : "en-US", {
    month: locale === "zh-CN" ? "numeric" : "short",
    day: "numeric",
    timeZone: "UTC",
  })
    .format(date)
    .replace(/\//g, locale === "zh-CN" ? "月" : " ")
    .concat(locale === "zh-CN" ? "日" : "");
}

export function formatClockTime(iso: string | null | undefined, locale?: Locale): string {
  if (!iso) return "";
  const date = toDate(iso);
  if (!date) return "";
  return date.toLocaleTimeString(locale ? localeCode(locale) : localeCode(), {
    hour: "2-digit",
    minute: "2-digit",
  });
}
