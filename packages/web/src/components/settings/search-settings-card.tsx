import { CheckCircle2, Save } from "lucide-react";
import type {
  SearchKeyStatus,
  SearchProvider,
  SearchSettingsResponse,
} from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import type { SearchSettingsNotice } from "../../hooks/use-search-settings";
import { SettingsGroup, SettingsSelectRow } from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { Separator } from "../ui/separator";
import { Spinner } from "../ui/spinner";

export const SEARCH_PROVIDER_LABELS: Record<SearchProvider, string> = {
  duckduckgo: "DuckDuckGo",
  tavily: "Tavily",
  brave: "Brave Search",
  searxng: "SearXNG",
};

export const SEARCH_PROVIDER_ORDER: SearchProvider[] = [
  "duckduckgo",
  "tavily",
  "brave",
  "searxng",
];

export interface SearchSettingsCardProps {
  settings: SearchSettingsResponse | null;
  keysStatus: { tavily: SearchKeyStatus; brave: SearchKeyStatus } | null;
  provider: SearchProvider;
  searxngUrl: string;
  apiKeyDraft: string;
  clearApiKey?: boolean;
  loading: boolean;
  saving: boolean;
  testing: boolean;
  notice: SearchSettingsNotice | null;
  onProviderChange: (provider: SearchProvider) => void;
  onSearxngUrlChange: (value: string) => void;
  onApiKeyDraftChange: (value: string) => void;
  onClearApiKeyChange?: (next: boolean) => void;
  onSave: () => void;
  onTest: () => void;
}

/**
 * Pure presentational Search settings card: provider choice, optional
 * SearXNG endpoint or Vault API key, save and connection test actions.
 */
export function SearchSettingsCard({
  settings,
  keysStatus,
  provider,
  searxngUrl,
  apiKeyDraft,
  clearApiKey = false,
  loading,
  saving,
  testing,
  notice,
  onProviderChange,
  onSearxngUrlChange,
  onApiKeyDraftChange,
  onClearApiKeyChange,
  onSave,
  onTest,
}: SearchSettingsCardProps) {
  const { t } = useI18n();
  const needsApiKey = provider === "tavily" || provider === "brave";
  const activeKey = needsApiKey ? keysStatus?.[provider] : null;
  const configured = settings?.configured ?? false;
  const busy = saving || testing;
  const clearKeyDisabled = busy || apiKeyDraft.trim().length > 0;
  const providerDescription =
    provider === "duckduckgo"
      ? t("No API key needed")
      : provider === "searxng"
        ? t(
            "Point Muse at your self-hosted SearXNG instance; no API key is required.",
          )
        : t("Search keys are encrypted in the Vault and never enter the Sandbox.");

  return (
    <SettingsGroup
      testId="search-settings-card"
      label={t("Web search")}
      action={
        <Badge
          data-testid="search-settings-status"
          tone={configured ? "success" : "warning"}
        >
          {configured ? t("Configured") : t("Not configured")}
        </Badge>
      }
      footer={t(
        "Muse can search the public web through Sentinel. DuckDuckGo works out of the box without an API key; optionally configure Tavily, Brave or a self-hosted SearXNG endpoint.",
      )}
    >
      {loading ? (
        <div className="flex items-center gap-2 px-3 py-3 text-footnote text-text-secondary">
          <Spinner size="sm" />
          {t("Loading…")}
        </div>
      ) : (
        <div className="flex flex-col">
          <SettingsSelectRow
            id="search-provider"
            testId="search-provider"
            label={t("Search engine")}
            description={providerDescription}
            value={provider}
            disabled={busy}
            options={SEARCH_PROVIDER_ORDER.map((option) => ({
              value: option,
              label: SEARCH_PROVIDER_LABELS[option],
            }))}
            onValueChange={(value) =>
              onProviderChange(value as SearchProvider)
            }
          />

          {provider === "searxng" ? (
            <>
              <Separator className="mx-3 w-auto" />
              <div className="px-3 py-2.5">
                <Field disabled={busy}>
                  <FieldLabel htmlFor="search-searxng-url">
                    {t("SearXNG endpoint")}
                  </FieldLabel>
                  <Input
                    id="search-searxng-url"
                    data-testid="search-searxng-url"
                    value={searxngUrl}
                    disabled={busy}
                    onChange={(event) => onSearxngUrlChange(event.target.value)}
                    placeholder={t(
                      "SearXNG endpoint URL (for example https://search.example.com)",
                    )}
                    className="bg-fill-primary font-mono text-footnote"
                  />
                  <FieldDescription>{t("No API key needed")}</FieldDescription>
                </Field>
              </div>
            </>
          ) : null}

          {needsApiKey ? (
            <>
              <Separator className="mx-3 w-auto" />
              <div className="px-3 py-2.5">
                <Field disabled={busy}>
                  <FieldLabel htmlFor="search-api-key">
                    {t("Vault API key")}
                  </FieldLabel>
                  <Input
                    id="search-api-key"
                    data-testid="search-api-key"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    value={apiKeyDraft}
                    disabled={busy}
                    onChange={(event) =>
                      onApiKeyDraftChange(event.target.value)
                    }
                    placeholder={
                      activeKey?.configured
                        ? t("Leave blank to keep the stored key")
                        : t("Paste {provider} API key", {
                            provider: SEARCH_PROVIDER_LABELS[provider],
                          })
                    }
                    className="bg-fill-primary font-mono text-footnote"
                  />
                  <FieldDescription>
                    {activeKey?.configured
                      ? `${t("Key stored in Vault")} · ${activeKey.apiKeyMasked ?? ""} — ${t("Leave blank to keep the stored key")}`
                      : t("Not configured")}
                  </FieldDescription>
                  {activeKey?.configured ? (
                    <Field
                      orientation="horizontal"
                      disabled={clearKeyDisabled}
                      className="mt-1 gap-1.5"
                    >
                      <Checkbox
                        id="search-clear-api-key"
                        testId="search-clear-api-key"
                        checked={clearApiKey}
                        disabled={clearKeyDisabled}
                        onCheckedChange={(next) => onClearApiKeyChange?.(next)}
                        ariaLabel={t("Clear saved API key")}
                      />
                      <FieldLabel
                        htmlFor="search-clear-api-key"
                        className={cn(
                          "text-caption-1 font-normal text-text-secondary",
                          clearKeyDisabled
                            ? "cursor-not-allowed opacity-60"
                            : "cursor-pointer",
                        )}
                      >
                        {t("Clear saved API key")}
                      </FieldLabel>
                    </Field>
                  ) : null}
                </Field>
              </div>
            </>
          ) : null}

          <Separator className="mx-3 w-auto" />
          <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
            <Button
              type="button"
              size="sm"
              data-testid="search-settings-save"
              aria-busy={saving}
              disabled={busy}
              onClick={onSave}
            >
              {saving ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Save data-icon="inline-start" aria-hidden="true" />
              )}
              {t("Save search settings")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="search-settings-test"
              aria-busy={testing}
              disabled={busy}
              onClick={onTest}
            >
              {testing ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <CheckCircle2 data-icon="inline-start" aria-hidden="true" />
              )}
              {t("Test connection")}
            </Button>
          </div>

          {notice ? (
            <div className="px-3 pb-2.5">
              <AlertBanner tone={notice.kind} testId="search-settings-notice">
                {notice.text}
              </AlertBanner>
            </div>
          ) : null}
        </div>
      )}
    </SettingsGroup>
  );
}
