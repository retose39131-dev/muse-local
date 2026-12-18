import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, lte } from "drizzle-orm";
import {
  DEFAULT_ROUTINE_FAILURE_THRESHOLD,
  ROUTINE_PAUSE_REASONS,
  type RoutineCreateRequest,
  type RoutineDto,
  type RoutinePauseReason,
  type RoutineRunResponse,
  type RoutineUpdateRequest,
} from "@muse/shared";
import type { ChatOrchestrator, RunTerminalEvent } from "../chat/orchestrator.js";
import type { MuseDatabase } from "../db/client.js";
import { routines, threads } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { NotificationService } from "../notifications/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { UsageService } from "../usage/service.js";
import { CronExpressionError, nextCronOccurrence } from "./cron.js";

type RoutineRow = typeof routines.$inferSelect;

export interface RoutineServiceOptions {
  db: MuseDatabase;
  clock: () => Date;
  usage: UsageService;
  orchestrator: ChatOrchestrator;
  realtime: RealtimeHub;
  notifications: NotificationService;
  sweepIntervalMs?: number;
}

function isPauseReason(value: string | null): value is RoutinePauseReason {
  return (
    value !== null &&
    (ROUTINE_PAUSE_REASONS as readonly string[]).includes(value)
  );
}

function toDto(row: RoutineRow): RoutineDto {
  return {
    id: row.id,
    name: row.name,
    cronExpression: row.cronExpression,
    instruction: row.instruction,
    threadId: row.threadId,
    enabled: row.enabled,
    consecutiveFailures: row.consecutiveFailures,
    failureThreshold: row.failureThreshold,
    pausedReason: isPauseReason(row.pausedReason)
      ? row.pausedReason
      : null,
    lastRunId: row.lastRunId,
    lastRunAt:
      row.lastRunAt !== null ? new Date(row.lastRunAt).toISOString() : null,
    lastStatus: row.lastStatus,
    lastError: row.lastError,
    nextRunAt: new Date(row.nextRunAt).toISOString(),
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

function computeNextRun(cronExpression: string, after: Date): number {
  try {
    const next = nextCronOccurrence(cronExpression, after);
    if (!next) {
      throw new AppError(
        400,
        "INVALID_CRON",
        "Cron expression never matches a calendar date",
      );
    }
    return next.getTime();
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof CronExpressionError) {
      throw new AppError(400, "INVALID_CRON", error.message);
    }
    throw error;
  }
}

function normalizePauseReason(
  value: string | undefined,
): RoutinePauseReason | undefined {
  if (value === undefined) return undefined;
  return isPauseReason(value) ? value : undefined;
}

/**
 * Clock-driven Routine scheduler. It owns Routine CRUD and reads/writes only
 * persistent SQLite state, so a Control Plane restart recovers enabled
 * schedules without replaying stale triggers.
 */
export class RoutineService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly usage: UsageService;
  private readonly orchestrator: ChatOrchestrator;
  private readonly realtime: RealtimeHub;
  private readonly notifications: NotificationService;
  private readonly timer: ReturnType<typeof setInterval> | null;
  private readonly unsubscribe: () => void;
  private closed = false;

  constructor(options: RoutineServiceOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.usage = options.usage;
    this.orchestrator = options.orchestrator;
    this.realtime = options.realtime;
    this.notifications = options.notifications;
    this.recoverEnabledSchedules();
    this.unsubscribe = this.orchestrator.registerRunTerminalListener((event) => {
      this.handleRunTerminal(event);
    });
    const sweepMs = options.sweepIntervalMs ?? 1_000;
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

  private broadcastUpdated(row: RoutineRow): RoutineDto {
    const routine = toDto(row);
    this.realtime.broadcast({ type: "routine.updated", routine });
    return routine;
  }

  private getRow(id: string): RoutineRow | undefined {
    return this.db.select().from(routines).where(eq(routines.id, id)).get();
  }

  private requireRow(id: string): RoutineRow {
    const row = this.getRow(id);
    if (!row) {
      throw new AppError(404, "ROUTINE_NOT_FOUND", `Routine ${id} was not found`);
    }
    return row;
  }

  private ensureThreadExists(threadId: string): void {
    this.orchestrator.ensureMainThread();
    const row = this.db
      .select({ id: threads.id })
      .from(threads)
      .where(eq(threads.id, threadId))
      .get();
    if (!row) {
      throw new AppError(
        404,
        "THREAD_NOT_FOUND",
        `Thread ${threadId} was not found`,
      );
    }
  }

  /**
   * On startup, move any overdue nextRunAt into the future without firing the
   * missed trigger. Future schedules are preserved untouched.
   */
  private recoverEnabledSchedules(): void {
    const now = this.clock();
    const nowMs = now.getTime();
    const enabled = this.db
      .select()
      .from(routines)
      .where(eq(routines.enabled, true))
      .all();
    for (const row of enabled) {
      let nextRunAt: number;
      try {
        nextRunAt = computeNextRun(row.cronExpression, now);
      } catch {
        this.db
          .update(routines)
          .set({
            enabled: false,
            pausedReason: "owner",
            lastStatus: "failed",
            lastError: "Invalid stored Cron expression",
            updatedAt: nowMs,
          })
          .where(eq(routines.id, row.id))
          .run();
        continue;
      }
      if (row.nextRunAt < nowMs) {
        this.db
          .update(routines)
          .set({ nextRunAt, updatedAt: nowMs })
          .where(eq(routines.id, row.id))
          .run();
      } else {
        // Even when not overdue, recompute only if the stored timestamp is not
        // a valid future slot for the cron expression (for example after a
        // manual database edit).
        const parsed = new Date(row.nextRunAt);
        if (Number.isNaN(parsed.getTime()) || row.nextRunAt < nowMs) {
          this.db
            .update(routines)
            .set({ nextRunAt, updatedAt: nowMs })
            .where(eq(routines.id, row.id))
            .run();
        }
      }
    }
  }

  list(): RoutineDto[] {
    return this.db
      .select()
      .from(routines)
      .orderBy(desc(routines.createdAt), desc(routines.id))
      .all()
      .map(toDto);
  }

  get(id: string): RoutineDto | null {
    const row = this.getRow(id);
    return row ? toDto(row) : null;
  }

  create(input: RoutineCreateRequest): RoutineDto {
    const instruction = (input.instruction ?? input.prompt ?? "").trim();
    if (!instruction) {
      throw new AppError(400, "VALIDATION_ERROR", "Routine instruction is required");
    }
    const cronExpression = (input.cronExpression ?? input.schedule ?? "").trim();
    if (!cronExpression) {
      throw new AppError(400, "VALIDATION_ERROR", "Cron expression is required");
    }
    const threadId = (input.threadId ?? input.targetThreadId)?.trim() || "main";
    this.ensureThreadExists(threadId);
    const now = this.clock();
    const nowMs = now.getTime();
    const nextRunAt = computeNextRun(cronExpression, now);
    const enabled = input.enabled ?? true;
    const failureThreshold =
      input.failureThreshold ??
      input.maxConsecutiveFailures ??
      DEFAULT_ROUTINE_FAILURE_THRESHOLD;
    const row: RoutineRow = {
      id: randomUUID(),
      name: input.name.trim(),
      cronExpression,
      instruction,
      threadId,
      enabled,
      consecutiveFailures: 0,
      failureThreshold,
      pausedReason: enabled ? null : "owner",
      lastRunId: null,
      lastRunAt: null,
      lastStatus: null,
      lastError: null,
      nextRunAt,
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    this.db.insert(routines).values(row).run();
    const dto = toDto(row);
    this.realtime.broadcast({ type: "routine.created", routine: dto });
    return dto;
  }

  update(id: string, input: RoutineUpdateRequest): RoutineDto {
    const existing = this.requireRow(id);
    const now = this.clock();
    const nowMs = now.getTime();
    const threadId =
      (input.threadId ?? input.targetThreadId)?.trim() ?? existing.threadId;
    if (threadId !== existing.threadId) this.ensureThreadExists(threadId);
    const nextInstruction =
      input.instruction !== undefined
        ? input.instruction.trim()
        : input.prompt !== undefined
          ? input.prompt.trim()
          : existing.instruction;
    if (!nextInstruction) {
      throw new AppError(400, "VALIDATION_ERROR", "Routine instruction is required");
    }
    const nextCron =
      (input.cronExpression ?? input.schedule)?.trim() ?? existing.cronExpression;
    const cronChanged = nextCron !== existing.cronExpression;
    const nextFailureThreshold =
      input.failureThreshold ??
      input.maxConsecutiveFailures ??
      existing.failureThreshold;
    let enabled = input.enabled ?? existing.enabled;
    let pausedReason = existing.pausedReason;
    let consecutiveFailures = existing.consecutiveFailures;
    let nextRunAt = existing.nextRunAt;

    if (!enabled) {
      if (input.enabled === false && existing.enabled) {
        pausedReason = "owner";
      }
    } else {
      if (existing.enabled === false || input.enabled === true) {
        pausedReason = null;
        consecutiveFailures = 0;
      }
      if (cronChanged || existing.enabled === false || nextRunAt <= nowMs) {
        nextRunAt = computeNextRun(nextCron, now);
      }
    }
    if (cronChanged) {
      // Validate even when the Routine is currently paused.
      computeNextRun(nextCron, now);
    }
    this.db
      .update(routines)
      .set({
        name: input.name?.trim() ?? existing.name,
        cronExpression: nextCron,
        instruction: nextInstruction,
        threadId,
        enabled,
        consecutiveFailures,
        failureThreshold: nextFailureThreshold,
        pausedReason,
        nextRunAt,
        updatedAt: nowMs,
      })
      .where(eq(routines.id, id))
      .run();
    return this.broadcastUpdated(this.requireRow(id));
  }

  delete(id: string): void {
    this.requireRow(id);
    this.db.delete(routines).where(eq(routines.id, id)).run();
    this.realtime.broadcast({ type: "routine.deleted", routineId: id });
  }

  enable(id: string): RoutineDto {
    const existing = this.requireRow(id);
    const now = this.clock();
    const nowMs = now.getTime();
    const nextRunAt = computeNextRun(existing.cronExpression, now);
    this.db
      .update(routines)
      .set({
        enabled: true,
        consecutiveFailures: 0,
        pausedReason: null,
        lastError: null,
        nextRunAt,
        updatedAt: nowMs,
      })
      .where(eq(routines.id, id))
      .run();
    return this.broadcastUpdated(this.requireRow(id));
  }

  pause(id: string, reason: RoutinePauseReason = "owner"): RoutineDto {
    const existing = this.requireRow(id);
    const normalized = normalizePauseReason(reason) ?? "owner";
    if (!existing.enabled && existing.pausedReason === normalized) {
      return toDto(existing);
    }
    this.db
      .update(routines)
      .set({
        enabled: false,
        pausedReason: normalized,
        updatedAt: this.nowMs(),
      })
      .where(eq(routines.id, id))
      .run();
    return this.broadcastUpdated(this.requireRow(id));
  }

  /**
   * Immediately creates a traceable Run for a Routine without moving its
   * recurring schedule.
   */
  runNow(id: string): RoutineRunResponse {
    const row = this.requireRow(id);
    const run = this.triggerRoutine(row, false);
    return {
      routine: toDto(this.requireRow(id)),
      runId: run.id,
    };
  }

  private triggerRoutine(
    row: RoutineRow,
    scheduled: boolean,
  ): { id: string; threadId: string } {
    const nowMs = this.nowMs();
    let run: { id: string; threadId: string };
    try {
      run = this.orchestrator.startRoutineRun({
        routineId: row.id,
        routineName: row.name,
        threadId: row.threadId,
        instruction: row.instruction,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.recordFailure(row, message);
      throw error;
    }
    this.db
      .update(routines)
      .set({
        lastRunId: run.id,
        lastRunAt: nowMs,
        lastStatus: "queued",
        lastError: null,
        updatedAt: nowMs,
      })
      .where(eq(routines.id, row.id))
      .run();
    if (scheduled) {
      // Keep nextRunAt already advanced by the scheduler tick.
    }
    this.broadcastUpdated(this.requireRow(row.id));
    return run;
  }

  /**
   * Processes every enabled Routine whose nextRunAt has arrived. Exposed for
   * deterministic tests driven by the Clock seam.
   */
  tick(now: Date = this.clock()): RoutineDto[] {
    if (this.closed) return [];
    const nowMs = now.getTime();
    const due = this.db
      .select()
      .from(routines)
      .where(and(eq(routines.enabled, true), lte(routines.nextRunAt, nowMs)))
      .orderBy(asc(routines.nextRunAt), asc(routines.createdAt))
      .all();
    const triggered: RoutineDto[] = [];
    for (const row of due) {
      if (this.closed) break;
      const fresh = this.getRow(row.id);
      if (!fresh || !fresh.enabled || fresh.nextRunAt > nowMs) continue;
      let nextRunAt: number;
      try {
        nextRunAt = computeNextRun(fresh.cronExpression, now);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.db
          .update(routines)
          .set({
            enabled: false,
            pausedReason: "owner",
            lastStatus: "failed",
            lastError: message,
            updatedAt: nowMs,
          })
          .where(eq(routines.id, fresh.id))
          .run();
        this.broadcastUpdated(this.requireRow(fresh.id));
        this.notifyPaused(
          this.requireRow(fresh.id),
          "Invalid Cron expression",
        );
        continue;
      }
      this.db
        .update(routines)
        .set({ nextRunAt, updatedAt: nowMs })
        .where(eq(routines.id, fresh.id))
        .run();
      try {
        this.triggerRoutine(this.requireRow(fresh.id), true);
        triggered.push(toDto(this.requireRow(fresh.id)));
      } catch {
        // triggerRoutine already recorded the failure and paused if needed.
      }
    }
    return triggered;
  }

  /** Aliases for scheduler call sites and deterministic Clock tests. */
  processDue(now: Date = this.clock()): RoutineDto[] {
    return this.tick(now);
  }

  runDue(now: Date = this.clock()): RoutineDto[] {
    return this.tick(now);
  }

  sweep(now: Date = this.clock()): RoutineDto[] {
    return this.tick(now);
  }

  checkDue(now: Date = this.clock()): RoutineDto[] {
    return this.tick(now);
  }

  triggerDue(now: Date = this.clock()): RoutineDto[] {
    return this.tick(now);
  }

  private notifyPaused(row: RoutineRow, message: string): void {
    this.notifications.track(
      this.notifications.notifyRoutinePaused({
        routineId: row.id,
        routineName: row.name,
        threadId: row.threadId,
        reason: row.pausedReason ?? "owner",
        message,
      }),
    );
  }

  private recordFailure(row: RoutineRow, message: string): RoutineDto | null {
    const current = this.getRow(row.id);
    if (!current) return null;
    const now = this.nowMs();
    const failures = current.consecutiveFailures + 1;
    const shouldPause =
      current.enabled && failures >= current.failureThreshold;
    this.db
      .update(routines)
      .set({
        consecutiveFailures: failures,
        enabled: shouldPause ? false : current.enabled,
        pausedReason: shouldPause
          ? "consecutive_failures"
          : current.pausedReason,
        lastStatus: "failed",
        lastError: message,
        updatedAt: now,
      })
      .where(eq(routines.id, current.id))
      .run();
    const updated = this.requireRow(current.id);
    this.broadcastUpdated(updated);
    if (shouldPause) {
      this.notifyPaused(
        updated,
        `Failed ${failures} consecutive ${failures === 1 ? "time" : "times"}: ${message}`,
      );
    }
    return toDto(updated);
  }

  private pauseAllForBudget(
    message: string,
    triggeringRoutineId: string | null,
  ): void {
    const now = this.clock();
    const nowMs = now.getTime();
    const enabled = this.db
      .select()
      .from(routines)
      .where(eq(routines.enabled, true))
      .all();
    const ids = new Set(enabled.map((row) => row.id));
    if (triggeringRoutineId && !ids.has(triggeringRoutineId)) {
      const triggering = this.getRow(triggeringRoutineId);
      if (triggering && triggering.enabled) ids.add(triggering.id);
    }
    for (const id of ids) {
      const row = this.getRow(id);
      if (!row) continue;
      const isTriggering = row.id === triggeringRoutineId;
      const alreadyPausedByBudget =
        !row.enabled && row.pausedReason === "budget_limit";
      if (alreadyPausedByBudget && !isTriggering) continue;
      this.db
        .update(routines)
        .set({
          enabled: false,
          pausedReason: "budget_limit",
          lastStatus: isTriggering ? "budget_exceeded" : row.lastStatus,
          lastError: isTriggering ? message : row.lastError,
          updatedAt: nowMs,
        })
        .where(eq(routines.id, id))
        .run();
      const updated = this.requireRow(id);
      this.broadcastUpdated(updated);
      this.notifyPaused(updated, message);
    }
  }

  private handleRunTerminal(event: RunTerminalEvent): void {
    if (!event.routineId) return;
    const row = this.getRow(event.routineId);
    if (!row) return;
    const now = this.nowMs();
    if (event.status === "completed") {
      this.db
        .update(routines)
        .set({
          consecutiveFailures: 0,
          lastRunId: event.runId,
          lastStatus: "completed",
          lastError: null,
          updatedAt: now,
        })
        .where(eq(routines.id, row.id))
        .run();
      this.broadcastUpdated(this.requireRow(row.id));
      return;
    }
    if (event.status === "failed") {
      this.recordFailure(row, event.error ?? "Routine Run failed");
      return;
    }
    if (event.status === "budget_exceeded") {
      const message = event.error ?? "Budget limit reached";
      const globalBudget =
        event.budgetKind === "daily_budget" ||
        event.budgetKind === "monthly_budget" ||
        /(daily|monthly) budget/i.test(message);
      if (globalBudget) {
        this.db
          .update(routines)
          .set({
            lastRunId: event.runId,
            lastStatus: "budget_exceeded",
            lastError: message,
            updatedAt: now,
          })
          .where(eq(routines.id, row.id))
          .run();
        this.pauseAllForBudget(message, row.id);
        return;
      }
      this.recordFailure(row, message);
      return;
    }
    this.db
      .update(routines)
      .set({
        lastRunId: event.runId,
        lastStatus: event.status,
        lastError: event.error,
        updatedAt: now,
      })
      .where(eq(routines.id, row.id))
      .run();
    this.broadcastUpdated(this.requireRow(row.id));
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    this.unsubscribe();
  }
}
