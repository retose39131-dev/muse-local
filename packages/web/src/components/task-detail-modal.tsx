import {
  AlertCircle,
  ArrowUpRight,
  X,
} from "lucide-react";
import { useTaskDetail } from "../hooks/use-task-detail";
import { displayActivityTitle } from "../lib/activity-status";
import { useI18n } from "../lib/i18n";
import {
  statusPill,
} from "../lib/task-detail";
import { TaskDetailStepDetail } from "./task-detail/task-detail-step-detail";
import { TaskDetailSummary } from "./task-detail/task-detail-summary";
import { TaskDetailTimeline } from "./task-detail/task-detail-timeline";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { ModalDialog } from "./ui/modal-dialog";
import { Spinner } from "./ui/spinner";

interface TaskDetailModalProps {
  runId: string;
  onClose: () => void;
  onOpenThread?: (threadId: string) => void;
}

export function TaskDetailModal({
  runId,
  onClose,
  onOpenThread,
}: TaskDetailModalProps) {
  const { t } = useI18n();
  const {
    detail,
    loading,
    error,
    load,
    selectedId,
    setSelectedId,
    showModelTurns,
    setShowModelTurns,
    browserBusy,
    browserError,
    visibleMainSteps,
    selectedStep,
    handleTakeover,
    handleRelease,
  } = useTaskDetail(runId);

  const detailStep = selectedStep?.step ?? null;
  const status = detail ? statusPill(detail.status) : null;
  const browser = detail?.browser ?? null;
  const browserFocused =
    selectedStep !== null &&
    (selectedStep.step.iconKind === "browser" ||
      selectedStep.step.browserSnapshot !== null) &&
    browser !== null;

  return (
    <ModalDialog
      title={t("Task details")}
      size="xl"
      onClose={onClose}
      testId="task-detail-modal"
      overlayClassName="backdrop-blur-[3px]"
      panelClassName="muse-squircle flex h-[min(646px,calc(100dvh-24px))] w-full max-w-[960px] flex-col overflow-hidden rounded-[32px] border border-fill-divider shadow-[0_32px_90px_-30px_rgba(17,24,39,0.35)]"
    >
        <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-fill-divider px-5 py-4 sm:px-7">
          {status ? (
            <Badge
              data-testid="task-modal-status"
              tone={status.tone}
              framed
              size="md"
              className="text-[11.5px]"
            >
              {t(status.label)}
            </Badge>
          ) : null}
          <h2 className="min-w-0 flex-1 truncate text-[17px] font-semibold tracking-[-0.015em] text-text-primary sm:text-[19px]">
            {detail ? displayActivityTitle(detail.title, t("Untitled task")) : t("Task details")}
          </h2>
          {detail && onOpenThread ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="task-modal-open-thread"
              onClick={() => onOpenThread(detail.threadId)}
              className="h-8 rounded-xl border-fill-divider bg-fill-primary px-2.5 text-[11.5px] text-text-secondary"
            >
              <ArrowUpRight data-icon="inline-start" />
              {t("Open in chat")}
            </Button>
          ) : null}
          <button
            type="button"
            data-testid="task-modal-close"
            aria-label={t("Close")}
            onClick={onClose}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-fill-secondary text-text-secondary transition hover:bg-[var(--fill-divider)] hover:text-text-primary"
          >
            <X className="size-4" />
          </button>
        </header>

        {loading ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-sm text-text-secondary">
            <Spinner />
            {t("Loading task details…")}
          </div>
        ) : error || !detail ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <AlertCircle className="size-6 text-text-destructive" />
            <p className="text-sm text-text-secondary">
              {t("Unable to load task details")}: {error ? t(error) : ""}
            </p>
            <Button type="button" size="sm" onClick={load} className="rounded-xl">
              {t("Retry")}
            </Button>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(250px,32%)_1fr]">
            <TaskDetailTimeline
              detail={detail}
              visibleMainSteps={visibleMainSteps}
              selectedId={selectedId}
              onSelectId={setSelectedId}
              showModelTurns={showModelTurns}
              onShowModelTurnsChange={setShowModelTurns}
            />

            <section
              data-testid="task-detail-pane"
              className="muse-scrollbar min-h-0 overflow-y-auto bg-fill-primary px-5 py-5 sm:px-8 sm:py-6"
            >
              {selectedStep === null ? (
                <TaskDetailSummary
                  detail={detail}
                  stepCount={visibleMainSteps.length}
                  browserBusy={browserBusy}
                  browserError={browserError}
                  onTakeover={() => void handleTakeover()}
                  onRelease={() => void handleRelease()}
                />
              ) : (
                <TaskDetailStepDetail
                  detail={detail}
                  detailStep={detailStep}
                  subagentLabel={selectedStep.subagentLabel}
                  browserFocused={browserFocused}
                  browserBusy={browserBusy}
                  browserError={browserError}
                  onTakeover={() => void handleTakeover()}
                  onRelease={() => void handleRelease()}
                />
              )}
            </section>
          </div>
        )}
    </ModalDialog>
  );
}
