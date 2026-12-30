import type { FormEvent, Ref } from "react";
import type { UsageOverviewResponse } from "@muse/shared";
import type { UsageBudgetDraft } from "../../hooks/use-usage";
import { useI18n } from "../../lib/i18n";
import { SettingsGroup } from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { EmptyState } from "../ui/empty-state";
import { Separator } from "../ui/separator";
import { Skeleton } from "../ui/skeleton";
import { UsageBudgetForm, type UsageBudgetFormProps } from "../common/usage-budget-form";
import { UsageBreakdownList, type UsageBreakdownListProps } from "./usage-breakdown-list";
import { UsageSummaryBars } from "./usage-summary-bars";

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
  section?: "all" | "summary" | "limits";
  onDraftChange: (next: UsageBudgetDraft) => void;
  onSaveBudgets: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
}

/** Presentational Usage & Budget card composed from Muse SettingsGroup primitives. */
export function UsageBudgetCard({
  overview,
  draft,
  loading,
  saving,
  notice,
  containerRef,
  section = "all",
  onDraftChange,
  onSaveBudgets,
}: UsageBudgetCardProps) {
  const { t } = useI18n();
  const showSummary = section !== "limits";
  const showLimits = section !== "summary";
  const label =
    section === "summary" ? t("Usage") : section === "limits" ? t("Usage limits") : t("Usage & budget");

  return (
    <section ref={containerRef}>
      <SettingsGroup
        label={label}
        testId={section === "summary" ? "usage-summary" : "usage-dashboard"}
      >
        {loading ? (
          <div
            role="status"
            aria-busy="true"
            aria-label={t("Loading usage and budgets…")}
            data-testid={section === "summary" ? "usage-summary-loading" : "usage-budget-loading"}
            className="flex flex-col gap-3 px-3 py-2.5"
          >
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-2 w-full rounded-full" />
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-2 w-full rounded-full" />
          </div>
        ) : !overview ? (
          <EmptyState
            testId={section === "summary" ? "usage-summary-unavailable" : "usage-budget-unavailable"}
            description={t("Unable to load usage overview.")}
            className="py-6"
          />
        ) : (
          <>
            {showSummary ? <UsageSummaryBars overview={overview} /> : null}
            {showLimits ? (
              <>
                {showSummary ? <Separator className="mx-3 w-auto" /> : null}
                <UsageBreakdownList
                  byDay={overview.byDay}
                  byModel={overview.byModel}
                  byThread={overview.byThread}
                />
                {draft ? (
                  <>
                    <Separator className="mx-3 w-auto" />
                    <UsageBudgetForm
                      draft={draft}
                      saving={saving}
                      onDraftChange={onDraftChange}
                      onSaveBudgets={onSaveBudgets}
                    />
                  </>
                ) : null}
              </>
            ) : null}
          </>
        )}
        {notice && showLimits ? (
          <div className="px-3 pb-2.5 pt-1">
            <AlertBanner tone={notice.kind} testId="usage-notice">
              {notice.text}
            </AlertBanner>
          </div>
        ) : null}
      </SettingsGroup>
    </section>
  );
}
