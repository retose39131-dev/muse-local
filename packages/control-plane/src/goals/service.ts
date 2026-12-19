import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  GOAL_CATEGORIES,
  GOAL_KINDS,
  GOAL_STATUSES,
  type GoalCategory,
  type GoalCreateRequest,
  type GoalDto,
  type GoalKind,
  type GoalStatus,
  type GoalUpdateRequest,
  type RoutineCreateRequest,
  type RoutineDto,
  type RoutinePauseReason,
  type RoutineUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import type { RealtimeHub } from "../realtime/hub.js";
import { goals, routines } from "../db/schema.js";
import { AppError } from "../errors.js";

type GoalRow = typeof goals.$inferSelect;

export interface GoalServiceOptions {
  db: MuseDatabase;
  realtime?: RealtimeHub;
  clock?: () => Date;
  routines?: GoalRoutineSync;
}

/** Narrow RoutineService seam used to keep check-in Routines in sync with Goals. */
export interface GoalRoutineSync {
  create(input: RoutineCreateRequest): RoutineDto;
  update(id: string, input: RoutineUpdateRequest): RoutineDto;
  get(id: string): RoutineDto | null;
  pause(id: string, reason?: RoutinePauseReason): RoutineDto;
  enable(id: string): RoutineDto;
  delete(id: string): void;
}

function isKind(value: string): value is GoalKind {
  return (GOAL_KINDS as readonly string[]).includes(value);
}

function isCategory(value: string): value is GoalCategory {
  return (GOAL_CATEGORIES as readonly string[]).includes(value);
}

function isStatus(value: string): value is GoalStatus {
  return (GOAL_STATUSES as readonly string[]).includes(value);
}

function checkInInstruction(title: string, description: string | null): string {
  const detail = description?.trim();
  return (
    `追踪目标「${title}」的进展并汇总最新情况，必要时用 publish_feed_post 发布动态。` +
    (detail ? `补充说明：${detail}` : "")
  );
}

