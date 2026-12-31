export interface LlmRetryPolicy {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  maxRetryAfterMs: number;
  jitterRatio: number;
}

export const DEFAULT_LLM_RETRY_POLICY: LlmRetryPolicy = {
  maxRetries: 3,
  baseDelayMs: 400,
  maxDelayMs: 8_000,
  maxRetryAfterMs: 15_000,
  jitterRatio: 0.2,
};

export interface LlmErrorClassification {
  retryable: boolean;
  reason: string;
  statusCode: number | null;
  retryAfterMs: number | null;
}

const MAX_CAUSE_DEPTH = 5;

const NON_RETRYABLE_STATUS_CODES = new Set([400, 401, 403, 404, 413, 422]);
const RETRYABLE_STATUS_CODES = new Set([408, 429, 500, 502, 503, 504, 529]);
const RETRYABLE_ERROR_CODES = new Set([
  "ECONNRESET",
  "ETIMEDOUT",
  "EPIPE",
  "EAI_AGAIN",
  "ENOTFOUND",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
]);

const CONTEXT_LENGTH_PATTERNS: readonly RegExp[] = [
  /context_length_exceeded/i,
  /maximum context length/i,
  /prompt is too long/i,
  /too many tokens/i,
  /input exceeds/i,
  /token limit/i,
  /request_too_large/i,
  /input token count.*exceeds/i,
  /context window.*(?:exceed|limit|overflow|too long)/i,
];

const AUTH_OR_RATE_LIMIT_PATTERN =
  /\b(?:rate[\s_-]*limit|too many requests|unauthorized|invalid_api_key|authentication|forbidden)\b/i;

const PAYLOAD_TOO_LARGE_CONTEXT_PATTERN =
  /\b(?:token|context|prompt|length|request_too_large)\b/i;

const TRANSIENT_MESSAGE_PATTERNS: ReadonlyArray<{
  pattern: RegExp;
  reason: string;
}> = [
  { pattern: /\brate[\s_-]*limit/i, reason: "rate_limit" },
  { pattern: /\boverloaded\b/i, reason: "overloaded" },
  { pattern: /\bservice unavailable\b/i, reason: "service_unavailable" },
  { pattern: /\bbad gateway\b/i, reason: "bad_gateway" },
  { pattern: /\bgateway timeout\b/i, reason: "gateway_timeout" },
  { pattern: /\bfetch failed\b/i, reason: "fetch_failed" },
  { pattern: /\bsocket hang up\b/i, reason: "socket_hang_up" },
];

function createAbortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

function collectErrorChain(error: unknown): unknown[] {
  const chain: unknown[] = [];
  const seen = new Set<object>();
  let current: unknown = error;
  let depth = 0;

  while (current !== undefined && current !== null && depth <= MAX_CAUSE_DEPTH) {
    if (typeof current === "object") {
      if (seen.has(current)) break;
      seen.add(current);
    }
    chain.push(current);
    const record = asRecord(current);
    if (!record) break;
    if (record.cause !== undefined && record.cause !== null) {
      current = record.cause;
    } else if (record.lastError !== undefined && record.lastError !== null) {
      current = record.lastError;
    } else if (Array.isArray(record.errors) && record.errors.length > 0) {
      current = record.errors[record.errors.length - 1];
    } else {
      break;
    }
    depth += 1;
  }

  return chain;
}

function validHttpStatus(value: unknown): number | null {
  if (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 100 &&
    value <= 599
  ) {
    return value;
  }
  return null;
}

function extractStatusCode(chain: readonly unknown[]): number | null {
  for (const node of chain) {
    const record = asRecord(node);
    if (!record) continue;
    const direct =
      validHttpStatus(record.statusCode) ?? validHttpStatus(record.status);
    if (direct !== null) return direct;

    const response = asRecord(record.response);
    if (response) {
      const fromResponse =
        validHttpStatus(response.status) ??
        validHttpStatus(response.statusCode);
      if (fromResponse !== null) return fromResponse;
    }

    const data = asRecord(record.data);
    if (data) {
      const fromData =
        validHttpStatus(data.status) ??
        validHttpStatus(asRecord(data.error)?.status);
      if (fromData !== null) return fromData;
    }
  }
  return null;
}

