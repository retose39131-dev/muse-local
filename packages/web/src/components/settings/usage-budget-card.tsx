import type { FormEvent, Ref } from "react";
import type { UsageOverviewResponse } from "@muse/shared";
import type { UsageBudgetDraft } from "../../hooks/use-usage";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Card, CardContent } from "../ui/card";
import { EmptyState } from "../ui/empty-state";
import { SectionLabel } from "../ui/form-field";
import { Progress } from "../ui/progress";
import { Separator } from "../ui/separator";
import { Skeleton } from "../ui/skeleton";
import { formatUsd } from "../usage/usage-format";
import {
  UsageBreakdownList,
  type UsageBreakdownListProps,
} from "./usage-breakdown-list";
import {
  UsageBudgetForm,
  type UsageBudgetFormProps,
} from "./usage-budget-form";

export {
  UsageBreakdownList,
  UsageBudgetForm,
  type UsageBreakdownListProps,
  type UsageBudgetFormProps,
};

export interface UsageBudgetCardProps {
  overview: UsageOverviewResponse | null;
  draft: UsageBudgetDraft | null;
  loading: boolean;
  saving: boolean;
  notice: { kind: "ok" | "error"; text: string } | null;
  containerRef?: Ref<HTMLElement>;
  onDraftChange: (next: UsageBudgetDraft) => void;
  onSaveBudgets: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
}

/** Presentational Usage & Budget card composed from shadcn/ui primitives. */
export function UsageBudgetCard({
  overview,
  draft,
  loading,
  saving,
  notice,
  containerRef,
  onDraftChange,
  onSaveBudgets,
}: UsageBudgetCardProps) {
  const { t } = useI18n();
  const todayPercent = Math.max(0, Math.min(100, Math.round((overview?.today.ratio ?? 0) * 100)));
  const monthPercent = Math.max(0, Math.min(100, Math.round((overview?.month.ratio ?? 0) * 100)));

  return (
    <section ref={containerRef} className="flex flex-col gap-2">
      <SectionLabel>{t("Usage & budget")}</SectionLabel>
      <Card variant="grouped" data-testid="usage-dashboard">
        <CardContent className="flex flex-col gap-4 p-2.5">
        {loading ? (
          <div
            role="status"
            aria-busy="true"
            aria-label={t("Loading usage and budgets…")}
            data-testid="usage-budget-loading"
            className="flex flex-col gap-3"
          >
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-2.5 w-full" />
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-2.5 w-full" />
          </div>
        ) : !overview ? (
          <EmptyState
            testId="usage-budget-unavailable"
            description={t("Unable to load usage overview.")}
            className="py-6"
          />
        ) : (
          <>
            <div
              data-testid="usage-budget-today"
              data-exceeded={overview.today.exceeded ? "true" : "false"}
              className="flex flex-col gap-1"
            >
              <div className="flex items-center gap-2">
                <span className="text-[13.5px] font-semibold text-text-primary">
                  {t("Today's plan")}
                </span>
                <Badge tone={overview.today.exceeded ? "warning" : "success"}>
                  {overview.today.exceeded
                    ? t("Budget exceeded")
                    : t("Within budget")}
                </Badge>
                <span className="ml-auto text-[12px] text-text-secondary">
                  {t("Used {percent}%", { percent: todayPercent })}
                </span>
              </div>
              <p className="text-[11px] text-text-tertiary">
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
                className="mt-1"
              />
            </div>

            <div
              data-testid="usage-budget-month"
              data-exceeded={overview.month.exceeded ? "true" : "false"}
              className="flex flex-col gap-1"
            >
              <div className="flex items-center gap-2">
                <span className="text-[13.5px] font-semibold text-text-primary">
                  {t("Monthly usage")}
                </span>
                <span className="ml-auto text-[12px] text-text-secondary">
                  {t("Used {percent}% ({spent} of {limit})", {
                    percent: monthPercent,
                    spent: formatUsd(overview.month.costUsd),
                    limit: formatUsd(overview.month.limitUsd),
                  })}
                </span>
              </div>
              <p className="text-[11px] text-text-tertiary">
                {t("Month · {month}", { month: overview.month.month })} ·{" "}
                {t("{count} calls", { count: overview.totals.calls })}
              </p>
              <Progress
                value={monthPercent}
                label={t("Monthly usage")}
                tone={overview.month.exceeded ? "warning" : "default"}
                className="mt-1"
              />
            </div>

            <Separator />

            <UsageBreakdownList
              byDay={overview.byDay}
              byModel={overview.byModel}
              byThread={overview.byThread}
            />

            {draft ? (
              <>
                <Separator />
                <UsageBudgetForm
                  draft={draft}
                  saving={saving}
                  onDraftChange={onDraftChange}
                  onSaveBudgets={onSaveBudgets}
                />
              </>
            ) : null}

          </>
        )}
        {notice ? (
          <AlertBanner tone={notice.kind} testId="usage-notice">
            {notice.text}
          </AlertBanner>
        ) : null}
        </CardContent>
      </Card>
    </section>
  );
}
