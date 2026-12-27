import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  MODEL_ROLES,
  MODEL_ROLE_LABELS,
  type CustomProviderProtocol,
  type ModelRole,
  type ModelSettingsResponse,
  type ProviderStatus,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";

export type RouteDraft = { provider: string; model: string };

function defaultRouteDrafts(
  settings: ModelSettingsResponse,
): Record<ModelRole, RouteDraft> {
  const fallbackProvider =
    settings.providers.find((provider) => provider.configured) ??
    settings.providers[0];
  const result = {} as Record<ModelRole, RouteDraft>;
  for (const role of MODEL_ROLES) {
    const route = settings.routes[role];
    if (route.provider && route.model) {
      result[role] = { provider: route.provider, model: route.model };
    } else {
      result[role] = {
        provider: fallbackProvider?.id ?? "anthropic",
        model:
          fallbackProvider?.defaultModel ??
          fallbackProvider?.models[0] ??
          "",
      };
    }
  }
  return result;
}

function parseHeadersInput(raw: string): Record<string, string> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{")) {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(translateError("Headers JSON must be an object"));
    }
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value !== "string") {
        throw new Error(
          translateError("Header {key} must be a string", { key }),
        );
      }
      result[key] = value;
    }
    return result;
  }
  const result: Record<string, string> = {};
  for (const line of trimmed.split("\n")) {
    const separator = line.indexOf(":");
    if (separator === -1) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (key) result[key] = value;
  }
  return result;
}

