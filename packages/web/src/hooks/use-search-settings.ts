import { useCallback, useEffect, useRef, useState } from "react";
import type {
  SearchKeyStatus,
  SearchProvider,
  SearchSettingsResponse,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";
import {
  buildSearchSettingsUpdateRequest,
  isSearchSettingsDraftDirty,
} from "../lib/search-settings-draft";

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
  clearApiKey: boolean;
  setClearApiKey: (value: boolean) => void;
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
  const [apiKeyDraft, setApiKeyDraftState] = useState("");
  const [clearApiKey, setClearApiKeyState] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState<SearchSettingsNotice | null>(null);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const busyRef = useRef<"save" | "test" | null>(null);

  const load = useCallback(async () => {
    const requestId = ++loadSeqRef.current;
    try {
      const result = await api.searchSettings();
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      setSettings(result);
      setProviderState(result.provider);
      setSearxngUrlState(result.searxngUrl ?? "");
      setNotice(null);
    } catch (error) {
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      setNotice({ kind: "error", text: translateError(errorMessage(error)) });
    } finally {
      if (mountedRef.current && requestId === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, [load]);

  const setProvider = useCallback((next: SearchProvider) => {
    setProviderState(next);
    setApiKeyDraftState("");
    setClearApiKeyState(false);
    setNotice(null);
  }, []);

  const setSearxngUrl = useCallback((value: string) => {
    setSearxngUrlState(value);
  }, []);

  const setApiKeyDraft = useCallback((value: string) => {
    setApiKeyDraftState(value);
    if (value.trim().length > 0) setClearApiKeyState(false);
  }, []);

  const setClearApiKey = useCallback((value: boolean) => {
    setClearApiKeyState(value);
  }, []);

  const save = useCallback(async () => {
    if (busyRef.current !== null) return;
    busyRef.current = "save";
    setSaving(true);
    setNotice(null);
    try {
      const draft = { provider, searxngUrl, apiKeyDraft, clearApiKey };
      const result = await api.updateSearchSettings(
        buildSearchSettingsUpdateRequest(draft),
      );
      if (!mountedRef.current) return;
      loadSeqRef.current += 1;
      setLoading(false);
      setSettings(result);
      setProviderState(result.provider);
      setSearxngUrlState(result.searxngUrl ?? "");
      setApiKeyDraftState("");
      setClearApiKeyState(false);
      setNotice({ kind: "ok", text: t("Search settings saved.") });
    } catch (error) {
      if (mountedRef.current) {
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      }
    } finally {
      busyRef.current = null;
      if (mountedRef.current) setSaving(false);
    }
  }, [apiKeyDraft, clearApiKey, provider, searxngUrl, t]);

  const testConnection = useCallback(async () => {
    if (busyRef.current !== null) return;
    busyRef.current = "test";
    setTesting(true);
    setNotice(null);
    try {
      const draft = { provider, searxngUrl, apiKeyDraft, clearApiKey };
      if (isSearchSettingsDraftDirty(draft, settings)) {
        const saved = await api.updateSearchSettings(
          buildSearchSettingsUpdateRequest(draft),
        );
        if (!mountedRef.current) return;
        loadSeqRef.current += 1;
        setLoading(false);
        setSettings(saved);
        setProviderState(saved.provider);
        setSearxngUrlState(saved.searxngUrl ?? "");
        setApiKeyDraftState("");
        setClearApiKeyState(false);
      }
      const result = await api.testSearchSettings({ provider });
      if (!mountedRef.current) return;
      setClearApiKeyState(false);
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
      if (mountedRef.current) {
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      }
    } finally {
      busyRef.current = null;
      if (mountedRef.current) setTesting(false);
    }
  }, [apiKeyDraft, clearApiKey, provider, searxngUrl, settings, t]);

  return {
    settings,
    keysStatus: settings?.keys ?? null,
    provider,
    setProvider,
    searxngUrl,
    setSearxngUrl,
    apiKeyDraft,
    setApiKeyDraft,
    clearApiKey,
    setClearApiKey,
    loading,
    saving,
    testing,
    notice,
    save,
    testConnection,
  };
}
