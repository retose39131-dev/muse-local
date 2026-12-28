import { useCallback, useEffect, useState } from "react";
import {
  MODEL_ROLE_LABELS,
  type ModelRole,
  type ModelSettingsResponse,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";
import {
  defaultRouteDrafts,
  resolveRouteSelection,
  type RouteDraft,
} from "../lib/model-providers-draft";
import {
  useCustomModelProviders,
  type ModelSettingsNotice,
} from "./use-custom-model-providers";

export type { RouteDraft };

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
  const [notice, setNotice] = useState<ModelSettingsNotice>(null);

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

  const custom = useCustomModelProviders({ load, setNotice });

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
      const selection = resolveRouteSelection(
        role,
        draft,
        customModelDrafts[role],
      );
      if (!selection) {
        setNotice({ kind: "error", text: t("Enter or choose a model ID.") });
        return;
      }
      setBusyRoute(role);
      setNotice(null);
      try {
        await api.saveModelRoute(
          selection.role,
          selection.provider,
          selection.model,
        );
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
    handleLocale,
    handleSaveKey,
    handleDeleteKey,
    handleSaveRoute,
    ...custom,
  };
}

export type ModelProvidersController = ReturnType<typeof useModelProviders>;
