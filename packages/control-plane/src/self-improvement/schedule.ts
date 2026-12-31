export const DEFAULT_SWEEP_INTERVAL_MS = 60_000;
export const DEFAULT_INTERVAL_MINUTES = 360;
export const MIN_INTERVAL_MINUTES = 15;
export const MAX_INTERVAL_MINUTES = 10_080;

export function clampIntervalMinutes(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_INTERVAL_MINUTES;
  }
  return Math.min(MAX_INTERVAL_MINUTES, Math.max(MIN_INTERVAL_MINUTES, Math.trunc(value)));
}

export function computeNextRunAt(nowMs: number, intervalMinutes: number): number {
  return nowMs + intervalMinutes * 60_000;
}

export function computeUpdatedNextRunAt(input: {
  nowMs: number;
  currentEnabled: boolean;
  currentIntervalMinutes: number;
  currentNextRunAt: number | null;
  nextEnabled: boolean;
  nextIntervalMinutes: number;
}): number | null {
  if (!input.nextEnabled) return null;
  if (
    !input.currentEnabled ||
    input.nextIntervalMinutes !== input.currentIntervalMinutes ||
    input.currentNextRunAt === null
  ) {
    return computeNextRunAt(input.nowMs, input.nextIntervalMinutes);
  }
  return input.currentNextRunAt;
}

export function startSweepTimer(
  sweepIntervalMs: number,
  onSweep: () => void,
): ReturnType<typeof setInterval> | null {
  if (sweepIntervalMs <= 0) return null;
  const timer = setInterval(onSweep, sweepIntervalMs);
  timer.unref?.();
  return timer;
}
