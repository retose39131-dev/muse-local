import { DEFAULT_MAX_RETRY_AFTER_MS } from "./retry-classify.js";

export type { LlmErrorClassification } from "./retry-classify.js";
export {
  classifyRetryableLlmError,
  isContextLengthError,
} from "./retry-classify.js";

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
  maxRetryAfterMs: DEFAULT_MAX_RETRY_AFTER_MS,
  jitterRatio: 0.2,
};

function createAbortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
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
