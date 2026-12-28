import { localeCode, type Locale } from "./i18n";

function toDate(value: string | Date): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Long bilingual relative time used by approval history and command palette
 * ("22小时前" in zh-CN, "22h ago" in en).
 */
export function formatRelativeTime(
  iso: string | null | undefined,
  now: Date = new Date(),
  locale: Locale = "zh-CN",
): string {
  if (!iso) return "";
  const date = toDate(iso);
  if (!date) return "";
  const diffSeconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));
  const zh = locale === "zh-CN";
  if (diffSeconds < 60) return zh ? "刚刚" : "Just now";
  const minutes = Math.floor(diffSeconds / 60);
  if (minutes < 60) return zh ? `${minutes}分钟前` : `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return zh ? `${hours}小时前` : `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return zh ? `${days}天前` : `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return zh ? `${months}个月前` : `${months}mo ago`;
  const years = Math.floor(months / 12);
  return zh ? `${years}年前` : `${years}y ago`;
}

/** Backward-compatible alias for formatRelativeTime. */
export function formatRelativeZh(
  iso: string | null | undefined,
  now: Date = new Date(),
  locale: Locale = "zh-CN",
): string {
  return formatRelativeTime(iso, now, locale);
}

/** Compact relative age used by Side Chat rows ("1分钟", "3小时", "2天"). */
export function formatRelativeShort(
  iso: string | null | undefined,
  now: Date = new Date(),
  locale: Locale = "zh-CN",
): string {
  if (!iso) return "";
  const date = toDate(iso);
  if (!date) return "";
  const diffSeconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));
  const zh = locale === "zh-CN";
  if (diffSeconds < 3600) {
    const minutes = Math.max(1, Math.floor(diffSeconds / 60));
    return zh ? `${minutes}分钟` : `${minutes}m`;
  }
  const hours = Math.floor(diffSeconds / 3600);
  if (hours < 24) return zh ? `${hours}小时` : `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return zh ? `${days}天` : `${days}d`;
  const months = Math.floor(days / 30);
  if (months < 12) return zh ? `${months}个月` : `${months}mo`;
  const years = Math.floor(months / 12);
  return zh ? `${years}年` : `${years}y`;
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

function sameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * Centered chat date divider label: "今天 10:59" for the current local day and
 * "12月17日 14:20" (or "Dec 17 14:20") for earlier calendar days.
 */
export function formatDateSeparator(
  iso: string | null | undefined,
  now: Date = new Date(),
  locale: Locale = "zh-CN",
): string {
  if (!iso) return "";
  const date = toDate(iso);
  if (!date) return "";
  const time = `${String(date.getHours()).padStart(2, "0")}:${String(
    date.getMinutes(),
  ).padStart(2, "0")}`;
  if (sameLocalDay(date, now)) {
    return locale === "zh-CN" ? `今天 ${time}` : `Today ${time}`;
  }
  if (locale === "zh-CN") {
    return `${date.getMonth() + 1}月${date.getDate()}日 ${time}`;
  }
  const day = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(date);
  return `${day} ${time}`;
}
