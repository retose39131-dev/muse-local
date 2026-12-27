import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, lte } from "drizzle-orm";
import {
  DEFAULT_OWNER_TIMEZONE,
  type RoutineCreateRequest,
  type RoutineDto,
  type RoutinePauseReason,
  type RoutineRunResponse,
  type RoutineUpdateRequest,
} from "@muse/shared";
import type { ChatOrchestrator } from "../chat/orchestrator.js";
import type { MuseDatabase } from "../db/client.js";
import { routines, runs, threads } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { NotificationService } from "../notifications/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { UsageService } from "../usage/service.js";
import {
  RoutineRunner,
  broadcastRoutineUpdate,
  getRoutineRow,
  requireRoutineRow,
} from "./routine-runner.js";
import {
  computeNextRunAt,
  normalizePauseReason,
  normalizeScheduleType,
  planRoutineCreate,
  planRoutineUpdate,
  resolveEnableNextRunAt,
  resolveRoutineTimezone,
  toRoutineDto,
  type RoutineRow,
} from "./routine-schedule.js";

export interface RoutineServiceOptions {
  db: MuseDatabase;
  clock: () => Date;
  usage: UsageService;
  orchestrator: ChatOrchestrator;
  realtime: RealtimeHub;
  notifications: NotificationService;
  getOwnerTimezone?: () => string;
  sweepIntervalMs?: number;
}

/**
 * Clock-driven Routine scheduler. It owns Routine CRUD and reads/writes only
 * persistent SQLite state, so a Control Plane restart recovers enabled
 * schedules without replaying stale triggers. Cron slots are evaluated in the
 * Routine timezone (falling back to the Owner's configured IANA timezone);
 * one-shot Reminders store an absolute runAt and complete after one trigger.
 */
