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

function classifySensitiveUrl(rawUrl: string): EmailRedactionCategory | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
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

  const tokenPattern = /\b[A-Z0-9]{4,8}\b/g;
  const replacements: Array<{ start: number; end: number }> = [];
  let tokenMatch: RegExpExecArray | null;
  while ((tokenMatch = tokenPattern.exec(input)) !== null) {
    const token = tokenMatch[0];
    if (!/\d/.test(token)) continue;
    if (/^(?:19|20)\d{2}$/.test(token) && token.length === 4) {
      // Avoid masking plain years unless they sit right inside a code phrase.
      const nearContext = contexts.some(
        (ctx) =>
          tokenMatch!.index >= ctx.start - 8 &&
          tokenMatch!.index + token.length <= ctx.end + 8,
      );
      if (!nearContext) continue;
    }
    const start = tokenMatch.index;
    const end = start + token.length;
    const nearContext = contexts.some(
      (ctx) => start >= ctx.start - 24 && end <= ctx.end + 24,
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
  const urls = replaceSensitiveUrls(input);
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

function buildSummary(counts: RedactionCounts): EmailRedactionSummary | null {
  const total = counts.one_time_code + counts.reset_link + counts.magic_link;
  if (total === 0) return null;
  const categories: EmailRedactionCategory[] = [];
  const labels: string[] = [];
  if (counts.one_time_code > 0) {
    categories.push("one_time_code");
    labels.push("一次性验证码");
  }
  if (counts.reset_link > 0) {
    categories.push("reset_link");
    labels.push("密码重置链接");
  }
  if (counts.magic_link > 0) {
    categories.push("magic_link");
    labels.push("Magic Link");
  }
  return {
    otpCodes: counts.one_time_code,
    resetLinks: counts.reset_link,
    magicLinks: counts.magic_link,
    total,
    categories,
    notice: `安全过滤：已脱敏邮件中的敏感内容（${labels.join("、")}）。`,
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
