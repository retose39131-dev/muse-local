import {
  GOAL_CATEGORIES,
  GOAL_KINDS,
  GOAL_STATUSES,
  type GoalCategory,
  type GoalDto,
  type GoalKind,
  type GoalStatus,
  type RoutineCreateRequest,
  type RoutineDto,
  type RoutinePauseReason,
  type RoutineUpdateRequest,
} from "@muse/shared";
import type { goals } from "../db/schema.js";

export type GoalRow = typeof goals.$inferSelect;

export const MANAGED_GOAL_ROUTINE_PREFIX = "追踪：";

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

export function isGoalStatus(value: string): value is GoalStatus {
  return (GOAL_STATUSES as readonly string[]).includes(value);
}

export function formatGoalCheckInInstruction(
  title: string,
  description: string | null,
): string {
  const detail = description?.trim();
  return (
    `追踪目标「${title}」的进展并汇总最新情况，必要时用 publish_feed_post 发布动态。` +
    (detail ? `补充说明：${detail}` : "")
  );
}

export function toGoalDto(row: GoalRow): GoalDto {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    kind: isKind(row.kind) ? row.kind : "goal",
    category: isCategory(row.category) ? row.category : "other",
    status: isGoalStatus(row.status) ? row.status : "active",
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

export function createLinkedGoalRoutine(
  routines: GoalRoutineSync | undefined,
  title: string,
  description: string | null,
  cronExpression: string,
): string | null {
  if (!routines || !cronExpression) return null;
  const routine = routines.create({
    name: `${MANAGED_GOAL_ROUTINE_PREFIX}${title}`,
    cronExpression,
    instruction: formatGoalCheckInInstruction(title, description),
    threadId: "main",
    enabled: true,
  });
  return routine.id;
}

export function pauseLinkedGoalRoutine(
  routines: GoalRoutineSync | undefined,
  routineId: string | null,
  reason: RoutinePauseReason = "owner",
): void {
  if (!routineId || !routines) return;
  try {
    const routine = routines.get(routineId);
    if (routine && routine.enabled) routines.pause(routineId, reason);
  } catch {
    // A missing Routine is already cleaned up.
  }
}

export function syncLinkedGoalRoutine(
  routines: GoalRoutineSync | undefined,
  input: {
    routineId: string | null;
    cronExpression: string | null;
    title: string;
    description: string | null;
  },
): void {
  if (!input.routineId || !routines || !input.cronExpression) return;
  try {
    const routine = routines.get(input.routineId);
    if (!routine) return;
    const managed = routine.name.startsWith(MANAGED_GOAL_ROUTINE_PREFIX);
    const expectedName = `${MANAGED_GOAL_ROUTINE_PREFIX}${input.title}`;
    const expectedInstruction = formatGoalCheckInInstruction(
      input.title,
      input.description,
    );
    const patch: RoutineUpdateRequest = {};
    if (routine.cronExpression !== input.cronExpression) {
      patch.cronExpression = input.cronExpression;
    }
    if (
      managed &&
      (routine.name !== expectedName ||
        routine.instruction !== expectedInstruction)
    ) {
      patch.name = expectedName;
      patch.instruction = expectedInstruction;
    }
    if (Object.keys(patch).length > 0) {
      routines.update(input.routineId, patch);
    }
    const latest = routines.get(input.routineId);
    if (latest && !latest.enabled) routines.enable(input.routineId);
  } catch (error) {
    console.warn("[muse-control] failed to sync linked Goal Routine", error);
  }
}

export function reconcileGoalRoutineOnCreate(
  routines: GoalRoutineSync | undefined,
  input: {
    title: string;
    description: string | null;
    status: GoalStatus;
    checkInCron: string | null;
    routineId: string | null;
  },
): string | null {
  if (input.status === "active") {
    if (input.routineId) {
      syncLinkedGoalRoutine(routines, {
        routineId: input.routineId,
        cronExpression: input.checkInCron,
        title: input.title,
        description: input.description,
      });
      return input.routineId;
    }
    if (input.checkInCron) {
      return createLinkedGoalRoutine(
        routines,
        input.title,
        input.description,
        input.checkInCron,
      );
    }
    return input.routineId;
  }
  if (input.routineId) {
    pauseLinkedGoalRoutine(routines, input.routineId);
  }
  return input.routineId;
}

export function reconcileGoalRoutineOnUpdate(
  routines: GoalRoutineSync | undefined,
  input: {
    title: string;
    description: string | null;
    status: GoalStatus;
    checkInCron: string | null;
    previousRoutineId: string | null;
    nextRoutineId: string | null;
    explicitUnlink: boolean;
  },
): string | null {
  if (input.explicitUnlink && input.previousRoutineId) {
    pauseLinkedGoalRoutine(routines, input.previousRoutineId);
  }

  let resolvedRoutineId = input.nextRoutineId;
  if (input.status === "active") {
    if (input.checkInCron) {
      if (resolvedRoutineId) {
        syncLinkedGoalRoutine(routines, {
          routineId: resolvedRoutineId,
          cronExpression: input.checkInCron,
          title: input.title,
          description: input.description,
        });
      } else if (!input.explicitUnlink) {
        resolvedRoutineId = createLinkedGoalRoutine(
          routines,
          input.title,
          input.description,
          input.checkInCron,
        );
      }
    } else if (resolvedRoutineId) {
      pauseLinkedGoalRoutine(routines, resolvedRoutineId);
    }
  } else if (resolvedRoutineId) {
    pauseLinkedGoalRoutine(routines, resolvedRoutineId);
  }
  return resolvedRoutineId;
}

export function deleteLinkedGoalRoutine(
  routines: GoalRoutineSync | undefined,
  routineId: string | null,
  fallbackDelete: (id: string) => void,
): void {
  if (!routineId || !routines) return;
  try {
    routines.delete(routineId);
  } catch {
    fallbackDelete(routineId);
  }
}
