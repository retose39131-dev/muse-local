import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  GOAL_PROGRESS_SOURCES,
  isValidCalendarDate,
  type GoalDto,
  type GoalProgressEntryDto,
  type GoalProgressSource,
  type GoalSubgoalDto,
  type GoalSubgoalUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { goalProgressEntries, goalSubgoals, goals } from "../db/schema.js";
import { AppError } from "../errors.js";

export type GoalSubgoalRow = typeof goalSubgoals.$inferSelect;
export type GoalProgressRow = typeof goalProgressEntries.$inferSelect;
export type GoalSubgoalsDbLike = Pick<
  MuseDatabase,
  "select" | "insert" | "update" | "delete"
>;

export function isGoalProgressSource(value: string): value is GoalProgressSource {
  return (GOAL_PROGRESS_SOURCES as readonly string[]).includes(value);
}

export function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

export function clampSortOrder(value: number): number {
  return Math.min(10_000, Math.max(0, Math.trunc(value)));
}

export function computeGoalProgressPercent(completed: number, total: number): number {
  return total === 0 ? 0 : Math.round((completed / total) * 100);
}

export function computeNextGoalProgress(
  currentProgress: number,
  progressPercent: number | null,
  deltaPercent: number | null,
): number {
  if (progressPercent !== null) return progressPercent;
  if (deltaPercent !== null) return clampPercent(currentProgress + deltaPercent);
  return currentProgress;
}

export function toGoalSubgoalDto(row: GoalSubgoalRow): GoalSubgoalDto {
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

export function toGoalProgressEntryDto(row: GoalProgressRow): GoalProgressEntryDto {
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

export function requireSubgoalTitle(raw: string): string {
  const title = raw.trim();
  if (!title) {
    throw new AppError(400, "VALIDATION_ERROR", "Subgoal title is required");
  }
  return title;
}

export function requireProgressNote(raw: string): string {
  const note = raw.trim();
  if (!note) {
    throw new AppError(400, "VALIDATION_ERROR", "Progress note is required");
  }
  return note;
}

export function resolveProgressEntryDate(
  raw: string | undefined,
  nowMs: number,
): string {
  let entryDate = new Date(nowMs).toISOString().slice(0, 10);
  if (raw !== undefined) {
    const candidate = raw.trim();
    if (!isValidCalendarDate(candidate)) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "entryDate must be a valid YYYY-MM-DD calendar date",
      );
    }
    entryDate = candidate;
  }
  return entryDate;
}

export function normalizeProgressPercent(
  raw: number | null | undefined,
): number | null {
  return raw !== undefined && raw !== null ? clampPercent(raw) : null;
}

export function normalizeProgressDelta(
  raw: number | null | undefined,
): number | null {
  return raw !== undefined && raw !== null
    ? Math.min(100, Math.max(-100, Math.round(raw)))
    : null;
}

export function resolveSubgoalUpdateValues(
  existing: GoalSubgoalRow,
  patch: GoalSubgoalUpdateRequest,
  now: number,
): Partial<GoalSubgoalRow> {
  const values: Partial<GoalSubgoalRow> = { updatedAt: now };
  if (patch.title !== undefined) {
    values.title = requireSubgoalTitle(patch.title);
  }
  if (patch.sortOrder !== undefined) {
    values.sortOrder = clampSortOrder(patch.sortOrder);
  }
  if (patch.completed !== undefined) {
    values.completed = patch.completed;
    values.completedAt = patch.completed
      ? (existing.completed ? (existing.completedAt ?? now) : now)
      : null;
  }
  return values;
}

export function createSubgoalId(): string {
  return `gsub_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

export function createGoalProgressId(): string {
  return `gprog_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

export function countSubgoalsForGoal(
  db: GoalSubgoalsDbLike,
  goalId: string,
): { total: number; completed: number } {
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

export function writeRecomputedGoalProgress(
  db: GoalSubgoalsDbLike,
  goalId: string,
  now: number,
): void {
  const { total, completed } = countSubgoalsForGoal(db, goalId);
  db.update(goals)
    .set({ progress: computeGoalProgressPercent(completed, total), updatedAt: now })
    .where(eq(goals.id, goalId))
    .run();
}

export function nextSubgoalSortOrder(
  db: GoalSubgoalsDbLike,
  goalId: string,
): number {
  const row = db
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

export function requireSubgoalRow(
  db: GoalSubgoalsDbLike,
  goalId: string,
  subgoalId: string,
): GoalSubgoalRow {
  const row = db
    .select()
    .from(goalSubgoals)
    .where(and(eq(goalSubgoals.id, subgoalId), eq(goalSubgoals.goalId, goalId)))
    .get();
  if (!row) {
    throw new AppError(404, "GOAL_SUBGOAL_NOT_FOUND", "Goal subgoal not found");
  }
  return row;
}

export function assertSubgoalBelongsToGoal(
  db: GoalSubgoalsDbLike,
  goalId: string,
  subgoalId: string,
): void {
  const matched = db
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

export function listGoalSubgoals(
  db: GoalSubgoalsDbLike,
  goalId: string,
): GoalSubgoalDto[] {
  return db
    .select()
    .from(goalSubgoals)
    .where(eq(goalSubgoals.goalId, goalId))
    .orderBy(asc(goalSubgoals.sortOrder), asc(goalSubgoals.createdAt), asc(goalSubgoals.id))
    .all()
    .map(toGoalSubgoalDto);
}

export function listGoalProgressEntries(
  db: GoalSubgoalsDbLike,
  goalId: string,
  limit: number,
): GoalProgressEntryDto[] {
  const bounded = Math.min(500, Math.max(1, Math.trunc(Number.isFinite(limit) ? limit : 100)));
  return db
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

export function recordRoutineGoalCheckIn(
  db: MuseDatabase,
  goalId: string,
  now: number,
  runId: string | null = null,
): void {
  db.transaction((tx) => {
    tx.update(goals)
      .set({ lastCheckInAt: now, updatedAt: now })
      .where(eq(goals.id, goalId))
      .run();
    tx.insert(goalProgressEntries)
      .values({
        id: createGoalProgressId(),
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
  });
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
