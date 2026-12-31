import { and, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { ACTIVE_RUN_STATUSES } from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { runs } from "../db/schema.js";
import {
  RUN_TAINT_SOURCES,
  type RunTaintService,
  type RunTaintSource,
} from "../sentinel/taint.js";
import { foregroundThreadRunCondition } from "./activity-projector.js";
import type { RunRow } from "./run-model.js";

export interface DeferredHandoffQueueOptions {
  db: MuseDatabase;
  taint?: Pick<RunTaintService, "mark">;
  getRunRow: (runId: string) => RunRow | undefined;
  scheduleRun: (runId: string) => void;
}

export interface PendingHandoffSchedule {
  threadId: string;
  defer: boolean;
  initialTaintSources?: readonly string[];
}

/**
 * Serializes Sub-agent follow-up handoff Runs per Thread when another
 * foreground Run is already active, and persists initial Sentinel taint
 * sources synchronously before scheduling Run execution.
 */
export class DeferredHandoffQueue {
  private readonly db: MuseDatabase;
  private readonly taint?: Pick<RunTaintService, "mark">;
  private readonly getRunRow: (runId: string) => RunRow | undefined;
  private readonly scheduleRun: (runId: string) => void;
  private readonly deferredHandoffRuns = new Map<string, string[]>();
  private pendingSchedule: PendingHandoffSchedule | null = null;
  private closed = false;

  constructor(options: DeferredHandoffQueueOptions) {
    this.db = options.db;
    this.taint = options.taint;
    this.getRunRow = options.getRunRow;
    this.scheduleRun = options.scheduleRun;
  }

  runWithHandoffSchedule<T>(
    context: PendingHandoffSchedule,
    fn: () => T,
  ): T {
    this.pendingSchedule = context;
    try {
      return fn();
    } finally {
      this.pendingSchedule = null;
    }
  }

  handleEnqueuedRun(runId: string): void {
    const ctx = this.pendingSchedule;
    if (!ctx) {
      this.scheduleRun(runId);
      return;
    }
    this.pendingSchedule = null;
    if (ctx.initialTaintSources && this.taint) {
      for (const source of ctx.initialTaintSources) {
        if ((RUN_TAINT_SOURCES as readonly string[]).includes(source)) {
          this.taint.mark(runId, source as RunTaintSource);
        }
      }
    }
    if (ctx.defer) {
      const bucket = this.deferredHandoffRuns.get(ctx.threadId);
      if (bucket) bucket.push(runId);
      else this.deferredHandoffRuns.set(ctx.threadId, [runId]);
      return;
    }
    this.scheduleRun(runId);
  }

  private findActiveNonDeferredRun(
    threadId: string,
    deferredIds: readonly string[],
  ): RunRow | undefined {
    const conditions = [
      eq(runs.threadId, threadId),
      inArray(runs.status, [...ACTIVE_RUN_STATUSES]),
      foregroundThreadRunCondition(),
    ];
    if (deferredIds.length > 0) {
      conditions.push(notInArray(runs.id, [...deferredIds]));
    }
    return this.db
      .select()
      .from(runs)
      .where(and(...conditions))
      .orderBy(desc(sql`runs.rowid`))
      .get();
  }

  resolveActiveRunForSteering(
    threadId: string,
    getActiveRunRow: (threadId: string) => RunRow | undefined,
  ): RunRow | undefined {
    const queued = this.deferredHandoffRuns.get(threadId);
    if (!queued || queued.length === 0) {
      return getActiveRunRow(threadId);
    }
    return (
      this.findActiveNonDeferredRun(threadId, queued) ??
      getActiveRunRow(threadId)
    );
  }

  drainNext(threadId: string): void {
    if (this.closed) return;
    const queued = this.deferredHandoffRuns.get(threadId);
    if (!queued || queued.length === 0) return;
    if (this.findActiveNonDeferredRun(threadId, queued)) return;

    while (queued.length > 0) {
      const nextRunId = queued.shift()!;
      if (queued.length === 0) {
        this.deferredHandoffRuns.delete(threadId);
      }
      const row = this.getRunRow(nextRunId);
      if (row && row.status === "queued") {
        this.scheduleRun(nextRunId);
        return;
      }
    }
  }

  clearThread(threadId: string): void {
    this.deferredHandoffRuns.delete(threadId);
  }

  close(): void {
    this.closed = true;
    this.deferredHandoffRuns.clear();
  }
}
