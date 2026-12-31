export const BASE_EVENT_HOOK_BACKOFF_MS = 60_000;
export const MAX_EVENT_HOOK_EXP_BACKOFF_MS = 6 * 3600_000;
export const MAX_EVENT_HOOK_RETRY_AFTER_MS = 24 * 3600_000;

export function computeFailureBackoffUntil(
  nowMs: number,
  consecutiveFailures: number,
): number {
  const exponent = Math.max(0, Math.min(consecutiveFailures - 1, 20));
  const delayMs = Math.min(
    BASE_EVENT_HOOK_BACKOFF_MS * Math.pow(2, exponent),
    MAX_EVENT_HOOK_EXP_BACKOFF_MS,
  );
  return nowMs + delayMs;
}

export function computeRetryAfterBackoffUntil(
  nowMs: number,
  retryAfterSeconds: number | null,
): number | null {
  if (
    retryAfterSeconds === null ||
    !Number.isFinite(retryAfterSeconds) ||
    retryAfterSeconds <= 0
  ) {
    return null;
  }
  const delayMs = Math.min(
    Math.max(Math.round(retryAfterSeconds * 1_000), 1_000),
    MAX_EVENT_HOOK_RETRY_AFTER_MS,
  );
  return nowMs + delayMs;
}
