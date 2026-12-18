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
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { goals, routines } from "../db/schema.js";
import { AppError } from "../errors.js";

type GoalRow = typeof goals.$inferSelect;

export interface GoalServiceOptions {
  db: MuseDatabase;
  clock?: () => Date;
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
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export class GoalService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;

  constructor(options: GoalServiceOptions) {
    this.db = options.db;
    this.clock = options.clock ?? (() => new Date());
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
    const routineId = request.routineId ?? null;
    this.assertRoutineExists(routineId);
    const now = this.nowMs();
    const id = `goal_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
    const description = request.description?.trim() || null;
    const checkInCron = request.checkInCron?.trim() || null;
    this.db
      .insert(goals)
      .values({
        id,
        title: request.title.trim(),
        description,
        kind: request.kind ?? "goal",
        category: request.category ?? "other",
        status: request.status ?? "active",
        checkInCron,
        routineId,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return this.get(id);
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
    const patch: Partial<GoalRow> = { updatedAt: this.nowMs() };
    if (request.title !== undefined) patch.title = request.title.trim();
    if (request.description !== undefined) {
      patch.description = request.description?.trim() || null;
    }
    if (request.kind !== undefined) patch.kind = request.kind;
    if (request.category !== undefined) patch.category = request.category;
    if (request.status !== undefined) patch.status = request.status;
    if (request.checkInCron !== undefined) {
      patch.checkInCron = request.checkInCron?.trim() || null;
    }
    if (request.routineId !== undefined) patch.routineId = request.routineId;
    this.db
      .update(goals)
      .set(patch)
      .where(eq(goals.id, goalId))
      .run();
    return this.get(goalId);
  }

  delete(goalId: string): void {
    const result = this.db
      .delete(goals)
      .where(eq(goals.id, goalId))
      .run();
    if (result.changes === 0) {
      throw new AppError(404, "GOAL_NOT_FOUND", "Goal not found");
    }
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
