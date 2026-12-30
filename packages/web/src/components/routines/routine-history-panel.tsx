import { RUN_STATUSES, type RoutineDto, type RunStatus } from "@muse/shared";
import { translateError, useI18n } from "../../lib/i18n";
import { formatScheduleTime } from "../../lib/schedule";
import { statusPill } from "../../lib/task-detail";
import { Badge } from "../ui/badge";

function asRunStatus(status: string | null): RunStatus | null {
  if (!status) return null;
  return (RUN_STATUSES as readonly string[]).includes(status)
    ? (status as RunStatus)
    : null;
}

export interface RoutineHistoryPanelProps {
  routine: RoutineDto;
  ownerTimezone: string;
}

export function RoutineHistoryPanel({
  routine,
  ownerTimezone,
}: RoutineHistoryPanelProps) {
  const { t, locale } = useI18n();
  const effectiveTimezone = routine.timezone ?? ownerTimezone;
  const status = asRunStatus(routine.lastStatus);
  const statusInfo = status ? statusPill(status) : null;
  const lastRunAtLabel = formatScheduleTime(
    routine.lastRunAt,
    locale,
    effectiveTimezone,
  );
  const hasRun = Boolean(
    routine.lastRunId || routine.lastRunAt || routine.lastStatus,
  );

  return (
    <details
      data-testid="routine-history-panel"
      className="mt-2.5 rounded-12 border border-fill-divider bg-fill-primary px-3 py-2"
    >
      <summary
        data-testid="routine-history-toggle"
        className="cursor-pointer text-caption-1 font-medium text-text-secondary"
      >
        {t("Run history")} ({hasRun ? 1 : 0})
      </summary>
      {!hasRun ? (
        <p
          data-testid="routine-history-empty"
          className="mt-1.5 text-caption-1 text-text-tertiary"
        >
          {t("No runs recorded yet.")}
        </p>
      ) : (
        <ul
          data-testid="routine-history-list"
          className="mt-1.5 flex flex-col gap-1.5"
        >
          <li
            data-testid="routine-history-item"
            data-run-id={routine.lastRunId ?? ""}
            data-status={routine.lastStatus ?? ""}
            className="flex flex-wrap items-center gap-2 rounded-8 border border-fill-divider bg-fill-secondary px-2.5 py-1.5 text-caption-1 text-text-secondary"
          >
            <span className="font-mono text-text-primary">
              {t("Run")}
              {routine.lastRunId ? ` ${routine.lastRunId.slice(0, 8)}` : ""}
            </span>
            {statusInfo ? (
              <Badge
                data-testid="routine-history-status"
                tone={statusInfo.tone}
                framed
              >
                {t(statusInfo.label)}
              </Badge>
            ) : null}
            {lastRunAtLabel ? <span>{lastRunAtLabel}</span> : null}
            {routine.lastError ? (
              <span
                data-testid="routine-history-error"
                className="w-full text-text-destructive"
              >
                {translateError(routine.lastError)}
              </span>
            ) : null}
          </li>
        </ul>
      )}
    </details>
  );
}
