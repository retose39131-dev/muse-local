import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  AlertCircle,
  Check,
  Gauge,
  RefreshCw,
  Save,
  TrendingUp,
} from "lucide-react";
import type { UsageOverviewResponse } from "@muse/shared";
import { ApiError, api } from "../../lib/api";
import { translateError, useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

interface BudgetDraft {
  maxStepsPerRun: string;
  maxCostPerRunUsd: string;
  dailyBudgetUsd: string;
  monthlyBudgetUsd: string;
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return translateError(error.message);
  if (error instanceof Error) return translateError(error.message);
  return translateError("Something went wrong");
}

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

function draftFromOverview(overview: UsageOverviewResponse): BudgetDraft {
  return {
    maxStepsPerRun: String(overview.budget.maxStepsPerRun),
    maxCostPerRunUsd: String(overview.budget.maxCostPerRunUsd),
    dailyBudgetUsd: String(overview.budget.dailyBudgetUsd),
    monthlyBudgetUsd: String(overview.budget.monthlyBudgetUsd),
  };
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
        "rounded-2xl border bg-white/75 p-4 backdrop-blur dark:bg-white/[0.03]",
        exceeded
          ? "border-amber-300/80 dark:border-amber-500/30"
          : "border-zinc-200/80 dark:border-white/[0.08]",
      )}
    >
      <div className="flex items-start gap-2">
        <div>
          <h2 className="text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
            {title}
          </h2>
          <p className="mt-0.5 text-[11.5px] text-zinc-400 dark:text-zinc-500">
            {subtitle}
          </p>
        </div>
        <span
          className={cn(
            "ml-auto inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-medium",
            exceeded
              ? "border-amber-300/80 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
              : "border-emerald-200/70 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
          )}
        >
          {t(exceeded ? "Hard stop reached" : "Within budget")}
        </span>
      </div>

      <div className="mt-3 flex items-baseline gap-2">
        <span className="font-mono text-[22px] font-semibold tracking-[-0.03em] text-zinc-950 dark:text-white">
          {formatUsd(spentUsd)}
        </span>
        <span className="text-[12px] text-zinc-400 dark:text-zinc-500">
          {t("of")} {formatUsd(limitUsd)}
        </span>
        <span className="ml-auto font-mono text-[11.5px] text-zinc-500 dark:text-zinc-400">
          {formatPercent(ratio)}
        </span>
      </div>

      <div
        role="progressbar"
        aria-label={title}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="mt-2.5 h-2 overflow-hidden rounded-full bg-zinc-200/70 dark:bg-white/[0.08]"
      >
        <div
          style={{ width: `${percent}%` }}
          className={cn(
            "h-full rounded-full transition-all duration-500",
            exceeded
              ? "bg-amber-500"
              : "bg-gradient-to-r from-violet-500 via-fuchsia-500 to-emerald-400",
          )}
        />
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-zinc-500 dark:text-zinc-400">
        <span>{t("{count} input tokens", { count: formatTokens(inputTokens) })}</span>
        <span>{t("{count} output tokens", { count: formatTokens(outputTokens) })}</span>
        <span>{t("{count} calls", { count: calls })}</span>
      </div>
    </div>
  );
}

