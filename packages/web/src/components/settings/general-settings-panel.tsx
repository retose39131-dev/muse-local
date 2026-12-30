import { useEffect, useRef } from "react";
import { UserRound } from "lucide-react";
import { useGeneralSettings } from "../../hooks/use-general-settings";
import { useOwnerSettings } from "../../hooks/use-owner-settings";
import { useSearchSettings } from "../../hooks/use-search-settings";
import { useI18n } from "../../lib/i18n";
import { buildOwnerTimezoneOptions } from "../../lib/schedule";
import type { AccentColor, Theme } from "../../lib/theme";
import { SettingRow, SettingsGroup } from "../common/setting-row";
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
    overview, draft, setDraft, loading, saving, notice,
    handleLocale, handleSaveBudgets,
  } = useGeneralSettings();
  const search = useSearchSettings();
  const owner = useOwnerSettings();
  const timezoneOptions = buildOwnerTimezoneOptions(
    owner.settings?.timezone ?? owner.timezoneDraft,
  );

  useEffect(() => {
    if (focusUsageSignal) usageRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focusUsageSignal]);

  const usageProps = {
    overview, draft, loading, saving, notice,
    onDraftChange: setDraft, onSaveBudgets: handleSaveBudgets,
  };

  return (
    <div data-testid="settings-general-panel" className="flex flex-col gap-5">
      <SettingsGroup>
        <SettingRow
          testId="general-owner-account-jump"
          icon={<UserRound className="size-5 text-text-primary" aria-hidden="true" />}
          label={t("Owner & security")}
          description={t("Passkeys, security & personal details")}
          disclosure="chevron"
          onClick={() =>
            document
              .querySelector('[data-testid="passkey-settings-panel"]')
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        />
      </SettingsGroup>

      <UsageBudgetCard section="summary" containerRef={usageRef} {...usageProps} />

      <AppearanceLanguageCard
        locale={locale} onSelectLocale={handleLocale}
        theme={theme} onSetTheme={onSetTheme}
        accent={accent} onSetAccent={onSetAccent}
      />

      <UsageBudgetCard section="limits" {...usageProps} />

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
