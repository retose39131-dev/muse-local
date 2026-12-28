import {
  GOAL_CATEGORIES,
  type GoalCategory,
  type GoalDto,
  type RoutineDto,
} from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { GoalCategoryRow } from "../common/goal-category-row";
import { GoalRow } from "./goal-row";
import { GOAL_CATEGORY_META, goalCategoryLabel } from "./goal-view-meta";

export interface GoalSectionsProps {
  tracking: GoalDto[];
  longGoals: GoalDto[];
  routines: RoutineDto[];
  busyId: string | null;
  onToggle: (goal: GoalDto) => void;
  onDiscuss: (goal: GoalDto) => void;
  onOpen: (goal: GoalDto) => void;
  onMore: (goal: GoalDto, position: { x: number; y: number }) => void;
  onSelectCategory: (category: GoalCategory) => void;
}

export function GoalSections({
  tracking,
  longGoals,
  routines,
  busyId,
  onToggle,
  onDiscuss,
  onOpen,
  onMore,
  onSelectCategory,
}: GoalSectionsProps) {
  const { t } = useI18n();
  const renderGoal = (goal: GoalDto) => (
    <GoalRow
      key={goal.id}
      goal={goal}
      linkedRoutine={routines.find((routine) => routine.id === goal.routineId)}
      busy={busyId === goal.id}
      onToggle={() => onToggle(goal)}
      onDiscuss={() => onDiscuss(goal)}
      onOpen={() => onOpen(goal)}
      onMore={(position) => onMore(goal, position)}
    />
  );
  return (
    <div className="mt-7 flex flex-col gap-8">
      <section
        aria-label={t("Tracking")}
        data-testid="goals-tracking-section"
      >
        <div className="mb-2 flex items-center gap-2 px-2">
          <span
            aria-hidden="true"
            className="inline-flex size-6 items-center justify-center rounded-full bg-status-success-tint"
          >
            <span className="size-2 rounded-full bg-text-success" />
          </span>
          <h2 className="text-title-3-emphasized text-text-success">
            {t("Tracking")}
          </h2>
        </div>
        {tracking.length === 0 ? (
          <p className="px-2 text-footnote text-text-tertiary">
            {t("Nothing is being tracked yet")}
          </p>
        ) : (
          <div className="flex flex-col gap-1">{tracking.map(renderGoal)}</div>
        )}
      </section>

      <section aria-label={t("Goals")} data-testid="goals-long-section">
        <div className="mb-2 flex items-center gap-2 px-2">
          <span
            aria-hidden="true"
            className="inline-flex size-6 items-center justify-center rounded-full bg-accent-soft"
          >
            <span className="size-2 rounded-full bg-accent" />
          </span>
          <h2 className="text-title-3-emphasized text-text-primary">
            {t("Long-term goals")}
          </h2>
        </div>
        {longGoals.length === 0 ? (
          <p className="px-2 text-footnote text-text-tertiary">
            {t("No long-term goals yet")}
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            {longGoals.map(renderGoal)}
          </div>
        )}
      </section>

      <section aria-label={t("Create a goal")}>
        <h2 className="mb-2 px-2 text-title-3-emphasized text-text-primary">
          {t("Create a goal")}
        </h2>
        <div className="flex flex-col">
          {GOAL_CATEGORIES.map((category) => {
            const meta = GOAL_CATEGORY_META[category];
            return (
              <GoalCategoryRow
                key={category}
                category={category}
                label={goalCategoryLabel(t, category)}
                icon={meta.icon}
                onClick={() => onSelectCategory(category)}
              />
            );
          })}
        </div>
      </section>
    </div>
  );
}
