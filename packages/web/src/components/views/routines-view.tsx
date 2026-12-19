import { AlertBanner } from "../ui/alert-banner";
import { EmptyState } from "../ui/empty-state";
import { Textarea } from "../ui/textarea";
import { Select } from "../ui/select";
import { SegmentedControl } from "../ui/segmented-control";
import { Bell, Check, Clock, Pause, Pencil, Play, Plus, RefreshCw, Trash2, X } from "lucide-react";
import {
  ROUTINE_PAUSE_REASONS,
  type RoutinePauseReason,
  type RoutineScheduleType,
  type ThreadDto,
} from "@muse/shared";
import { useRoutines } from "../../hooks/use-routines";
import { translateError, useI18n } from "../../lib/i18n";
import {
  buildOwnerTimezoneOptions,
  describeRoutineCadence,
  formatScheduleTime,
} from "../../lib/schedule";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

function pauseReasonLabel(reason: RoutinePauseReason | null): string {
  switch (reason) {
    case "consecutive_failures":
      return translateError("paused after consecutive failures");
    case "budget_limit":
      return translateError("paused at budget limit");
    case "owner":
      return translateError("paused by Owner");
    default:
      return translateError("active");
  }
}

function threadLabel(thread: ThreadDto): string {
  if (thread.kind === "main") return translateError("Main Chat");
  return thread.title?.trim() || translateError("Side Chat");
}

function isPauseReason(value: string): value is RoutinePauseReason {
  return (ROUTINE_PAUSE_REASONS as readonly string[]).includes(value);
}

