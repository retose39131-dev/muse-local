import {
  Briefcase,
  CircleCheck,
  DollarSign,
  Heart,
  Laptop,
  MoreHorizontal,
  Palette,
  Pencil,
  Trash2,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { GoalCategory } from "@muse/shared";
import { GOAL_CATEGORIES } from "@muse/shared";
import { emptyGoalForm, useGoals } from "../../hooks/use-goals";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { IconButton } from "../ui/icon-button";
import { GoalCategoryRow } from "../common/goal-category-row";
import { GoalCreateDialog } from "../common/goal-create-dialog";
import { GoalTrackingRow } from "../common/goal-tracking-row";
import { WorkspaceHeader } from "../common/workspace-header";

const CATEGORY_META: Record<GoalCategory, { label: string; icon: LucideIcon }> = {
  health: { label: "Health", icon: Heart },
  relationships: { label: "Relationships", icon: Users },
  finance: { label: "Finance", icon: DollarSign },
  career: { label: "Career", icon: Briefcase },
  interests: { label: "Interests", icon: Palette },
  productivity: { label: "Productivity", icon: Laptop },
  other: { label: "Something else", icon: CircleCheck },
};

export function GoalsView({
  onSendPrompt,
}: {
  onSendPrompt?: (prompt: string) => void;
}) {
  const { t } = useI18n();
  const {
    routines,
    loading,
    busyId,
    notice,
    form,
    setForm,
    tracking,
    longGoals,
    handleSubmit,
    toggleStatus,
    handleDelete,
    linkRoutine,
  } = useGoals();

  const renderGoal = (goal: (typeof tracking)[number]) => {
    const meta = CATEGORY_META[goal.category] ?? CATEGORY_META.other;
    const done = goal.status === "completed";
    const linkedRoutine = routines.find(
      (routine) => routine.id === goal.routineId,
    );
    return (
      <GoalTrackingRow
        key={goal.id}
        id={goal.id}
        kind={goal.kind}
        status={goal.status}
        title={goal.title}
        description={goal.description}
        checked={done}
        toggleLabel={t(done ? "Mark as active" : "Mark as completed")}
        busy={busyId === goal.id}
        onToggle={() => void toggleStatus(goal)}
        onOpen={() => {
          if (onSendPrompt) {
            onSendPrompt(
              t("Help me make progress on my goal: {title}", {
                title: goal.title,
              }),
            );
          }
        }}
        meta={
          <>
            <span className="inline-flex items-center gap-1">
              <meta.icon className="size-3" />
              {t(meta.label)}
            </span>
            {linkedRoutine ? (
              <span className="inline-flex items-center gap-1 text-text-success">
                <span className="size-1.5 rounded-full bg-text-success" />
                {linkedRoutine.name}
              </span>
            ) : null}
            {goal.checkInCron ? <span>{goal.checkInCron}</span> : null}
          </>
        }
        actions={
          <>
            {!goal.routineId && !done ? (
              <button
                type="button"
                data-testid="goal-link-routine"
                title={t("Create tracking Routine")}
                aria-label={t("Create tracking Routine")}
                disabled={busyId === goal.id}
                onClick={() => void linkRoutine(goal)}
                className="inline-flex h-8 items-center rounded-full px-2.5 text-footnote-medium text-accent transition-colors duration-150 hover:bg-fill-secondary-elevated"
              >
                {t("Track")}
              </button>
            ) : null}
            <IconButton
              icon={Pencil}
              label={t("Edit goal")}
              size={32}
              testId="goal-edit"
              onClick={() => {
                setForm({
                  id: goal.id,
                  title: goal.title,
                  description: goal.description ?? "",
                  kind: goal.kind,
                  category: goal.category,
                  checkInCron: goal.checkInCron ?? "",
                  routineId: goal.routineId ?? "",
                  createRoutine: false,
                });
              }}
            />
            <IconButton
              icon={Trash2}
              label={t("Delete goal")}
              size={32}
              testId="goal-delete"
              disabled={busyId === goal.id}
              onClick={() => void handleDelete(goal)}
              className="hover:text-text-destructive"
            />
          </>
        }
      />
    );
  };

  return (
    <div
      data-testid="goals-view"
      className="mx-auto w-full max-w-[848px] px-6 pb-28 pt-10 sm:pt-11"
    >
      <WorkspaceHeader
        title={t("Goals")}
        actions={
          <IconButton
            icon={MoreHorizontal}
            label={t("New goal")}
            size={36}
            variant="filled"
            testId="goal-new"
            onClick={() => setForm(emptyGoalForm())}
          />
        }
      />

      {notice ? (
        <AlertBanner tone={notice.kind} testId="goals-notice" className="mt-4">
          {notice.text}
        </AlertBanner>
      ) : null}

      {loading ? (
        <p className="mt-8 text-footnote text-text-secondary">
          {t("Loading goals…")}
        </p>
      ) : (
        <div className="mt-7 flex flex-col gap-8">
          <section aria-label={t("Tracking")} data-testid="goals-tracking-section">
            <div className="mb-2 flex items-center gap-2 px-2">
              <span className="inline-flex size-6 items-center justify-center rounded-full bg-status-success-tint">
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
              <span className="inline-flex size-6 items-center justify-center rounded-full bg-accent-soft">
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
                const meta = CATEGORY_META[category];
                return (
                  <GoalCategoryRow
                    key={category}
                    category={category}
                    label={t(meta.label)}
                    icon={meta.icon}
                    onClick={() => setForm(emptyGoalForm("goal", category))}
                  />
                );
              })}
            </div>
          </section>
        </div>
      )}

      <GoalCreateDialog
        open={form !== null}
        form={form ?? emptyGoalForm()}
        onChange={setForm}
        onSubmit={(event) => void handleSubmit(event)}
        onCancel={() => setForm(null)}
        routines={routines}
        busy={busyId !== null}
        categoryOptions={GOAL_CATEGORIES.map((category) => ({
          value: category,
          label: t(CATEGORY_META[category].label),
        }))}
        labels={{
          title: t(form?.id ? "Edit goal" : "创建目标"),
          close: t("Close"),
          goalTitle: t("Goal title"),
          goalTitlePlaceholder: t("e.g. Weekly family meal planning"),
          description: t("Description"),
          descriptionPlaceholder: t(
            "Tell me what you're after and I'll build a plan that evolves with you.",
          ),
          type: t("Type"),
          tracking: t("Tracking"),
          longTerm: t("Long-term goal"),
          category: t("Category"),
          checkInCron: t("Check-in cron"),
          linkedRoutine: t("Linked Routine"),
          none: t("None"),
          createRoutine: t("Also create a tracking Routine"),
          submit: t(form?.id ? "Save changes" : "Create goal"),
          cancel: t("Cancel"),
        }}
      />
    </div>
  );
}

