import type { FormEvent } from "react";
import type {
  SearchKeyStatus,
  SearchProvider,
  SearchSettingsResponse,
  UsageOverviewResponse,
} from "@muse/shared";
import type { SearchSettingsNotice } from "../../hooks/use-search-settings";
import type { UsageBudgetDraft } from "../../hooks/use-usage";
import { useI18n } from "../../lib/i18n";
import {
  SettingRow,
  SettingsGroup,
  SettingsSubpageHeader,
} from "../common/setting-row";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";
import { Separator } from "../ui/separator";
import { Skeleton } from "../ui/skeleton";
import { PasskeySettingsPanel } from "../views/passkey-settings-panel";
import { OwnerTimezoneCard } from "./owner-timezone-card";
import {
  SEARCH_PROVIDER_LABELS,
  SearchSettingsCard,
} from "./search-settings-card";
import { UsageBudgetCard } from "./usage-budget-card";
import { UsageSummaryBars } from "./usage-summary-bars";

export type GeneralSubpage = "security" | "budgets" | "timezone" | "search";

export interface GeneralSelfHostedGroupProps {
  timezone: string;
  searchProvider: SearchProvider;
  onOpenTimezone: () => void;
  onOpenSearch: () => void;
}

/** Compact 2-row self-hosted preferences group shown on the General root view. */
export function GeneralSelfHostedGroup({
  timezone,
  searchProvider,
  onOpenTimezone,
  onOpenSearch,
}: GeneralSelfHostedGroupProps) {
  const { t } = useI18n();

  return (
    <SettingsGroup label={t("Self-hosted instance")} divided>
      <SettingRow
        testId="general-open-timezone"
        label={t("Owner timezone")}
        control={
          <Badge
            data-testid="owner-timezone-current"
            tone="neutral"
            className="font-mono"
          >
            {timezone}
          </Badge>
        }
        disclosure="chevron"
        onClick={onOpenTimezone}
      />
      <SettingRow
        testId="general-open-search"
        label={t("Web search")}
        control={
          <span className="text-subheadline text-text-secondary">
            {SEARCH_PROVIDER_LABELS[searchProvider]}
          </span>
        }
        disclosure="chevron"
        onClick={onOpenSearch}
      />
    </SettingsGroup>
  );
}

export interface GeneralUsageSummaryCardProps {
  overview: UsageOverviewResponse | null;
  loading: boolean;
  onOpenBudgets: () => void;
}

/** Calm root Usage summary card with daily/monthly bars and drill-down footer link. */
export function GeneralUsageSummaryCard({
  overview,
  loading,
  onOpenBudgets,
}: GeneralUsageSummaryCardProps) {
  const { t } = useI18n();

  return (
    <SettingsGroup label={t("Usage")} testId="usage-summary">
      {loading ? (
        <div
          role="status"
          aria-busy="true"
          aria-label={t("Loading usage and budgets…")}
          data-testid="usage-summary-loading"
          className="flex flex-col gap-3 px-3 py-2.5"
        >
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-2 w-full rounded-full" />
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-2 w-full rounded-full" />
        </div>
      ) : !overview ? (
        <EmptyState
          testId="usage-summary-unavailable"
          description={t("Unable to load usage overview.")}
          className="py-6"
        />
      ) : (
        <UsageSummaryBars overview={overview} />
      )}
      <Separator className="mx-3 w-auto" />
      <div className="flex items-center px-3 py-2">
        <Button
          type="button"
          variant="link"
          size="sm"
          data-testid="general-open-budgets"
          onClick={onOpenBudgets}
          className="h-auto py-0.5 text-subheadline-medium"
        >
          {t("Manage budgets & breakdown")}
        </Button>
      </div>
    </SettingsGroup>
  );
}

export interface GeneralSettingsSubviewProps {
  subpage: GeneralSubpage;
  onBack: () => void;
  usage: {
    overview: UsageOverviewResponse | null;
    draft: UsageBudgetDraft | null;
    loading: boolean;
    saving: boolean;
    notice: { kind: "ok" | "error"; text: string } | null;
    onDraftChange: (next: UsageBudgetDraft) => void;
    onSaveBudgets: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
  };
  timezone: {
    current: string;
    draft: string;
    options: readonly string[];
    loading: boolean;
    saving: boolean;
    notice: { kind: "ok" | "error"; text: string } | null;
    onDraftChange: (value: string) => void;
    onSubmit: () => void;
  };
  search: {
    settings: SearchSettingsResponse | null;
    keysStatus: { tavily: SearchKeyStatus; brave: SearchKeyStatus } | null;
    provider: SearchProvider;
    searxngUrl: string;
    apiKeyDraft: string;
    clearApiKey: boolean;
    loading: boolean;
    saving: boolean;
    testing: boolean;
    notice: SearchSettingsNotice | null;
    onProviderChange: (provider: SearchProvider) => void;
    onSearxngUrlChange: (value: string) => void;
    onApiKeyDraftChange: (value: string) => void;
    onClearApiKeyChange: (next: boolean) => void;
    onSave: () => void;
    onTest: () => void;
  };
}

const SUBPAGE_TITLES: Record<GeneralSubpage, string> = {
  security: "Owner & security",
  budgets: "Usage limits",
  timezone: "Owner timezone",
  search: "Web search",
};

/** Drill-down subviews for General Settings (security, budgets, timezone, web search). */
export function GeneralSettingsSubview({
  subpage,
  onBack,
  usage,
  timezone,
  search,
}: GeneralSettingsSubviewProps) {
  const { t } = useI18n();

  return (
    <>
      <SettingsSubpageHeader
        title={t(SUBPAGE_TITLES[subpage])}
        backLabel={t("Back")}
        backTestId="general-subpage-back"
        onBack={onBack}
      />

      {subpage === "security" ? <PasskeySettingsPanel /> : null}

      {subpage === "budgets" ? (
        <UsageBudgetCard
          section="limits"
          overview={usage.overview}
          draft={usage.draft}
          loading={usage.loading}
          saving={usage.saving}
          notice={usage.notice}
          onDraftChange={usage.onDraftChange}
          onSaveBudgets={usage.onSaveBudgets}
        />
      ) : null}

      {subpage === "timezone" ? (
        <OwnerTimezoneCard
          timezone={timezone.current}
          timezoneDraft={timezone.draft}
          timezoneOptions={timezone.options}
          loading={timezone.loading}
          saving={timezone.saving}
          notice={timezone.notice}
          onTimezoneDraftChange={timezone.onDraftChange}
          onSubmit={timezone.onSubmit}
        />
      ) : null}

      {subpage === "search" ? (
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
          onProviderChange={search.onProviderChange}
          onSearxngUrlChange={search.onSearxngUrlChange}
          onApiKeyDraftChange={search.onApiKeyDraftChange}
          onClearApiKeyChange={search.onClearApiKeyChange}
          onSave={search.onSave}
          onTest={search.onTest}
        />
      ) : null}
    </>
  );
}
