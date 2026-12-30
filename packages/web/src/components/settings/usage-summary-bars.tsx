import type { UsageOverviewResponse } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { Badge } from "../ui/badge";
import { Progress } from "../ui/progress";
import { formatUsd } from "../usage/usage-format";

export interface UsageSummaryBarsProps {
  overview: UsageOverviewResponse;
}

/** Compact daily and monthly usage progress bars for General Settings. */
export function UsageSummaryBars({ overview }: UsageSummaryBarsProps) {
  const { t } = useI18n();
  const todayPercent = Math.max(0, Math.min(100, Math.round(overview.today.ratio * 100)));
  const monthPercent = Math.max(0, Math.min(100, Math.round(overview.month.ratio * 100)));

  return (
    <>
      <div
        data-testid="usage-budget-today"
        data-exceeded={overview.today.exceeded ? "true" : "false"}
        className="flex flex-col gap-1"
      >
        <div className="flex items-center gap-2">
          <span className="text-subheadline-medium text-text-primary">
            {t("Today's plan")}
          </span>
          <Badge tone={overview.today.exceeded ? "warning" : "success"}>
            {overview.today.exceeded ? t("Budget exceeded") : t("Within budget")}
          </Badge>
          <span className="ml-auto text-caption-1 text-text-secondary">
            {t("Used {percent}%", { percent: todayPercent })}
          </span>
        </div>
        <p className="text-caption-2 text-text-tertiary">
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
          className="mt-0.5"
        />
      </div>

      <div
        data-testid="usage-budget-month"
        data-exceeded={overview.month.exceeded ? "true" : "false"}
        className="flex flex-col gap-1"
      >
        <div className="flex items-center gap-2">
          <span className="text-subheadline-medium text-text-primary">
            {t("Monthly usage")}
          </span>
          <span className="ml-auto text-caption-1 text-text-secondary">
            {t("Used {percent}% ({spent} of {limit})", {
              percent: monthPercent,
              spent: formatUsd(overview.month.costUsd),
              limit: formatUsd(overview.month.limitUsd),
            })}
          </span>
        </div>
        <p className="text-caption-2 text-text-tertiary">
          {t("Month · {month}", { month: overview.month.month })} ·{" "}
          {t("{count} calls", { count: overview.totals.calls })}
        </p>
        <Progress
          value={monthPercent}
          label={t("Monthly usage")}
          tone={overview.month.exceeded ? "warning" : "default"}
          className="mt-0.5"
        />
      </div>
    </>
  );
}
