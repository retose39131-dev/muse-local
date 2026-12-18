import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Check,
  ChevronRight,
  Globe2,
  Moon,
  Monitor,
  Save,
  Sun,
  UserRound,
} from "lucide-react";
import type { UsageOverviewResponse } from "@muse/shared";
import { ApiError, api } from "../../lib/api";
import { translateError, useI18n } from "../../lib/i18n";
import { ACCENT_OPTIONS, type AccentColor, type Theme } from "../../lib/theme";
import { cn } from "../../lib/utils";
import { PasskeySettingsPanel } from "../views/passkey-settings-panel";

interface BudgetDraft {
  maxStepsPerRun: string;
  maxCostPerRunUsd: string;
  dailyBudgetUsd: string;
  monthlyBudgetUsd: string;
}

function draftFrom(overview: UsageOverviewResponse): BudgetDraft {
  return {
    maxStepsPerRun: String(overview.budget.maxStepsPerRun),
    maxCostPerRunUsd: String(overview.budget.maxCostPerRunUsd),
    dailyBudgetUsd: String(overview.budget.dailyBudgetUsd),
    monthlyBudgetUsd: String(overview.budget.monthlyBudgetUsd),
  };
}

function formatUsd(value: number): string {
  if (value === 0) return "$0.00";
  if (Math.abs(value) < 0.01) return `$${value.toFixed(6)}`;
  return `$${value.toFixed(4)}`;
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return translateError(error.message);
  if (error instanceof Error) return translateError(error.message);
  return translateError("Something went wrong");
}

