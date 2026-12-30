import { useEffect, useState } from "react";
import { UserRound } from "lucide-react";
import { useGeneralSettings } from "../../hooks/use-general-settings";
import { useOwnerSettings } from "../../hooks/use-owner-settings";
import { useSearchSettings } from "../../hooks/use-search-settings";
import { useI18n } from "../../lib/i18n";
import { buildOwnerTimezoneOptions } from "../../lib/schedule";
import type { AccentColor, Theme } from "../../lib/theme";
import { SettingRow, SettingsGroup } from "../common/setting-row";
import { AppearanceLanguageCard } from "./appearance-language-card";
import {
  GeneralSelfHostedGroup,
  GeneralSettingsSubview,
  GeneralUsageSummaryCard,
  type GeneralSubpage,
} from "./general-settings-subviews";

export function GeneralSettingsPanel({
  theme, onSetTheme, accent, onSetAccent,
  focusUsageSignal = 0, onFocusUsageHandled,
}: {
  theme: Theme; onSetTheme: (theme: Theme) => void;
  accent: AccentColor; onSetAccent: (accent: AccentColor) => void;
  focusUsageSignal?: number; onFocusUsageHandled?: () => void;
}) {
  const { t, locale } = useI18n();
  const [subpage, setSubpage] = useState<GeneralSubpage | null>(
    focusUsageSignal > 0 ? "budgets" : null,
  );
  const {
    overview, draft, setDraft, loading, saving, notice,
    handleLocale, handleSaveBudgets,
  } = useGeneralSettings();
  const search = useSearchSettings();
  const owner = useOwnerSettings();
  const timezone = owner.settings?.timezone ?? owner.timezoneDraft;
  const timezoneOptions = buildOwnerTimezoneOptions(timezone);

  useEffect(() => {
    if (focusUsageSignal <= 0) return;
    setSubpage("budgets");
    onFocusUsageHandled?.();
  }, [focusUsageSignal, onFocusUsageHandled]);

  return (
    <div data-testid="settings-general-panel" className="flex flex-col gap-5">
      {subpage ? (
        <GeneralSettingsSubview
          subpage={subpage}
          onBack={() => setSubpage(null)}
          usage={{
            overview, draft, loading, saving, notice,
            onDraftChange: setDraft, onSaveBudgets: handleSaveBudgets,
          }}
          timezone={{
            current: timezone, draft: owner.timezoneDraft, options: timezoneOptions,
            loading: owner.loading, saving: owner.saving, notice: owner.notice,
            onDraftChange: owner.setTimezoneDraft, onSubmit: () => void owner.handleSave(),
          }}
          search={{
            settings: search.settings, keysStatus: search.keysStatus, provider: search.provider,
            searxngUrl: search.searxngUrl, apiKeyDraft: search.apiKeyDraft,
            clearApiKey: search.clearApiKey, loading: search.loading, saving: search.saving,
            testing: search.testing, notice: search.notice, onProviderChange: search.setProvider,
            onSearxngUrlChange: search.setSearxngUrl, onApiKeyDraftChange: search.setApiKeyDraft,
            onClearApiKeyChange: search.setClearApiKey,
            onSave: () => void search.save(), onTest: () => void search.testConnection(),
          }}
        />
      ) : (
        <>
          <SettingsGroup>
            <SettingRow
              testId="general-owner-account-jump"
              icon={<UserRound className="size-5 text-text-primary" aria-hidden="true" />}
              label={t("Owner & security")}
              description={t("Passkeys, security & personal details")}
              disclosure="chevron"
              onClick={() => setSubpage("security")}
            />
          </SettingsGroup>
          <GeneralUsageSummaryCard
            overview={overview}
            loading={loading}
            onOpenBudgets={() => setSubpage("budgets")}
          />
          <AppearanceLanguageCard
            locale={locale} onSelectLocale={handleLocale}
            theme={theme} onSetTheme={onSetTheme}
            accent={accent} onSetAccent={onSetAccent}
          />
          <GeneralSelfHostedGroup
            timezone={timezone}
            searchProvider={search.provider}
            onOpenTimezone={() => setSubpage("timezone")}
            onOpenSearch={() => setSubpage("search")}
          />
        </>
      )}
    </div>
  );
}
