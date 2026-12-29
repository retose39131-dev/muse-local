import { eq } from "drizzle-orm";
import type {
  HeartbeatSettingsDto,
  HeartbeatSettingsUpdateRequest,
} from "@muse/shared";
import type { ChatOrchestrator } from "../chat/orchestrator.js";
import type { MuseDatabase } from "../db/client.js";
import { heartbeatSettings } from "../db/schema.js";
import type { SystemFilesService } from "../system-files/service.js";
import {
  advanceHeartbeatSchedule,
  applyHeartbeatSettingsUpdate,
  createInitialHeartbeatState,
  DEFAULT_HEARTBEAT_SWEEP_INTERVAL_MS,
  extractHeartbeatChecklistItems,
  formatHeartbeatNextCheckAt,
  restoreHeartbeatState,
  toHeartbeatSettingsDto,
  type HeartbeatSettingsRow,
  type HeartbeatTickResult,
} from "./heartbeat-schedule.js";

export {
  DEFAULT_HEARTBEAT_INTERVAL_MS,
  DEFAULT_HEARTBEAT_SWEEP_INTERVAL_MS,
  extractHeartbeatChecklistItems,
  type HeartbeatSettingsRow,
  type HeartbeatTickResult,
} from "./heartbeat-schedule.js";

export interface HeartbeatServiceOptions {
  db?: MuseDatabase;
  clock?: () => Date;
  systemFiles: SystemFilesService;
  orchestrator: ChatOrchestrator;
  intervalMs?: number;
  sweepIntervalMs?: number;
}

const HEARTBEAT_RUN_INSTRUCTION =
  "请逐项检查 HEARTBEAT.md 中的巡检清单，执行需要处理的行动；只有出现实质结果或需要主人关注的事项时才在回复中汇报，若无实质进展或无需主人关注请只回复 [NO_ACTION]。";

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

  private initializeState(intervalMs?: number): HeartbeatSettingsRow {
    const now = this.nowMs();
    if (this.db) {
      const existing = this.db
        .select()
        .from(heartbeatSettings)
        .where(eq(heartbeatSettings.id, 1))
        .get();
      if (existing) {
        return restoreHeartbeatState(existing, now);
      }
    }
    const row = createInitialHeartbeatState(now, intervalMs);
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
    return toHeartbeatSettingsDto(this.state);
  }

  updateSettings(
    request: HeartbeatSettingsUpdateRequest,
  ): HeartbeatSettingsDto {
    this.state = applyHeartbeatSettingsUpdate(
      this.state,
      request,
      this.nowMs(),
    );
    this.persistState();
    return toHeartbeatSettingsDto(this.state);
  }

  getNextCheckAt(): string | null {
    return formatHeartbeatNextCheckAt(this.state.nextCheckAt);
  }

  private skipResult(
    checked: boolean,
    reason: Exclude<HeartbeatTickResult["reason"], null>,
    nextCheckAt: string | null = this.getNextCheckAt(),
  ): HeartbeatTickResult {
    return {
      checked,
      triggered: false,
      skipped: true,
      reason,
      runId: null,
      nextCheckAt,
    };
  }

  tick(now: Date = this.clock()): HeartbeatTickResult {
    if (this.closed) return this.skipResult(false, "closed");
    if (!this.state.enabled) return this.skipResult(false, "disabled", null);
    const nowMs = now.getTime();
    if (this.state.nextCheckAt === null || nowMs < this.state.nextCheckAt) {
      return this.skipResult(false, "not_due");
    }
    if (this.orchestrator.hasActiveRun("main")) {
      return this.skipResult(true, "active_run");
    }

    // Advance and persist the schedule slot even when the checklist is empty
    // or the Run cannot start, so restarts do not re-check immediately.
    this.state = advanceHeartbeatSchedule(this.state, nowMs);
    const content = this.systemFiles
      .getCoreContentSync("HEARTBEAT.md")
      .trim();
    if (extractHeartbeatChecklistItems(content).length === 0) {
      this.persistState();
      return this.skipResult(true, "empty");
    }
    let runId: string;
    try {
      const run = this.orchestrator.startHeartbeatRun({
        instruction: HEARTBEAT_RUN_INSTRUCTION,
        content,
      });
      runId = run.id;
    } catch {
      // Model not configured or Run creation failed: stay quiet until next slot.
      this.persistState();
      return this.skipResult(true, "error");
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
