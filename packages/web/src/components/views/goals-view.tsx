import { useEffect, useState } from "react";
import {
  Briefcase,
  CircleCheck,
  DollarSign,
  Heart,
  Laptop,
  MoreHorizontal,
  Palette,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { GoalCategory, GoalDto } from "@muse/shared";
import { GOAL_CATEGORIES } from "@muse/shared";
import { useDockedDiscussion } from "../../hooks/use-docked-discussion";
import { emptyGoalForm, useGoals } from "../../hooks/use-goals";
import { useI18n, localeCode } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { AlertBanner } from "../ui/alert-banner";
import {
  FloatingMenu,
  menuPositionFromTrigger,
} from "../ui/floating-menu";
import { IconButton } from "../ui/icon-button";
import { DockedDiscussionPane } from "../common/docked-discussion-pane";
import { GoalCategoryRow } from "../common/goal-category-row";
import { GoalCreateDialog } from "../common/goal-create-dialog";
import {
  GoalQuickStartDialog,
  type GoalQuickStartValues,
} from "../common/goal-quick-start-dialog";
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

const EMPTY_QUICK_FORM: GoalQuickStartValues = {
  title: "",
  description: "",
  checkInCron: "",
};

function formatCheckIn(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(localeCode(), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function GoalsView({
  onSendPrompt,
  focusGoalId,
  onFocusGoalHandled,
}: {
  onSendPrompt?: (prompt: string) => void;
  focusGoalId?: string | null;
  onFocusGoalHandled?: () => void;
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
    submitGoal,
    handleSubmit,
    toggleStatus,
    togglePause,
    handleDelete,
    linkRoutine,
    clearNotice,
  } = useGoals();
  const [menu, setMenu] = useState<{
    goal: GoalDto;
    position: { x: number; y: number };
  } | null>(null);
  const [quickCategory, setQuickCategory] = useState<GoalCategory | null>(null);
  const [quickForm, setQuickForm] =
    useState<GoalQuickStartValues>(EMPTY_QUICK_FORM);
  const discussion = useDockedDiscussion();
  const [dockDraft, setDockDraft] = useState("");

  useEffect(() => {
    if (!focusGoalId || loading) return;
    const timer = window.setTimeout(() => {
      const selector = `[data-testid="goal-item"][data-goal-id="${focusGoalId.replace(/"/g, '\\"')}"]`;
      const element = document.querySelector<HTMLElement>(selector);
      if (element && typeof element.scrollIntoView === "function") {
        element.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      onFocusGoalHandled?.();
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusGoalId, loading, onFocusGoalHandled]);

  const openEdit = (goal: GoalDto) => {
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
  };

  const renderGoal = (goal: GoalDto) => {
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
        discussLabel={t("Discuss")}
        onDiscuss={() => {
          setDockDraft("");
          void discussion.open({
            key: goal.id,
            title: goal.title,
            summary: goal.description,
          });
        }}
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
            {goal.progress > 0 ? (
              <span>{t("Progress {progress}%", { progress: goal.progress })}</span>
            ) : null}
            {goal.lastCheckInAt ? (
              <span>
                {t("Last check-in {time}", {
                  time: formatCheckIn(goal.lastCheckInAt),
                })}
              </span>
            ) : null}
          </>
        }
        actions={
          <IconButton
            icon={MoreHorizontal}
            label={t("More options")}
            size={32}
            testId="goal-more"
            onClick={(event) => {
              setMenu({
                goal,
                position: menuPositionFromTrigger(event.currentTarget),
              });
            }}
          />
        }
      />
    );
  };

  return (
    <div className="flex min-h-full w-full">
      <DockedDiscussionPane
        open={discussion.target !== null}
        onClose={discussion.close}
        targetTitle={discussion.target?.title ?? null}
        targetSummary={discussion.target?.summary ?? null}
        messages={discussion.messages}
        loading={discussion.loading}
        sending={discussion.sending}
        error={discussion.error}
        draft={dockDraft}
        onDraftChange={setDockDraft}
        onSubmit={() => {
          const text = dockDraft.trim();
          if (!text) return;
          setDockDraft("");
          void discussion.send(text);
        }}
        inputId="goals-dock-composer"
        formTestId="goals-dock-composer-form"
        messageTestId="goals-dock-message"
      />

      <div
        className={cn(
          "min-w-0 flex-1 overflow-y-auto",
          discussion.target !== null && "max-md:hidden",
        )}
      >
        <div
          data-testid="goals-view"
          className="mx-auto w-full max-w-[768px] px-6 pb-28 pt-10 sm:pt-11"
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
                    onClick={() => {
                      clearNotice();
                      setQuickForm(EMPTY_QUICK_FORM);
                      setQuickCategory(category);
                    }}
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
          title: t(form?.id ? "Edit goal" : "Create a goal"),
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

      <GoalQuickStartDialog
        open={quickCategory !== null}
        title={
          quickCategory
            ? t("Create {category} goal", {
                category: t(CATEGORY_META[quickCategory].label),
              })
            : t("Create a goal")
        }
        values={quickForm}
        onChange={setQuickForm}
        busy={busyId !== null}
        error={notice?.kind === "error" ? notice.text : null}
        onSubmit={(event) => {
          event.preventDefault();
          if (!quickCategory) return;
          const category = quickCategory;
          void (async () => {
            const saved = await submitGoal({
              id: null,
              title: quickForm.title,
              description: quickForm.description,
              kind: "goal",
              category,
              checkInCron: quickForm.checkInCron,
              routineId: "",
              createRoutine: false,
            });
            if (saved) {
              setQuickCategory(null);
              setQuickForm(EMPTY_QUICK_FORM);
              if (onSendPrompt) {
                onSendPrompt(
                  t("Help me make progress on my goal: {title}", {
                    title: saved.title,
                  }),
                );
              }
            }
          })();
        }}
        onCancel={() => {
          setQuickCategory(null);
          setQuickForm(EMPTY_QUICK_FORM);
        }}
        labels={{
          close: t("Close"),
          prompt: t("Tell me what you want to achieve and I'll start right away."),
          goalTitle: t("Goal title"),
          goalTitlePlaceholder: t("e.g. Weekly family meal planning"),
          description: t("Description"),
          descriptionPlaceholder: t(
            "Tell me what you're after and I'll build a plan that evolves with you.",
          ),
          checkInCron: t("Check-in cron"),
          checkInCronPlaceholder: "0 9 * * 1",
          advanced: t("Advanced plan & Cron"),
          advancedHide: t("Hide advanced plan & Cron"),
          start: t("立即开始"),
          cancel: t("Cancel"),
        }}
      />
        </div>
      </div>

      <FloatingMenu
        position={menu?.position ?? null}
        onClose={() => setMenu(null)}
        items={
          menu
            ? [
                {
                  id: "edit",
                  label: t("Edit goal"),
                  testId: "goal-menu-edit",
                },
                ...(menu.goal.status !== "completed"
                  ? [
                      {
                        id: "pause",
                        label: t(
                          menu.goal.status === "paused"
                            ? "Resume goal"
                            : "Pause goal",
                        ),
                        testId: "goal-menu-pause",
                      },
                    ]
                  : []),
                ...(!menu.goal.routineId &&
                menu.goal.status !== "completed"
                  ? [
                      {
                        id: "track",
                        label: t("Create tracking Routine"),
                        testId: "goal-menu-track",
                      },
                    ]
                  : []),
                {
                  id: "delete",
                  label: t("Delete goal"),
                  danger: true,
                  testId: "goal-menu-delete",
                },
              ]
            : []
        }
        onSelect={(id) => {
          if (!menu) return;
          const goal = menu.goal;
          setMenu(null);
          if (id === "edit") openEdit(goal);
          else if (id === "pause") void togglePause(goal);
          else if (id === "track") void linkRoutine(goal);
          else if (id === "delete") void handleDelete(goal);
        }}
      />
    </div>
  );
}
