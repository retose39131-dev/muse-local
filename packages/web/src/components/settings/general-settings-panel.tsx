import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { ColorSwatchPicker } from "../ui/color-swatch-picker";
import { SegmentedControl } from "../ui/segmented-control";
import {
  ChevronRight,
  Globe2,
  Moon,
  Monitor,
  Save,
  Sun,
  UserRound,
} from "lucide-react";
import { useGeneralSettings } from "../../hooks/use-general-settings";
import { useI18n } from "../../lib/i18n";
import { ACCENT_OPTIONS, type AccentColor, type Theme } from "../../lib/theme";
import { cn } from "../../lib/utils";
import { PasskeySettingsPanel } from "../views/passkey-settings-panel";

function formatUsd(value: number): string {
  if (value === 0) return "$0.00";
  if (Math.abs(value) < 0.01) return `$${value.toFixed(6)}`;
  return `$${value.toFixed(4)}`;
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
  const { t, locale } = useI18n();
  const {
    overview,
    draft,
    setDraft,
    loading,
    saving,
    notice,
    handleLocale,
    handleSaveBudgets,
  } = useGeneralSettings();

  const todayPercent = Math.max(0, Math.min(100, Math.round((overview?.today.ratio ?? 0) * 100)));
  const monthPercent = Math.max(0, Math.min(100, Math.round((overview?.month.ratio ?? 0) * 100)));

  return (
    <div data-testid="settings-general-panel" className="flex flex-col gap-7">
      <section className="rounded-2xl bg-[var(--fill-secondary)] p-4 dark:bg-white/[0.06]">
        <button
          type="button"
          onClick={() => {
            document
              .querySelector('[data-testid="passkey-settings-panel"]')
              ?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
          className="flex w-full items-center gap-3 text-left"
        >
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-white text-[var(--text-primary)] shadow-sm dark:bg-white/10 dark:text-zinc-100">
            <UserRound className="size-[18px]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold text-[var(--text-primary)] dark:text-zinc-100">
              {t("Owner account")}
            </span>
            <span className="mt-0.5 block text-[12px] text-[var(--text-secondary)] dark:text-zinc-400">
              {t("Passkeys, account security and personal data")}
            </span>
          </span>
          <ChevronRight className="size-4 text-[var(--text-tertiary)]" />
        </button>
      </section>

      <section>
        <h3 className="mb-2 px-1 text-[12px] font-medium text-[var(--text-secondary)] dark:text-zinc-400">
          {t("Usage & budget")}
        </h3>
        <div
          data-testid="usage-dashboard"
          className="rounded-2xl bg-[var(--fill-secondary)] p-4 dark:bg-white/[0.06]"
        >
          {loading || !overview ? (
            <p className="text-[12.5px] text-[var(--text-tertiary)]">{t("Loading usage and budgets…")}</p>
          ) : (
            <>
              <div
                data-testid="usage-budget-today"
                data-exceeded={overview.today.exceeded ? "true" : "false"}
              >
                <div className="flex items-center gap-2">
                  <span className="text-[13.5px] font-semibold text-[var(--text-primary)] dark:text-zinc-100">
                    {t("Today's plan")}
                  </span>
                  <Badge tone={overview.today.exceeded ? "warning" : "success"}>
                    {overview.today.exceeded ? t("Budget exceeded") : t("Within budget")}
                  </Badge>
                  <span className="ml-auto text-[12px] text-[var(--text-secondary)] dark:text-zinc-400">
                    {t("Used {percent}%", { percent: todayPercent })}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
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
                  className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--fill-divider)] dark:bg-white/10"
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
                  <span className="text-[13.5px] font-semibold text-[var(--text-primary)] dark:text-zinc-100">
                    {t("Monthly usage")}
                  </span>
                  <span className="ml-auto text-[12px] text-[var(--text-secondary)] dark:text-zinc-400">
                    {t("Used {percent}% ({spent} of {limit})", {
                      percent: monthPercent,
                      spent: formatUsd(overview.month.costUsd),
                      limit: formatUsd(overview.month.limitUsd),
                    })}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                  {t("Month · {month}", { month: overview.month.month })} ·{" "}
                  {t("{count} calls", { count: overview.totals.calls })}
                </p>
                <div
                  role="progressbar"
                  aria-label={t("Monthly usage")}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={monthPercent}
                  className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--fill-divider)] dark:bg-white/10"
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

              <div className="mt-4 border-t border-[var(--fill-divider)] pt-3 dark:border-white/10">
                <div className="flex flex-col gap-1.5">
                  {overview.byDay.slice(0, 3).map((row) => (
                    <div
                      key={row.date}
                      data-testid="usage-by-day-row"
                      data-date={row.date}
                      className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] dark:text-zinc-400"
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
                      className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] dark:text-zinc-400"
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
                      className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] dark:text-zinc-400"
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
                    <p className="text-[11px] text-[var(--text-tertiary)]">{t("No usage recorded yet.")}</p>
                  ) : null}
                </div>
              </div>

              {draft ? (
                <form
                  data-testid="usage-budget-form"
                  onSubmit={(event) => void handleSaveBudgets(event)}
                  className="mt-4 border-t border-[var(--fill-divider)] pt-3 dark:border-white/10"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-[10.5px] font-medium text-[var(--text-secondary)]">
                      {t("Max steps per Run")}
                      <input
                        data-testid="budget-max-steps"
                        type="number"
                        min={1}
                        step={1}
                        value={draft.maxStepsPerRun}
                        disabled={saving}
                        onChange={(event) => setDraft({ ...draft, maxStepsPerRun: event.target.value })}
                        className="mt-1 h-8 w-full rounded-lg border border-transparent bg-white px-2.5 font-mono text-[12px] text-[var(--text-primary)] outline-none ring-1 ring-black/[0.04] focus:border-[var(--accent)] dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </label>
                    <label className="block text-[10.5px] font-medium text-[var(--text-secondary)]">
                      {t("Max cost per Run (USD)")}
                      <input
                        data-testid="budget-max-cost-run"
                        type="number"
                        min={0}
                        step="0.000001"
                        value={draft.maxCostPerRunUsd}
                        disabled={saving}
                        onChange={(event) => setDraft({ ...draft, maxCostPerRunUsd: event.target.value })}
                        className="mt-1 h-8 w-full rounded-lg border border-transparent bg-white px-2.5 font-mono text-[12px] text-[var(--text-primary)] outline-none ring-1 ring-black/[0.04] focus:border-[var(--accent)] dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </label>
                    <label className="block text-[10.5px] font-medium text-[var(--text-secondary)]">
                      {t("Daily budget (USD)")}
                      <input
                        data-testid="budget-daily"
                        type="number"
                        min={0}
                        step="0.000001"
                        value={draft.dailyBudgetUsd}
                        disabled={saving}
                        onChange={(event) => setDraft({ ...draft, dailyBudgetUsd: event.target.value })}
                        className="mt-1 h-8 w-full rounded-lg border border-transparent bg-white px-2.5 font-mono text-[12px] text-[var(--text-primary)] outline-none ring-1 ring-black/[0.04] focus:border-[var(--accent)] dark:bg-zinc-900 dark:text-zinc-100"
                      />
                    </label>
                    <label className="block text-[10.5px] font-medium text-[var(--text-secondary)]">
                      {t("Monthly budget (USD)")}
                      <input
                        data-testid="budget-monthly"
                        type="number"
                        min={0}
                        step="0.000001"
                        value={draft.monthlyBudgetUsd}
                        disabled={saving}
                        onChange={(event) => setDraft({ ...draft, monthlyBudgetUsd: event.target.value })}
                        className="mt-1 h-8 w-full rounded-lg border border-transparent bg-white px-2.5 font-mono text-[12px] text-[var(--text-primary)] outline-none ring-1 ring-black/[0.04] focus:border-[var(--accent)] dark:bg-zinc-900 dark:text-zinc-100"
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
                      <Save className="size-3.5" />
                      {t("Save thresholds")}
                    </button>
                    <span className="text-[10.5px] text-[var(--text-tertiary)]">
                      {t("Enforced in the Control Plane.")}
                    </span>
                  </div>
                </form>
              ) : null}
              {notice ? (
        <AlertBanner tone={notice.kind} testId="usage-notice">
          {notice.text}
        </AlertBanner>
      ) : null}
            </>
          )}
        </div>
      </section>

      <section className="rounded-2xl bg-[var(--fill-secondary)] p-4 dark:bg-white/[0.06]">
        <div className="flex items-center gap-2">
          <Globe2 className="size-4 text-[var(--text-secondary)]" />
          <h3 className="text-[13.5px] font-semibold text-[var(--text-primary)] dark:text-zinc-100">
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
                  ? "bg-[var(--text-primary)] text-white dark:bg-white dark:text-zinc-950"
                  : "text-[var(--text-secondary)]",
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
                  ? "bg-[var(--text-primary)] text-white dark:bg-white dark:text-zinc-950"
                  : "text-[var(--text-secondary)]",
              )}
            >
              {t("English")}
            </button>
          </div>
        </div>
      </section>

      <section>
        <h3 className="mb-2 px-1 text-[12px] font-medium text-[var(--text-secondary)] dark:text-zinc-400">
          {t("Appearance")}
        </h3>
        <div className="rounded-2xl bg-[var(--fill-secondary)] p-4 dark:bg-white/[0.06]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[13.5px] font-semibold text-[var(--text-primary)] dark:text-zinc-100">
              {t("Mode")}
            </span>
            <SegmentedControl
              className="ml-auto w-[118px]"
              iconOnly
              ariaLabel={t("Theme")}
              value={theme}
              onChange={onSetTheme}
              options={[
                { id: "light", icon: Sun, ariaLabel: t("Light mode"), testId: "settings-theme-light" },
                { id: "dark", icon: Moon, ariaLabel: t("Dark mode"), testId: "settings-theme-dark" },
                { id: "system", icon: Monitor, ariaLabel: t("Follow system"), testId: "settings-theme-system" },
              ]}
            />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className="text-[13.5px] font-semibold text-[var(--text-primary)] dark:text-zinc-100">
              {t("Accent color")}
            </span>
            <ColorSwatchPicker
              className="ml-auto"
              ariaLabel={t("Accent color")}
              value={accent}
              onValueChange={(value) => onSetAccent(value as AccentColor)}
              colors={ACCENT_OPTIONS.map((option) => ({
                value: option.id,
                label: t(option.label),
                color: option.main,
                testId: `accent-${option.id}`,
              }))}
            />
          </div>
        </div>
      </section>

      <PasskeySettingsPanel />
    </div>
  );
}
