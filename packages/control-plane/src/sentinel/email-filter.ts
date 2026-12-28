/**
 * Deterministic email safety filter for Sentinel-governed mailbox reads.
 * Removes one-time passcodes, password reset links and magic links before
 * email content can reach model context, and returns an auditable summary.
 */

import {
  EMAIL_REDACTION_CATEGORIES,
  addCounts,
  emptyCounts,
  sanitizeText,
  type EmailRedactionCategory,
  type RedactionCounts,
} from "./email-redaction-rules.js";

export {
  EMAIL_REDACTION_CATEGORIES,
  EMAIL_REDACTION_PLACEHOLDERS,
  type EmailRedactionCategory,
} from "./email-redaction-rules.js";

export interface EmailRedactionSummary {
  otpCodes: number;
  resetLinks: number;
  magicLinks: number;
  total: number;
  categories: EmailRedactionCategory[];
  notice: string;
}

const EMAIL_REDACTION_LABELS: Record<EmailRedactionCategory, string> = {
  one_time_code: "一次性验证码",
  reset_link: "密码重置链接",
  magic_link: "Magic Link",
};

function buildNotice(
  categories: readonly EmailRedactionCategory[],
  subject = "邮件",
): string {
  const labels = EMAIL_REDACTION_CATEGORIES.filter((category) =>
    categories.includes(category),
  ).map((category) => EMAIL_REDACTION_LABELS[category]);
  return `安全过滤：已脱敏${subject}中的敏感内容（${labels.join("、")}）。`;
}

function buildSummary(
  counts: RedactionCounts,
  subject = "邮件",
): EmailRedactionSummary | null {
  const total = counts.one_time_code + counts.reset_link + counts.magic_link;
  if (total === 0) return null;
  const categories = EMAIL_REDACTION_CATEGORIES.filter(
    (category) => counts[category] > 0,
  );
  return {
    otpCodes: counts.one_time_code,
    resetLinks: counts.reset_link,
    magicLinks: counts.magic_link,
    total,
    categories,
    notice: buildNotice(categories, subject),
  };
}

export function aggregateEmailRedactions(
  redactions: ReadonlyArray<EmailRedactionSummary | null | undefined>,
): EmailRedactionSummary | null {
  const present = redactions.filter(
    (item): item is EmailRedactionSummary => Boolean(item && item.total > 0),
  );
  if (present.length === 0) return null;
  const otpCodes = present.reduce((sum, item) => sum + item.otpCodes, 0);
  const resetLinks = present.reduce((sum, item) => sum + item.resetLinks, 0);
  const magicLinks = present.reduce((sum, item) => sum + item.magicLinks, 0);
  const categories = EMAIL_REDACTION_CATEGORIES.filter((category) =>
    present.some((item) => item.categories.includes(category)),
  );
  return {
    otpCodes,
    resetLinks,
    magicLinks,
    total: otpCodes + resetLinks + magicLinks,
    categories,
    notice: buildNotice(categories),
  };
}

export function sanitizeEmailText(text: string): {
  text: string;
  redactions: EmailRedactionSummary | null;
} {
  const result = sanitizeText(text);
  return { text: result.text, redactions: buildSummary(result.counts) };
}

export interface SanitizedEmailFields<T> {
  value: T;
  redactions: EmailRedactionSummary | null;
}

export function sanitizeGmailSummary<
  T extends { subject: string | null; snippet: string | null },
>(message: T): SanitizedEmailFields<T & { redactions?: EmailRedactionSummary }> {
  const counts = emptyCounts();
  let subject = message.subject;
  if (typeof subject === "string") {
    const result = sanitizeText(subject);
    subject = result.text;
    addCounts(counts, result.counts);
  }
  let snippet = message.snippet;
  if (typeof snippet === "string") {
    const result = sanitizeText(snippet);
    snippet = result.text;
    addCounts(counts, result.counts);
  }
  const redactions = buildSummary(counts);
  return {
    value: {
      ...message,
      subject,
      snippet,
      ...(redactions ? { redactions } : {}),
    },
    redactions,
  };
}

export function sanitizeCalendarEvent<
  T extends {
    summary: string | null;
    description: string | null;
    location: string | null;
  },
>(event: T): SanitizedEmailFields<T & { redactions?: EmailRedactionSummary }> {
  const counts = emptyCounts();
  const sanitizeField = (value: string | null): string | null => {
    if (typeof value !== "string") return value;
    const result = sanitizeText(value);
    addCounts(counts, result.counts);
    return result.text;
  };
  const summary = sanitizeField(event.summary);
  const description = sanitizeField(event.description);
  const location = sanitizeField(event.location);
  const redactions = buildSummary(counts, "日历日程");
  return {
    value: {
      ...event,
      summary,
      description,
      location,
      ...(redactions ? { redactions } : {}),
    },
    redactions,
  };
}

export function sanitizeGmailDetail<
  T extends {
    subject: string | null;
    snippet: string | null;
    body: string;
  },
>(message: T): SanitizedEmailFields<T & { redactions?: EmailRedactionSummary }> {
  const summary = sanitizeGmailSummary(message);
  const counts = emptyCounts();
  if (summary.redactions) {
    counts.one_time_code = summary.redactions.otpCodes;
    counts.reset_link = summary.redactions.resetLinks;
    counts.magic_link = summary.redactions.magicLinks;
  }
  const bodyResult = sanitizeText(message.body);
  addCounts(counts, bodyResult.counts);
  const redactions = buildSummary(counts);
  return {
    value: {
      ...summary.value,
      body: bodyResult.text,
      ...(redactions ? { redactions } : {}),
    },
    redactions,
  };
}