export function useModelProviders() {
  const { t, setLocale } = useI18n();
  const [settings, setSettings] = useState<ModelSettingsResponse | null>(null);
  const [routeDrafts, setRouteDrafts] = useState<
    Record<ModelRole, RouteDraft> | null
  >(null);
  const [customModelDrafts, setCustomModelDrafts] = useState<
    Record<ModelRole, string>
  >({ reasoning: "", vision: "", memory: "" });
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [busyRoute, setBusyRoute] = useState<ModelRole | null>(null);
  const [notice, setNotice] = useState<
    { kind: "ok" | "error"; text: string } | null
  >(null);

  const [editingProviderId, setEditingProviderId] = useState<string | null>(
    null,
  );
  const [customName, setCustomName] = useState("");
  const [customProtocol, setCustomProtocol] =
    useState<CustomProviderProtocol>("openai-compatible");
  const [customBaseUrl, setCustomBaseUrl] = useState("");
  const [customApiKey, setCustomApiKey] = useState("");
  const [customHeaders, setCustomHeaders] = useState("");
  const [customBusy, setCustomBusy] = useState<string | null>(null);
  const [modelDrafts, setModelDrafts] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const next = await api.modelSettings();
      setSettings(next);
      setRouteDrafts(defaultRouteDrafts(next));
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleLocale = useCallback(
    (nextLocale: "zh-CN" | "en") => {
      setLocale(nextLocale);
      void api
        .updateAssistantProfile({ locale: nextLocale })
        .catch(() => undefined);
    },
    [setLocale],
  );

  const handleSaveKey = useCallback(
    async (providerId: string) => {
      const apiKey = keyDrafts[providerId]?.trim() ?? "";
      if (!apiKey) {
        setNotice({
          kind: "error",
          text: t("Enter an API key before saving."),
        });
        return;
      }
      setBusyProvider(providerId);
      setNotice(null);
      try {
        const result = await api.saveProviderKey(providerId, apiKey);
        setKeyDrafts((current) => ({ ...current, [providerId]: "" }));
        await load();
        setNotice({
          kind: "ok",
          text: t("{provider} key encrypted into the Vault.", {
            provider: result.provider.label,
          }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusyProvider(null);
      }
    },
    [keyDrafts, load, t],
  );

  const handleDeleteKey = useCallback(
    async (providerId: string) => {
      setBusyProvider(providerId);
      setNotice(null);
      try {
        const result = await api.deleteProviderKey(providerId);
        await load();
        setNotice({
          kind: "ok",
          text: t("{provider} key removed from the Vault.", {
            provider: result.provider.label,
          }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusyProvider(null);
      }
    },
    [load, t],
  );

  const handleSaveRoute = useCallback(
    async (role: ModelRole) => {
      const draft = routeDrafts?.[role];
      if (!draft) return;
      const model = customModelDrafts[role]?.trim() || draft.model;
      if (!model) {
        setNotice({ kind: "error", text: t("Enter or choose a model ID.") });
        return;
      }
      setBusyRoute(role);
      setNotice(null);
      try {
        await api.saveModelRoute(role, draft.provider, model);
        setCustomModelDrafts((current) => ({ ...current, [role]: "" }));
        await load();
        setNotice({
          kind: "ok",
          text: t("{role} model route saved.", {
            role: t(MODEL_ROLE_LABELS[role]),
          }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusyRoute(null);
      }
    },
    [customModelDrafts, load, routeDrafts, t],
  );

  const resetCustomForm = useCallback(() => {
    setEditingProviderId(null);
    setCustomName("");
    setCustomProtocol("openai-compatible");
    setCustomBaseUrl("");
    setCustomApiKey("");
    setCustomHeaders("");
  }, []);

  const beginEditCustom = useCallback((provider: ProviderStatus) => {
    setEditingProviderId(provider.id);
    setCustomName(provider.label);
    setCustomProtocol(
      provider.protocol === "anthropic-compatible"
        ? "anthropic-compatible"
        : "openai-compatible",
    );
    setCustomBaseUrl(provider.baseUrl ?? "");
    setCustomApiKey("");
    setCustomHeaders("");
    setNotice(null);
  }, []);

  const handleCustomSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (customBusy) return;
      const name = customName.trim();
      const baseUrl = customBaseUrl.trim();
      if (!name || (!editingProviderId && (!baseUrl || !customApiKey.trim()))) {
        setNotice({
          kind: "error",
          text: t(
            editingProviderId
              ? "Provider name is required."
              : "Name, Base URL and API key are required.",
          ),
        });
        return;
      }
      let headers: Record<string, string> = {};
      try {
        headers = parseHeadersInput(customHeaders);
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
        return;
      }
      setCustomBusy("save");
      setNotice(null);
      try {
        if (editingProviderId) {
          const update: Parameters<typeof api.updateCustomProvider>[1] = {
            name,
            protocol: customProtocol,
            baseUrl,
          };
          if (customApiKey.trim()) update.apiKey = customApiKey.trim();
          if (customHeaders.trim()) update.headers = headers;
          else update.headers = null;
          const result = await api.updateCustomProvider(
            editingProviderId,
            update,
          );
          await load();
          resetCustomForm();
          setNotice({
            kind: "ok",
            text: t('Custom provider "{name}" updated.', {
              name: result.provider.label,
            }),
          });
        } else {
          const result = await api.createCustomProvider({
            name,
            protocol: customProtocol,
            baseUrl,
            apiKey: customApiKey.trim(),
            ...(customHeaders.trim() ? { headers } : {}),
          });
          await load();
          resetCustomForm();
          setNotice({
            kind: "ok",
            text: t('Custom provider "{name}" added.', {
              name: result.provider.label,
            }),
          });
        }
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setCustomBusy(null);
      }
    },
    [
      customApiKey,
      customBaseUrl,
      customBusy,
      customHeaders,
      customName,
      customProtocol,
      editingProviderId,
      load,
      resetCustomForm,
      t,
    ],
  );

  const handleCustomTest = useCallback(
    async (provider: ProviderStatus) => {
      if (customBusy) return;
      setCustomBusy(`test:${provider.id}`);
      setNotice(null);
      try {
        const result = await api.testProvider(provider.id);
        setNotice({
          kind: result.ok ? "ok" : "error",
          text: result.ok
            ? t('Connection test succeeded for "{name}" ({latency}ms).', {
                name: provider.label,
                latency: result.latencyMs,
              })
            : t('Connection test failed for "{name}": {detail}', {
                name: provider.label,
                detail: result.detail
                  ? translateError(result.detail)
                  : t("unknown error"),
              }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setCustomBusy(null);
      }
    },
    [customBusy, t],
  );

  const handleCustomFetchModels = useCallback(
    async (provider: ProviderStatus) => {
      if (customBusy) return;
      setCustomBusy(`fetch:${provider.id}`);
      setNotice(null);
      try {
        const result = await api.fetchProviderModels(provider.id);
        for (const model of result.models) {
          await api.addProviderModel(provider.id, model);
        }
        await load();
        setNotice({
          kind: "ok",
          text: t("Fetched {count} models for {provider}.", {
            count: result.models.length,
            provider: provider.label,
          }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setCustomBusy(null);
      }
    },
    [customBusy, load, t],
  );

  const handleCustomDelete = useCallback(
    async (provider: ProviderStatus) => {
      if (customBusy) return;
      setCustomBusy(`delete:${provider.id}`);
      setNotice(null);
      try {
        await api.deleteProvider(provider.id);
        if (editingProviderId === provider.id) resetCustomForm();
        await load();
        setNotice({
          kind: "ok",
          text: t('Custom provider "{name}" deleted.', {
            name: provider.label,
          }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setCustomBusy(null);
      }
    },
    [customBusy, editingProviderId, load, resetCustomForm, t],
  );

  const handleAddModel = useCallback(
    async (provider: ProviderStatus) => {
      if (customBusy) return;
      const model = (modelDrafts[provider.id] ?? "").trim();
      if (!model) return;
      setCustomBusy(`model:${provider.id}`);
      setNotice(null);
      try {
        await api.addProviderModel(provider.id, model);
        setModelDrafts((current) => ({ ...current, [provider.id]: "" }));
        await load();
        setNotice({
          kind: "ok",
          text: t('Model "{model}" added to {provider}.', {
            model,
            provider: provider.label,
          }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setCustomBusy(null);
      }
    },
    [customBusy, load, modelDrafts, t],
  );

  const handleRemoveModel = useCallback(
    async (provider: ProviderStatus, model: string) => {
      if (customBusy) return;
      setCustomBusy(`model:${provider.id}`);
      setNotice(null);
      try {
        await api.removeProviderModel(provider.id, model);
        await load();
        setNotice({
          kind: "ok",
          text: t('Model "{model}" removed from {provider}.', {
            model,
            provider: provider.label,
          }),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setCustomBusy(null);
      }
    },
    [customBusy, load, t],
  );

  return {
    settings,
    routeDrafts,
    setRouteDrafts,
    customModelDrafts,
    setCustomModelDrafts,
    keyDrafts,
    setKeyDrafts,
    loading,
    busyProvider,
    busyRoute,
    notice,
    editingProviderId,
    customName,
    setCustomName,
    customProtocol,
    setCustomProtocol,
    customBaseUrl,
    setCustomBaseUrl,
    customApiKey,
    setCustomApiKey,
    customHeaders,
    setCustomHeaders,
    customBusy,
    modelDrafts,
    setModelDrafts,
    handleLocale,
    handleSaveKey,
    handleDeleteKey,
    handleSaveRoute,
    resetCustomForm,
    beginEditCustom,
    handleCustomSubmit,
    handleCustomTest,
    handleCustomFetchModels,
    handleCustomDelete,
    handleAddModel,
    handleRemoveModel,
  };
}

export type ModelProvidersController = ReturnType<typeof useModelProviders>;
