import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { CustomProviderProtocol, ProviderStatus } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";
import {
  buildCustomProviderCreateRequest,
  buildCustomProviderUpdateRequest,
  validateCustomProviderDraft,
} from "../lib/model-providers-draft";

export type ModelSettingsNotice = {
  kind: "ok" | "error";
  text: string;
} | null;

export function useCustomModelProviders({
  load,
  setNotice,
}: {
  load: () => Promise<boolean>;
  setNotice: (notice: ModelSettingsNotice) => void;
}) {
  const { t } = useI18n();
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const [editingProviderId, setEditingProviderId] = useState<string | null>(
    null,
  );
  const [customName, setCustomName] = useState("");
  const [customProtocol, setCustomProtocol] =
    useState<CustomProviderProtocol>("openai-compatible");
  const [customBaseUrl, setCustomBaseUrl] = useState("");
  const [customApiKey, setCustomApiKey] = useState("");
  const [customHeaders, setCustomHeadersState] = useState("");
  const [editingHeaderNames, setEditingHeaderNames] = useState<string[]>([]);
  const [clearCustomHeaders, setClearCustomHeaders] = useState(false);
  const [customBusy, setCustomBusy] = useState<string | null>(null);
  const [modelDrafts, setModelDrafts] = useState<Record<string, string>>({});

  const setCustomHeaders = useCallback((value: string) => {
    setCustomHeadersState(value);
    if (value.trim().length > 0) setClearCustomHeaders(false);
  }, []);

  const resetCustomForm = useCallback(() => {
    setEditingProviderId(null);
    setCustomName("");
    setCustomProtocol("openai-compatible");
    setCustomBaseUrl("");
    setCustomApiKey("");
    setCustomHeadersState("");
    setEditingHeaderNames([]);
    setClearCustomHeaders(false);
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
    setCustomHeadersState("");
    setEditingHeaderNames(provider.headerNames);
    setClearCustomHeaders(false);
    setNotice(null);
  }, [setNotice]);

  const handleCustomSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (customBusy) return;
      const validation = validateCustomProviderDraft(
        {
          editingProviderId,
          name: customName,
          baseUrl: customBaseUrl,
          apiKey: customApiKey,
          headersInput: customHeaders,
          clearHeaders: clearCustomHeaders,
        },
        t,
      );
      if (!validation.ok) {
        setNotice({ kind: "error", text: validation.errorText });
        return;
      }
      setCustomBusy("save");
      setNotice(null);
      try {
        if (editingProviderId) {
          const result = await api.updateCustomProvider(
            editingProviderId,
            buildCustomProviderUpdateRequest(validation, customProtocol),
          );
          if (!mountedRef.current) return;
          const loaded = await load();
          if (!mountedRef.current) return;
          resetCustomForm();
          if (loaded) {
            setNotice({
              kind: "ok",
              text: t('Custom provider "{name}" updated.', {
                name: result.provider.label,
              }),
            });
          }
        } else {
          const result = await api.createCustomProvider(
            buildCustomProviderCreateRequest(validation, customProtocol),
          );
          if (!mountedRef.current) return;
          const loaded = await load();
          if (!mountedRef.current) return;
          resetCustomForm();
          if (loaded) {
            setNotice({
              kind: "ok",
              text: t('Custom provider "{name}" added.', {
                name: result.provider.label,
              }),
            });
          }
        }
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: errorMessage(error) });
        }
      } finally {
        if (mountedRef.current) setCustomBusy(null);
      }
    },
    [
      clearCustomHeaders,
      customApiKey,
      customBaseUrl,
      customBusy,
      customHeaders,
      customName,
      customProtocol,
      editingProviderId,
      load,
      resetCustomForm,
      setNotice,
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
        if (!mountedRef.current) return;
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
        if (mountedRef.current) {
          setNotice({ kind: "error", text: errorMessage(error) });
        }
      } finally {
        if (mountedRef.current) setCustomBusy(null);
      }
    },
    [customBusy, setNotice, t],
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
        if (!mountedRef.current) return;
        const loaded = await load();
        if (mountedRef.current && loaded) {
          setNotice({
            kind: "ok",
            text: t("Fetched {count} models for {provider}.", {
              count: result.models.length,
              provider: provider.label,
            }),
          });
        }
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: errorMessage(error) });
        }
      } finally {
        if (mountedRef.current) setCustomBusy(null);
      }
    },
    [customBusy, load, setNotice, t],
  );

  const handleCustomDelete = useCallback(
    async (provider: ProviderStatus) => {
      if (customBusy) return;
      setCustomBusy(`delete:${provider.id}`);
      setNotice(null);
      try {
        await api.deleteProvider(provider.id);
        if (!mountedRef.current) return;
        if (editingProviderId === provider.id) resetCustomForm();
        const loaded = await load();
        if (mountedRef.current && loaded) {
          setNotice({
            kind: "ok",
            text: t('Custom provider "{name}" deleted.', {
              name: provider.label,
            }),
          });
        }
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: errorMessage(error) });
        }
      } finally {
        if (mountedRef.current) setCustomBusy(null);
      }
    },
    [
      customBusy,
      editingProviderId,
      load,
      resetCustomForm,
      setNotice,
      t,
    ],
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
        if (!mountedRef.current) return;
        setModelDrafts((current) => ({ ...current, [provider.id]: "" }));
        const loaded = await load();
        if (mountedRef.current && loaded) {
          setNotice({
            kind: "ok",
            text: t('Model "{model}" added to {provider}.', {
              model,
              provider: provider.label,
            }),
          });
        }
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: errorMessage(error) });
        }
      } finally {
        if (mountedRef.current) setCustomBusy(null);
      }
    },
    [customBusy, load, modelDrafts, setNotice, t],
  );

  const handleRemoveModel = useCallback(
    async (provider: ProviderStatus, model: string) => {
      if (customBusy) return;
      setCustomBusy(`model:${provider.id}`);
      setNotice(null);
      try {
        await api.removeProviderModel(provider.id, model);
        if (!mountedRef.current) return;
        const loaded = await load();
        if (mountedRef.current && loaded) {
          setNotice({
            kind: "ok",
            text: t('Model "{model}" removed from {provider}.', {
              model,
              provider: provider.label,
            }),
          });
        }
      } catch (error) {
        if (mountedRef.current) {
          setNotice({ kind: "error", text: errorMessage(error) });
        }
      } finally {
        if (mountedRef.current) setCustomBusy(null);
      }
    },
    [customBusy, load, setNotice, t],
  );

  return {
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
    editingHeaderNames,
    clearCustomHeaders,
    setClearCustomHeaders,
    customBusy,
    modelDrafts,
    setModelDrafts,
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
