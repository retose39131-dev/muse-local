import {
  DEFAULT_HEARTBEAT_INTERVAL_MINUTES,
  MAX_HEARTBEAT_INTERVAL_MINUTES,
  MIN_HEARTBEAT_INTERVAL_MINUTES,
  type HeartbeatSettingsDto,
  type HeartbeatSettingsUpdateRequest,
} from "@muse/shared";
import { heartbeatSettings } from "../db/schema.js";
import { AppError } from "../errors.js";

export const DEFAULT_HEARTBEAT_INTERVAL_MS =
  DEFAULT_HEARTBEAT_INTERVAL_MINUTES * 60 * 1000;
export const DEFAULT_HEARTBEAT_SWEEP_INTERVAL_MS = 60 * 1000;

/** Persisted Heartbeat settings and schedule state. */
export type HeartbeatSettingsRow = typeof heartbeatSettings.$inferSelect;

export interface HeartbeatTickResult {
  checked: boolean;
  triggered: boolean;
  skipped: boolean;
  reason: "disabled" | "not_due" | "empty" | "active_run" | "closed" | "error" | null;
  runId: string | null;
  nextCheckAt: string | null;
}

/**
 * Extract only explicit unchecked Markdown checklist items (`- [ ] ...` or
 * `* [ ] ...`). Headings, comments, completed `[x]` items and plain prose are
 * ignored so explanatory text in HEARTBEAT.md cannot trigger empty Runs.
 */
export function extractHeartbeatChecklistItems(markdown: string): string[] {
  const withoutComments = markdown.replace(/<!--[\s\S]*?-->/g, "");
  const items: string[] = [];
  let inFence = false;
  for (const rawLine of withoutComments.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (/^(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^[-*]\s+\[ \]\s+(.+)$/.exec(line);
    if (!match) continue;
    const item = match[1]!.trim();
    if (item.length > 0) items.push(item);
  }
  return items;
}

export function clampHeartbeatIntervalMinutes(intervalMs?: number): number {
  if (intervalMs === undefined) return DEFAULT_HEARTBEAT_INTERVAL_MINUTES;
  return Math.min(
    MAX_HEARTBEAT_INTERVAL_MINUTES,
    Math.max(
      MIN_HEARTBEAT_INTERVAL_MINUTES,
      Math.round(intervalMs / 60_000),
    ),
  );
}

export function formatHeartbeatNextCheckAt(nextCheckAt: number | null): string | null {
  return nextCheckAt !== null ? new Date(nextCheckAt).toISOString() : null;
}

export function toHeartbeatSettingsDto(
  row: HeartbeatSettingsRow,
): HeartbeatSettingsDto {
  return {
    enabled: row.enabled,
    intervalMinutes: row.intervalMinutes,
    nextCheckAt: formatHeartbeatNextCheckAt(row.nextCheckAt),
    lastCheckedAt:
      row.lastCheckedAt !== null
        ? new Date(row.lastCheckedAt).toISOString()
        : null,
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export function createInitialHeartbeatState(
  now: number,
  intervalMs?: number,
): HeartbeatSettingsRow {
  const intervalMinutes = clampHeartbeatIntervalMinutes(intervalMs);
  return {
    id: 1,
    enabled: true,
    intervalMinutes,
    nextCheckAt: now + intervalMinutes * 60_000,
    lastCheckedAt: null,
    updatedAt: now,
  };
}

export function restoreHeartbeatState(
  existing: HeartbeatSettingsRow,
  now: number,
): HeartbeatSettingsRow {
  const restored: HeartbeatSettingsRow = {
    id: existing.id,
    enabled: existing.enabled,
    intervalMinutes: existing.intervalMinutes,
    nextCheckAt: existing.nextCheckAt,
    lastCheckedAt: existing.lastCheckedAt,
    updatedAt: existing.updatedAt,
  };
  if (restored.enabled && restored.nextCheckAt === null) {
    restored.nextCheckAt = now + restored.intervalMinutes * 60_000;
    restored.updatedAt = now;
  }
  return restored;
}

export function applyHeartbeatSettingsUpdate(
  current: HeartbeatSettingsRow,
  request: HeartbeatSettingsUpdateRequest,
  now: number,
): HeartbeatSettingsRow {
  const nextEnabled = request.enabled ?? current.enabled;
  const nextIntervalMinutes =
    request.intervalMinutes ?? current.intervalMinutes;
  if (
    !Number.isInteger(nextIntervalMinutes) ||
    nextIntervalMinutes < MIN_HEARTBEAT_INTERVAL_MINUTES ||
    nextIntervalMinutes > MAX_HEARTBEAT_INTERVAL_MINUTES
  ) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Heartbeat interval must be between 1 and 1440 minutes",
    );
  }
  const intervalChanged = nextIntervalMinutes !== current.intervalMinutes;
  let nextCheckAt = current.nextCheckAt;
  if (!nextEnabled) {
    nextCheckAt = null;
  } else if (!current.enabled || intervalChanged || nextCheckAt === null) {
    nextCheckAt = now + nextIntervalMinutes * 60_000;
  }
  return {
    ...current,
    enabled: nextEnabled,
    intervalMinutes: nextIntervalMinutes,
    nextCheckAt,
    updatedAt: now,
  };
}

export function advanceHeartbeatSchedule(
  current: HeartbeatSettingsRow,
  nowMs: number,
): HeartbeatSettingsRow {
  return {
    ...current,
    nextCheckAt: nowMs + current.intervalMinutes * 60_000,
    lastCheckedAt: nowMs,
    updatedAt: nowMs,
  };
}
