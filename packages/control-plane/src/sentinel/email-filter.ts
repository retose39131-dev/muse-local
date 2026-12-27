/**
 * Deterministic email safety filter for Sentinel-governed mailbox reads.
 * Removes one-time passcodes, password reset links and magic links before
 * email content can reach model context, and returns an auditable summary.
 */

export const EMAIL_REDACTION_CATEGORIES = [
  "one_time_code",
  "reset_link",
  "magic_link",
] as const;
export type EmailRedactionCategory =
  (typeof EMAIL_REDACTION_CATEGORIES)[number];

export const EMAIL_REDACTION_PLACEHOLDERS: Record<
  EmailRedactionCategory,
  string
> = {
  one_time_code: "[已脱敏验证码]",
  reset_link: "[已脱敏密码重置链接]",
  magic_link: "[已脱敏 Magic Link]",
};

export interface EmailRedactionSummary {
  otpCodes: number;
  resetLinks: number;
  magicLinks: number;
  total: number;
  categories: EmailRedactionCategory[];
  notice: string;
}

interface RedactionCounts {
  one_time_code: number;
  reset_link: number;
  magic_link: number;
}

function emptyCounts(): RedactionCounts {
  return { one_time_code: 0, reset_link: 0, magic_link: 0 };
}

function addCounts(target: RedactionCounts, source: RedactionCounts): void {
  target.one_time_code += source.one_time_code;
  target.reset_link += source.reset_link;
  target.magic_link += source.magic_link;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : _;
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : _;
    });
}

const HTML_EMAIL_TAG_PATTERN =
  /<\/?(?:html|head|body|table|thead|tbody|tr|td|th|div|p|br|span|a|style|script|section|article|h[1-6]|ul|ol|li)\b[^>]*>/i;

function normalizeEmailHtml(input: string): string {
  if (!HTML_EMAIL_TAG_PATTERN.test(input)) return input;
  let text = input
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  // Preserve anchor href URLs alongside visible label so sensitive links stay
  // visible to replaceSensitiveUrls after HTML stripping.
  text = text.replace(
    /<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi,
    (_m, dq: string | undefined, sq: string | undefined, bare: string | undefined, label: string) => {
      const href = decodeHtmlEntities(dq ?? sq ?? bare ?? "").trim();
      const visible = label.replace(/<[^>]+>/g, " ").trim();
      if (!href) return visible;
      if (!visible || visible === href) return ` ${href} `;
      return ` ${visible} (${href}) `;
    },
  );
  text = text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|tr|li|h[1-6]|section|article|table|blockquote)>/gi, "\n")
    .replace(/<\/(?:td|th)>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(text)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function classifySensitiveUrl(rawUrl: string): EmailRedactionCategory | null {
  let url: URL;
  try {
    url = new URL(rawUrl.replace(/&amp;/gi, "&"));
  } catch {
    return null;
  }
  const path = url.pathname.toLowerCase();
  const queryKeys = [...url.searchParams.keys()].map((key) =>
    key.toLowerCase(),
  );
  const hasSecretParam = queryKeys.some((key) =>
    /^(token|code|key|secret|signature|sig|otp|magic|reset|auth|verify|ticket|session)$/.test(
      key,
    ),
  );
  if (
    /(reset|forgot|recover|set[-_]?password|password[-_]?(reset|recovery)|recover[-_]?password)/i.test(
      path,
    ) ||
    /(reset|forgot|recover|password)/i.test(url.search)
  ) {
    return "reset_link";
  }
  const looksLikeAuthPath =
    /(magic[-_]?link|magic|signin|sign[-_]?in|log[-_]?in|login|auth|verify|confirm|activate|invite)/i.test(
      path,
    );
  if (looksLikeAuthPath && (hasSecretParam || /magic/i.test(path))) {
    return "magic_link";
  }
  if (hasSecretParam && /(magic[-_]?link|magic)/i.test(url.hostname)) {
    return "magic_link";
  }
  return null;
}

function replaceSensitiveUrls(input: string): {
  text: string;
  counts: RedactionCounts;
} {
  const counts = emptyCounts();
  const pattern = /https?:\/\/[^\s<>"'\u3000]+/gi;
  const text = input.replace(pattern, (matched) => {
    let urlText = matched;
    let trailing = "";
    while (/[.,;:!?)\]}]+$/.test(urlText)) {
      trailing = `${urlText.slice(-1)}${trailing}`;
      urlText = urlText.slice(0, -1);
    }
    const category = classifySensitiveUrl(urlText);
    if (!category) return matched;
    counts[category] += 1;
    return `${EMAIL_REDACTION_PLACEHOLDERS[category]}${trailing}`;
  });
  return { text, counts };
}