export function UsageView() {
  const { t } = useI18n();
  const [overview, setOverview] = useState<UsageOverviewResponse | null>(null);
  const [draft, setDraft] = useState<BudgetDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await api.usageOverview();
      setOverview(next);
      setDraft(draftFromOverview(next));
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveBudgets = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft || saving) return;
    const maxStepsPerRun = Number(draft.maxStepsPerRun);
    const maxCostPerRunUsd = Number(draft.maxCostPerRunUsd);
    const dailyBudgetUsd = Number(draft.dailyBudgetUsd);
    const monthlyBudgetUsd = Number(draft.monthlyBudgetUsd);
    if (
      !Number.isInteger(maxStepsPerRun) ||
      maxStepsPerRun < 1 ||
      !Number.isFinite(maxCostPerRunUsd) ||
      maxCostPerRunUsd < 0 ||
      !Number.isFinite(dailyBudgetUsd) ||
      dailyBudgetUsd < 0 ||
      !Number.isFinite(monthlyBudgetUsd) ||
      monthlyBudgetUsd < 0
    ) {
      setNotice({
        kind: "error",
        text: t("Enter valid positive thresholds for steps and non-negative USD budgets."),
      });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      await api.updateUsageBudgets({
        maxStepsPerRun,
        maxCostPerRunUsd,
        dailyBudgetUsd,
        monthlyBudgetUsd,
      });
      await load();
      setNotice({ kind: "ok", text: t("Budget thresholds saved.") });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-5xl items-center gap-3 px-5 py-16 text-sm text-zinc-500 sm:px-8 dark:text-zinc-400">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-800 dark:border-zinc-700 dark:border-t-zinc-200" />
        {t("Loading usage and budgets…")}
      </div>
    );
  }

  if (!overview || !draft) {
    return (
      <div className="mx-auto w-full max-w-5xl px-5 py-16 sm:px-8">
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300"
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
        <div className="absolute left-1/2 top-[-260px] h-[460px] w-[700px] -translate-x-1/2 rounded-full bg-gradient-to-br from-violet-200/35 via-fuchsia-100/20 to-transparent blur-3xl dark:from-violet-700/12 dark:via-fuchsia-800/8" />
      </div>

      <div className="animate-fade-up relative mx-auto w-full max-w-5xl px-5 pb-16 pt-10 sm:px-8 sm:pt-14">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400 dark:text-zinc-500">
          {t("Self-hosted metering")}
        </p>
        <h1 className="mt-2 text-[30px] font-semibold tracking-[-0.035em] text-zinc-950 sm:text-[36px] dark:text-white">
          {t("Token usage & budget guardrails")}
        </h1>
        <p className="mt-3 max-w-2xl text-[14.5px] leading-7 text-zinc-500 dark:text-zinc-400">
          {t("Every cloud model call — reasoning, browser vision, Memory distillation and embeddings — is metered in the Control Plane with an estimated cost. Hard ceilings stop the next model call before spend can run away.")}
        </p>

        {notice ? (
          <div
            role={notice.kind === "error" ? "alert" : "status"}
            data-testid="usage-notice"
            className={cn(
              "mt-5 flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-[13px] leading-5",
              notice.kind === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300"
                : "border-red-200 bg-red-50 text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300",
            )}
          >
            {notice.kind === "ok" ? (
              <Check className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{t(notice.text)}</span>
          </div>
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

        <section
          aria-label={t("All-time totals")}
          className="mt-4 grid gap-3 sm:grid-cols-4"
        >
          <div className="rounded-2xl border border-zinc-200/80 bg-white/75 p-4 backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400 dark:text-zinc-500">
              <TrendingUp className="h-3.5 w-3.5" />
              {t("Estimated spend")}
            </div>
            <p className="mt-2 font-mono text-[20px] font-semibold text-zinc-950 dark:text-white">
              {formatUsd(overview.totals.costUsd)}
            </p>
          </div>
          <div className="rounded-2xl border border-zinc-200/80 bg-white/75 p-4 backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]">
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400 dark:text-zinc-500">
              {t("Total calls")}
            </div>
            <p className="mt-2 font-mono text-[20px] font-semibold text-zinc-950 dark:text-white">
              {formatTokens(overview.totals.calls)}
            </p>
          </div>
          <div className="rounded-2xl border border-zinc-200/80 bg-white/75 p-4 backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]">
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400 dark:text-zinc-500">
              {t("Input tokens")}
            </div>
            <p className="mt-2 font-mono text-[20px] font-semibold text-zinc-950 dark:text-white">
              {formatTokens(overview.totals.inputTokens)}
            </p>
          </div>
          <div className="rounded-2xl border border-zinc-200/80 bg-white/75 p-4 backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]">
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400 dark:text-zinc-500">
              {t("Output tokens")}
            </div>
            <p className="mt-2 font-mono text-[20px] font-semibold text-zinc-950 dark:text-white">
              {formatTokens(overview.totals.outputTokens)}
            </p>
          </div>
        </section>

        <section className="mt-9" aria-labelledby="budget-settings-heading">
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-zinc-400" />
            <h2
              id="budget-settings-heading"
              className="text-[13px] font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400"
            >
              {t("Hard budget thresholds")}
            </h2>
          </div>
          <form
            data-testid="usage-budget-form"
            onSubmit={(event) => void handleSaveBudgets(event)}
            className="mt-3 rounded-2xl border border-zinc-200/80 bg-white/75 p-4 backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]"
          >
            <div className="grid gap-3 sm:grid-cols-4">
              <label className="block text-[12px] font-medium text-zinc-600 dark:text-zinc-300">
                {t("Max steps per Run")}
                <Input
                  data-testid="budget-max-steps"
                  type="number"
                  min={1}
                  step={1}
                  value={draft.maxStepsPerRun}
                  disabled={saving}
                  onChange={(event) =>
                    setDraft({ ...draft, maxStepsPerRun: event.target.value })
                  }
                  className="mt-1.5 h-10 rounded-xl font-mono text-[13px]"
                />
              </label>
              <label className="block text-[12px] font-medium text-zinc-600 dark:text-zinc-300">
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
              <label className="block text-[12px] font-medium text-zinc-600 dark:text-zinc-300">
                {t("Daily budget (USD)")}
                <Input
                  data-testid="budget-daily"
                  type="number"
                  min={0}
                  step="0.000001"
                  value={draft.dailyBudgetUsd}
                  disabled={saving}
                  onChange={(event) =>
                    setDraft({ ...draft, dailyBudgetUsd: event.target.value })
                  }
                  className="mt-1.5 h-10 rounded-xl font-mono text-[13px]"
                />
              </label>
              <label className="block text-[12px] font-medium text-zinc-600 dark:text-zinc-300">
                {t("Monthly budget (USD)")}
                <Input
                  data-testid="budget-monthly"
                  type="number"
                  min={0}
                  step="0.000001"
                  value={draft.monthlyBudgetUsd}
                  disabled={saving}
                  onChange={(event) =>
                    setDraft({ ...draft, monthlyBudgetUsd: event.target.value })
                  }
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
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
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
                <RefreshCw className="h-3.5 w-3.5" />
                {t("Refresh")}
              </Button>
              <span className="text-[11.5px] text-zinc-400 dark:text-zinc-500">
                {t("Ceilings are enforced in the Control Plane and cannot be changed from inside the Sandbox.")}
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
                  className="flex items-center gap-3 border-b border-zinc-100 px-3 py-2 text-[12px] last:border-0 dark:border-white/[0.05]"
                >
                  <span className="font-mono text-zinc-700 dark:text-zinc-200">
                    {row.date}
                  </span>
                  <span className="text-zinc-400 dark:text-zinc-500">
                    {t("{count} calls", { count: row.calls })} ·{" "}
                    {t("{count} tokens", { count: formatTokens(row.inputTokens + row.outputTokens) })}
                  </span>
                  <span className="ml-auto font-mono text-zinc-700 dark:text-zinc-200">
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
                  className="flex items-center gap-3 border-b border-zinc-100 px-3 py-2 text-[12px] last:border-0 dark:border-white/[0.05]"
                >
                  <span className="min-w-0 flex-1 truncate font-mono text-zinc-700 dark:text-zinc-200">
                    {row.provider}/{row.model}
                  </span>
                  <span className="shrink-0 text-zinc-400 dark:text-zinc-500">
                    {t("{count} calls", { count: row.calls })} ·{" "}
                    {t("{count} tokens", { count: formatTokens(row.inputTokens + row.outputTokens) })}
                  </span>
                  <span className="shrink-0 font-mono text-zinc-700 dark:text-zinc-200">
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
                  className="flex items-center gap-3 border-b border-zinc-100 px-3 py-2 text-[12px] last:border-0 dark:border-white/[0.05]"
                >
                  <span className="min-w-0 flex-1 truncate text-zinc-700 dark:text-zinc-200">
                    {row.threadTitle ??
                      (row.threadId === "main" ? t("Main Chat") : row.threadId ?? t("Unattributed"))}
                  </span>
                  <span className="shrink-0 text-zinc-400 dark:text-zinc-500">
                    {t("{count} calls", { count: row.calls })} ·{" "}
                    {t("{count} tokens", { count: formatTokens(row.inputTokens + row.outputTokens) })}
                  </span>
                  <span className="shrink-0 font-mono text-zinc-700 dark:text-zinc-200">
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
                  className="flex items-center gap-3 border-b border-zinc-100 px-3 py-2 text-[12px] last:border-0 dark:border-white/[0.05]"
                >
                  <span className="min-w-0 flex-1 truncate font-mono text-zinc-700 dark:text-zinc-200">
                    {row.routineId}
                  </span>
                  <span className="shrink-0 text-zinc-400 dark:text-zinc-500">
                    {t("{count} calls", { count: row.calls })} ·{" "}
                    {t("{count} tokens", { count: formatTokens(row.inputTokens + row.outputTokens) })}
                  </span>
                  <span className="shrink-0 font-mono text-zinc-700 dark:text-zinc-200">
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
                  className="flex items-center gap-3 border-b border-zinc-100 px-3 py-2 text-[12px] last:border-0 dark:border-white/[0.05]"
                >
                  <span className="capitalize text-zinc-700 dark:text-zinc-200">
                    {t(row.role)}
                  </span>
                  <span className="text-zinc-400 dark:text-zinc-500">
                    {t("{count} calls", { count: row.calls })} ·{" "}
                    {t("{count} tokens", { count: formatTokens(row.inputTokens + row.outputTokens) })}
                  </span>
                  <span className="ml-auto font-mono text-zinc-700 dark:text-zinc-200">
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
      className="min-w-0 rounded-2xl border border-zinc-200/80 bg-white/75 backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]"
    >
      <div className="border-b border-zinc-100 px-3 py-2.5 dark:border-white/[0.06]">
        <h2 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
          {title}
        </h2>
      </div>
      <div className="muse-scrollbar max-h-72 overflow-y-auto">{children}</div>
    </div>
  );
}

function EmptyRow({ text }: { text: string }) {
  return (
    <p className="px-3 py-4 text-[12px] text-zinc-400 dark:text-zinc-500">
      {text}
    </p>
  );
}
