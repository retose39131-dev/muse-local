import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, lte } from "drizzle-orm";
import {
  DEFAULT_OWNER_TIMEZONE,
  DEFAULT_ROUTINE_FAILURE_THRESHOLD,
  ROUTINE_PAUSE_REASONS,
  ROUTINE_SCHEDULE_TYPES,
  isValidIanaTimeZone,
  resolveLocalDateTimeInTimeZone,
  type RoutineCreateRequest,
  type RoutineDto,
  type RoutinePauseReason,
  type RoutineRunResponse,
  type RoutineScheduleType,
  type RoutineUpdateRequest,
} from "@muse/shared";
import type { ChatOrchestrator, RunTerminalEvent } from "../chat/orchestrator.js";
import type { MuseDatabase } from "../db/client.js";
import { routines, runs, threads } from "../db/schema.js";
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
  getOwnerTimezone?: () => string;
  sweepIntervalMs?: number;
}

function isPauseReason(value: string | null): value is RoutinePauseReason {
  return (
    value !== null &&
    (ROUTINE_PAUSE_REASONS as readonly string[]).includes(value)
  );
}

function normalizeScheduleType(value: string | null): RoutineScheduleType {
  return value !== null &&
    (ROUTINE_SCHEDULE_TYPES as readonly string[]).includes(value)
    ? (value as RoutineScheduleType)
    : "cron";
}

function parseRunAt(raw: string, timeZone: string): number {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "runAt timestamp is required for one-shot Reminders",
    );
  }
  const hasExplicitZone = /(?:[zZ]|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  if (!hasExplicitZone) {
    const local = resolveLocalDateTimeInTimeZone(trimmed, timeZone);
    if (!local) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `runAt must be a valid ISO 8601 timestamp or local datetime in ${timeZone}`,
      );
    }
    return local.getTime();
  }
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "runAt must be a valid ISO 8601 timestamp",
    );
  }
  return parsed;
}

function validateTimezone(timezone: string | null): void {
  if (timezone !== null && !isValidIanaTimeZone(timezone)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `Invalid IANA timezone: ${timezone}`,
    );
  }
}

