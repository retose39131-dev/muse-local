import { useEffect, useRef } from "react";
import { ChevronRight, UserRound } from "lucide-react";
import { useGeneralSettings } from "../../hooks/use-general-settings";
import { useOwnerSettings } from "../../hooks/use-owner-settings";
import { useSearchSettings } from "../../hooks/use-search-settings";
import { useI18n } from "../../lib/i18n";
import { buildOwnerTimezoneOptions } from "../../lib/schedule";
import type { AccentColor, Theme } from "../../lib/theme";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { PasskeySettingsPanel } from "../views/passkey-settings-panel";
import { AppearanceLanguageCard } from "./appearance-language-card";
import { OwnerTimezoneCard } from "./owner-timezone-card";
import { SearchSettingsCard } from "./search-settings-card";
import { UsageBudgetCard } from "./usage-budget-card";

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
  const usageRef = useRef<HTMLElement | null>(null);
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
  const search = useSearchSettings();
  const owner = useOwnerSettings();
  const timezoneOptions = buildOwnerTimezoneOptions(
    owner.settings?.timezone ?? owner.timezoneDraft,
  );

  useEffect(() => {
    if (!focusUsageSignal) return;
    usageRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focusUsageSignal]);

  return (
    <div data-testid="settings-general-panel" className="flex flex-col gap-7">
      <Card variant="grouped" className="p-2">
        <Button
          type="button"
          variant="ghost"
          data-testid="general-owner-account-jump"
          onClick={() => {
            document
              .querySelector('[data-testid="passkey-settings-panel"]')
              ?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
          className="h-auto w-full justify-start gap-3 rounded-xl px-2 py-2 text-left whitespace-normal"
        >
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-fill-primary text-text-primary shadow-sm">
            <UserRound className="size-[18px]" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold text-text-primary">
              {t("Owner account")}
            </span>
            <span className="mt-0.5 block text-[12px] text-text-secondary">
              {t("Passkeys, account security and personal data")}
            </span>
          </span>
          <ChevronRight
            data-icon="inline-end"
            className="text-text-tertiary"
            aria-hidden="true"
          />
        </Button>
      </Card>

      <UsageBudgetCard
        overview={overview}
        draft={draft}
        loading={loading}
        saving={saving}
        notice={notice}
        containerRef={usageRef}
        onDraftChange={setDraft}
        onSaveBudgets={handleSaveBudgets}
      />

      <AppearanceLanguageCard
        locale={locale}
        onSelectLocale={handleLocale}
        theme={theme}
        onSetTheme={onSetTheme}
        accent={accent}
        onSetAccent={onSetAccent}
      />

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
