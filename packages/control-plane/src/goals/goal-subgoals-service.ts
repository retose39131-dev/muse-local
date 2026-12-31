import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  GOAL_PROGRESS_SOURCES,
  type GoalDto,
  type GoalProgressCreateRequest,
  type GoalProgressEntryDto,
  type GoalProgressResponse,
  type GoalProgressSource,
  type GoalSubgoalCreateRequest,
  type GoalSubgoalDto,
  type GoalSubgoalResponse,
  type GoalSubgoalUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { goalProgressEntries, goalSubgoals, goals } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";

type GoalSubgoalRow = typeof goalSubgoals.$inferSelect;
type GoalProgressRow = typeof goalProgressEntries.$inferSelect;
const ENTRY_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface GoalLookup {
  get(goalId: string): GoalDto;
}

export interface GoalSubgoalsServiceOptions {
  db: MuseDatabase;
  goals: GoalLookup;
  realtime?: RealtimeHub;
  clock?: () => Date;
}

function isGoalProgressSource(value: string): value is GoalProgressSource {
  return (GOAL_PROGRESS_SOURCES as readonly string[]).includes(value);
}

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

function clampSortOrder(value: number): number {
  return Math.min(10_000, Math.max(0, Math.trunc(value)));
}

function toGoalSubgoalDto(row: GoalSubgoalRow): GoalSubgoalDto {
  return {
    id: row.id,
    goalId: row.goalId,
    title: row.title,
    completed: row.completed,
    sortOrder: row.sortOrder,
    completedAt: row.completedAt !== null ? new Date(row.completedAt).toISOString() : null,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

function toGoalProgressEntryDto(row: GoalProgressRow): GoalProgressEntryDto {
  return {
    id: row.id,
    goalId: row.goalId,
    entryDate: row.entryDate,
    note: row.note,
    deltaPercent: row.deltaPercent,
    progressPercent: row.progressPercent,
    subgoalId: row.subgoalId,
    source: isGoalProgressSource(row.source) ? row.source : "agent",
    runId: row.runId,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

function countSubgoalsForGoal(db: MuseDatabase, goalId: string) {
  const row = db
    .select({
      total: sql<number>`count(*)`,
      completed: sql<number>`coalesce(sum(case when ${goalSubgoals.completed} = 1 then 1 else 0 end), 0)`,
    })
    .from(goalSubgoals)
    .where(eq(goalSubgoals.goalId, goalId))
    .get();
  return { total: Number(row?.total ?? 0), completed: Number(row?.completed ?? 0) };
}

export function recordRoutineGoalCheckIn(
  db: MuseDatabase,
  goalId: string,
  now: number,
  runId: string | null = null,
): void {
  db.update(goals).set({ lastCheckInAt: now, updatedAt: now }).where(eq(goals.id, goalId)).run();
  db.insert(goalProgressEntries)
    .values({
      id: `gprog_${randomUUID().replaceAll("-", "").slice(0, 16)}`,
      goalId,
      entryDate: new Date(now).toISOString().slice(0, 10),
      note: "定时签到任务已完成",
      deltaPercent: null,
      progressPercent: null,
      subgoalId: null,
      source: "routine",
      runId,
      createdAt: now,
    })
    .run();
}

export function attachGoalSubgoalCounts(db: MuseDatabase, goal: GoalDto): GoalDto {
  const { total, completed } = countSubgoalsForGoal(db, goal.id);
  return { ...goal, subgoalCount: total, completedSubgoalCount: completed };
}

export function attachGoalSubgoalCountsMany(
  db: MuseDatabase,
  items: readonly GoalDto[],
): GoalDto[] {
  if (items.length === 0) return [];
  const rows = db
    .select({
      goalId: goalSubgoals.goalId,
      total: sql<number>`count(*)`,
      completed: sql<number>`coalesce(sum(case when ${goalSubgoals.completed} = 1 then 1 else 0 end), 0)`,
    })
    .from(goalSubgoals)
    .where(inArray(goalSubgoals.goalId, items.map((item) => item.id)))
    .groupBy(goalSubgoals.goalId)
    .all();
  const counts = new Map(
    rows.map((row) => [
      row.goalId,
      { subgoalCount: Number(row.total ?? 0), completedSubgoalCount: Number(row.completed ?? 0) },
    ]),
  );
  return items.map((goal) => {
    const entry = counts.get(goal.id);
    return {
      ...goal,
      subgoalCount: entry?.subgoalCount ?? 0,
      completedSubgoalCount: entry?.completedSubgoalCount ?? 0,
    };
  });
}

export class GoalSubgoalsService {
  private readonly db: MuseDatabase;
  private readonly goals: GoalLookup;
  private readonly realtime?: RealtimeHub;
  private readonly clock: () => Date;

  constructor(options: GoalSubgoalsServiceOptions) {
    this.db = options.db;
    this.goals = options.goals;
    this.realtime = options.realtime;
    this.clock = options.clock ?? (() => new Date());
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private requireSubgoalRow(goalId: string, subgoalId: string): GoalSubgoalRow {
    this.goals.get(goalId);
    const row = this.db
      .select()
      .from(goalSubgoals)
      .where(and(eq(goalSubgoals.id, subgoalId), eq(goalSubgoals.goalId, goalId)))
      .get();
    if (!row) {
      throw new AppError(404, "GOAL_SUBGOAL_NOT_FOUND", "Goal subgoal not found");
    }
    return row;
  }

  private nextSortOrder(goalId: string): number {
    const row = this.db
      .select({
        count: sql<number>`count(*)`,
        maxSortOrder: sql<number>`coalesce(max(${goalSubgoals.sortOrder}), -1)`,
      })
      .from(goalSubgoals)
      .where(eq(goalSubgoals.goalId, goalId))
      .get();
    if (!row || Number(row.count) === 0) return 0;
    return clampSortOrder(Number(row.maxSortOrder) + 1);
  }

  recomputeProgressFromSubgoals(goalId: string): GoalDto {
    const { total, completed } = countSubgoalsForGoal(this.db, goalId);
    const progress = total === 0 ? 0 : Math.round((completed / total) * 100);
    this.db
      .update(goals)
      .set({ progress, updatedAt: this.nowMs() })
      .where(eq(goals.id, goalId))
      .run();
    return this.goals.get(goalId);
  }

  listSubgoals(goalId: string): GoalSubgoalDto[] {
    this.goals.get(goalId);
    return this.db
      .select()
      .from(goalSubgoals)
      .where(eq(goalSubgoals.goalId, goalId))
      .orderBy(asc(goalSubgoals.sortOrder), asc(goalSubgoals.createdAt), asc(goalSubgoals.id))
      .all()
      .map(toGoalSubgoalDto);
  }

  getSubgoal(goalId: string, subgoalId: string): GoalSubgoalDto {
    return toGoalSubgoalDto(this.requireSubgoalRow(goalId, subgoalId));
  }

  addSubgoal(goalId: string, input: GoalSubgoalCreateRequest): GoalSubgoalResponse {
    this.goals.get(goalId);
    const title = input.title.trim();
    if (!title) {
      throw new AppError(400, "VALIDATION_ERROR", "Subgoal title is required");
    }
    const sortOrder =
      input.sortOrder !== undefined ? clampSortOrder(input.sortOrder) : this.nextSortOrder(goalId);
    const now = this.nowMs();
    const inserted = this.db
      .insert(goalSubgoals)
      .values({
        id: `gsub_${randomUUID().replaceAll("-", "").slice(0, 16)}`,
        goalId,
        title,
        completed: false,
        sortOrder,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    const goal = this.recomputeProgressFromSubgoals(goalId);
    this.realtime?.broadcast({ type: "goal.updated", goal });
    return { subgoal: toGoalSubgoalDto(inserted), goal };
  }

  updateSubgoal(
    goalId: string,
    subgoalId: string,
    patch: GoalSubgoalUpdateRequest,
  ): GoalSubgoalResponse {
    const existing = this.requireSubgoalRow(goalId, subgoalId);
    const now = this.nowMs();
    const values: Partial<GoalSubgoalRow> = { updatedAt: now };
    if (patch.title !== undefined) {
      const title = patch.title.trim();
      if (!title) {
        throw new AppError(400, "VALIDATION_ERROR", "Subgoal title is required");
      }
      values.title = title;
    }
    if (patch.sortOrder !== undefined) values.sortOrder = clampSortOrder(patch.sortOrder);
    if (patch.completed !== undefined) {
      values.completed = patch.completed;
      values.completedAt = patch.completed
        ? (existing.completed ? (existing.completedAt ?? now) : now)
        : null;
    }
    const updated = this.db
      .update(goalSubgoals)
      .set(values)
      .where(and(eq(goalSubgoals.id, subgoalId), eq(goalSubgoals.goalId, goalId)))
      .returning()
      .get();
    const goal = this.recomputeProgressFromSubgoals(goalId);
    this.realtime?.broadcast({ type: "goal.updated", goal });
    return { subgoal: toGoalSubgoalDto(updated), goal };
  }

  deleteSubgoal(goalId: string, subgoalId: string): GoalDto {
    this.requireSubgoalRow(goalId, subgoalId);
    this.db
      .delete(goalSubgoals)
      .where(and(eq(goalSubgoals.id, subgoalId), eq(goalSubgoals.goalId, goalId)))
      .run();
    const goal = this.recomputeProgressFromSubgoals(goalId);
    this.realtime?.broadcast({ type: "goal.updated", goal });
    return goal;
  }

  listProgress(goalId: string, limit = 100): GoalProgressEntryDto[] {
    this.goals.get(goalId);
    const bounded = Math.min(500, Math.max(1, Math.trunc(Number.isFinite(limit) ? limit : 100)));
    return this.db
      .select()
      .from(goalProgressEntries)
      .where(eq(goalProgressEntries.goalId, goalId))
      .orderBy(
        desc(goalProgressEntries.entryDate),
        desc(goalProgressEntries.createdAt),
        desc(goalProgressEntries.id),
      )
      .limit(bounded)
      .all()
      .map(toGoalProgressEntryDto);
  }

  logProgress(
    goalId: string,
    input: GoalProgressCreateRequest & { runId?: string | null },
  ): GoalProgressResponse {
    const currentGoal = this.goals.get(goalId);
    const note = input.note.trim();
    if (!note) {
      throw new AppError(400, "VALIDATION_ERROR", "Progress note is required");
    }
    const now = this.nowMs();
    let entryDate = new Date(now).toISOString().slice(0, 10);
    if (input.entryDate !== undefined) {
      const candidate = input.entryDate.trim();
      if (!ENTRY_DATE_RE.test(candidate)) {
        throw new AppError(400, "VALIDATION_ERROR", "entryDate must use YYYY-MM-DD format");
      }
      entryDate = candidate;
    }

    const subgoalId = input.subgoalId?.trim() || null;
    if (subgoalId) {
      const matched = this.db
        .select({ id: goalSubgoals.id })
        .from(goalSubgoals)
        .where(and(eq(goalSubgoals.id, subgoalId), eq(goalSubgoals.goalId, goalId)))
        .get();
      if (!matched) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "Referenced subgoal does not belong to this Goal",
        );
      }
    }

    const progressPercent =
      input.progressPercent !== undefined && input.progressPercent !== null
        ? clampPercent(input.progressPercent)
        : null;
    const deltaPercent =
      input.deltaPercent !== undefined && input.deltaPercent !== null
        ? Math.min(100, Math.max(-100, Math.round(input.deltaPercent)))
        : null;
    const nextProgress =
      progressPercent !== null
        ? progressPercent
        : deltaPercent !== null
          ? clampPercent(currentGoal.progress + deltaPercent)
          : currentGoal.progress;

    const inserted = this.db
      .insert(goalProgressEntries)
      .values({
        id: `gprog_${randomUUID().replaceAll("-", "").slice(0, 16)}`,
        goalId,
        entryDate,
        note,
        deltaPercent,
        progressPercent,
        subgoalId,
        source: input.source ?? "owner",
        runId: input.runId?.trim() || null,
        createdAt: now,
      })
      .returning()
      .get();

    this.db
      .update(goals)
      .set({ progress: nextProgress, lastCheckInAt: now, updatedAt: now })
      .where(eq(goals.id, goalId))
      .run();

    const goal = this.goals.get(goalId);
    this.realtime?.broadcast({ type: "goal.updated", goal });
    return { entry: toGoalProgressEntryDto(inserted), goal };
  }
}
