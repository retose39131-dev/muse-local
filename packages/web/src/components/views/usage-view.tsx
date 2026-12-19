import { AlertBanner } from "../ui/alert-banner";
import { type ReactNode } from "react";
import { Gauge, RefreshCw, Save, TrendingUp } from "lucide-react";
import { useUsage } from "../../hooks/use-usage";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Progress } from "../ui/progress";

function formatUsd(value: number): string {
  if (value === 0) return "$0.00";
  if (Math.abs(value) < 0.01) return `$${value.toFixed(6)}`;
  return `$${value.toFixed(4)}`;
}

function formatTokens(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

function formatPercent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

function ProgressCard({
  testId,
  title,
  subtitle,
  spentUsd,
  limitUsd,
  ratio,
  exceeded,
  inputTokens,
  outputTokens,
  calls,
}: {
  testId: string;
  title: string;
  subtitle: string;
  spentUsd: number;
  limitUsd: number;
  ratio: number;
  exceeded: boolean;
  inputTokens: number;
  outputTokens: number;
  calls: number;
}) {
  const { t } = useI18n();
  const percent = Math.max(0, Math.min(100, Math.round(ratio * 100)));
  return (
    <div
      data-testid={testId}
      data-exceeded={exceeded ? "true" : "false"}
      className={cn(
        "rounded-2xl border bg-fill-primary p-4 backdrop-blur",
        exceeded
          ? "border-[color-mix(in_srgb,var(--text-warning)_25%,transparent)]"
          : "border-fill-divider",
      )}
    >
      <div className="flex items-start gap-2">
        <div>
          <h2 className="text-[13.5px] font-semibold text-text-primary">{title}</h2>
          <p className="mt-0.5 text-[11.5px] text-text-tertiary">{subtitle}</p>
        </div>
        <span
          className={cn(
            "ml-auto inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-medium",
            exceeded
              ? "border-[color-mix(in_srgb,var(--text-warning)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-warning)_10%,transparent)] text-text-warning"
              : "border-transparent bg-status-success-tint text-text-success",
          )}
        >
          {t(exceeded ? "Hard stop reached" : "Within budget")}
        </span>
      </div>

      <div className="mt-3 flex items-baseline gap-2">
        <span className="font-mono text-[22px] font-semibold tracking-[-0.03em] text-text-primary">
          {formatUsd(spentUsd)}
        </span>
        <span className="text-[12px] text-text-tertiary">
          {t("of")} {formatUsd(limitUsd)}
        </span>
        <span className="ml-auto font-mono text-[11.5px] text-text-secondary">
          {formatPercent(ratio)}
        </span>
      </div>

      <Progress
        value={percent}
        label={title}
        tone={exceeded ? "warning" : "default"}
        className="mt-2.5"
      />

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-text-secondary">
        <span>{t("{count} input tokens", { count: formatTokens(inputTokens) })}</span>
        <span>{t("{count} output tokens", { count: formatTokens(outputTokens) })}</span>
        <span>{t("{count} calls", { count: calls })}</span>
      </div>
    </div>
  );
}

export function UsageView() {
  const { t } = useI18n();
  const { overview, draft, setDraft, loading, saving, notice, load, handleSaveBudgets } =
    useUsage();

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-5xl items-center gap-3 px-5 py-16 text-sm text-text-secondary sm:px-8">
        <span className="size-4 animate-spin rounded-full border-2 border-fill-divider border-t-text-primary" />
        {t("Loading usage and budgets…")}
      </div>
    );
  }

  if (!overview || !draft) {
    return (
      <div className="mx-auto w-full max-w-5xl px-5 py-16 sm:px-8">
        <div
          role="alert"
          className="rounded-2xl border border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] px-4 py-3 text-sm text-text-destructive"
        >
          {notice?.text ?? t("Unable to load usage overview.")}
        </div>
      </div>
    );
  }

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
          <ProgressCard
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
          <ProgressCard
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
          <div className="rounded-2xl border border-fill-divider bg-fill-primary p-4 backdrop-blur">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
              <TrendingUp className="size-3.5" />
              {t("Estimated spend")}
            </div>
            <p className="mt-2 font-mono text-[20px] font-semibold text-text-primary">
              {formatUsd(overview.totals.costUsd)}
            </p>
          </div>
          <div className="rounded-2xl border border-fill-divider bg-fill-primary p-4 backdrop-blur">
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
              {t("Total calls")}
            </div>
            <p className="mt-2 font-mono text-[20px] font-semibold text-text-primary">
              {formatTokens(overview.totals.calls)}
            </p>
          </div>
          <div className="rounded-2xl border border-fill-divider bg-fill-primary p-4 backdrop-blur">
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
              {t("Input tokens")}
            </div>
            <p className="mt-2 font-mono text-[20px] font-semibold text-text-primary">
              {formatTokens(overview.totals.inputTokens)}
            </p>
          </div>
          <div className="rounded-2xl border border-fill-divider bg-fill-primary p-4 backdrop-blur">
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
              {t("Output tokens")}
            </div>
            <p className="mt-2 font-mono text-[20px] font-semibold text-text-primary">
              {formatTokens(overview.totals.outputTokens)}
            </p>
          </div>
        </section>

        <section className="mt-9" aria-labelledby="budget-settings-heading">
          <div className="flex items-center gap-2">
            <Gauge className="size-4 text-text-tertiary" />
            <h2
              id="budget-settings-heading"
              className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary"
            >
              {t("Hard budget thresholds")}
            </h2>
          </div>
          <form
            data-testid="usage-budget-form"
            onSubmit={(event) => void handleSaveBudgets(event)}
            className="mt-3 rounded-2xl border border-fill-divider bg-fill-primary p-4 backdrop-blur"
          >
            <div className="grid gap-3 sm:grid-cols-4">
              <label className="block text-[12px] font-medium text-text-secondary">
                {t("Max steps per Run")}
                <Input
                  data-testid="budget-max-steps"
                  type="number"
                  min={1}
                  step={1}
                  value={draft.maxStepsPerRun}
                  disabled={saving}
                  onChange={(event) => setDraft({ ...draft, maxStepsPerRun: event.target.value })}
                  className="mt-1.5 h-10 rounded-xl font-mono text-[13px]"
                />
              </label>
              <label className="block text-[12px] font-medium text-text-secondary">
                {t("Max cost per Run (USD)")}
                <Input
                  data-testid="budget-max-cost-run"
                  type="number"
                  min={0}
                  step="0.000001"
                  value={draft.maxCostPerRunUsd}
                  disabled={saving}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      maxCostPerRunUsd: event.target.value,
                    })
                  }
                  className="mt-1.5 h-10 rounded-xl font-mono text-[13px]"
                />
              </label>
              <label className="block text-[12px] font-medium text-text-secondary">
                {t("Daily budget (USD)")}
                <Input
                  data-testid="budget-daily"
                  type="number"
                  min={0}
                  step="0.000001"
                  value={draft.dailyBudgetUsd}
                  disabled={saving}
                  onChange={(event) => setDraft({ ...draft, dailyBudgetUsd: event.target.value })}
                  className="mt-1.5 h-10 rounded-xl font-mono text-[13px]"
                />
              </label>
              <label className="block text-[12px] font-medium text-text-secondary">
                {t("Monthly budget (USD)")}
                <Input
                  data-testid="budget-monthly"
                  type="number"
                  min={0}
                  step="0.000001"
                  value={draft.monthlyBudgetUsd}
                  disabled={saving}
                  onChange={(event) => setDraft({ ...draft, monthlyBudgetUsd: event.target.value })}
                  className="mt-1.5 h-10 rounded-xl font-mono text-[13px]"
                />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                size="sm"
                data-testid="budget-save"
                disabled={saving}
                className="h-9 rounded-xl px-3.5"
              >
                {saving ? (
                  <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                ) : (
                  <Save className="size-3.5" />
                )}
                {t("Save thresholds")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={() => void load()}
                className="h-9 rounded-xl px-3.5"
              >
                <RefreshCw className="size-3.5" />
                {t("Refresh")}
              </Button>
              <span className="text-[11.5px] text-text-tertiary">
                {t(
                  "Ceilings are enforced in the Control Plane and cannot be changed from inside the Sandbox.",
                )}
              </span>
            </div>
          </form>
        </section>

        <section className="mt-9 grid gap-4 lg:grid-cols-2" aria-label={t("Usage breakdowns")}>
          <BreakdownCard title={t("By day")} testId="usage-by-day">
            {overview.byDay.length === 0 ? (
              <EmptyRow text={t("No usage recorded yet.")} />
            ) : (
              overview.byDay.map((row) => (
                <div
                  key={row.date}
                  data-testid="usage-by-day-row"
                  data-date={row.date}
                  className="flex items-center gap-3 border-b border-fill-divider px-3 py-2 text-[12px] last:border-0"
                >
                  <span className="font-mono text-text-secondary">{row.date}</span>
                  <span className="text-text-tertiary">
                    {t("{count} calls", { count: row.calls })} ·{" "}
                    {t("{count} tokens", {
                      count: formatTokens(row.inputTokens + row.outputTokens),
                    })}
                  </span>
                  <span className="ml-auto font-mono text-text-secondary">
                    {formatUsd(row.costUsd)}
                  </span>
                </div>
              ))
            )}
          </BreakdownCard>

          <BreakdownCard title={t("By model")} testId="usage-by-model">
            {overview.byModel.length === 0 ? (
              <EmptyRow text={t("No model calls recorded yet.")} />
            ) : (
              overview.byModel.map((row) => (
                <div
                  key={`${row.provider}:${row.model}`}
                  data-testid="usage-by-model-row"
                  data-model={`${row.provider}/${row.model}`}
                  className="flex items-center gap-3 border-b border-fill-divider px-3 py-2 text-[12px] last:border-0"
                >
                  <span className="min-w-0 flex-1 truncate font-mono text-text-secondary">
                    {row.provider}/{row.model}
                  </span>
                  <span className="shrink-0 text-text-tertiary">
                    {t("{count} calls", { count: row.calls })} ·{" "}
                    {t("{count} tokens", {
                      count: formatTokens(row.inputTokens + row.outputTokens),
                    })}
                  </span>
                  <span className="shrink-0 font-mono text-text-secondary">
                    {formatUsd(row.costUsd)}
                  </span>
                </div>
              ))
            )}
          </BreakdownCard>

          <BreakdownCard title={t("By Thread")} testId="usage-by-thread">
            {overview.byThread.length === 0 ? (
              <EmptyRow text={t("No Thread usage recorded yet.")} />
            ) : (
              overview.byThread.map((row) => (
                <div
                  key={row.threadId ?? "unattributed"}
                  data-testid="usage-by-thread-row"
                  data-thread-id={row.threadId ?? ""}
                  className="flex items-center gap-3 border-b border-fill-divider px-3 py-2 text-[12px] last:border-0"
                >
                  <span className="min-w-0 flex-1 truncate text-text-secondary">
                    {row.threadId === "main"
                      ? t("Main Chat")
                      : (row.threadTitle ?? row.threadId ?? t("Unattributed"))}
                  </span>
                  <span className="shrink-0 text-text-tertiary">
                    {t("{count} calls", { count: row.calls })} ·{" "}
                    {t("{count} tokens", {
                      count: formatTokens(row.inputTokens + row.outputTokens),
                    })}
                  </span>
                  <span className="shrink-0 font-mono text-text-secondary">
                    {formatUsd(row.costUsd)}
                  </span>
                </div>
              ))
            )}
          </BreakdownCard>

          <BreakdownCard title={t("By Routine")} testId="usage-by-routine">
            {overview.byRoutine.length === 0 ? (
              <EmptyRow text={t("No Routine usage yet.")} />
            ) : (
              overview.byRoutine.map((row) => (
                <div
                  key={row.routineId ?? "unattributed"}
                  data-testid="usage-by-routine-row"
                  data-routine-id={row.routineId ?? ""}
                  className="flex items-center gap-3 border-b border-fill-divider px-3 py-2 text-[12px] last:border-0"
                >
                  <span className="min-w-0 flex-1 truncate font-mono text-text-secondary">
                    {row.routineId}
                  </span>
                  <span className="shrink-0 text-text-tertiary">
                    {t("{count} calls", { count: row.calls })} ·{" "}
                    {t("{count} tokens", {
                      count: formatTokens(row.inputTokens + row.outputTokens),
                    })}
                  </span>
                  <span className="shrink-0 font-mono text-text-secondary">
                    {formatUsd(row.costUsd)}
                  </span>
                </div>
              ))
            )}
          </BreakdownCard>
        </section>

        <section className="mt-4" aria-label={t("Usage by role")}>
          <BreakdownCard title={t("By role")} testId="usage-by-role">
            {overview.byRole.length === 0 ? (
              <EmptyRow text={t("No role usage recorded yet.")} />
            ) : (
              overview.byRole.map((row) => (
                <div
                  key={row.role}
                  data-testid="usage-by-role-row"
                  data-role={row.role}
                  className="flex items-center gap-3 border-b border-fill-divider px-3 py-2 text-[12px] last:border-0"
                >
                  <span className="capitalize text-text-secondary">{t(row.role)}</span>
                  <span className="text-text-tertiary">
                    {t("{count} calls", { count: row.calls })} ·{" "}
                    {t("{count} tokens", {
                      count: formatTokens(row.inputTokens + row.outputTokens),
                    })}
                  </span>
                  <span className="ml-auto font-mono text-text-secondary">
                    {formatUsd(row.costUsd)}
                  </span>
                </div>
              ))
            )}
          </BreakdownCard>
        </section>
      </div>
    </div>
  );
}

function BreakdownCard({
  title,
  testId,
  children,
}: {
  title: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <div
      data-testid={testId}
      className="min-w-0 rounded-2xl border border-fill-divider bg-fill-primary backdrop-blur"
    >
      <div className="border-b border-fill-divider px-3 py-2.5">
        <h2 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
          {title}
        </h2>
      </div>
      <div className="muse-scrollbar max-h-72 overflow-y-auto">{children}</div>
    </div>
  );
}

function EmptyRow({ text }: { text: string }) {
  return <p className="px-3 py-4 text-[12px] text-text-tertiary">{text}</p>;
}
