import type { FormEvent, Ref } from "react";
import { Save } from "lucide-react";
import type { UsageOverviewResponse } from "@muse/shared";
import type { UsageBudgetDraft } from "../../hooks/use-usage";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { FieldGroup, FormField, SectionLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { Progress } from "../ui/progress";
import { Separator } from "../ui/separator";
import { Spinner } from "../ui/spinner";
import { formatUsd } from "../usage/usage-format";

interface BudgetFieldConfig {
  key: keyof UsageBudgetDraft;
  id: string;
  testId: string;
  label: string;
  min: number;
  step: number | string;
}

const BUDGET_FIELDS: readonly BudgetFieldConfig[] = [
  {
    key: "maxStepsPerRun",
    id: "general-budget-max-steps",
    testId: "budget-max-steps",
    label: "Max steps per Run",
    min: 1,
    step: 1,
  },
  {
    key: "maxCostPerRunUsd",
    id: "general-budget-max-cost-run",
    testId: "budget-max-cost-run",
    label: "Max cost per Run (USD)",
    min: 0,
    step: "0.000001",
  },
  {
    key: "dailyBudgetUsd",
    id: "general-budget-daily",
    testId: "budget-daily",
    label: "Daily budget (USD)",
    min: 0,
    step: "0.000001",
  },
  {
    key: "monthlyBudgetUsd",
    id: "general-budget-monthly",
    testId: "budget-monthly",
    label: "Monthly budget (USD)",
    min: 0,
    step: "0.000001",
  },
];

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
  const todayPercent = Math.max(
    0,
    Math.min(100, Math.round((overview?.today.ratio ?? 0) * 100)),
  );
  const monthPercent = Math.max(
    0,
    Math.min(100, Math.round((overview?.month.ratio ?? 0) * 100)),
  );

  return (
    <section ref={containerRef} className="flex flex-col gap-2">
      <SectionLabel>{t("Usage & budget")}</SectionLabel>
      <Card
        variant="grouped"
        data-testid="usage-dashboard"
        className="flex flex-col gap-4 p-4"
      >
        {loading || !overview ? (
          <p className="flex items-center gap-2 text-[12.5px] text-text-tertiary">
            <Spinner size="sm" />
            {t("Loading usage and budgets…")}
          </p>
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

            <div className="flex flex-col gap-1.5">
              {overview.byDay.slice(0, 3).map((row) => (
                <div
                  key={row.date}
                  data-testid="usage-by-day-row"
                  data-date={row.date}
                  className="flex items-center gap-2 text-[11px] text-text-secondary"
                >
                  <span className="font-mono">{row.date}</span>
                  <span>
                    {t("{count} calls", { count: row.calls })} ·{" "}
                    {row.inputTokens + row.outputTokens} {t("tokens")}
                  </span>
                  <span className="ml-auto font-mono">
                    {formatUsd(row.costUsd)}
                  </span>
                </div>
              ))}
              {overview.byModel.slice(0, 3).map((row) => (
                <div
                  key={`${row.provider}:${row.model}`}
                  data-testid="usage-by-model-row"
                  data-model={`${row.provider}/${row.model}`}
                  className="flex items-center gap-2 text-[11px] text-text-secondary"
                >
                  <span className="min-w-0 flex-1 truncate font-mono">
                    {row.provider}/{row.model}
                  </span>
                  <span>{t("{count} calls", { count: row.calls })}</span>
                  <span className="font-mono">{formatUsd(row.costUsd)}</span>
                </div>
              ))}
              <div data-testid="usage-by-thread" className="flex flex-col gap-1.5">
                {overview.byThread.slice(0, 3).map((row) => (
                  <div
                    key={row.threadId ?? "unattributed"}
                    data-testid="usage-by-thread-row"
                    className="flex items-center gap-2 text-[11px] text-text-secondary"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {row.threadId === "main"
                        ? t("Main Chat")
                        : row.threadTitle || t("Unattributed")}
                    </span>
                    <span>{t("{count} calls", { count: row.calls })}</span>
                    <span className="font-mono">{formatUsd(row.costUsd)}</span>
                  </div>
                ))}
              </div>
              {overview.byDay.length === 0 ? (
                <p className="text-[11px] text-text-tertiary">
                  {t("No usage recorded yet.")}
                </p>
              ) : null}
            </div>

            {draft ? (
              <>
                <Separator />
                <form
                  data-testid="usage-budget-form"
                  onSubmit={(event) => void onSaveBudgets(event)}
                  className="flex flex-col gap-3"
                >
                  <FieldGroup columns={2}>
                    {BUDGET_FIELDS.map((field) => (
                      <FormField
                        key={field.key}
                        label={t(field.label)}
                        htmlFor={field.id}
                      >
                        <Input
                          id={field.id}
                          data-testid={field.testId}
                          inputSize="sm"
                          type="number"
                          min={field.min}
                          step={field.step}
                          value={draft[field.key]}
                          disabled={saving}
                          onChange={(event) =>
                            onDraftChange({
                              ...draft,
                              [field.key]: event.target.value,
                            })
                          }
                          className="border-fill-divider bg-fill-primary font-mono"
                        />
                      </FormField>
                    ))}
                  </FieldGroup>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="submit"
                      size="sm"
                      data-testid="budget-save"
                      aria-busy={saving}
                      disabled={saving}
                    >
                      {saving ? (
                        <Spinner data-icon="inline-start" />
                      ) : (
                        <Save data-icon="inline-start" aria-hidden="true" />
                      )}
                      {t("Save thresholds")}
                    </Button>
                    <span className="text-caption-1 text-text-tertiary">
                      {t("Enforced in the Control Plane.")}
                    </span>
                  </div>
                </form>
              </>
            ) : null}

            {notice ? (
              <AlertBanner tone={notice.kind} testId="usage-notice">
                {notice.text}
              </AlertBanner>
            ) : null}
          </>
        )}
      </Card>
    </section>
  );
}
