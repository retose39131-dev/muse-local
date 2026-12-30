import { useEffect, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import type { GoalCategory, GoalDto } from "@muse/shared";
import { useDockedDiscussion } from "../../hooks/use-docked-discussion";
import { emptyGoalForm, useGoals } from "../../hooks/use-goals";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { GoalCreateDialog } from "../common/goal-create-dialog";
import { GoalQuickStartDialog } from "../common/goal-quick-start-dialog";
import type { GoalQuickStartValues } from "../common/goal-quick-start-dialog";
import { DockedDiscussionPane } from "../common/docked-discussion-pane";
import { SideChatToggle } from "../common/side-chat-toggle";
import { WorkspaceHeader } from "../common/workspace-header";
import { GoalSections } from "../goals/goal-sections";
import {
  buildGoalCategoryOptions,
  buildGoalCreateLabels,
  buildGoalMenuItems,
  buildGoalPrompt,
  buildGoalQuickStartLabels,
  buildGoalQuickStartTitle,
  emptyGoalQuickForm,
} from "../goals/goal-view-meta";
import { AlertBanner } from "../ui/alert-banner";
import { FloatingMenu } from "../ui/floating-menu";
import { IconButton } from "../ui/icon-button";

export function GoalsView({
  onSendPrompt,
  focusGoalId,
  onFocusGoalHandled,
  sideChatOpen = false,
  onToggleSideChat,
}: {
  onSendPrompt?: (prompt: string) => void;
  focusGoalId?: string | null;
  onFocusGoalHandled?: () => void;
  sideChatOpen?: boolean;
  onToggleSideChat?: () => void;
}) {
  const { t } = useI18n();
  const {
    routines, loading, busyId, notice, form, setForm, tracking, longGoals,
    submitGoal, handleSubmit, toggleStatus, togglePause, handleDelete,
    linkRoutine, clearNotice,
  } = useGoals();
  const [menu, setMenu] = useState<{
    goal: GoalDto;
    position: { x: number; y: number };
  } | null>(null);
  const [quickCategory, setQuickCategory] = useState<GoalCategory | null>(null);
  const [quickForm, setQuickForm] = useState<GoalQuickStartValues>(() =>
    emptyGoalQuickForm(),
  );
  const discussion = useDockedDiscussion();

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
        quoteDismissed={discussion.quoteDismissed}
        onDismissQuote={discussion.dismissQuote}
        draft={discussion.draft}
        onDraftChange={discussion.setDraft}
        onSubmit={discussion.submitDraft}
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
        {onToggleSideChat ? (
          <SideChatToggle open={sideChatOpen} onToggle={onToggleSideChat} />
        ) : null}
        <div
          data-testid="goals-view"
          className="mx-auto w-full max-w-[768px] px-6 pb-28 pt-6"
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
            <AlertBanner
              tone={notice.kind}
              testId="goals-notice"
              className="mt-4"
            >
              {notice.text}
            </AlertBanner>
          ) : null}

          {loading ? (
            <p className="mt-8 text-footnote text-text-secondary">
              {t("Loading goals…")}
            </p>
          ) : (
            <GoalSections
              tracking={tracking}
              longGoals={longGoals}
              routines={routines}
              busyId={busyId}
              onToggle={(goal) => void toggleStatus(goal)}
              onDiscuss={(goal) => {
                void discussion.open({
                  key: goal.id,
                  title: goal.title,
                  summary: goal.description,
                });
              }}
              onOpen={(goal) => {
                if (onSendPrompt) {
                  onSendPrompt(buildGoalPrompt(t, goal.title));
                }
              }}
              onMore={(goal, position) => setMenu({ goal, position })}
              onSelectCategory={(category) => {
                clearNotice();
                setQuickForm(emptyGoalQuickForm());
                setQuickCategory(category);
              }}
            />
          )}

          <GoalCreateDialog
            open={form !== null}
            form={form ?? emptyGoalForm()}
            onChange={setForm}
            onSubmit={(event) => void handleSubmit(event)}
            onCancel={() => setForm(null)}
            routines={routines}
            busy={busyId !== null}
            categoryOptions={buildGoalCategoryOptions(t)}
            labels={buildGoalCreateLabels(t, Boolean(form?.id))}
          />

          <GoalQuickStartDialog
            open={quickCategory !== null}
            title={buildGoalQuickStartTitle(t, quickCategory)}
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
                  setQuickForm(emptyGoalQuickForm());
                  if (onSendPrompt) {
                    onSendPrompt(buildGoalPrompt(t, saved.title));
                  }
                }
              })();
            }}
            onCancel={() => {
              setQuickCategory(null);
              setQuickForm(emptyGoalQuickForm());
            }}
            labels={buildGoalQuickStartLabels(t)}
          />
        </div>
      </div>

      <FloatingMenu
        position={menu?.position ?? null}
        onClose={() => setMenu(null)}
        items={menu ? buildGoalMenuItems(t, menu.goal) : []}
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
