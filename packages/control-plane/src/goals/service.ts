import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import type {
  GoalCreateRequest,
  GoalDto,
  GoalKind,
  GoalStatus,
  GoalUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import type { RealtimeHub } from "../realtime/hub.js";
import { goals, routines } from "../db/schema.js";
import { AppError } from "../errors.js";
import {
  deleteLinkedGoalRoutine,
  isGoalStatus,
  reconcileGoalRoutineOnCreate,
  reconcileGoalRoutineOnUpdate,
  toGoalDto,
  type GoalRoutineSync,
  type GoalRow,
} from "./goal-routine-sync.js";
import {
  attachGoalSubgoalCounts,
  attachGoalSubgoalCountsMany,
  recordRoutineGoalCheckIn,
} from "./goal-subgoals-service.js";

export type { GoalRoutineSync } from "./goal-routine-sync.js";

export interface GoalServiceOptions {
  db: MuseDatabase;
  realtime?: RealtimeHub;
  clock?: () => Date;
  routines?: GoalRoutineSync;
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

  list(): GoalDto[] {
    const rows = this.db
      .select()
      .from(goals)
      .orderBy(desc(goals.updatedAt), desc(goals.createdAt), sql`${goals.id}`)
      .all()
      .map(toGoalDto);
    return attachGoalSubgoalCountsMany(this.db, rows);
  }

  get(goalId: string): GoalDto {
    const row = this.db.select().from(goals).where(eq(goals.id, goalId)).get();
    if (!row) {
      throw new AppError(404, "GOAL_NOT_FOUND", "Goal not found");
    }
    return attachGoalSubgoalCounts(this.db, toGoalDto(row));
  }

  create(request: GoalCreateRequest): GoalDto {
    const title = request.title.trim();
    const description = request.description?.trim() || null;
    const kind = request.kind ?? "goal";
    const category = request.category ?? "other";
    const status = request.status ?? "active";
    const checkInCron = request.checkInCron?.trim() || null;
    const requestedRoutineId = request.routineId?.trim() || null;
    this.assertRoutineExists(requestedRoutineId);

    const routineId = reconcileGoalRoutineOnCreate(this.routines, {
      title,
      description,
      status,
      checkInCron,
      routineId: requestedRoutineId,
    });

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
    const nextStatus: GoalStatus =
      request.status ??
      (isGoalStatus(existing.status) ? existing.status : "active");
    const nextCheckInCron =
      request.checkInCron !== undefined
        ? request.checkInCron?.trim() || null
        : existing.checkInCron;
    const nextRoutineId = reconcileGoalRoutineOnUpdate(this.routines, {
      title: nextTitle,
      description: nextDescription,
      status: nextStatus,
      checkInCron: nextCheckInCron,
      previousRoutineId: existing.routineId,
      nextRoutineId:
        request.routineId !== undefined
          ? request.routineId?.trim() || null
          : existing.routineId,
      explicitUnlink: request.routineId === null,
    });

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
    deleteLinkedGoalRoutine(this.routines, existing.routineId, (routineId) => {
      this.db.delete(routines).where(eq(routines.id, routineId)).run();
    });
    this.realtime?.broadcast({ type: "goal.deleted", goalId });
  }

  /**
   * Called when a check-in Routine Run reaches a terminal state. Completed
   * check-ins stamp lastCheckInAt and log a dated routine progress entry without
   * fabricating synthetic progress increments.
   */
  handleRoutineTerminal(event: {
    routineId: string | null;
    status: string;
    runId?: string | null;
  }): void {
    if (!event.routineId || event.status !== "completed") return;
    const row = this.db
      .select({ id: goals.id })
      .from(goals)
      .where(eq(goals.routineId, event.routineId))
      .get();
    if (!row) return;
    recordRoutineGoalCheckIn(this.db, row.id, this.nowMs(), event.runId ?? null);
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