export function GeneralSettingsPanel({
  theme,
  onSetTheme,
  accent,
  onSetAccent,
}: {
  theme: Theme;
  onSetTheme: (theme: Theme) => void;
  accent: AccentColor;
  onSetAccent: (accent: AccentColor) => void;
}) {
  const { t, locale, setLocale } = useI18n();
  const [overview, setOverview] = useState<UsageOverviewResponse | null>(null);
  const [draft, setDraft] = useState<BudgetDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const next = await api.usageOverview();
      setOverview(next);
      setDraft(draftFrom(next));
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleLocale = (next: "zh-CN" | "en") => {
    setLocale(next);
    void api.updateAssistantProfile({ locale: next }).catch(() => undefined);
  };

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

  const todayPercent = Math.max(0, Math.min(100, Math.round((overview?.today.ratio ?? 0) * 100)));
  const monthPercent = Math.max(0, Math.min(100, Math.round((overview?.month.ratio ?? 0) * 100)));

  return (
    <div data-testid="settings-general-panel" className="space-y-7">
      <section className="rounded-2xl bg-[#F3F4F6] p-4 dark:bg-white/[0.06]">
        <button
          type="button"
          onClick={() => {
            document
              .querySelector('[data-testid="passkey-settings-panel"]')
              ?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
          className="flex w-full items-center gap-3 text-left"
        >
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white text-[#111827] shadow-sm dark:bg-white/10 dark:text-zinc-100">
            <UserRound className="h-[18px] w-[18px]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold text-[#111827] dark:text-zinc-100">
              {t("Owner account")}
            </span>
            <span className="mt-0.5 block text-[12px] text-[#6B7280] dark:text-zinc-400">
              {t("Passkeys, account security and personal data")}
            </span>
          </span>
          <ChevronRight className="h-4 w-4 text-[#9CA3AF]" />
        </button>
      </section>

      <section>
        <h3 className="mb-2 px-1 text-[12px] font-medium text-[#6B7280] dark:text-zinc-400">
          {t("Usage & budget")}
        </h3>
        <div
          data-testid="usage-dashboard"
          className="rounded-2xl bg-[#F3F4F6] p-4 dark:bg-white/[0.06]"
        >
          {loading || !overview ? (
            <p className="text-[12.5px] text-[#9CA3AF]">{t("Loading usage and budgets…")}</p>
          ) : (
            <>
              <div
                data-testid="usage-budget-today"
                data-exceeded={overview.today.exceeded ? "true" : "false"}
              >
                <div className="flex items-center gap-2">
                  <span className="text-[13.5px] font-semibold text-[#111827] dark:text-zinc-100">
                    {t("Today's plan")}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[10.5px] font-medium",
                      overview.today.exceeded
                        ? "bg-amber-100 text-amber-700"
                        : "bg-emerald-50 text-emerald-700",
                    )}
                  >
                    {overview.today.exceeded ? t("Budget exceeded") : t("Within budget")}
                  </span>
                  <span className="ml-auto text-[12px] text-[#6B7280] dark:text-zinc-400">
                    {t("Used {percent}%", { percent: todayPercent })}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[#9CA3AF]">
                  {t("Daily reset on {date} · {spent} of {limit}", {
                    date: overview.today.date,
                    spent: formatUsd(overview.today.costUsd),
                    limit: formatUsd(overview.today.limitUsd),
                  })}
                </p>
                <div
                  role="progressbar"
                  aria-label={t("Today usage")}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={todayPercent}
                  className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#E5E7EB] dark:bg-white/10"
                >
                  <div
                    style={{ width: `${todayPercent}%` }}
                    className={cn(
                      "h-full rounded-full transition-all duration-500",
                      overview.today.exceeded ? "bg-amber-500" : "bg-[var(--accent)]",
                    )}
                  />
                </div>
              </div>

              <div
                data-testid="usage-budget-month"
                data-exceeded={overview.month.exceeded ? "true" : "false"}
                className="mt-5"
              >
                <div className="flex items-center gap-2">
                  <span className="text-[13.5px] font-semibold text-[#111827] dark:text-zinc-100">
                    {t("Monthly usage")}
                  </span>
                  <span className="ml-auto text-[12px] text-[#6B7280] dark:text-zinc-400">
                    {t("Used {percent}% ({spent} of {limit})", {
                      percent: monthPercent,
                      spent: formatUsd(overview.month.costUsd),
                      limit: formatUsd(overview.month.limitUsd),
                    })}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[#9CA3AF]">
                  {t("Month · {month}", { month: overview.month.month })} ·{" "}
                  {t("{count} calls", { count: overview.totals.calls })}
                </p>
                <div
                  role="progressbar"
                  aria-label={t("Monthly usage")}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={monthPercent}
                  className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#E5E7EB] dark:bg-white/10"
                >
                  <div
                    style={{ width: `${monthPercent}%` }}
                    className={cn(
                      "h-full rounded-full transition-all duration-500",
                      overview.month.exceeded ? "bg-amber-500" : "bg-[var(--accent)]",
                    )}
                  />
                </div>
              </div>

              <div className="mt-4 border-t border-[#E5E7EB] pt-3 dark:border-white/10">
                <div className="space-y-1.5">
                  {overview.byDay.slice(0, 3).map((row) => (
                    <div
                      key={row.date}
                      data-testid="usage-by-day-row"
                      data-date={row.date}
                      className="flex items-center gap-2 text-[11px] text-[#6B7280] dark:text-zinc-400"
                    >
                      <span className="font-mono">{row.date}</span>
                      <span>
                        {t("{count} calls", { count: row.calls })} ·{" "}
                        {row.inputTokens + row.outputTokens} {t("tokens")}
                      </span>
                      <span className="ml-auto font-mono">{formatUsd(row.costUsd)}</span>
                    </div>
                  ))}
                  {overview.byModel.slice(0, 3).map((row) => (
                    <div
                      key={`${row.provider}:${row.model}`}
                      data-testid="usage-by-model-row"
                      data-model={`${row.provider}/${row.model}`}
                      className="flex items-center gap-2 text-[11px] text-[#6B7280] dark:text-zinc-400"
                    >
                      <span className="min-w-0 flex-1 truncate font-mono">
                        {row.provider}/{row.model}
                      </span>
                      <span>{t("{count} calls", { count: row.calls })}</span>
                      <span className="font-mono">{formatUsd(row.costUsd)}</span>
                    </div>
                  ))}
                  <div data-testid="usage-by-thread" className="space-y-1.5">
                  {overview.byThread.slice(0, 3).map((row) => (
                    <div
                      key={row.threadId ?? "unattributed"}
                      data-testid="usage-by-thread-row"
                      className="flex items-center gap-2 text-[11px] text-[#6B7280] dark:text-zinc-400"
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {row.threadTitle ||
                          (row.threadId === "main" ? t("Main Chat") : t("Unattributed"))}
                      </span>
                      <span>{t("{count} calls", { count: row.calls })}</span>
                      <span className="font-mono">{formatUsd(row.costUsd)}</span>
                    </div>
                  ))}
                  </div>
                  {overview.byDay.length === 0 ? (
                    <p className="text-[11px] text-[#9CA3AF]">{t("No usage recorded yet.")}</p>
                  ) : null}
                </div>
              </div>

              {draft ? (
                <form
                  data-testid="usage-budget-form"
                  onSubmit={(event) => void handleSaveBudgets(event)}
                  className="mt-4 border-t border-[#E5E7EB] pt-3 dark:border-white/10"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-[10.5px] font-medium text-[#6B7280]">
                      {t("Max steps per Run")}
                      <input
                        data-testid="budget-max-steps"
                        type="number"
                        min={1}
                        step={1}
                        value={draft.maxStepsPerRun}
                        disabled={saving}
                        onChange={(event) => setDraft({ ...draft, maxStepsPerRun: event.target.value })}
                        className="mt-1 h-8 w-full rounded-lg border border-transparent bg-white px-2.5 font-mono text-[12px] text-[#111827] outline-none ring-1 ring-black/[0.04] focus:border-[var(--accent)] dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </label>
                    <label className="block text-[10.5px] font-medium text-[#6B7280]">
                      {t("Max cost per Run (USD)")}
                      <input
                        data-testid="budget-max-cost-run"
                        type="number"
                        min={0}
                        step="0.000001"
                        value={draft.maxCostPerRunUsd}
                        disabled={saving}
                        onChange={(event) => setDraft({ ...draft, maxCostPerRunUsd: event.target.value })}
                        className="mt-1 h-8 w-full rounded-lg border border-transparent bg-white px-2.5 font-mono text-[12px] text-[#111827] outline-none ring-1 ring-black/[0.04] focus:border-[var(--accent)] dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </label>
                    <label className="block text-[10.5px] font-medium text-[#6B7280]">
                      {t("Daily budget (USD)")}
                      <input
                        data-testid="budget-daily"
                        type="number"
                        min={0}
                        step="0.000001"
                        value={draft.dailyBudgetUsd}
                        disabled={saving}
                        onChange={(event) => setDraft({ ...draft, dailyBudgetUsd: event.target.value })}
                        className="mt-1 h-8 w-full rounded-lg border border-transparent bg-white px-2.5 font-mono text-[12px] text-[#111827] outline-none ring-1 ring-black/[0.04] focus:border-[var(--accent)] dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </label>
                    <label className="block text-[10.5px] font-medium text-[#6B7280]">
                      {t("Monthly budget (USD)")}
                      <input
                        data-testid="budget-monthly"
                        type="number"
                        min={0}
                        step="0.000001"
                        value={draft.monthlyBudgetUsd}
                        disabled={saving}
                        onChange={(event) => setDraft({ ...draft, monthlyBudgetUsd: event.target.value })}
                        className="mt-1 h-8 w-full rounded-lg border border-transparent bg-white px-2.5 font-mono text-[12px] text-[#111827] outline-none ring-1 ring-black/[0.04] focus:border-[var(--accent)] dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </label>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      data-testid="budget-save"
                      disabled={saving}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-[11.5px] font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {t("Save thresholds")}
                    </button>
                    <span className="text-[10.5px] text-[#9CA3AF]">
                      {t("Enforced in the Control Plane.")}
                    </span>
                  </div>
                </form>
              ) : null}
              {notice ? (
                <p
                  role={notice.kind === "error" ? "alert" : "status"}
                  data-testid="usage-notice"
                  className={cn(
                    "mt-2 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px]",
                    notice.kind === "ok"
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
                      : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300",
                  )}
                >
                  {notice.kind === "ok" ? <Check className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
                  {notice.text}
                </p>
              ) : null}
            </>
          )}
        </div>
      </section>

      <section className="rounded-2xl bg-[#F3F4F6] p-4 dark:bg-white/[0.06]">
        <div className="flex items-center gap-2">
          <Globe2 className="h-4 w-4 text-[#6B7280]" />
          <h3 className="text-[13.5px] font-semibold text-[#111827] dark:text-zinc-100">
            {t("Language")}
          </h3>
          <div className="ml-auto flex rounded-full bg-white p-0.5 shadow-sm dark:bg-white/10">
            <button
              type="button"
              data-testid="settings-language-zh"
              aria-pressed={locale === "zh-CN"}
              onClick={() => handleLocale("zh-CN")}
              className={cn(
                "rounded-full px-3 py-1 text-[11.5px] font-medium transition",
                locale === "zh-CN"
                  ? "bg-[#111827] text-white dark:bg-white dark:text-zinc-950"
                  : "text-[#6B7280]",
              )}
            >
              {t("Chinese")}
            </button>
            <button
              type="button"
              data-testid="settings-language-en"
              aria-pressed={locale === "en"}
              onClick={() => handleLocale("en")}
              className={cn(
                "rounded-full px-3 py-1 text-[11.5px] font-medium transition",
                locale === "en"
                  ? "bg-[#111827] text-white dark:bg-white dark:text-zinc-950"
                  : "text-[#6B7280]",
              )}
            >
              {t("English")}
            </button>
          </div>
        </div>
      </section>

      <section>
        <h3 className="mb-2 px-1 text-[12px] font-medium text-[#6B7280] dark:text-zinc-400">
          {t("Appearance")}
        </h3>
        <div className="rounded-2xl bg-[#F3F4F6] p-4 dark:bg-white/[0.06]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[13.5px] font-semibold text-[#111827] dark:text-zinc-100">
              {t("Mode")}
            </span>
            <div className="ml-auto flex items-center gap-1 rounded-full bg-white p-1 shadow-sm dark:bg-white/10">
              {(
                [
                  { id: "light", icon: Sun, label: t("Light mode") },
                  { id: "dark", icon: Moon, label: t("Dark mode") },
                  { id: "system", icon: Monitor, label: t("Follow system") },
                ] as const
              ).map((option) => {
                const Icon = option.icon;
                const active = theme === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    data-testid={`settings-theme-${option.id}`}
                    aria-pressed={active}
                    aria-label={option.label}
                    title={option.label}
                    onClick={() => onSetTheme(option.id)}
                    className={cn(
                      "inline-flex h-7 w-8 items-center justify-center rounded-full transition",
                      active
                        ? "bg-white text-[#111827] shadow-sm ring-1 ring-black/[0.04] dark:bg-zinc-800 dark:text-white"
                        : "text-[#9CA3AF] hover:text-[#111827]",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </button>
                );
              })}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className="text-[13.5px] font-semibold text-[#111827] dark:text-zinc-100">
              {t("Accent color")}
            </span>
            <div className="ml-auto flex items-center gap-2">
              {ACCENT_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  data-testid={`accent-${option.id}`}
                  aria-label={t(option.label)}
                  aria-pressed={accent === option.id}
                  title={t(option.label)}
                  onClick={() => onSetAccent(option.id)}
                  style={{ backgroundColor: option.main }}
                  className={cn(
                    "h-6 w-6 rounded-full transition",
                    accent === option.id
                      ? "ring-2 ring-offset-2 ring-[#111827] dark:ring-white"
                      : "ring-1 ring-black/10 hover:scale-110",
                  )}
                />
              ))}
            </div>
          </div>
        </div>
      </section>

      <PasskeySettingsPanel />
    </div>
  );
}
