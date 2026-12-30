import type { ProxyApprovalParams } from "./proxy-params.js";
import { STANDIN_TOKEN_PATTERN } from "./standin-service.js";

export const STANDIN_TOKEN_PLACEHOLDER = "[stand-in-token]";
export const REDACTED_PLACEHOLDER = "[redacted]";
export const MIXED_SENSITIVE_PLACEHOLDER = "[stand-in-token] [redacted]";
const MAX_AUDIT_VALUE_LENGTH = 512;
const PURE_AUTH_STANDIN_RE = /^(Bearer|Basic)\s+\[stand-in-token\]$/i;

export function isRedactedAuditPlaceholder(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed === REDACTED_PLACEHOLDER ||
    trimmed === STANDIN_TOKEN_PLACEHOLDER ||
    trimmed === MIXED_SENSITIVE_PLACEHOLDER ||
    PURE_AUTH_STANDIN_RE.test(trimmed)
  );
}

export const SENSITIVE_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "api-key",
  "x-goog-api-key",
  "x-google-api-key",
  "x-auth-token",
  "x-csrf-token",
  "x-xsrf-token",
  "x-session-token",
  "x-access-token",
  "x-muse-session",
  "x-webhook-secret",
]);

export const SENSITIVE_HEADER_PATTERN =
  /^(?:x-)?(?:api|auth|access|refresh|session|csrf|xsrf|secret|private|webhook)[-_]?(?:key|token|secret|password)$/i;

export function isSensitiveHeaderName(name: string): boolean {
  const lower = name.toLowerCase();
  return SENSITIVE_HEADERS.has(lower) || SENSITIVE_HEADER_PATTERN.test(lower);
}

function sortUniqueTokens(tokens: readonly string[]): string[] {
  return [...new Set(tokens.filter((token) => token.length > 0))].sort(
    (a, b) => b.length - a.length,
  );
}

function collectUrlTokenCandidates(tokens: readonly string[]): string[] {
  const candidates = new Set<string>();
  for (const token of tokens) {
    if (token.length === 0) continue;
    candidates.add(token);
    const encoded = encodeURIComponent(token);
    candidates.add(encoded);
    candidates.add(
      encoded.replace(/%[0-9A-F]{2}/g, (match) => match.toLowerCase()),
    );
  }
  return [...candidates].sort((a, b) => b.length - a.length);
}

function replaceStandInSubstrings(
  text: string,
  candidates: readonly string[],
  includePatternFallback: boolean,
): { value: string; hadToken: boolean } {
  let value = text;
  let hadToken = false;
  for (const candidate of candidates) {
    if (value.includes(candidate)) {
      hadToken = true;
      value = value.split(candidate).join(STANDIN_TOKEN_PLACEHOLDER);
    }
  }
  if (includePatternFallback) {
    const pattern = new RegExp(STANDIN_TOKEN_PATTERN.source, "g");
    const replaced = value.replace(pattern, () => {
      hadToken = true;
      return STANDIN_TOKEN_PLACEHOLDER;
    });
    value = replaced;
  }
  return { value, hadToken };
}

function truncateAuditValue(value: string): string {
  return value.length > MAX_AUDIT_VALUE_LENGTH
    ? `${value.slice(0, MAX_AUDIT_VALUE_LENGTH)}…`
    : value;
}

export function sanitizeHeadersForAudit(
  headers: Record<string, string>,
  tokens: readonly string[],
): Record<string, string> {
  const result: Record<string, string> = {};
  const sortedTokens = sortUniqueTokens(tokens);
  for (const [key, originalValue] of Object.entries(headers)) {
    const normalizedKey = key.toLowerCase();
    const replaced = replaceStandInSubstrings(
      originalValue,
      sortedTokens,
      true,
    );
    let value = replaced.value;
    if (isSensitiveHeaderName(normalizedKey)) {
      if (!replaced.hadToken) {
        value = REDACTED_PLACEHOLDER;
      } else {
        const trimmed = value.trim();
        const authMatch = PURE_AUTH_STANDIN_RE.exec(trimmed);
        if (trimmed === STANDIN_TOKEN_PLACEHOLDER) {
          value = STANDIN_TOKEN_PLACEHOLDER;
        } else if (authMatch) {
          value = `${authMatch[1]} ${STANDIN_TOKEN_PLACEHOLDER}`;
        } else {
          value = MIXED_SENSITIVE_PLACEHOLDER;
        }
      }
    }
    result[normalizedKey] = truncateAuditValue(value);
  }
  return result;
}

function safeDecodeUrlSegment(segment: string): string | null {
  if (!segment.includes("%")) return null;
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

export function sanitizeUrlForAudit(
  url: string,
  tokens: readonly string[],
): string {
  let sanitized: string;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return REDACTED_PLACEHOLDER;
    }
    parsed.username = "";
    parsed.password = "";
    sanitized = parsed.toString();
  } catch {
    return REDACTED_PLACEHOLDER;
  }
  const rawTokens = sortUniqueTokens(tokens);
  let value = replaceStandInSubstrings(
    sanitized,
    collectUrlTokenCandidates(rawTokens),
    true,
  ).value;
  if (value.includes("%")) {
    value = value
      .split(/([/?&#=]+)/)
      .map((part, index) => {
        if (index % 2 === 1) return part;
        const decoded = safeDecodeUrlSegment(part);
        if (decoded === null) return part;
        const replaced = replaceStandInSubstrings(decoded, rawTokens, true);
        return replaced.hadToken ? replaced.value : part;
      })
      .join("");
  }
  return value;
}

export function sanitizeBodyForAudit(
  body: string,
  tokens: readonly string[],
): string {
  const replaced = replaceStandInSubstrings(
    body,
    sortUniqueTokens(tokens),
    true,
  ).value;
  return truncateAuditValue(replaced);
}

export function buildAuditParams(
  params: ProxyApprovalParams,
  tokens: readonly string[],
): Record<string, unknown> {
  const rawHeaders: Record<string, string> = {};
  for (const [key, raw] of Object.entries(params.headers ?? {})) {
    if (typeof raw === "string") {
      rawHeaders[key.toLowerCase()] = raw;
    }
  }
  return {
    url: sanitizeUrlForAudit(params.url, tokens),
    method: params.method,
    client: params.client ?? "unknown",
    headers: sanitizeHeadersForAudit(rawHeaders, tokens),
    ...(params.body !== undefined
      ? { body: sanitizeBodyForAudit(params.body, tokens) }
      : {}),
    ...(params.passthrough ? { passthrough: true } : {}),
  };
}
