import type { FormEvent, Ref } from "react";
import type { UsageOverviewResponse } from "@muse/shared";
import type { UsageBudgetDraft } from "../../hooks/use-usage";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Card, CardContent } from "../ui/card";
import { EmptyState } from "../ui/empty-state";
import { SectionLabel } from "../ui/form-field";
import { Separator } from "../ui/separator";
import { Skeleton } from "../ui/skeleton";
import {
  UsageBreakdownList,
  type UsageBreakdownListProps,
} from "./usage-breakdown-list";
import {
  UsageBudgetForm,
  type UsageBudgetFormProps,
} from "./usage-budget-form";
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

/** Presentational Usage & Budget card composed from shadcn/ui primitives. */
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

  return (
    <section ref={containerRef} className="flex flex-col gap-1.5">
      <SectionLabel>
        {section === "limits" ? t("Usage limits") : t("Usage & budget")}
      </SectionLabel>
      <Card
        variant="grouped"
        data-testid={section === "summary" ? "usage-summary" : "usage-dashboard"}
      >
        <CardContent className="flex flex-col gap-3 p-2.5">
          {loading ? (
            <div
              role="status"
              aria-busy="true"
              aria-label={t("Loading usage and budgets…")}
              data-testid={section === "summary" ? "usage-summary-loading" : "usage-budget-loading"}
              className="flex flex-col gap-3"
            >
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-2.5 w-full" />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-2.5 w-full" />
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
                  {showSummary ? <Separator /> : null}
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
              ) : null}
            </>
          )}
          {notice && showLimits ? (
            <AlertBanner tone={notice.kind} testId="usage-notice">
              {notice.text}
            </AlertBanner>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}