export class RoutineService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly orchestrator: ChatOrchestrator;
  private readonly realtime: RealtimeHub;
  private readonly getOwnerTimezone: () => string;
  private readonly runner: RoutineRunner;
  private readonly timer: ReturnType<typeof setInterval> | null;
  private readonly unsubscribe: () => void;
  private closed = false;

  constructor(options: RoutineServiceOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.orchestrator = options.orchestrator;
    this.realtime = options.realtime;
    this.getOwnerTimezone =
      options.getOwnerTimezone ?? (() => DEFAULT_OWNER_TIMEZONE);
    this.runner = new RoutineRunner({
      db: options.db,
      clock: options.clock,
      orchestrator: options.orchestrator,
      realtime: options.realtime,
      notifications: options.notifications,
    });
    this.recoverEnabledSchedules();
    this.unsubscribe = this.orchestrator.registerRunTerminalListener((event) => {
      this.runner.handleRunTerminal(event);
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

  private effectiveTimezone(row: Pick<RoutineRow, "timezone">): string {
    return resolveRoutineTimezone(row.timezone, this.getOwnerTimezone());
  }

  private broadcastUpdated(row: RoutineRow): RoutineDto {
    return broadcastRoutineUpdate(this.realtime, row);
  }

  private getRow(id: string): RoutineRow | undefined {
    return getRoutineRow(this.db, id);
  }

  private requireRow(id: string): RoutineRow {
    return requireRoutineRow(this.db, id);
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

  private disableInvalid(row: RoutineRow, nowMs: number, message: string): void {
    this.db
      .update(routines)
      .set({
        enabled: false,
        pausedReason: "owner",
        lastStatus: "failed",
        lastError: message,
        updatedAt: nowMs,
      })
      .where(eq(routines.id, row.id))
      .run();
  }

  /**
   * On startup, move any overdue Cron nextRunAt into the future without firing
   * the missed trigger. Enabled one-shot Reminders keep their absolute runAt
   * (firing immediately if they became due while the Control Plane was down)
   * while already completed reminders stay disabled.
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
      const scheduleType = normalizeScheduleType(row.scheduleType);
      if (scheduleType === "once") {
        if (row.completedAt !== null || row.runAt === null) {
          this.db
            .update(routines)
            .set({
              enabled: false,
              completedAt: row.completedAt ?? nowMs,
              nextRunAt: null,
              updatedAt: nowMs,
            })
            .where(eq(routines.id, row.id))
            .run();
          continue;
        }
        if (row.nextRunAt !== row.runAt) {
          this.db
            .update(routines)
            .set({ nextRunAt: row.runAt, updatedAt: nowMs })
            .where(eq(routines.id, row.id))
            .run();
        }
        continue;
      }
      if (!row.cronExpression) {
        this.disableInvalid(row, nowMs, "Missing stored Cron expression");
        continue;
      }
      let nextRunAt: number;
      try {
        nextRunAt = computeNextRunAt(
          row.cronExpression,
          now,
          this.effectiveTimezone(row),
        );
      } catch {
        this.disableInvalid(row, nowMs, "Invalid stored Cron expression");
        continue;
      }
      if (row.nextRunAt === null || row.nextRunAt < nowMs) {
        this.db
          .update(routines)
          .set({ nextRunAt, updatedAt: nowMs })
          .where(eq(routines.id, row.id))
          .run();
      }
    }
  }

  /** Recompute future Cron slots after the Owner timezone setting changes. */
  rescheduleAll(): RoutineDto[] {
    const now = this.clock();
    const nowMs = now.getTime();
    const rows = this.db.select().from(routines).all();
    const updated: RoutineDto[] = [];
    for (const row of rows) {
      if (normalizeScheduleType(row.scheduleType) !== "cron") continue;
      if (!row.cronExpression) continue;
      let nextRunAt: number;
      try {
        nextRunAt = computeNextRunAt(
          row.cronExpression,
          now,
          this.effectiveTimezone(row),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.disableInvalid(row, nowMs, message);
        updated.push(this.broadcastUpdated(this.requireRow(row.id)));
        continue;
      }
      this.db
        .update(routines)
        .set({ nextRunAt, updatedAt: nowMs })
        .where(eq(routines.id, row.id))
        .run();
      updated.push(this.broadcastUpdated(this.requireRow(row.id)));
    }
    return updated;
  }

  list(): RoutineDto[] {
    return this.db
      .select()
      .from(routines)
      .orderBy(desc(routines.createdAt), desc(routines.id))
      .all()
      .map(toRoutineDto);
  }

  get(id: string): RoutineDto | null {
    const row = this.getRow(id);
    return row ? toRoutineDto(row) : null;
  }

  create(input: RoutineCreateRequest): RoutineDto {
    const now = this.clock();
    const nowMs = now.getTime();
    const plan = planRoutineCreate(input, {
      now,
      ownerTimezone: this.getOwnerTimezone(),
      ensureThreadExists: (threadId) => this.ensureThreadExists(threadId),
    });
    const enabled = input.enabled ?? true;
    const row: RoutineRow = {
      id: randomUUID(),
      name: plan.name,
      scheduleType: plan.scheduleType,
      cronExpression: plan.cronExpression,
      runAt: plan.runAt,
      timezone: plan.timezone,
      instruction: plan.instruction,
      threadId: plan.threadId,
      enabled,
      consecutiveFailures: 0,
      failureThreshold: plan.failureThreshold,
      pausedReason: enabled ? null : "owner",
      lastRunId: null,
      lastRunAt: null,
      lastStatus: null,
      lastError: null,
      nextRunAt: plan.nextRunAt,
      completedAt: null,
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    this.db.insert(routines).values(row).run();
    const dto = toRoutineDto(row);
    this.realtime.broadcast({ type: "routine.created", routine: dto });
    return dto;
  }

  update(id: string, input: RoutineUpdateRequest): RoutineDto {
    const existing = this.requireRow(id);
    const now = this.clock();
    const plan = planRoutineUpdate(existing, input, {
      now,
      ownerTimezone: this.getOwnerTimezone(),
      ensureThreadExists: (threadId) => this.ensureThreadExists(threadId),
    });
    this.db
      .update(routines)
      .set({ ...plan, updatedAt: now.getTime() })
      .where(eq(routines.id, id))
      .run();
    return this.broadcastUpdated(this.requireRow(id));
  }

  delete(id: string): void {
    this.requireRow(id);
    this.db
      .update(runs)
      .set({ routineId: null })
      .where(eq(runs.routineId, id))
      .run();
    this.db.delete(routines).where(eq(routines.id, id)).run();
    this.realtime.broadcast({ type: "routine.deleted", routineId: id });
  }

  enable(id: string): RoutineDto {
    const existing = this.requireRow(id);
    const now = this.clock();
    const nowMs = now.getTime();
    const nextRunAt = resolveEnableNextRunAt(
      existing,
      now,
      this.effectiveTimezone(existing),
    );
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
      return toRoutineDto(existing);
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
   * recurring schedule or completing a one-shot Reminder.
   */
  runNow(id: string): RoutineRunResponse {
    const row = this.requireRow(id);
    const run = this.runner.triggerRoutine(row);
    return {
      routine: toRoutineDto(this.requireRow(id)),
      runId: run.id,
    };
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
      if (
        !fresh ||
        !fresh.enabled ||
        fresh.nextRunAt === null ||
        fresh.nextRunAt > nowMs
      ) {
        continue;
      }
      if (normalizeScheduleType(fresh.scheduleType) === "once") {
        // One-shot Reminders complete atomically when they fire so they can
        // never trigger twice, even if the Run fails or the server restarts.
        const fired = this.runner.completeAndTriggerReminder(fresh, nowMs);
        if (fired) triggered.push(fired);
        continue;
      }
      if (!fresh.cronExpression) {
        this.disableInvalid(fresh, nowMs, "Missing stored Cron expression");
        this.broadcastUpdated(this.requireRow(fresh.id));
        this.runner.notifyPaused(
          this.requireRow(fresh.id),
          "Invalid Cron expression",
        );
        continue;
      }
      let nextRunAt: number;
      try {
        nextRunAt = computeNextRunAt(
          fresh.cronExpression,
          now,
          this.effectiveTimezone(fresh),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.disableInvalid(fresh, nowMs, message);
        this.broadcastUpdated(this.requireRow(fresh.id));
        this.runner.notifyPaused(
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
        this.runner.triggerRoutine(this.requireRow(fresh.id));
        triggered.push(toRoutineDto(this.requireRow(fresh.id)));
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

  close(): void {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    this.unsubscribe();
  }
}
