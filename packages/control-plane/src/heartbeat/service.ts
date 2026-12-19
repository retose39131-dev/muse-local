import { eq } from "drizzle-orm";
import {
  DEFAULT_HEARTBEAT_INTERVAL_MINUTES,
  MAX_HEARTBEAT_INTERVAL_MINUTES,
  MIN_HEARTBEAT_INTERVAL_MINUTES,
  type HeartbeatSettingsDto,
  type HeartbeatSettingsUpdateRequest,
} from "@muse/shared";
import type { ChatOrchestrator } from "../chat/orchestrator.js";
import type { MuseDatabase } from "../db/client.js";
import { heartbeatSettings } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { SystemFilesService } from "../system-files/service.js";

export const DEFAULT_HEARTBEAT_INTERVAL_MS =
  DEFAULT_HEARTBEAT_INTERVAL_MINUTES * 60 * 1000;
export const DEFAULT_HEARTBEAT_SWEEP_INTERVAL_MS = 60 * 1000;

/** Persisted Heartbeat settings and schedule state. */
export type HeartbeatSettingsRow = typeof heartbeatSettings.$inferSelect;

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

export interface HeartbeatTickResult {
  checked: boolean;
  triggered: boolean;
  skipped: boolean;
  reason: "disabled" | "not_due" | "empty" | "active_run" | "closed" | "error" | null;
  runId: string | null;
  nextCheckAt: string | null;
}

export interface HeartbeatServiceOptions {
  db?: MuseDatabase;
  clock?: () => Date;
  systemFiles: SystemFilesService;
  orchestrator: ChatOrchestrator;
  intervalMs?: number;
  sweepIntervalMs?: number;
}

