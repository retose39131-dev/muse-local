import { TrendingUp } from "lucide-react";
import { useUsage } from "../../hooks/use-usage";
import { useI18n } from "../../lib/i18n";
import { AlertBanner } from "../ui/alert-banner";
import { Spinner } from "../ui/spinner";
import { UsageBreakdownCard } from "../usage/usage-breakdown-card";
import { UsageBudgetForm } from "../usage/usage-budget-form";
import { formatTokens, formatUsd } from "../usage/usage-format";
import { UsageProgressCard } from "../usage/usage-progress-card";

export function UsageView() {
  const { t } = useI18n();
  const { overview, draft, setDraft, loading, saving, notice, load, handleSaveBudgets } =
    useUsage();

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-5xl items-center gap-3 px-5 py-16 text-sm text-text-secondary sm:px-8">
        <Spinner />
        {t("Loading usage and budgets…")}
      </div>
    );
  }

  if (!overview || !draft) {
    return (
      <div className="mx-auto w-full max-w-5xl px-5 py-16 sm:px-8">
        <AlertBanner tone="error" testId="usage-load-error">
          {notice?.text ?? t("Unable to load usage overview.")}
        </AlertBanner>
      </div>
    );
  }

  const totals: Array<{ label: string; value: string; icon?: typeof TrendingUp }> = [
    { label: t("Estimated spend"), value: formatUsd(overview.totals.costUsd), icon: TrendingUp },
    { label: t("Total calls"), value: formatTokens(overview.totals.calls) },
    { label: t("Input tokens"), value: formatTokens(overview.totals.inputTokens) },
    { label: t("Output tokens"), value: formatTokens(overview.totals.outputTokens) },
  ];

  return (
    <div data-testid="usage-dashboard" className="relative min-h-full">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[300px] overflow-hidden"
      >
        <div className="absolute left-1/2 top-[-260px] h-[460px] w-[700px] -translate-x-1/2 rounded-full bg-accent-soft blur-3xl" />
      </div>

      <div className="animate-fade-up relative mx-auto w-full max-w-5xl px-5 pb-16 pt-10 sm:px-8 sm:pt-14">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-text-tertiary">
          {t("Self-hosted metering")}
        </p>
        <h1 className="mt-2 text-[30px] font-semibold tracking-[-0.035em] text-text-primary sm:text-[36px]">
          {t("Token usage & budget guardrails")}
        </h1>
        <p className="mt-3 max-w-2xl text-[14.5px] leading-7 text-text-secondary">
          {t(
            "Every cloud model call — reasoning, browser vision, Memory distillation and embeddings — is metered in the Control Plane with an estimated cost. Hard ceilings stop the next model call before spend can run away.",
          )}
        </p>

        {notice ? (
          <AlertBanner tone={notice.kind} testId="usage-notice">
            {t(notice.text)}
          </AlertBanner>
        ) : null}

        <section className="mt-8 grid gap-3 sm:grid-cols-2" aria-label={t("Budget progress")}>
          <UsageProgressCard
            testId="usage-budget-today"
            title={t("Today · {date}", { date: overview.today.date })}
            subtitle={t("Daily hard-stop spending ceiling (UTC)")}
            spentUsd={overview.today.costUsd}
            limitUsd={overview.today.limitUsd}
            ratio={overview.today.ratio}
            exceeded={overview.today.exceeded}
            inputTokens={overview.today.inputTokens}
            outputTokens={overview.today.outputTokens}
            calls={overview.today.calls}
          />
          <UsageProgressCard
            testId="usage-budget-month"
            title={t("Month · {month}", { month: overview.month.month })}
            subtitle={t("Monthly hard-stop spending ceiling (UTC)")}
            spentUsd={overview.month.costUsd}
            limitUsd={overview.month.limitUsd}
            ratio={overview.month.ratio}
            exceeded={overview.month.exceeded}
            inputTokens={overview.month.inputTokens}
            outputTokens={overview.month.outputTokens}
            calls={overview.month.calls}
          />
        </section>

        <section aria-label={t("All-time totals")} className="mt-4 grid gap-3 sm:grid-cols-4">
          {totals.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.label}
                className="rounded-2xl border border-fill-divider bg-fill-primary p-4 backdrop-blur"
              >
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
                  {Icon ? <Icon className="size-3.5" /> : null}
                  {item.label}
                </div>
                <p className="mt-2 font-mono text-[20px] font-semibold text-text-primary">
                  {item.value}
                </p>
              </div>
            );
          })}
        </section>

        <UsageBudgetForm
          draft={draft}
          saving={saving}
          onDraftChange={setDraft}
          onSubmit={handleSaveBudgets}
          onRefresh={() => void load()}
        />

        <section className="mt-9 grid gap-4 lg:grid-cols-2" aria-label={t("Usage breakdowns")}>
          <UsageBreakdownCard
            title={t("By day")}
            testId="usage-by-day"
            emptyText={t("No usage recorded yet.")}
            rows={overview.byDay.map((row) => ({
              id: row.date,
              testId: "usage-by-day-row",
              data: { "data-date": row.date },
              label: row.date,
              labelClassName: "font-mono",
              alignCostRight: true,
              calls: row.calls,
              inputTokens: row.inputTokens,
              outputTokens: row.outputTokens,
              costUsd: row.costUsd,
            }))}
          />
          <UsageBreakdownCard
            title={t("By model")}
            testId="usage-by-model"
            emptyText={t("No model calls recorded yet.")}
            rows={overview.byModel.map((row) => ({
              id: `${row.provider}:${row.model}`,
              testId: "usage-by-model-row",
              data: { "data-model": `${row.provider}/${row.model}` },
              label: `${row.provider}/${row.model}`,
              labelClassName: "min-w-0 flex-1 truncate font-mono",
              calls: row.calls,
              inputTokens: row.inputTokens,
              outputTokens: row.outputTokens,
              costUsd: row.costUsd,
            }))}
          />
          <UsageBreakdownCard
            title={t("By Thread")}
            testId="usage-by-thread"
            emptyText={t("No Thread usage recorded yet.")}
            rows={overview.byThread.map((row) => ({
              id: row.threadId ?? "unattributed",
              testId: "usage-by-thread-row",
              data: { "data-thread-id": row.threadId ?? "" },
              label:
                row.threadId === "main"
                  ? t("Main Chat")
                  : (row.threadTitle ?? row.threadId ?? t("Unattributed")),
              labelClassName: "min-w-0 flex-1 truncate",
              calls: row.calls,
              inputTokens: row.inputTokens,
              outputTokens: row.outputTokens,
              costUsd: row.costUsd,
            }))}
          />
          <UsageBreakdownCard
            title={t("By Routine")}
            testId="usage-by-routine"
            emptyText={t("No Routine usage yet.")}
            rows={overview.byRoutine.map((row) => ({
              id: row.routineId ?? "unattributed",
              testId: "usage-by-routine-row",
              data: { "data-routine-id": row.routineId ?? "" },
              label: row.routineId,
              labelClassName: "min-w-0 flex-1 truncate font-mono",
              calls: row.calls,
              inputTokens: row.inputTokens,
              outputTokens: row.outputTokens,
              costUsd: row.costUsd,
            }))}
          />
        </section>

        <section className="mt-4" aria-label={t("Usage by role")}>
          <UsageBreakdownCard
            title={t("By role")}
            testId="usage-by-role"
            emptyText={t("No role usage recorded yet.")}
            rows={overview.byRole.map((row) => ({
              id: row.role,
              testId: "usage-by-role-row",
              data: { "data-role": row.role },
              label: t(row.role),
              labelClassName: "capitalize",
              alignCostRight: true,
              calls: row.calls,
              inputTokens: row.inputTokens,
              outputTokens: row.outputTokens,
              costUsd: row.costUsd,
            }))}
          />
        </section>
      </div>
    </div>
  );
}
