import { useCallback, useEffect, useState } from "react";
import type {
  SearchKeyStatus,
  SearchProvider,
  SearchSettingsResponse,
  SearchSettingsUpdateRequest,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

export interface SearchSettingsNotice {
  kind: "ok" | "error";
  text: string;
}

export interface SearchSettingsController {
  settings: SearchSettingsResponse | null;
  keysStatus: { tavily: SearchKeyStatus; brave: SearchKeyStatus } | null;
  provider: SearchProvider;
  setProvider: (provider: SearchProvider) => void;
  searxngUrl: string;
  setSearxngUrl: (value: string) => void;
  apiKeyDraft: string;
  setApiKeyDraft: (value: string) => void;
  loading: boolean;
  saving: boolean;
  testing: boolean;
  notice: SearchSettingsNotice | null;
  save: () => Promise<void>;
  testConnection: () => Promise<void>;
}

export function useSearchSettings(): SearchSettingsController {
  const { t } = useI18n();
  const [settings, setSettings] = useState<SearchSettingsResponse | null>(null);
  const [provider, setProviderState] = useState<SearchProvider>("duckduckgo");
  const [searxngUrl, setSearxngUrlState] = useState("");
  const [apiKeyDraft, setApiKeyDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState<SearchSettingsNotice | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await api.searchSettings();
      setSettings(result);
      setProviderState(result.provider);
      setSearxngUrlState(result.searxngUrl ?? "");
      setNotice(null);
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const setProvider = useCallback((next: SearchProvider) => {
    setProviderState(next);
    setApiKeyDraft("");
    setNotice(null);
  }, []);

  const setSearxngUrl = useCallback((value: string) => {
    setSearxngUrlState(value);
  }, []);

  const buildUpdateBody = useCallback((): SearchSettingsUpdateRequest => {
    const trimmedUrl = searxngUrl.trim();
    const body: SearchSettingsUpdateRequest = {
      provider,
      searxngUrl: trimmedUrl.length > 0 ? trimmedUrl : null,
    };
    const trimmedKey = apiKeyDraft.trim();
    if (provider === "tavily" && trimmedKey.length > 0) {
      body.tavilyApiKey = trimmedKey;
    }
    if (provider === "brave" && trimmedKey.length > 0) {
      body.braveApiKey = trimmedKey;
    }
    return body;
  }, [apiKeyDraft, provider, searxngUrl]);

  const save = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const result = await api.updateSearchSettings(buildUpdateBody());
      setSettings(result);
      setProviderState(result.provider);
      setSearxngUrlState(result.searxngUrl ?? "");
      setApiKeyDraft("");
      setNotice({ kind: "ok", text: t("Search settings saved.") });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  }, [buildUpdateBody, saving, t]);

  const testConnection = useCallback(async () => {
    if (testing) return;
    setTesting(true);
    setNotice(null);
    try {
      const dirty =
        provider !== settings?.provider ||
        searxngUrl.trim() !== (settings?.searxngUrl ?? "") ||
        apiKeyDraft.trim().length > 0;
      if (dirty) {
        const saved = await api.updateSearchSettings(buildUpdateBody());
        setSettings(saved);
        setProviderState(saved.provider);
        setSearxngUrlState(saved.searxngUrl ?? "");
        setApiKeyDraft("");
      }
      const result = await api.testSearchSettings({ provider });
      if (result.ok) {
        setNotice({
          kind: "ok",
          text: t("Search test succeeded · {count} result(s) in {latency} ms", {
            count: result.resultCount,
            latency: result.latencyMs,
          }),
        });
      } else {
        setNotice({
          kind: "error",
          text: result.detail ?? t("Search test failed"),
        });
      }
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setTesting(false);
    }
  }, [
    apiKeyDraft,
    buildUpdateBody,
    provider,
    searxngUrl,
    settings,
    t,
    testing,
  ]);

  return {
    settings,
    keysStatus: settings?.keys ?? null,
    provider,
    setProvider,
    searxngUrl,
    setSearxngUrl,
    apiKeyDraft,
    setApiKeyDraft,
    loading,
    saving,
    testing,
    notice,
    save,
    testConnection,
  };
}