function toSettingsDto(row: HeartbeatSettingsRow): HeartbeatSettingsDto {
  return {
    enabled: row.enabled,
    intervalMinutes: row.intervalMinutes,
    nextCheckAt:
      row.nextCheckAt !== null
        ? new Date(row.nextCheckAt).toISOString()
        : null,
    lastCheckedAt:
      row.lastCheckedAt !== null
        ? new Date(row.lastCheckedAt).toISOString()
        : null,
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export class HeartbeatService {
  private readonly db?: MuseDatabase;
  private readonly clock: () => Date;
  private readonly systemFiles: SystemFilesService;
  private readonly orchestrator: ChatOrchestrator;
  private readonly timer: ReturnType<typeof setInterval> | null;
  private state: HeartbeatSettingsRow;
  private closed = false;

  constructor(options: HeartbeatServiceOptions) {
    this.db = options.db;
    this.clock = options.clock ?? (() => new Date());
    this.systemFiles = options.systemFiles;
    this.orchestrator = options.orchestrator;
    this.state = this.initializeState(options.intervalMs);
    const sweepMs =
      options.sweepIntervalMs ?? DEFAULT_HEARTBEAT_SWEEP_INTERVAL_MS;
    if (sweepMs > 0) {
      this.timer = setInterval(() => {
        this.tick();
      }, sweepMs);
      this.timer.unref?.();
    } else {
      this.timer = null;
    }
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private intervalMinutesFromOptions(intervalMs?: number): number {
    if (intervalMs === undefined) return DEFAULT_HEARTBEAT_INTERVAL_MINUTES;
    return Math.min(
      MAX_HEARTBEAT_INTERVAL_MINUTES,
      Math.max(
        MIN_HEARTBEAT_INTERVAL_MINUTES,
        Math.round(intervalMs / 60_000),
      ),
    );
  }

  private initializeState(intervalMs?: number): HeartbeatSettingsRow {
    const now = this.nowMs();
    if (this.db) {
      const existing = this.db
        .select()
        .from(heartbeatSettings)
        .where(eq(heartbeatSettings.id, 1))
        .get();
      if (existing) {
        const restored: HeartbeatSettingsRow = {
          id: existing.id,
          enabled: existing.enabled,
          intervalMinutes: existing.intervalMinutes,
          nextCheckAt: existing.nextCheckAt,
          lastCheckedAt: existing.lastCheckedAt,
          updatedAt: existing.updatedAt,
        };
        if (restored.enabled && restored.nextCheckAt === null) {
          restored.nextCheckAt =
            now + restored.intervalMinutes * 60_000;
          restored.updatedAt = now;
        }
        return restored;
      }
    }
    const intervalMinutes = this.intervalMinutesFromOptions(intervalMs);
    const row: HeartbeatSettingsRow = {
      id: 1,
      enabled: true,
      intervalMinutes,
      nextCheckAt: now + intervalMinutes * 60_000,
      lastCheckedAt: null,
      updatedAt: now,
    };
    this.persistState(row);
    return row;
  }

  private persistState(row: HeartbeatSettingsRow = this.state): void {
    if (!this.db) return;
    this.db
      .insert(heartbeatSettings)
      .values({
        id: 1,
        enabled: row.enabled,
        intervalMinutes: row.intervalMinutes,
        nextCheckAt: row.nextCheckAt,
        lastCheckedAt: row.lastCheckedAt,
        updatedAt: row.updatedAt,
      })
      .onConflictDoUpdate({
        target: heartbeatSettings.id,
        set: {
          enabled: row.enabled,
          intervalMinutes: row.intervalMinutes,
          nextCheckAt: row.nextCheckAt,
          lastCheckedAt: row.lastCheckedAt,
          updatedAt: row.updatedAt,
        },
      })
      .run();
  }

  getSettings(): HeartbeatSettingsDto {
    return toSettingsDto(this.state);
  }

  updateSettings(
    request: HeartbeatSettingsUpdateRequest,
  ): HeartbeatSettingsDto {
    const now = this.nowMs();
    const nextEnabled = request.enabled ?? this.state.enabled;
    const nextIntervalMinutes =
      request.intervalMinutes ?? this.state.intervalMinutes;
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
    const intervalChanged =
      nextIntervalMinutes !== this.state.intervalMinutes;
    let nextCheckAt = this.state.nextCheckAt;
    if (!nextEnabled) {
      nextCheckAt = null;
    } else if (
      !this.state.enabled ||
      intervalChanged ||
      nextCheckAt === null
    ) {
      nextCheckAt = now + nextIntervalMinutes * 60_000;
    }
    this.state = {
      ...this.state,
      enabled: nextEnabled,
      intervalMinutes: nextIntervalMinutes,
      nextCheckAt,
      updatedAt: now,
    };
    this.persistState();
    return toSettingsDto(this.state);
  }

  getNextCheckAt(): string | null {
    return this.state.nextCheckAt !== null
      ? new Date(this.state.nextCheckAt).toISOString()
      : null;
  }

  tick(now: Date = this.clock()): HeartbeatTickResult {
    if (this.closed) {
      return {
        checked: false,
        triggered: false,
        skipped: true,
        reason: "closed",
        runId: null,
        nextCheckAt: this.getNextCheckAt(),
      };
    }
    if (!this.state.enabled) {
      return {
        checked: false,
        triggered: false,
        skipped: true,
        reason: "disabled",
        runId: null,
        nextCheckAt: null,
      };
    }
    const nowMs = now.getTime();
    if (this.state.nextCheckAt === null || nowMs < this.state.nextCheckAt) {
      return {
        checked: false,
        triggered: false,
        skipped: true,
        reason: "not_due",
        runId: null,
        nextCheckAt: this.getNextCheckAt(),
      };
    }
    if (this.orchestrator.hasActiveRun("main")) {
      return {
        checked: true,
        triggered: false,
        skipped: true,
        reason: "active_run",
        runId: null,
        nextCheckAt: this.getNextCheckAt(),
      };
    }

    // Advance and persist the schedule slot even when the checklist is empty
    // or the Run cannot start, so restarts do not re-check immediately.
    this.state = {
      ...this.state,
      nextCheckAt: nowMs + this.state.intervalMinutes * 60_000,
      lastCheckedAt: nowMs,
      updatedAt: nowMs,
    };
    const content = this.systemFiles
      .getCoreContentSync("HEARTBEAT.md")
      .trim();
    const items = extractHeartbeatChecklistItems(content);
    if (items.length === 0) {
      this.persistState();
      return {
        checked: true,
        triggered: false,
        skipped: true,
        reason: "empty",
        runId: null,
        nextCheckAt: this.getNextCheckAt(),
      };
    }
    let runId: string;
    try {
      const run = this.orchestrator.startHeartbeatRun({
        instruction:
          "请逐项检查 HEARTBEAT.md 中的巡检清单，执行需要处理的行动；只有出现实质结果或需要主人关注的事项时才在回复中汇报，若无实质进展或无需主人关注请只回复 [NO_ACTION]。",
        content,
      });
      runId = run.id;
    } catch {
      // Model not configured or Run creation failed: stay quiet until next slot.
      this.persistState();
      return {
        checked: true,
        triggered: false,
        skipped: true,
        reason: "error",
        runId: null,
        nextCheckAt: this.getNextCheckAt(),
      };
    }
    this.persistState();
    return {
      checked: true,
      triggered: true,
      skipped: false,
      reason: null,
      runId,
      nextCheckAt: this.getNextCheckAt(),
    };
  }

  check(now: Date = this.clock()): HeartbeatTickResult {
    return this.tick(now);
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
  }
}