function lookupHeader(headers: unknown, targetLower: string): string | null {
  if (!headers || typeof headers !== "object") return null;
  const withGet = headers as { get?: unknown };
  if (typeof withGet.get === "function") {
    const value = (withGet.get as (name: string) => unknown)(targetLower);
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
    return null;
  }
  for (const [key, rawValue] of Object.entries(
    headers as Record<string, unknown>,
  )) {
    if (key.toLowerCase() !== targetLower) continue;
    if (typeof rawValue === "string" && rawValue.trim().length > 0) {
      return rawValue.trim();
    }
    if (
      Array.isArray(rawValue) &&
      typeof rawValue[0] === "string" &&
      rawValue[0].trim().length > 0
    ) {
      return rawValue[0].trim();
    }
  }
  return null;
}

function parseRetryAfterValue(
  raw: string,
  unit: "ms" | "seconds_or_date",
  nowMs: number,
): number | null {
  const numeric = Number(raw);
  if (Number.isFinite(numeric)) {
    return unit === "ms" ? numeric : numeric * 1000;
  }
  if (unit === "seconds_or_date") {
    const parsedDate = Date.parse(raw);
    if (Number.isFinite(parsedDate)) {
      return parsedDate - nowMs;
    }
  }
  return null;
}

function extractRetryAfterMs(
  chain: readonly unknown[],
  maxRetryAfterMs: number,
  nowMs: number,
): number | null {
  const cap = Math.max(0, maxRetryAfterMs);
  for (const node of chain) {
    const record = asRecord(node);
    if (!record) continue;
    const headerSources = [
      record.responseHeaders,
      record.headers,
      asRecord(record.response)?.headers,
    ];
    for (const source of headerSources) {
      const msHeader = lookupHeader(source, "retry-after-ms");
      if (msHeader !== null) {
        const parsed = parseRetryAfterValue(msHeader, "ms", nowMs);
        if (parsed !== null) {
          return Math.round(Math.min(cap, Math.max(0, parsed)));
        }
      }
      const secHeader = lookupHeader(source, "retry-after");
      if (secHeader !== null) {
        const parsed = parseRetryAfterValue(secHeader, "seconds_or_date", nowMs);
        if (parsed !== null) {
          return Math.round(Math.min(cap, Math.max(0, parsed)));
        }
      }
    }
  }
  return null;
}

function collectSearchableTexts(chain: readonly unknown[]): string[] {
  const texts: string[] = [];
  const pushString = (value: unknown): void => {
    if (typeof value === "string" && value.trim().length > 0) {
      texts.push(value);
    }
  };
  for (const node of chain) {
    if (typeof node === "string") {
      pushString(node);
      continue;
    }
    const record = asRecord(node);
    if (!record) continue;
    pushString(record.message);
    pushString(record.code);
    pushString(record.type);
    pushString(record.responseBody);
    const data = asRecord(record.data);
    if (data) {
      pushString(data.message);
      pushString(data.code);
      pushString(data.type);
      const dataError = asRecord(data.error);
      if (dataError) {
        pushString(dataError.message);
        pushString(dataError.code);
        pushString(dataError.type);
      }
    }
  }
  return texts;
}

function isAbortErrorInChain(chain: readonly unknown[]): boolean {
  for (const node of chain) {
    const record = asRecord(node);
    if (!record) continue;
    if (record.name === "AbortError" || record.code === "ABORT_ERR") {
      return true;
    }
  }
  return false;
}

function extractRetryableErrorCode(chain: readonly unknown[]): string | null {
  for (const node of chain) {
    const record = asRecord(node);
    if (!record || typeof record.code !== "string") continue;
    const normalized = record.code.trim().toUpperCase();
    if (RETRYABLE_ERROR_CODES.has(normalized)) {
      return normalized;
    }
  }
  return null;
}

