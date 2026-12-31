import type { GoalDto, RoutineDto } from "@muse/shared";
import { MoreHorizontal } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { GoalTrackingRow } from "../common/goal-tracking-row";
import { menuPositionFromTrigger } from "../ui/floating-menu";
import { IconButton } from "../ui/icon-button";
import { formatGoalCheckIn } from "./goal-view-meta";

export interface GoalRowProps {
  goal: GoalDto;
  linkedRoutine?: RoutineDto;
  busy: boolean;
  onToggle: () => void;
  onDiscuss: () => void;
  onOpen: () => void;
  onMore: (position: { x: number; y: number }) => void;
}

export function GoalRow({
  goal,
  linkedRoutine,
  busy,
  onToggle,
  onDiscuss,
  onOpen,
  onMore,
}: GoalRowProps) {
  const { t, locale } = useI18n();
  const done = goal.status === "completed";
  const subgoalCount = goal.subgoalCount ?? 0;
  const completedSubgoals = goal.completedSubgoalCount ?? 0;
  const hasMeta = Boolean(
    linkedRoutine ||
      goal.checkInCron ||
      goal.progress > 0 ||
      subgoalCount > 0 ||
      goal.lastCheckInAt,
  );
  return (
    <GoalTrackingRow
      id={goal.id}
      kind={goal.kind}
      status={goal.status}
      title={goal.title}
      description={goal.description}
      checked={done}
      toggleLabel={t(done ? "Mark as active" : "Mark as completed")}
      busy={busy}
      discussLabel={t("Discuss")}
      onDiscuss={onDiscuss}
      onToggle={onToggle}
      onOpen={onOpen}
      meta={
        hasMeta ? (
          <>
            {linkedRoutine ? (
              <span className="inline-flex items-center gap-1 text-text-success">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-text-success" />
                {linkedRoutine.name}
              </span>
            ) : null}
            {goal.checkInCron ? <span>{goal.checkInCron}</span> : null}
            {goal.progress > 0 ? (
              <span>{t("Progress {progress}%", { progress: goal.progress })}</span>
            ) : null}
            {subgoalCount > 0 ? (
              <span
                data-testid="goal-subgoal-progress"
                data-completed-subgoals={completedSubgoals}
                data-subgoal-count={subgoalCount}
              >
                {t("Subgoals {completed}/{total}", {
                  completed: completedSubgoals,
                  total: subgoalCount,
                })}
              </span>
            ) : null}
            {goal.lastCheckInAt ? (
              <span>
                {t("Last check-in {time}", {
                  time: formatGoalCheckIn(goal.lastCheckInAt, locale),
                })}
              </span>
            ) : null}
          </>
        ) : undefined
      }
      actions={
        <IconButton
          icon={MoreHorizontal}
          label={t("More options")}
          size={32}
          testId="goal-more"
          onClick={(event) => onMore(menuPositionFromTrigger(event.currentTarget))}
        />
      }
    />
  );
}
