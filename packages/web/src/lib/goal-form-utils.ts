import {
  GOAL_DEFAULT_CHECK_IN_CRON,
  type GoalCategory,
  type GoalDto,
  type GoalKind,
} from "@muse/shared";

export interface GoalFormState {
  id: string | null;
  title: string;
  description: string;
  kind: GoalKind;
  category: GoalCategory;
  checkInCron: string;
  routineId: string;
  createRoutine: boolean;
}

export interface GoalMutationBody {
  title: string;
  description: string | null;
  kind: GoalKind;
  category: GoalCategory;
  checkInCron: string | null;
  routineId: string | null;
}

export interface PartitionedActiveGoals {
  tracking: GoalDto[];
  longGoals: GoalDto[];
}

export function emptyGoalForm(
  kind: GoalKind = "goal",
  category: GoalCategory = "other",
): GoalFormState {
  return {
    id: null,
    title: "",
    description: "",
    kind,
    category,
    checkInCron: "",
    routineId: "",
    createRoutine: false,
  };
}

/** Build a normalized Goal create/update payload, or null when title is blank. */
export function buildGoalMutationBody(
  formState: GoalFormState,
): GoalMutationBody | null {
  const title = formState.title.trim();
  if (!title) return null;
  const routineId = formState.routineId.trim() || null;
  const checkInCron =
    formState.checkInCron.trim() ||
    (formState.createRoutine && !routineId
      ? GOAL_DEFAULT_CHECK_IN_CRON
      : null);
  return {
    title,
    description: formState.description.trim() || null,
    kind: formState.kind,
    category: formState.category,
    checkInCron,
    routineId,
  };
}

/** Partition non-archived Goals into tracking items and long-term Goals. */
export function partitionActiveGoals(
  goals: readonly GoalDto[],
): PartitionedActiveGoals {
  const tracking: GoalDto[] = [];
  const longGoals: GoalDto[] = [];
  for (const goal of goals) {
    if (goal.status === "archived") continue;
    if (goal.kind === "tracking") {
      tracking.push(goal);
    } else if (goal.kind === "goal") {
      longGoals.push(goal);
    }
  }
  return { tracking, longGoals };
}
