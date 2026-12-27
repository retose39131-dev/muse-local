import type { ReactNode } from "react";
import { Bell, Clock, Pause, Pencil, Play, Trash2 } from "lucide-react";
import {
  ROUTINE_PAUSE_REASONS,
  type RoutineDto,
  type RoutinePauseReason,
  type ThreadDto,
} from "@muse/shared";
import { translateError, useI18n } from "../../lib/i18n";
import { describeRoutineCadence, formatScheduleTime } from "../../lib/schedule";
import { cn } from "../../lib/utils";
import { Badge, type BadgeTone } from "../ui/badge";
import { Button } from "../ui/button";
import { RoutineHistoryPanel } from "./routine-history-panel";

export function pauseReasonLabel(reason: RoutinePauseReason | null): string {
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

export function isRoutinePauseReason(value: string): value is RoutinePauseReason {
  return (ROUTINE_PAUSE_REASONS as readonly string[]).includes(value);
}

export function routineThreadLabel(thread: ThreadDto): string {
  if (thread.kind === "main") return translateError("Main Chat");
  return thread.title?.trim() || translateError("Side Chat");
}

export function resolveRoutineThreadLabel(
  threadOptions: ThreadDto[],
  threadId: string,
): string {
  const thread = threadOptions.find((item) => item.id === threadId);
  return thread ? routineThreadLabel(thread) : threadId;
}

export function isRoutineBusy(busy: string | null, routineId: string): boolean {
  return (
    busy === routineId ||
    busy === `run-${routineId}` ||
    busy === `delete-${routineId}` ||
    busy === `edit-${routineId}`
  );
}

export interface RoutineCardProps {
  routine: RoutineDto;
  ownerTimezone: string;
  threadOptions: ThreadDto[];
  busy: string | null;
  editForm?: ReactNode;
  onRunNow: (routine: RoutineDto) => void | Promise<void>;
  onToggleEnabled: (routine: RoutineDto) => void | Promise<void>;
  onEdit: (routine: RoutineDto) => void;
  onDelete: (routine: RoutineDto) => void | Promise<void>;
}

export function RoutineCard({
  routine,
  ownerTimezone,
  threadOptions,
  busy,
  editForm,
  onRunNow,
  onToggleEnabled,
  onEdit,
  onDelete,
}: RoutineCardProps) {
  const { t, locale } = useI18n();
  const routineBusy = isRoutineBusy(busy, routine.id);
  const pausedReason = isRoutinePauseReason(routine.pausedReason ?? "")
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
  const statusTone: BadgeTone = completed
    ? "accent"
    : routine.enabled
      ? "success"
      : "warning";
  const statusLabel = completed
    ? t("Completed")
    : routine.enabled
      ? t("Active")
      : pauseReasonLabel(pausedReason);

  return (
    <article
      data-testid="routine-card"
      data-routine-id={routine.id}
      data-schedule-type={routine.scheduleType}
      data-enabled={routine.enabled ? "true" : "false"}
      data-completed={completed ? "true" : "false"}
      data-paused-reason={pausedReason ?? ""}
      className="rounded-2xl border border-fill-divider bg-fill-primary p-4 shadow-sm backdrop-blur"
    >
      {editForm ?? (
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
                <Badge data-testid="routine-status" tone={statusTone} framed>
                  {statusLabel}
                </Badge>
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
                onClick={() => void onRunNow(routine)}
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
                  onClick={() => void onToggleEnabled(routine)}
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
                onClick={() => onEdit(routine)}
                disabled={routineBusy}
              >
                <Pencil className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="routine-delete"
                onClick={() => void onDelete(routine)}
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
                  ? formatScheduleTime(routine.runAt, locale, effectiveTimezone) || "—"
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
                {resolveRoutineThreadLabel(threadOptions, routine.threadId)}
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
          <RoutineHistoryPanel
            routine={routine}
            ownerTimezone={ownerTimezone}
          />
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
}
