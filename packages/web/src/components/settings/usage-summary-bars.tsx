import type { UsageOverviewResponse } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { Badge } from "../ui/badge";
import { Progress } from "../ui/progress";
import { Separator } from "../ui/separator";
import { formatUsd } from "../usage/usage-format";

export interface UsageSummaryBarsProps {
  overview: UsageOverviewResponse;
}

/** Compact daily and monthly usage progress bars for General Settings. */
export function UsageSummaryBars({ overview }: UsageSummaryBarsProps) {
  const { t } = useI18n();
  const todayPercent = Math.max(
    0,
    Math.min(100, Math.round(overview.today.ratio * 100)),
  );
  const monthPercent = Math.max(
    0,
    Math.min(100, Math.round(overview.month.ratio * 100)),
  );

  return (
    <div className="flex flex-col">
      <div
        data-testid="usage-budget-today"
        data-exceeded={overview.today.exceeded ? "true" : "false"}
        className="flex flex-col gap-1 px-3 py-3"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-subheadline-large-medium text-text-primary">
            {t("Today's plan")}
          </span>
          {overview.today.exceeded ? (
            <Badge tone="warning">{t("Budget exceeded")}</Badge>
          ) : null}
          <span className="ml-auto text-subheadline text-text-secondary tabular-nums">
            {t("Used {percent}%", { percent: todayPercent })}
          </span>
        </div>
        <p className="text-footnote text-text-secondary">
          {t("Daily reset on {date} · {spent} of {limit}", {
            date: overview.today.date,
            spent: formatUsd(overview.today.costUsd),
            limit: formatUsd(overview.today.limitUsd),
          })}
        </p>
        <Progress
          value={todayPercent}
          label={t("Today usage")}
          tone={overview.today.exceeded ? "warning" : "default"}
          className="mt-1.5 h-2"
        />
      </div>

      <Separator className="mx-3 w-auto" />

      <div
        data-testid="usage-budget-month"
        data-exceeded={overview.month.exceeded ? "true" : "false"}
        className="flex flex-col gap-1 px-3 py-3"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-subheadline-large-medium text-text-primary">
            {t("Monthly usage")}
          </span>
          {overview.month.exceeded ? (
            <Badge tone="warning">{t("Budget exceeded")}</Badge>
          ) : null}
          <span className="ml-auto text-subheadline text-text-secondary tabular-nums">
            {t("Used {percent}% ({spent} of {limit})", {
              percent: monthPercent,
              spent: formatUsd(overview.month.costUsd),
              limit: formatUsd(overview.month.limitUsd),
            })}
          </span>
        </div>
        <p className="text-footnote text-text-secondary">
          {t("Month · {month}", { month: overview.month.month })} ·{" "}
          {t("{count} calls", { count: overview.totals.calls })}
        </p>
        <Progress
          value={monthPercent}
          label={t("Monthly usage")}
          tone={overview.month.exceeded ? "warning" : "default"}
          className="mt-1.5 h-2"
        />
      </div>
    </div>
  );
}
