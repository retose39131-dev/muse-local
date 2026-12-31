import { Clock, RefreshCw } from "lucide-react";
import { useRoutines } from "../../hooks/use-routines";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { Skeleton } from "../ui/skeleton";
import { Spinner } from "../ui/spinner";
import { EventHooksSection } from "../event-hooks/event-hooks-section";
import { RoutineCard, isRoutineBusy } from "../routines/routine-card";
import { RoutineEditForm, RoutineFormCard } from "../routines/routine-form-card";

export function RoutinesView({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useI18n();
  const {
    routines, threadOptions, ownerTimezone, loading, busy, notice,
    name, setName, scheduleType, setScheduleType, cronExpression,
    setCronExpression, runAt, setRunAt, timezone, setTimezone,
    instruction, setInstruction, threadId, setThreadId,
    failureThreshold, setFailureThreshold, editingId,
    editName, setEditName, editScheduleType, setEditScheduleType,
    editCron, setEditCron, editRunAt, setEditRunAt,
    editTimezone, setEditTimezone, editInstruction, setEditInstruction,
    editThreadId, setEditThreadId, editThreshold, setEditThreshold,
    beginEdit, cancelEdit, handleCreate, handleSaveEdit,
    handleToggleEnabled, handleRunNow, handleDelete, handleRefresh,
  } = useRoutines();

  if (loading) {
    return (
      <div
        role="status"
        aria-busy="true"
        className={cn(
          "flex flex-col gap-3",
          !embedded && "mx-auto w-full max-w-3xl px-5 py-16 sm:px-8",
        )}
      >
        <span className="sr-only">{t("Loading Routines…")}</span>
        <Skeleton className="h-36 rounded-16" />
        <Skeleton className="h-24 rounded-16" />
      </div>
    );
  }

  const createDraft = {
    name, onNameChange: setName, scheduleType, onScheduleTypeChange: setScheduleType,
    cronExpression, onCronExpressionChange: setCronExpression, runAt, onRunAtChange: setRunAt,
    timezone, onTimezoneChange: setTimezone, instruction, onInstructionChange: setInstruction,
    threadId, onThreadIdChange: setThreadId, failureThreshold, onFailureThresholdChange: setFailureThreshold,
  };
  const editDraft = {
    name: editName, onNameChange: setEditName, scheduleType: editScheduleType,
    onScheduleTypeChange: setEditScheduleType, cronExpression: editCron,
    onCronExpressionChange: setEditCron, runAt: editRunAt, onRunAtChange: setEditRunAt,
    timezone: editTimezone, onTimezoneChange: setEditTimezone, instruction: editInstruction,
    onInstructionChange: setEditInstruction, threadId: editThreadId,
    onThreadIdChange: setEditThreadId, failureThreshold: editThreshold,
    onFailureThresholdChange: setEditThreshold,
  };

  return (
    <div data-testid="routines-view" className={cn("relative", !embedded && "min-h-full")}>
      {!embedded ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[300px] overflow-hidden"
        >
          <div className="absolute left-1/2 top-[-260px] h-[460px] w-[700px] -translate-x-1/2 rounded-full bg-accent-soft blur-3xl" />
        </div>
      ) : null}

      <div
        className={cn(
          "relative flex flex-col gap-5",
          !embedded && "animate-fade-up mx-auto w-full max-w-4xl px-5 pb-16 pt-10 sm:px-8 sm:pt-14",
        )}
      >
        {!embedded ? (
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <span className="inline-flex size-11 items-center justify-center rounded-16 border border-fill-divider bg-fill-primary text-text-secondary">
                <Clock aria-hidden="true" className="size-5" strokeWidth={1.9} />
              </span>
              <h1 className="mt-4 text-page-title text-text-primary">
                {t("Routines")}
              </h1>
              <p className="mt-2 max-w-2xl text-subheadline text-text-secondary">
                {t(
                  "Scheduled background Rules that wake the agent, create traceable Runs and report results back into a Thread. Repeated failures or budget ceilings pause a Routine automatically.",
                )}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="routines-refresh"
              onClick={() => void handleRefresh()}
              disabled={busy === "refresh"}
            >
              {busy === "refresh" ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
              {t("Refresh")}
            </Button>
          </div>
        ) : null}

        {notice ? (
          <AlertBanner tone={notice.kind} testId="routine-notice">
            {notice.text}
          </AlertBanner>
        ) : null}

        <RoutineFormCard
          {...createDraft}
          ownerTimezone={ownerTimezone}
          threadOptions={threadOptions}
          busy={busy}
          onSubmit={handleCreate}
        />

        <section className="flex flex-col gap-2" aria-label={t("Scheduled Routines")}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-subheadline-emphasized text-text-secondary">
              {t("Scheduled")} ({routines.length})
            </h2>
            {embedded ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="routines-refresh"
                onClick={() => void handleRefresh()}
                disabled={busy === "refresh"}
              >
                {busy === "refresh" ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
                {t("Refresh")}
              </Button>
            ) : null}
          </div>
          {routines.length === 0 ? (
            <EmptyState
              testId="routines-empty"
              description={t(
                "No Routines yet. Create one above or ask Muse in chat to watch something on a schedule.",
              )}
            />
          ) : (
            <div className="flex flex-col gap-3">
              {routines.map((routine) => (
                <RoutineCard
                  key={routine.id}
                  routine={routine}
                  ownerTimezone={ownerTimezone}
                  threadOptions={threadOptions}
                  busy={busy}
                  onRunNow={handleRunNow}
                  onToggleEnabled={handleToggleEnabled}
                  onEdit={beginEdit}
                  onDelete={handleDelete}
                  editForm={
                    editingId === routine.id ? (
                      <RoutineEditForm
                        {...editDraft}
                        ownerTimezone={ownerTimezone}
                        threadOptions={threadOptions}
                        busy={isRoutineBusy(busy, routine.id)}
                        onSave={() => void handleSaveEdit(routine.id)}
                        onCancel={cancelEdit}
                      />
                    ) : undefined
                  }
                />
              ))}
            </div>
          )}
        </section>

        <EventHooksSection
          threadOptions={threadOptions}
          ownerTimezone={ownerTimezone}
        />
      </div>
    </div>
  );
}