export function isContextLengthError(error: unknown): boolean {
  const chain = collectErrorChain(error);
  if (chain.length === 0) return false;

  const statusCode = extractStatusCode(chain);
  if (statusCode === 401 || statusCode === 403 || statusCode === 429) {
    return false;
  }

  const combined = collectSearchableTexts(chain).join("\n");
  if (!combined) return false;

  if (
    AUTH_OR_RATE_LIMIT_PATTERN.test(combined) &&
    !/context_length_exceeded/i.test(combined)
  ) {
    return false;
  }

  if (CONTEXT_LENGTH_PATTERNS.some((pattern) => pattern.test(combined))) {
    return true;
  }

  if (statusCode === 413 && PAYLOAD_TOO_LARGE_CONTEXT_PATTERN.test(combined)) {
    return true;
  }

  return false;
}

export function classifyRetryableLlmError(
  error: unknown,
  options?: { maxRetryAfterMs?: number; nowMs?: number },
): LlmErrorClassification {
  const chain = collectErrorChain(error);
  if (isAbortErrorInChain(chain)) {
    return {
      retryable: false,
      reason: "aborted",
      statusCode: null,
      retryAfterMs: null,
    };
  }

  const statusCode = extractStatusCode(chain);
  if (isContextLengthError(error)) {
    return {
      retryable: false,
      reason: "context_length_exceeded",
      statusCode,
      retryAfterMs: null,
    };
  }

  if (statusCode !== null && NON_RETRYABLE_STATUS_CODES.has(statusCode)) {
    return {
      retryable: false,
      reason: `http_${statusCode}`,
      statusCode,
      retryAfterMs: null,
    };
  }

  const maxRetryAfterMs =
    options?.maxRetryAfterMs ?? DEFAULT_LLM_RETRY_POLICY.maxRetryAfterMs;
  const retryAfterMs = extractRetryAfterMs(
    chain,
    maxRetryAfterMs,
    options?.nowMs ?? Date.now(),
  );

  if (statusCode !== null && RETRYABLE_STATUS_CODES.has(statusCode)) {
    return {
      retryable: true,
      reason: `http_${statusCode}`,
      statusCode,
      retryAfterMs,
    };
  }

  const networkCode = extractRetryableErrorCode(chain);
  if (networkCode !== null) {
    return {
      retryable: true,
      reason: `network_${networkCode.toLowerCase()}`,
      statusCode,
      retryAfterMs,
    };
  }

  if (statusCode === null || statusCode >= 500) {
    const combined = collectSearchableTexts(chain).join("\n");
    for (const candidate of TRANSIENT_MESSAGE_PATTERNS) {
      if (candidate.pattern.test(combined)) {
        return {
          retryable: true,
          reason: candidate.reason,
          statusCode,
          retryAfterMs,
        };
      }
    }
  }

  return {
    retryable: false,
    reason: "non_retryable",
    statusCode,
    retryAfterMs: null,
  };
}

export function computeRetryDelayMs(
  attempt: number,
  policy: LlmRetryPolicy,
  retryAfterMs: number | null,
  random: () => number = Math.random,
): number {
  const maxRetryAfter = Math.max(0, policy.maxRetryAfterMs);
  if (retryAfterMs !== null && Number.isFinite(retryAfterMs)) {
    return Math.round(Math.min(maxRetryAfter, Math.max(0, retryAfterMs)));
  }

  const safeAttempt = Math.max(0, Math.floor(attempt));
  const maxDelay = Math.max(0, policy.maxDelayMs);
  const base = Math.min(
    maxDelay,
    Math.max(0, policy.baseDelayMs) * 2 ** safeAttempt,
  );
  const jitterRatio = Math.min(1, Math.max(0, policy.jitterRatio));
  const factor = Math.min(1, Math.max(0, random()));
  const jittered = base * (1 + (factor * 2 - 1) * jitterRatio);
  return Math.round(Math.min(maxDelay, Math.max(0, jittered)));
}

export function sleepWithAbort(
  ms: number,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  const delay = Math.max(0, Math.round(ms));
  if (delay === 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delay);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