const CURRENCY_CODE_SOURCE = "USD|CNY|RMB|EUR|GBP|JPY|AUD|CAD|HKD";
const LEADING_CURRENCY_CODE_RE = new RegExp(
  `^(?:${CURRENCY_CODE_SOURCE})[-\\s]?\\d`,
  "i",
);
const BEFORE_CURRENCY_CODE_RE = new RegExp(
  `\\b(?:${CURRENCY_CODE_SOURCE})\\s*$`,
  "i",
);
const AFTER_CURRENCY_CODE_RE = new RegExp(
  `^\\s*(?:(?:${CURRENCY_CODE_SOURCE})\\b|元)`,
  "i",
);
const ISO_DATE_RE =
  /^(?:19|20)\d{2}[- ](?:0[1-9]|1[0-2])[- ](?:0[1-9]|[12]\d|3[01])$/;

function looksLikeMonetaryAmount(
  input: string,
  start: number,
  end: number,
): boolean {
  const matched = input.slice(start, end);
  if (LEADING_CURRENCY_CODE_RE.test(matched)) {
    return true;
  }
  const before = input.slice(Math.max(0, start - 4), start);
  if (/[$€£¥￥₩₹]\s*$/.test(before)) return true;
  const beforeLong = input.slice(Math.max(0, start - 10), start);
  if (BEFORE_CURRENCY_CODE_RE.test(beforeLong)) {
    return true;
  }
  const after = input.slice(end, end + 8);
  return AFTER_CURRENCY_CODE_RE.test(after);
}

const OTP_CONTEXT_PATTERN =
  /(?:验证码|校验码|动态码|安全码|一次性(?:验证码|密码|口令|代码)|verification\s+code|one[-\s]?time\s+(?:passcode|password|code|pin)|security\s+code|login\s+code|sign[-\s]?in\s+code|authentication\s+code|confirmation\s+code|passcode|\botp\b|sign[-\s]?in|log[-\s]?in|verify|认证|登录)/gi;

function replaceOtpCodes(input: string): {
  text: string;
  counts: RedactionCounts;
} {
  const counts = emptyCounts();
  const contexts: Array<{ start: number; end: number }> = [];
  OTP_CONTEXT_PATTERN.lastIndex = 0;
  let contextMatch: RegExpExecArray | null;
  while ((contextMatch = OTP_CONTEXT_PATTERN.exec(input)) !== null) {
    contexts.push({
      start: contextMatch.index,
      end: contextMatch.index + contextMatch[0].length,
    });
    if (contextMatch[0].length === 0) OTP_CONTEXT_PATTERN.lastIndex += 1;
  }
  if (contexts.length === 0) return { text: input, counts };

  const tokenPattern =
    /\b(?:[A-Z]{1,4}[- ]\d{4,8}|\d{2,4}(?:[- ]\d{2,4}){1,2}|\d{4,8}|[A-Z0-9]{4,8})\b/g;
  const contextWindow = 80;
  const replacements: Array<{ start: number; end: number }> = [];
  let tokenMatch: RegExpExecArray | null;
  while ((tokenMatch = tokenPattern.exec(input)) !== null) {
    const token = tokenMatch[0];
    if (!/\d/.test(token)) continue;
    const start = tokenMatch.index;
    const end = start + token.length;
    if (ISO_DATE_RE.test(token)) continue;
    if (/^(?:19|20)\d{2}$/.test(token) && token.length === 4) {
      // Avoid masking plain years unless they sit right inside a code phrase.
      const nearContext = contexts.some(
        (ctx) => start >= ctx.start - 12 && end <= ctx.end + 16,
      );
      if (!nearContext) continue;
    }
    if (looksLikeMonetaryAmount(input, start, end)) continue;
    const nearContext = contexts.some(
      (ctx) =>
        start >= ctx.start - contextWindow &&
        end <= ctx.end + contextWindow,
    );
    if (!nearContext) continue;
    replacements.push({ start, end });
  }
  if (replacements.length === 0) return { text: input, counts };

  let output = "";
  let cursor = 0;
  for (const replacement of replacements) {
    if (replacement.start < cursor) continue;
    output += input.slice(cursor, replacement.start);
    output += EMAIL_REDACTION_PLACEHOLDERS.one_time_code;
    counts.one_time_code += 1;
    cursor = replacement.end;
  }
  output += input.slice(cursor);
  return { text: output, counts };
}

function sanitizeText(input: string): {
  text: string;
  counts: RedactionCounts;
} {
  const normalized = normalizeEmailHtml(input);
  const urls = replaceSensitiveUrls(normalized);
  const otp = replaceOtpCodes(urls.text);
  return {
    text: otp.text,
    counts: {
      one_time_code: otp.counts.one_time_code,
      reset_link: urls.counts.reset_link,
      magic_link: urls.counts.magic_link,
    },
  };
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