function toDto(row: RoutineRow): RoutineDto {
  return {
    id: row.id,
    name: row.name,
    scheduleType: normalizeScheduleType(row.scheduleType),
    cronExpression: row.cronExpression?.trim() || null,
    runAt: row.runAt !== null ? new Date(row.runAt).toISOString() : null,
    timezone: row.timezone,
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
    nextRunAt:
      row.nextRunAt !== null ? new Date(row.nextRunAt).toISOString() : null,
    completedAt:
      row.completedAt !== null
        ? new Date(row.completedAt).toISOString()
        : null,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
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
 * schedules without replaying stale triggers. Cron slots are evaluated in the
 * Routine timezone (falling back to the Owner's configured IANA timezone);
 * one-shot Reminders store an absolute runAt and complete after one trigger.
 */
export class RoutineService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly usage: UsageService;
  private readonly orchestrator: ChatOrchestrator;
  private readonly realtime: RealtimeHub;
  private readonly notifications: NotificationService;
  private readonly getOwnerTimezone: () => string;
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
    this.getOwnerTimezone =
      options.getOwnerTimezone ?? (() => DEFAULT_OWNER_TIMEZONE);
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

  private effectiveTimezone(row: Pick<RoutineRow, "timezone">): string {
    return row.timezone ?? this.getOwnerTimezone() ?? DEFAULT_OWNER_TIMEZONE;
  }

  private computeNextRun(
    cronExpression: string,
    after: Date,
    timezone: string,
  ): number {
    try {
      const next = nextCronOccurrence(cronExpression, after, timezone);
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
        nextRunAt = this.computeNextRun(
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
        nextRunAt = this.computeNextRun(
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
    const scheduleType: RoutineScheduleType =
      input.scheduleType ?? (input.runAt !== undefined ? "once" : "cron");
    const timezone = input.timezone?.trim() || null;
    validateTimezone(timezone);
    const threadId = (input.threadId ?? input.targetThreadId)?.trim() || "main";
    this.ensureThreadExists(threadId);
    const now = this.clock();
    const nowMs = now.getTime();
    const effectiveTimezone = timezone ?? this.getOwnerTimezone() ?? DEFAULT_OWNER_TIMEZONE;

    let cronExpression: string | null = null;
    let runAt: number | null = null;
    let nextRunAt: number;
    if (scheduleType === "once") {
      if (input.runAt === undefined) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "runAt timestamp is required for one-shot Reminders",
        );
      }
      runAt = parseRunAt(input.runAt, effectiveTimezone);
      nextRunAt = runAt;
    } else {
      cronExpression = (input.cronExpression ?? input.schedule ?? "").trim();
      if (!cronExpression) {
        throw new AppError(400, "VALIDATION_ERROR", "Cron expression is required");
      }
      nextRunAt = this.computeNextRun(
        cronExpression,
        now,
        effectiveTimezone,
      );
    }

    const enabled = input.enabled ?? true;
    const failureThreshold =
      input.failureThreshold ??
      input.maxConsecutiveFailures ??
      DEFAULT_ROUTINE_FAILURE_THRESHOLD;
    const row: RoutineRow = {
      id: randomUUID(),
      name: input.name.trim(),
      scheduleType,
      cronExpression,
      runAt,
      timezone,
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
      completedAt: null,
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
    const nextTimezone =
      input.timezone !== undefined
        ? input.timezone?.trim() || null
        : existing.timezone;
    validateTimezone(nextTimezone);

    const existingType = normalizeScheduleType(existing.scheduleType);
    const nextType: RoutineScheduleType =
      input.scheduleType !== undefined
        ? input.scheduleType
        : input.runAt !== undefined
          ? "once"
          : input.cronExpression !== undefined || input.schedule !== undefined
            ? "cron"
            : existingType;

    const effectiveTimezone =
      nextTimezone ?? this.getOwnerTimezone() ?? DEFAULT_OWNER_TIMEZONE;
    let nextCron: string | null = existing.cronExpression;
    let nextRunAtValue: number | null = existing.runAt;
    if (nextType === "once") {
      nextCron = null;
      if (input.runAt !== undefined) {
        if (input.runAt === null) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "runAt timestamp is required for one-shot Reminders",
          );
        }
        nextRunAtValue = parseRunAt(input.runAt, effectiveTimezone);
      }
      if (nextRunAtValue === null) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "runAt timestamp is required for one-shot Reminders",
        );
      }
    } else {
      nextRunAtValue = null;
      if (input.cronExpression !== undefined || input.schedule !== undefined) {
        nextCron = (input.cronExpression ?? input.schedule ?? "").trim();
      }
      if (!nextCron) {
        throw new AppError(400, "VALIDATION_ERROR", "Cron expression is required");
      }
      // Validate even when the Routine is currently paused.
      this.computeNextRun(nextCron, now, effectiveTimezone);
    }

    const scheduleChanged =
      nextType !== existingType ||
      (nextType === "once"
        ? nextRunAtValue !== existing.runAt
        : nextCron !== existing.cronExpression);
    const timezoneChanged = nextTimezone !== existing.timezone;
    const rescheduledOneShot =
      nextType === "once" &&
      (existingType !== "once" || nextRunAtValue !== existing.runAt);

    const nextCompletedAt =
      nextType === "once"
        ? rescheduledOneShot
          ? null
          : existing.completedAt
        : null;

    let enabled = input.enabled ?? existing.enabled;
    let pausedReason = existing.pausedReason;
    let consecutiveFailures = existing.consecutiveFailures;

    const reschedulingCompleted =
      existing.completedAt !== null &&
      (rescheduledOneShot || nextType === "cron");
    if (reschedulingCompleted && input.enabled === undefined) {
      enabled = true;
      pausedReason = null;
      consecutiveFailures = 0;
    }

    let nextRunAt: number | null;
    if (nextType === "once") {
      if (nextCompletedAt !== null) {
        if (input.enabled === true) {
          throw new AppError(
            400,
            "REMINDER_COMPLETED",
            "Completed Reminders must set a new runAt before re-enabling",
          );
        }
        enabled = false;
        nextRunAt = null;
      } else {
        nextRunAt = nextRunAtValue;
      }
    } else if (
      scheduleChanged ||
      timezoneChanged ||
      existing.enabled === false ||
      existing.nextRunAt === null ||
      existing.nextRunAt <= nowMs
    ) {
      nextRunAt = this.computeNextRun(nextCron!, now, effectiveTimezone);
    } else {
      nextRunAt = existing.nextRunAt;
    }

    if (!enabled) {
      if (input.enabled === false && existing.enabled) {
        pausedReason = "owner";
      }
    } else if (existing.enabled === false || input.enabled === true) {
      pausedReason = null;
      consecutiveFailures = 0;
    }

    this.db
      .update(routines)
      .set({
        name: input.name?.trim() ?? existing.name,
        scheduleType: nextType,
        cronExpression: nextCron,
        runAt: nextRunAtValue,
        timezone: nextTimezone,
        instruction: nextInstruction,
        threadId,
        enabled,
        consecutiveFailures,
        failureThreshold:
          input.failureThreshold ??
          input.maxConsecutiveFailures ??
          existing.failureThreshold,
        pausedReason,
        nextRunAt,
        completedAt: nextCompletedAt,
        updatedAt: nowMs,
      })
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
    let nextRunAt: number;
    if (normalizeScheduleType(existing.scheduleType) === "once") {
      if (existing.completedAt !== null) {
        throw new AppError(
          400,
          "REMINDER_COMPLETED",
          "Completed Reminders must set a new runAt before re-enabling",
        );
      }
      if (existing.runAt === null) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "runAt timestamp is required for one-shot Reminders",
        );
      }
      nextRunAt = existing.runAt;
    } else {
      if (!existing.cronExpression) {
        throw new AppError(400, "VALIDATION_ERROR", "Cron expression is required");
      }
      nextRunAt = this.computeNextRun(
        existing.cronExpression,
        now,
        this.effectiveTimezone(existing),
      );
    }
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
   * recurring schedule or completing a one-shot Reminder.
   */
  runNow(id: string): RoutineRunResponse {
    const row = this.requireRow(id);
    const run = this.triggerRoutine(row);
    return {
      routine: toDto(this.requireRow(id)),
      runId: run.id,
    };
  }

  private triggerRoutine(
    row: RoutineRow,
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
        this.db
          .update(routines)
          .set({
            enabled: false,
            completedAt: nowMs,
            nextRunAt: null,
            updatedAt: nowMs,
          })
          .where(eq(routines.id, fresh.id))
          .run();
        try {
          this.triggerRoutine(this.requireRow(fresh.id));
          triggered.push(toDto(this.requireRow(fresh.id)));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.notifyPaused(
            this.requireRow(fresh.id),
            `One-shot Reminder failed to start: ${message}`,
          );
        }
        continue;
      }
      if (!fresh.cronExpression) {
        this.disableInvalid(fresh, nowMs, "Missing stored Cron expression");
        this.broadcastUpdated(this.requireRow(fresh.id));
        this.notifyPaused(this.requireRow(fresh.id), "Invalid Cron expression");
        continue;
      }
      let nextRunAt: number;
      try {
        nextRunAt = this.computeNextRun(
          fresh.cronExpression,
          now,
          this.effectiveTimezone(fresh),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.disableInvalid(fresh, nowMs, message);
        this.broadcastUpdated(this.requireRow(fresh.id));
        this.notifyPaused(this.requireRow(fresh.id), "Invalid Cron expression");
        continue;
      }
      this.db
        .update(routines)
        .set({ nextRunAt, updatedAt: nowMs })
        .where(eq(routines.id, fresh.id))
        .run();
      try {
        this.triggerRoutine(this.requireRow(fresh.id));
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
