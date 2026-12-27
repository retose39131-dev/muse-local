import { eq } from "drizzle-orm";
import type { RoutineDto } from "@muse/shared";
import type { ChatOrchestrator, RunTerminalEvent } from "../chat/orchestrator.js";
import type { MuseDatabase } from "../db/client.js";
import { routines } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { NotificationService } from "../notifications/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import { normalizeScheduleType, toRoutineDto, type RoutineRow } from "./routine-schedule.js";

export interface RoutineRunnerOptions {
  db: MuseDatabase;
  clock: () => Date;
  orchestrator: ChatOrchestrator;
  realtime: RealtimeHub;
  notifications: NotificationService;
}

export function getRoutineRow(
  db: MuseDatabase,
  id: string,
): RoutineRow | undefined {
  return db.select().from(routines).where(eq(routines.id, id)).get();
}

export function requireRoutineRow(db: MuseDatabase, id: string): RoutineRow {
  const row = getRoutineRow(db, id);
  if (!row) {
    throw new AppError(404, "ROUTINE_NOT_FOUND", `Routine ${id} was not found`);
  }
  return row;
}

export function broadcastRoutineUpdate(
  realtime: RealtimeHub,
  row: RoutineRow,
): RoutineDto {
  const routine = toRoutineDto(row);
  realtime.broadcast({ type: "routine.updated", routine });
  return routine;
}

/**
 * Runs a Routine's execution side: creating traceable Runs, accounting for
 * consecutive failures and automatic pauses, completing one-shot Reminders,
 * and dispatching Owner notifications.
 */
export class RoutineRunner {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly orchestrator: ChatOrchestrator;
  private readonly realtime: RealtimeHub;
  private readonly notifications: NotificationService;

  constructor(options: RoutineRunnerOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.orchestrator = options.orchestrator;
    this.realtime = options.realtime;
    this.notifications = options.notifications;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private getRow(id: string): RoutineRow | undefined {
    return getRoutineRow(this.db, id);
  }

  private requireRow(id: string): RoutineRow {
    return requireRoutineRow(this.db, id);
  }

  broadcastUpdated(row: RoutineRow): RoutineDto {
    return broadcastRoutineUpdate(this.realtime, row);
  }

  notifyPaused(row: RoutineRow, message: string): void {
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

  triggerRoutine(row: RoutineRow): { id: string; threadId: string } {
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

  completeAndTriggerReminder(
    row: RoutineRow,
    nowMs: number,
  ): RoutineDto | null {
    this.db
      .update(routines)
      .set({
        enabled: false,
        completedAt: nowMs,
        nextRunAt: null,
        updatedAt: nowMs,
      })
      .where(eq(routines.id, row.id))
      .run();
    try {
      this.triggerRoutine(this.requireRow(row.id));
      return toRoutineDto(this.requireRow(row.id));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.notifyPaused(
        this.requireRow(row.id),
        `One-shot Reminder failed to start: ${message}`,
      );
      return null;
    }
  }

  recordFailure(row: RoutineRow, message: string): RoutineDto | null {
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
    return toRoutineDto(updated);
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

  handleRunTerminal(event: RunTerminalEvent): void {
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
}
