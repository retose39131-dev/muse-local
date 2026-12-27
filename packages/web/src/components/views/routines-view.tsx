import { Clock, RefreshCw } from "lucide-react";
import { useRoutines } from "../../hooks/use-routines";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { Spinner } from "../ui/spinner";
import { RoutineCard, isRoutineBusy } from "../routines/routine-card";
import {
  RoutineEditForm,
  RoutineFormCard,
} from "../routines/routine-form-card";

export function RoutinesView() {
  const { t } = useI18n();
  const {
    routines,
    threadOptions,
    ownerTimezone,
    loading,
    busy,
    notice,
    name,
    setName,
    scheduleType,
    setScheduleType,
    cronExpression,
    setCronExpression,
    runAt,
    setRunAt,
    timezone,
    setTimezone,
    instruction,
    setInstruction,
    threadId,
    setThreadId,
    failureThreshold,
    setFailureThreshold,
    editingId,
    editName,
    setEditName,
    editScheduleType,
    setEditScheduleType,
    editCron,
    setEditCron,
    editRunAt,
    setEditRunAt,
    editTimezone,
    setEditTimezone,
    editInstruction,
    setEditInstruction,
    editThreadId,
    setEditThreadId,
    editThreshold,
    setEditThreshold,
    beginEdit,
    cancelEdit,
    handleCreate,
    handleSaveEdit,
    handleToggleEnabled,
    handleRunNow,
    handleDelete,
    handleRefresh,
  } = useRoutines();

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-3xl items-center gap-3 px-5 py-16 text-sm text-text-secondary sm:px-8">
        <Spinner />
        {t("Loading Routines…")}
      </div>
    );
  }

  const createDraft = {
    name,
    onNameChange: setName,
    scheduleType,
    onScheduleTypeChange: setScheduleType,
    cronExpression,
    onCronExpressionChange: setCronExpression,
    runAt,
    onRunAtChange: setRunAt,
    timezone,
    onTimezoneChange: setTimezone,
    instruction,
    onInstructionChange: setInstruction,
    threadId,
    onThreadIdChange: setThreadId,
    failureThreshold,
    onFailureThresholdChange: setFailureThreshold,
  };
  const editDraft = {
    name: editName,
    onNameChange: setEditName,
    scheduleType: editScheduleType,
    onScheduleTypeChange: setEditScheduleType,
    cronExpression: editCron,
    onCronExpressionChange: setEditCron,
    runAt: editRunAt,
    onRunAtChange: setEditRunAt,
    timezone: editTimezone,
    onTimezoneChange: setEditTimezone,
    instruction: editInstruction,
    onInstructionChange: setEditInstruction,
    threadId: editThreadId,
    onThreadIdChange: setEditThreadId,
    failureThreshold: editThreshold,
    onFailureThresholdChange: setEditThreshold,
  };

  return (
    <div data-testid="routines-view" className="relative min-h-full">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[300px] overflow-hidden"
      >
        <div className="absolute left-1/2 top-[-260px] h-[460px] w-[700px] -translate-x-1/2 rounded-full bg-accent-soft blur-3xl" />
      </div>

      <div className="animate-fade-up relative mx-auto w-full max-w-4xl px-5 pb-16 pt-10 sm:px-8 sm:pt-14">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex size-11 items-center justify-center rounded-2xl border border-fill-divider bg-fill-primary text-text-secondary shadow-sm">
              <Clock className="size-5" strokeWidth={1.9} />
            </span>
            <h1 className="mt-4 text-[30px] font-semibold tracking-[-0.035em] text-text-primary sm:text-[36px]">
              {t("Routines")}
            </h1>
            <p className="mt-2 max-w-2xl text-[14.5px] leading-7 text-text-secondary">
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

        {notice ? (
          <AlertBanner tone={notice.kind} testId="routine-notice">
            {t(notice.text)}
          </AlertBanner>
        ) : null}

        <RoutineFormCard
          {...createDraft}
          ownerTimezone={ownerTimezone}
          threadOptions={threadOptions}
          busy={busy}
          onSubmit={handleCreate}
        />

        <section className="mt-8" aria-label={t("Scheduled Routines")}>
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary">
              {t("Scheduled")} ({routines.length})
            </h2>
          </div>
          {routines.length === 0 ? (
            <EmptyState
              testId="routines-empty"
              className="mt-3"
              description={t(
                "No Routines yet. Create one above or ask Muse in chat to watch something on a schedule.",
              )}
            />
          ) : (
            <div className="mt-3 flex flex-col gap-3">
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
      </div>
    </div>
  );
}
