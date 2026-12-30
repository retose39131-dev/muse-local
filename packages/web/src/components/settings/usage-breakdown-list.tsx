import type { UsageOverviewResponse } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { EmptyState } from "../ui/empty-state";
import { formatUsd } from "../usage/usage-format";

export type UsageBreakdownListProps = Pick<
  UsageOverviewResponse,
  "byDay" | "byModel" | "byThread"
>;

/** Pure presentational usage breakdown summary rows for day, model, and thread. */
export function UsageBreakdownList({
  byDay,
  byModel,
  byThread,
}: UsageBreakdownListProps) {
  const { t } = useI18n();

  return (
    <div className="flex flex-col gap-1.5 px-3 py-2.5">
      {byDay.slice(0, 3).map((row) => (
        <div
          key={row.date}
          data-testid="usage-by-day-row"
          data-date={row.date}
          className="flex items-center gap-2 text-caption-1 text-text-secondary tabular-nums"
        >
          <span className="font-mono text-text-primary">{row.date}</span>
          <span>
            {t("{count} calls", { count: row.calls })} ·{" "}
            {row.inputTokens + row.outputTokens} {t("tokens")}
          </span>
          <span className="ml-auto font-mono">{formatUsd(row.costUsd)}</span>
        </div>
      ))}
      {byModel.slice(0, 3).map((row) => (
        <div
          key={`${row.provider}:${row.model}`}
          data-testid="usage-by-model-row"
          data-model={`${row.provider}/${row.model}`}
          className="flex items-center gap-2 text-caption-1 text-text-secondary tabular-nums"
        >
          <span className="min-w-0 flex-1 truncate font-mono text-text-primary">
            {row.provider}/{row.model}
          </span>
          <span>{t("{count} calls", { count: row.calls })}</span>
          <span className="font-mono">{formatUsd(row.costUsd)}</span>
        </div>
      ))}
      <div data-testid="usage-by-thread" className="flex flex-col gap-1.5">
        {byThread.slice(0, 3).map((row) => (
          <div
            key={row.threadId ?? "unattributed"}
            data-testid="usage-by-thread-row"
            className="flex items-center gap-2 text-caption-1 text-text-secondary tabular-nums"
          >
            <span className="min-w-0 flex-1 truncate text-text-primary">
              {row.threadId === "main"
                ? t("Main Chat")
                : row.threadTitle || t("Unattributed")}
            </span>
            <span>{t("{count} calls", { count: row.calls })}</span>
            <span className="font-mono">{formatUsd(row.costUsd)}</span>
          </div>
        ))}
      </div>
      {byDay.length === 0 ? (
        <EmptyState
          variant="subtle"
          description={t("No usage recorded yet.")}
          className="px-0 py-0"
        />
      ) : null}
    </div>
  );
}
