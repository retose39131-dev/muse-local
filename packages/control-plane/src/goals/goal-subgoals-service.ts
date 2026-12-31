import { and, eq } from "drizzle-orm";
import type {
  GoalDto,
  GoalProgressCreateRequest,
  GoalProgressEntryDto,
  GoalProgressResponse,
  GoalSubgoalCreateRequest,
  GoalSubgoalDto,
  GoalSubgoalResponse,
  GoalSubgoalUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { goalProgressEntries, goalSubgoals, goals } from "../db/schema.js";
import type { RealtimeHub } from "../realtime/hub.js";
import {
  assertSubgoalBelongsToGoal,
  clampSortOrder,
  computeNextGoalProgress,
  createGoalProgressId,
  createSubgoalId,
  listGoalProgressEntries,
  listGoalSubgoals,
  nextSubgoalSortOrder,
  normalizeProgressDelta,
  normalizeProgressPercent,
  requireProgressNote,
  requireSubgoalRow,
  requireSubgoalTitle,
  resolveProgressEntryDate,
  resolveSubgoalUpdateValues,
  toGoalProgressEntryDto,
  toGoalSubgoalDto,
  writeRecomputedGoalProgress,
  type GoalSubgoalsDbLike,
} from "./goal-subgoals-helpers.js";

export {
  attachGoalSubgoalCounts,
  attachGoalSubgoalCountsMany,
  recordRoutineGoalCheckIn,
} from "./goal-subgoals-helpers.js";

export interface GoalLookup {
  get(goalId: string): GoalDto;
}

export interface GoalSubgoalsServiceOptions {
  db: MuseDatabase;
  goals: GoalLookup;
  realtime?: RealtimeHub;
  clock?: () => Date;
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

  private requireSubgoalRow(
    goalId: string,
    subgoalId: string,
    db: GoalSubgoalsDbLike = this.db,
  ) {
    this.goals.get(goalId);
    return requireSubgoalRow(db, goalId, subgoalId);
  }

  recomputeProgressFromSubgoals(goalId: string): GoalDto {
    writeRecomputedGoalProgress(this.db, goalId, this.nowMs());
    return this.goals.get(goalId);
  }

  listSubgoals(goalId: string): GoalSubgoalDto[] {
    this.goals.get(goalId);
    return listGoalSubgoals(this.db, goalId);
  }

  getSubgoal(goalId: string, subgoalId: string): GoalSubgoalDto {
    return toGoalSubgoalDto(this.requireSubgoalRow(goalId, subgoalId));
  }

  addSubgoal(goalId: string, input: GoalSubgoalCreateRequest): GoalSubgoalResponse {
    const title = requireSubgoalTitle(input.title);
    const now = this.nowMs();
    const result = this.db.transaction((tx) => {
      this.goals.get(goalId);
      const sortOrder =
        input.sortOrder !== undefined
          ? clampSortOrder(input.sortOrder)
          : nextSubgoalSortOrder(tx, goalId);
      const inserted = tx
        .insert(goalSubgoals)
        .values({
          id: createSubgoalId(),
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
      writeRecomputedGoalProgress(tx, goalId, now);
      return { subgoal: toGoalSubgoalDto(inserted), goal: this.goals.get(goalId) };
    });
    this.realtime?.broadcast({ type: "goal.updated", goal: result.goal });
    return result;
  }

  updateSubgoal(
    goalId: string,
    subgoalId: string,
    patch: GoalSubgoalUpdateRequest,
  ): GoalSubgoalResponse {
    const now = this.nowMs();
    const result = this.db.transaction((tx) => {
      const existing = this.requireSubgoalRow(goalId, subgoalId, tx);
      const values = resolveSubgoalUpdateValues(existing, patch, now);
      const updated = tx
        .update(goalSubgoals)
        .set(values)
        .where(and(eq(goalSubgoals.id, subgoalId), eq(goalSubgoals.goalId, goalId)))
        .returning()
        .get();
      if (patch.completed !== undefined) {
        writeRecomputedGoalProgress(tx, goalId, now);
      }
      return { subgoal: toGoalSubgoalDto(updated), goal: this.goals.get(goalId) };
    });
    this.realtime?.broadcast({ type: "goal.updated", goal: result.goal });
    return result;
  }

  deleteSubgoal(goalId: string, subgoalId: string): GoalDto {
    const now = this.nowMs();
    const goal = this.db.transaction((tx) => {
      this.requireSubgoalRow(goalId, subgoalId, tx);
      tx.delete(goalSubgoals)
        .where(and(eq(goalSubgoals.id, subgoalId), eq(goalSubgoals.goalId, goalId)))
        .run();
      writeRecomputedGoalProgress(tx, goalId, now);
      return this.goals.get(goalId);
    });
    this.realtime?.broadcast({ type: "goal.updated", goal });
    return goal;
  }

  listProgress(goalId: string, limit = 100): GoalProgressEntryDto[] {
    this.goals.get(goalId);
    return listGoalProgressEntries(this.db, goalId, limit);
  }

  logProgress(
    goalId: string,
    input: GoalProgressCreateRequest & { runId?: string | null },
  ): GoalProgressResponse {
    const note = requireProgressNote(input.note);
    const now = this.nowMs();
    const entryDate = resolveProgressEntryDate(input.entryDate, now);
    const subgoalId = input.subgoalId?.trim() || null;
    const progressPercent = normalizeProgressPercent(input.progressPercent);
    const deltaPercent = normalizeProgressDelta(input.deltaPercent);

    const result = this.db.transaction((tx) => {
      const currentGoal = this.goals.get(goalId);
      if (subgoalId) {
        assertSubgoalBelongsToGoal(tx, goalId, subgoalId);
      }
      const nextProgress = computeNextGoalProgress(
        currentGoal.progress,
        progressPercent,
        deltaPercent,
      );

      const inserted = tx
        .insert(goalProgressEntries)
        .values({
          id: createGoalProgressId(),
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

      tx.update(goals)
        .set({ progress: nextProgress, lastCheckInAt: now, updatedAt: now })
        .where(eq(goals.id, goalId))
        .run();

      return { entry: toGoalProgressEntryDto(inserted), goal: this.goals.get(goalId) };
    });

    this.realtime?.broadcast({ type: "goal.updated", goal: result.goal });
    return result;
  }
}
