import { useEffect, useRef } from "react";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { ColorSwatchPicker } from "../ui/color-swatch-picker";
import { SegmentedControl } from "../ui/segmented-control";
import { Progress } from "../ui/progress";
import { ChevronRight, Globe2, Moon, Monitor, Save, Sun, UserRound } from "lucide-react";
import { useGeneralSettings } from "../../hooks/use-general-settings";
import { useOwnerSettings } from "../../hooks/use-owner-settings";
import { buildOwnerTimezoneOptions } from "../../lib/schedule";
import { useSearchSettings } from "../../hooks/use-search-settings";
import { useI18n } from "../../lib/i18n";
import { ACCENT_OPTIONS, type AccentColor, type Theme } from "../../lib/theme";
import { cn } from "../../lib/utils";
import { PasskeySettingsPanel } from "../views/passkey-settings-panel";
import { OwnerTimezoneCard } from "./owner-timezone-card";
import { SearchSettingsCard } from "./search-settings-card";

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
  focusUsageSignal = 0,
}: {
  theme: Theme;
  onSetTheme: (theme: Theme) => void;
  accent: AccentColor;
  onSetAccent: (accent: AccentColor) => void;
  focusUsageSignal?: number;
}) {
  const { t, locale } = useI18n();
  const usageRef = useRef<HTMLDivElement | null>(null);
  const { overview, draft, setDraft, loading, saving, notice, handleLocale, handleSaveBudgets } =
    useGeneralSettings();
  const search = useSearchSettings();
  const owner = useOwnerSettings();
  const timezoneOptions = buildOwnerTimezoneOptions(owner.settings?.timezone ?? owner.timezoneDraft);

  useEffect(() => {
    if (!focusUsageSignal) return;
    usageRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focusUsageSignal]);

  const todayPercent = Math.max(0, Math.min(100, Math.round((overview?.today.ratio ?? 0) * 100)));
  const monthPercent = Math.max(0, Math.min(100, Math.round((overview?.month.ratio ?? 0) * 100)));

  return (
    <div data-testid="settings-general-panel" className="flex flex-col gap-7">
      <section className="rounded-2xl bg-fill-secondary p-4">
        <button
          type="button"
          onClick={() => {
            document
              .querySelector('[data-testid="passkey-settings-panel"]')
              ?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
          className="flex w-full items-center gap-3 text-left"
        >
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-fill-primary text-text-primary shadow-sm">
            <UserRound className="size-[18px]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold text-text-primary">
              {t("Owner account")}
            </span>
            <span className="mt-0.5 block text-[12px] text-text-secondary">
              {t("Passkeys, account security and personal data")}
            </span>
          </span>
          <ChevronRight className="size-4 text-text-tertiary" />
        </button>
      </section>

      <section>
        <h3 className="mb-2 px-1 text-[12px] font-medium text-text-secondary">
          {t("Usage & budget")}
        </h3>
        <div ref={usageRef} data-testid="usage-dashboard" className="rounded-2xl bg-fill-secondary p-4">
          {loading || !overview ? (
            <p className="text-[12.5px] text-text-tertiary">{t("Loading usage and budgets…")}</p>
          ) : (
            <>
              <div
                data-testid="usage-budget-today"
                data-exceeded={overview.today.exceeded ? "true" : "false"}
              >
                <div className="flex items-center gap-2">
                  <span className="text-[13.5px] font-semibold text-text-primary">
                    {t("Today's plan")}
                  </span>
                  <Badge tone={overview.today.exceeded ? "warning" : "success"}>
                    {overview.today.exceeded ? t("Budget exceeded") : t("Within budget")}
                  </Badge>
                  <span className="ml-auto text-[12px] text-text-secondary">
                    {t("Used {percent}%", { percent: todayPercent })}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-text-tertiary">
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
                  className="mt-2"
                />
              </div>

              <div
                data-testid="usage-budget-month"
                data-exceeded={overview.month.exceeded ? "true" : "false"}
                className="mt-5"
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
                <p className="mt-0.5 text-[11px] text-text-tertiary">
                  {t("Month · {month}", { month: overview.month.month })} ·{" "}
                  {t("{count} calls", { count: overview.totals.calls })}
                </p>
                <Progress
                  value={monthPercent}
                  label={t("Monthly usage")}
                  tone={overview.month.exceeded ? "warning" : "default"}
                  className="mt-2"
                />
              </div>

              <div className="mt-4 border-t border-fill-divider pt-3">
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
                      <span className="ml-auto font-mono">{formatUsd(row.costUsd)}</span>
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
                    <p className="text-[11px] text-text-tertiary">{t("No usage recorded yet.")}</p>
                  ) : null}
                </div>
              </div>

              {draft ? (
                <form
                  data-testid="usage-budget-form"
                  onSubmit={(event) => void handleSaveBudgets(event)}
                  className="mt-4 border-t border-fill-divider pt-3"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-[10.5px] font-medium text-text-secondary">
                      {t("Max steps per Run")}
                      <input
                        data-testid="budget-max-steps"
                        type="number"
                        min={1}
                        step={1}
                        value={draft.maxStepsPerRun}
                        disabled={saving}
                        onChange={(event) =>
                          setDraft({ ...draft, maxStepsPerRun: event.target.value })
                        }
                        className="mt-1 h-8 w-full rounded-lg border border-fill-divider bg-fill-primary px-2.5 font-mono text-[12px] text-text-primary outline-none focus:border-accent"
                      />
                    </label>
                    <label className="block text-[10.5px] font-medium text-text-secondary">
                      {t("Max cost per Run (USD)")}
                      <input
                        data-testid="budget-max-cost-run"
                        type="number"
                        min={0}
                        step="0.000001"
                        value={draft.maxCostPerRunUsd}
                        disabled={saving}
                        onChange={(event) =>
                          setDraft({ ...draft, maxCostPerRunUsd: event.target.value })
                        }
                        className="mt-1 h-8 w-full rounded-lg border border-fill-divider bg-fill-primary px-2.5 font-mono text-[12px] text-text-primary outline-none focus:border-accent"
                      />
                    </label>
                    <label className="block text-[10.5px] font-medium text-text-secondary">
                      {t("Daily budget (USD)")}
                      <input
                        data-testid="budget-daily"
                        type="number"
                        min={0}
                        step="0.000001"
                        value={draft.dailyBudgetUsd}
                        disabled={saving}
                        onChange={(event) =>
                          setDraft({ ...draft, dailyBudgetUsd: event.target.value })
                        }
                        className="mt-1 h-8 w-full rounded-lg border border-fill-divider bg-fill-primary px-2.5 font-mono text-[12px] text-text-primary outline-none focus:border-accent"
                      />
                    </label>
                    <label className="block text-[10.5px] font-medium text-text-secondary">
                      {t("Monthly budget (USD)")}
                      <input
                        data-testid="budget-monthly"
                        type="number"
                        min={0}
                        step="0.000001"
                        value={draft.monthlyBudgetUsd}
                        disabled={saving}
                        onChange={(event) =>
                          setDraft({ ...draft, monthlyBudgetUsd: event.target.value })
                        }
                        className="mt-1 h-8 w-full rounded-lg border border-fill-divider bg-fill-primary px-2.5 font-mono text-[12px] text-text-primary outline-none focus:border-accent"
                      />
                    </label>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      data-testid="budget-save"
                      disabled={saving}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3.5 text-[11.5px] font-semibold text-white transition hover:bg-accent-hover disabled:opacity-50"
                    >
                      <Save className="size-3.5" />
                      {t("Save thresholds")}
                    </button>
                    <span className="text-[10.5px] text-text-tertiary">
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

      <section className="rounded-2xl bg-fill-secondary p-4">
        <div className="flex items-center gap-2">
          <Globe2 className="size-4 text-text-secondary" />
          <h3 className="text-[13.5px] font-semibold text-text-primary">{t("Language")}</h3>
          <div className="ml-auto flex rounded-full bg-fill-primary p-0.5 shadow-sm">
            <button
              type="button"
              data-testid="settings-language-zh"
              aria-pressed={locale === "zh-CN"}
              onClick={() => handleLocale("zh-CN")}
              className={cn(
                "rounded-full px-3 py-1 text-[11.5px] font-medium transition",
                locale === "zh-CN" ? "bg-text-primary text-fill-primary" : "text-text-secondary",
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
                locale === "en" ? "bg-text-primary text-fill-primary" : "text-text-secondary",
              )}
            >
              {t("English")}
            </button>
          </div>
        </div>
      </section>

      <section>
        <h3 className="mb-2 px-1 text-[12px] font-medium text-text-secondary">{t("Appearance")}</h3>
        <div className="rounded-2xl bg-fill-secondary p-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[13.5px] font-semibold text-text-primary">{t("Mode")}</span>
            <SegmentedControl
              className="ml-auto w-[118px]"
              iconOnly
              ariaLabel={t("Theme")}
              value={theme}
              onChange={onSetTheme}
              options={[
                {
                  id: "light",
                  icon: Sun,
                  ariaLabel: t("Light mode"),
                  testId: "settings-theme-light",
                },
                {
                  id: "dark",
                  icon: Moon,
                  ariaLabel: t("Dark mode"),
                  testId: "settings-theme-dark",
                },
                {
                  id: "system",
                  icon: Monitor,
                  ariaLabel: t("Follow system"),
                  testId: "settings-theme-system",
                },
              ]}
            />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className="text-[13.5px] font-semibold text-text-primary">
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
                color: option.swatch,
                testId: `accent-${option.id}`,
              }))}
            />
          </div>
        </div>
      </section>

      <OwnerTimezoneCard
        timezone={owner.settings?.timezone ?? owner.timezoneDraft}
        timezoneDraft={owner.timezoneDraft}
        timezoneOptions={timezoneOptions}
        loading={owner.loading}
        saving={owner.saving}
        notice={owner.notice}
        onTimezoneDraftChange={owner.setTimezoneDraft}
        onSubmit={() => void owner.handleSave()}
      />

      <SearchSettingsCard
        settings={search.settings}
        keysStatus={search.keysStatus}
        provider={search.provider}
        searxngUrl={search.searxngUrl}
        apiKeyDraft={search.apiKeyDraft}
        clearApiKey={search.clearApiKey}
        loading={search.loading}
        saving={search.saving}
        testing={search.testing}
        notice={search.notice}
        onProviderChange={search.setProvider}
        onSearxngUrlChange={search.setSearxngUrl}
        onApiKeyDraftChange={search.setApiKeyDraft}
        onClearApiKeyChange={search.setClearApiKey}
        onSave={() => void search.save()}
        onTest={() => void search.testConnection()}
      />

      <PasskeySettingsPanel />
    </div>
  );
}