function toDto(row: GoalRow): GoalDto {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    kind: isKind(row.kind) ? row.kind : "goal",
    category: isCategory(row.category) ? row.category : "other",
    status: isStatus(row.status) ? row.status : "active",
    checkInCron: row.checkInCron,
    routineId: row.routineId,
    progress: row.progress ?? 0,
    lastCheckInAt:
      row.lastCheckInAt !== null
        ? new Date(row.lastCheckInAt).toISOString()
        : null,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export class GoalService {
  private readonly db: MuseDatabase;
  private readonly realtime?: RealtimeHub;
  private readonly clock: () => Date;
  private readonly routines?: GoalRoutineSync;

  constructor(options: GoalServiceOptions) {
    this.db = options.db;
    this.realtime = options.realtime;
    this.clock = options.clock ?? (() => new Date());
    this.routines = options.routines;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private assertRoutineExists(routineId: string | null): void {
    if (!routineId) return;
    const found = this.db
      .select({ id: routines.id })
      .from(routines)
      .where(eq(routines.id, routineId))
      .get();
    if (!found) {
      throw new AppError(400, "VALIDATION_ERROR", "Referenced Routine was not found");
    }
  }

  private createLinkedRoutine(
    title: string,
    description: string | null,
    cronExpression: string,
  ): string | null {
    if (!this.routines || !cronExpression) return null;
    const routine = this.routines.create({
      name: `追踪：${title}`,
      cronExpression,
      instruction: checkInInstruction(title, description),
      threadId: "main",
      enabled: true,
    });
    return routine.id;
  }

  private pauseLinkedRoutine(
    routineId: string | null,
    reason: RoutinePauseReason = "owner",
  ): void {
    if (!routineId || !this.routines) return;
    try {
      const routine = this.routines.get(routineId);
      if (routine && routine.enabled) this.routines.pause(routineId, reason);
    } catch {
      // A missing Routine is already cleaned up.
    }
  }

  private syncLinkedRoutine(
    routineId: string | null,
    cronExpression: string | null,
    goalTitle: string,
    description: string | null,
  ): void {
    if (!routineId || !this.routines || !cronExpression) return;
    try {
      const routine = this.routines.get(routineId);
      if (!routine) return;
      const managed = routine.name.startsWith("追踪：");
      const expectedName = `追踪：${goalTitle}`;
      const expectedInstruction = checkInInstruction(goalTitle, description);
      const patch: RoutineUpdateRequest = {};
      if (routine.cronExpression !== cronExpression) {
        patch.cronExpression = cronExpression;
      }
      if (
        managed &&
        (routine.name !== expectedName || routine.instruction !== expectedInstruction)
      ) {
        patch.name = expectedName;
        patch.instruction = expectedInstruction;
      }
      if (Object.keys(patch).length > 0) {
        this.routines.update(routineId, patch);
      }
      const latest = this.routines.get(routineId);
      if (latest && !latest.enabled) this.routines.enable(routineId);
    } catch (error) {
      console.warn("[muse-control] failed to sync linked Goal Routine", error);
    }
  }

  list(): GoalDto[] {
    return this.db
      .select()
      .from(goals)
      .orderBy(desc(goals.updatedAt), desc(goals.createdAt), sql`${goals.id}`)
      .all()
      .map(toDto);
  }

  get(goalId: string): GoalDto {
    const row = this.db
      .select()
      .from(goals)
      .where(eq(goals.id, goalId))
      .get();
    if (!row) {
      throw new AppError(404, "GOAL_NOT_FOUND", "Goal not found");
    }
    return toDto(row);
  }

  create(request: GoalCreateRequest): GoalDto {
    const title = request.title.trim();
    const description = request.description?.trim() || null;
    const kind = request.kind ?? "goal";
    const category = request.category ?? "other";
    const status = request.status ?? "active";
    const checkInCron = request.checkInCron?.trim() || null;
    let routineId = request.routineId?.trim() || null;
    this.assertRoutineExists(routineId);

    if (status === "active") {
      if (routineId) {
        this.syncLinkedRoutine(routineId, checkInCron, title, description);
      } else if (checkInCron) {
        routineId = this.createLinkedRoutine(title, description, checkInCron);
      }
    } else if (routineId) {
      this.pauseLinkedRoutine(routineId);
    }

    const now = this.nowMs();
    const id = `goal_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
    this.db
      .insert(goals)
      .values({
        id,
        title,
        description,
        kind,
        category,
        status,
        checkInCron,
        routineId,
        progress: 0,
        lastCheckInAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const goal = this.get(id);
    this.realtime?.broadcast({ type: "goal.created", goal });
    this.realtime?.broadcast({ type: "goal.updated", goal });
    return goal;
  }

  update(goalId: string, request: GoalUpdateRequest): GoalDto {
    const existing = this.db
      .select()
      .from(goals)
      .where(eq(goals.id, goalId))
      .get();
    if (!existing) {
      throw new AppError(404, "GOAL_NOT_FOUND", "Goal not found");
    }
    if (request.routineId !== undefined) {
      this.assertRoutineExists(request.routineId);
    }
    const nextTitle = request.title?.trim() ?? existing.title;
    const nextDescription =
      request.description !== undefined
        ? request.description?.trim() || null
        : existing.description;
    const nextKind = request.kind ?? existing.kind;
    const nextCategory = request.category ?? existing.category;
    const nextStatus = request.status ?? existing.status;
    const nextCheckInCron =
      request.checkInCron !== undefined
        ? request.checkInCron?.trim() || null
        : existing.checkInCron;
    let nextRoutineId =
      request.routineId !== undefined
        ? request.routineId?.trim() || null
        : existing.routineId;
    const explicitUnlink = request.routineId === null;

    if (explicitUnlink && existing.routineId) {
      this.pauseLinkedRoutine(existing.routineId);
    }

    if (nextStatus === "active") {
      if (nextCheckInCron) {
        if (nextRoutineId) {
          this.syncLinkedRoutine(
            nextRoutineId,
            nextCheckInCron,
            nextTitle,
            nextDescription,
          );
        } else if (!explicitUnlink) {
          nextRoutineId = this.createLinkedRoutine(
            nextTitle,
            nextDescription,
            nextCheckInCron,
          );
        }
      } else if (nextRoutineId) {
        this.pauseLinkedRoutine(nextRoutineId);
      }
    } else if (nextRoutineId) {
      this.pauseLinkedRoutine(nextRoutineId);
    }

    const patch: Partial<GoalRow> = {
      title: nextTitle,
      description: nextDescription,
      kind: nextKind,
      category: nextCategory,
      status: nextStatus,
      checkInCron: nextCheckInCron,
      routineId: nextRoutineId,
      updatedAt: this.nowMs(),
    };
    if (request.progress !== undefined) patch.progress = request.progress;
    this.db
      .update(goals)
      .set(patch)
      .where(eq(goals.id, goalId))
      .run();
    const goal = this.get(goalId);
    this.realtime?.broadcast({ type: "goal.updated", goal });
    return goal;
  }

  delete(goalId: string): void {
    const existing = this.db
      .select({ id: goals.id, routineId: goals.routineId })
      .from(goals)
      .where(eq(goals.id, goalId))
      .get();
    if (!existing) {
      throw new AppError(404, "GOAL_NOT_FOUND", "Goal not found");
    }
    this.db.delete(goals).where(eq(goals.id, goalId)).run();
    if (existing.routineId && this.routines) {
      try {
        this.routines.delete(existing.routineId);
      } catch {
        this.db
          .delete(routines)
          .where(eq(routines.id, existing.routineId))
          .run();
      }
    }
    this.realtime?.broadcast({ type: "goal.deleted", goalId });
  }

  /**
   * Called when a check-in Routine Run reaches a terminal state. Completed
   * check-ins advance progress and stamp lastCheckInAt.
   */
  handleRoutineTerminal(event: {
    routineId: string | null;
    status: string;
  }): void {
    if (!event.routineId || event.status !== "completed") return;
    const row = this.db
      .select()
      .from(goals)
      .where(eq(goals.routineId, event.routineId))
      .get();
    if (!row) return;
    const now = this.nowMs();
    const nextProgress = Math.min(100, (row.progress ?? 0) + 10);
    this.db
      .update(goals)
      .set({
        progress: nextProgress,
        lastCheckInAt: now,
        updatedAt: now,
      })
      .where(eq(goals.id, row.id))
      .run();
    const goal = this.get(row.id);
    this.realtime?.broadcast({ type: "goal.updated", goal });
  }

  countByKind(kind: GoalKind, status?: GoalStatus): number {
    const condition = status
      ? and(eq(goals.kind, kind), eq(goals.status, status))
      : eq(goals.kind, kind);
    const row = this.db
      .select({ count: sql<number>`count(*)` })
      .from(goals)
      .where(condition)
      .get();
    return row?.count ?? 0;
  }
}