export function RoutinesView() {
  const { t, locale } = useI18n();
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
        <span className="size-4 animate-spin rounded-full border-2 border-fill-divider border-t-text-primary" />
        {t("Loading Routines…")}
      </div>
    );
  }

  const scheduleOptions = [
    {
      id: "cron" as const,
      label: t("Recurring"),
      icon: Clock,
      testId: "routine-type-cron",
    },
    {
      id: "once" as const,
      label: t("One-time"),
      icon: Bell,
      testId: "routine-type-once",
    },
  ];
  const editScheduleOptions = scheduleOptions.map((option) => ({
    ...option,
    testId: option.id === "cron" ? "routine-edit-type-cron" : "routine-edit-type-once",
  }));

  const timezoneSelect = (value: string, onChange: (value: string) => void, testId: string) => (
    <Select
      data-testid={testId}
      aria-label={t("Timezone")}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{t("Owner timezone ({timezone})", { timezone: ownerTimezone })}</option>
      {buildOwnerTimezoneOptions(value || ownerTimezone).map((zone) => (
        <option key={zone} value={zone}>
          {zone}
        </option>
      ))}
    </Select>
  );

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
            <RefreshCw className={cn("size-4", busy === "refresh" && "animate-spin")} />
            {t("Refresh")}
          </Button>
        </div>

        {notice ? (
          <AlertBanner tone={notice.kind} testId="routine-notice">
            {t(notice.text)}
          </AlertBanner>
        ) : null}

        <section className="mt-8">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary">
            {t("New Routine")}
          </h2>
          <form
            data-testid="routine-form"
            onSubmit={(event) => void handleCreate(event)}
            className="mt-3 rounded-2xl border border-fill-divider bg-fill-primary p-4 shadow-sm backdrop-blur"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-[12px] font-medium text-text-secondary">
                {t("Name")}
                <Input
                  data-testid="routine-name-input"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={t("Morning briefing")}
                  maxLength={120}
                />
              </label>
              <div className="flex flex-col gap-1.5 text-[12px] font-medium text-text-secondary">
                {t("Schedule type")}
                <SegmentedControl<RoutineScheduleType>
                  testId="routine-schedule-type"
                  ariaLabel={t("Schedule type")}
                  value={scheduleType}
                  onChange={setScheduleType}
                  options={scheduleOptions}
                />
              </div>
              {scheduleType === "cron" ? (
                <label className="flex flex-col gap-1.5 text-[12px] font-medium text-text-secondary">
                  {t("Cron")}
                  <Input
                    data-testid="routine-cron-input"
                    value={cronExpression}
                    onChange={(event) => setCronExpression(event.target.value)}
                    placeholder="0 8 * * *"
                    maxLength={120}
                  />
                  <span className="text-[11px] font-normal text-text-tertiary">
                    {t("Evaluated in {timezone}", {
                      timezone: timezone.trim() || ownerTimezone,
                    })}
                  </span>
                </label>
              ) : (
                <label className="flex flex-col gap-1.5 text-[12px] font-medium text-text-secondary">
                  {t("Reminder time")}
                  <Input
                    data-testid="routine-run-at-input"
                    type="datetime-local"
                    value={runAt}
                    onChange={(event) => setRunAt(event.target.value)}
                  />
                  <span className="text-[11px] font-normal text-text-tertiary">
                    {t("Runs once, then marks itself completed.")}
                  </span>
                </label>
              )}
              <label className="flex flex-col gap-1.5 text-[12px] font-medium text-text-secondary">
                {t("Target Thread")}
                <Select
                  data-testid="routine-thread-select"
                  value={threadId}
                  onChange={(event) => setThreadId(event.target.value)}
                  className="h-9 rounded-lg border border-fill-divider bg-fill-primary px-2.5 text-[13px] text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
                >
                  {threadOptions.length === 0 ? (
                    <option value="main">{t("Main Chat")}</option>
                  ) : (
                    threadOptions.map((thread) => (
                      <option key={thread.id} value={thread.id}>
                        {threadLabel(thread)}
                      </option>
                    ))
                  )}
                </Select>
              </label>
              <label className="flex flex-col gap-1.5 text-[12px] font-medium text-text-secondary">
                {t("Timezone")}
                {timezoneSelect(timezone, setTimezone, "routine-timezone-select")}
              </label>
              <label className="flex flex-col gap-1.5 text-[12px] font-medium text-text-secondary">
                {t("Pause after failures")}
                <Input
                  data-testid="routine-failure-threshold-input"
                  type="number"
                  min={1}
                  max={50}
                  value={failureThreshold}
                  onChange={(event) => setFailureThreshold(event.target.value)}
                />
              </label>
            </div>
            <label className="mt-3 flex flex-col gap-1.5 text-[12px] font-medium text-text-secondary">
              {t("Instruction")}
              <Textarea
                data-testid="routine-instruction-input"
                value={instruction}
                onChange={(event) => setInstruction(event.target.value)}
                rows={3}
                placeholder={t(
                  "Summarize important email and today's calendar, then post the brief here.",
                )}
                className="w-full resize-y rounded-xl border border-fill-divider bg-fill-primary px-3 py-2 text-[13.5px] leading-6 text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
              />
            </label>
            <div className="mt-3 flex justify-end">
              <Button
                type="submit"
                size="sm"
                data-testid="routine-submit"
                disabled={busy === "create"}
              >
                <Plus className="size-4" />
                {t(
                  busy === "create"
                    ? "Scheduling…"
                    : scheduleType === "once"
                      ? "Create Reminder"
                      : "Create Routine",
                )}
              </Button>
            </div>
          </form>
        </section>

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
              {routines.map((routine) => {
                const editing = editingId === routine.id;
                const routineBusy =
                  busy === routine.id ||
                  busy === `run-${routine.id}` ||
                  busy === `delete-${routine.id}` ||
                  busy === `edit-${routine.id}`;
                const pausedReason = isPauseReason(routine.pausedReason ?? "")
                  ? (routine.pausedReason as RoutinePauseReason)
                  : null;
                const isOnce = routine.scheduleType === "once";
                const completed = Boolean(routine.completedAt);
                const effectiveTimezone = routine.timezone ?? ownerTimezone;
                const effectiveNextRun = routine.nextRunAt ?? routine.runAt;
                const cadence = describeRoutineCadence(
                  routine.scheduleType,
                  routine.cronExpression,
                  locale,
                );
                return (
                  <article
                    key={routine.id}
                    data-testid="routine-card"
                    data-routine-id={routine.id}
                    data-schedule-type={routine.scheduleType}
                    data-enabled={routine.enabled ? "true" : "false"}
                    data-completed={completed ? "true" : "false"}
                    data-paused-reason={pausedReason ?? ""}
                    className="rounded-2xl border border-fill-divider bg-fill-primary p-4 shadow-sm backdrop-blur"
                  >
                    {editing ? (
                      <div className="flex flex-col gap-3">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Input
                            data-testid="routine-edit-name-input"
                            value={editName}
                            onChange={(event) => setEditName(event.target.value)}
                          />
                          <SegmentedControl<RoutineScheduleType>
                            testId="routine-edit-schedule-type"
                            ariaLabel={t("Schedule type")}
                            value={editScheduleType}
                            onChange={setEditScheduleType}
                            options={editScheduleOptions}
                          />
                          {editScheduleType === "cron" ? (
                            <Input
                              data-testid="routine-edit-cron-input"
                              value={editCron}
                              onChange={(event) => setEditCron(event.target.value)}
                            />
                          ) : (
                            <Input
                              data-testid="routine-edit-run-at-input"
                              type="datetime-local"
                              value={editRunAt}
                              onChange={(event) => setEditRunAt(event.target.value)}
                            />
                          )}
                          <Select
                            data-testid="routine-edit-thread-select"
                            value={editThreadId}
                            onChange={(event) => setEditThreadId(event.target.value)}
                            className="h-9 rounded-lg border border-fill-divider bg-fill-primary px-2.5 text-[13px] text-text-primary outline-none"
                          >
                            {threadOptions.map((thread) => (
                              <option key={thread.id} value={thread.id}>
                                {threadLabel(thread)}
                              </option>
                            ))}
                          </Select>
                          <label className="flex flex-col gap-1.5 text-[12px] font-medium text-text-secondary">
                            {t("Timezone")}
                            {timezoneSelect(
                              editTimezone,
                              setEditTimezone,
                              "routine-edit-timezone-select",
                            )}
                          </label>
                          <Input
                            data-testid="routine-edit-threshold-input"
                            type="number"
                            min={1}
                            max={50}
                            value={editThreshold}
                            onChange={(event) => setEditThreshold(event.target.value)}
                          />
                        </div>
                        <Textarea
                          data-testid="routine-edit-instruction-input"
                          value={editInstruction}
                          onChange={(event) => setEditInstruction(event.target.value)}
                          rows={3}
                          className="w-full resize-y rounded-xl border border-fill-divider bg-fill-primary px-3 py-2 text-[13.5px] leading-6 text-text-primary outline-none"
                        />
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            data-testid="routine-edit-cancel"
                            onClick={cancelEdit}
                            disabled={routineBusy}
                          >
                            <X className="size-4" />
                            {t("Cancel")}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            data-testid="routine-edit-save"
                            onClick={() => void handleSaveEdit(routine.id)}
                            disabled={routineBusy}
                          >
                            <Check className="size-4" />
                            {t("Save")}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                data-testid="routine-schedule-icon"
                                data-schedule-type={routine.scheduleType}
                                className={cn(
                                  "inline-flex size-8 shrink-0 items-center justify-center rounded-full",
                                  isOnce
                                    ? "bg-[color-mix(in_srgb,var(--text-warning)_10%,transparent)] text-text-warning"
                                    : "bg-fill-secondary text-text-secondary",
                                )}
                              >
                                {isOnce ? (
                                  <Bell className="size-4" />
                                ) : (
                                  <Clock className="size-4" />
                                )}
                              </span>
                              <h3
                                data-testid="routine-name"
                                className="truncate text-[15px] font-semibold text-text-primary"
                              >
                                {routine.name}
                              </h3>
                              <span
                                data-testid="routine-status"
                                className={cn(
                                  "inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-medium",
                                  completed
                                    ? "border-accent bg-accent-soft text-accent"
                                    : routine.enabled
                                      ? "border-transparent bg-status-success-tint text-text-success"
                                      : "border-[color-mix(in_srgb,var(--text-warning)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-warning)_10%,transparent)] text-text-warning",
                                )}
                              >
                                {completed
                                  ? t("Completed")
                                  : routine.enabled
                                    ? t("Active")
                                    : pauseReasonLabel(pausedReason)}
                              </span>
                              <span
                                data-testid="routine-cadence"
                                className="text-[11.5px] text-text-secondary"
                              >
                                {cadence}
                              </span>
                            </div>
                            <p
                              data-testid="routine-instruction"
                              className="mt-1.5 whitespace-pre-wrap text-[13px] leading-6 text-text-secondary"
                            >
                              {routine.instruction}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              data-testid="routine-run-now"
                              onClick={() => void handleRunNow(routine)}
                              disabled={routineBusy}
                            >
                              <Play className="size-3.5" />
                              {t("Run now")}
                            </Button>
                            {!completed ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                data-testid={routine.enabled ? "routine-pause" : "routine-enable"}
                                onClick={() => void handleToggleEnabled(routine)}
                                disabled={routineBusy}
                              >
                                {routine.enabled ? (
                                  <Pause className="size-3.5" />
                                ) : (
                                  <Play className="size-3.5" />
                                )}
                                {t(routine.enabled ? "Pause" : "Enable")}
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              data-testid="routine-edit"
                              onClick={() => beginEdit(routine)}
                              disabled={routineBusy}
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              data-testid="routine-delete"
                              onClick={() => void handleDelete(routine)}
                              disabled={routineBusy}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        </div>

                        <dl className="mt-3 grid gap-2 text-[11.5px] text-text-secondary sm:grid-cols-2 lg:grid-cols-4">
                          <div>
                            <dt className="uppercase tracking-[0.1em] text-text-tertiary">
                              {t(isOnce ? "Reminder time" : "Cron")}
                            </dt>
                            <dd
                              data-testid="routine-cron"
                              className="mt-0.5 font-mono text-[12px] text-text-secondary"
                            >
                              {isOnce
                                ? formatScheduleTime(routine.runAt, locale, effectiveTimezone) ||
                                  "—"
                                : (routine.cronExpression ?? "—")}
                            </dd>
                          </div>
                          <div>
                            <dt className="uppercase tracking-[0.1em] text-text-tertiary">
                              {t("Next run")}
                            </dt>
                            <dd
                              data-testid="routine-next-run"
                              className="mt-0.5 text-text-secondary"
                            >
                              {formatScheduleTime(effectiveNextRun, locale, effectiveTimezone) ||
                                "—"}
                            </dd>
                          </div>
                          <div>
                            <dt className="uppercase tracking-[0.1em] text-text-tertiary">
                              {t("Target Thread")}
                            </dt>
                            <dd className="mt-0.5 text-text-secondary">
                              {threadLabel(
                                threadOptions.find((thread) => thread.id === routine.threadId) ?? {
                                  id: routine.threadId,
                                  kind: "side",
                                  title: routine.threadId,
                                  pinned: false,
                                  titleManuallySet: false,
                                  archived: false,
                                  lastReadAt: null,
                                  unreadCount: 0,
                                  createdAt: routine.createdAt,
                                  updatedAt: routine.updatedAt,
                                },
                              )}
                            </dd>
                          </div>
                          <div>
                            <dt className="uppercase tracking-[0.1em] text-text-tertiary">
                              {t("Failures")}
                            </dt>
                            <dd
                              data-testid="routine-failures"
                              className="mt-0.5 text-text-secondary"
                            >
                              {routine.consecutiveFailures} / {routine.failureThreshold}
                            </dd>
                          </div>
                        </dl>
                        <p className="mt-2 text-[11px] text-text-tertiary">
                          {t("Timezone: {timezone}", {
                            timezone: effectiveTimezone,
                          })}
                        </p>
                        {routine.lastError ? (
                          <p
                            data-testid="routine-last-error"
                            className="mt-2 rounded-lg border border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] px-2.5 py-2 text-[11.5px] text-text-destructive"
                          >
                            {translateError(routine.lastError)}
                          </p>
                        ) : null}
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
