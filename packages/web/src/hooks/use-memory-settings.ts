import { useCallback, useEffect, useState } from "react";
import {
  EMBEDDING_MODEL_DEFAULTS,
  type MemorySettingsResponse,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

export function useMemorySettings() {
  const { t } = useI18n();
  const [settings, setSettings] = useState<MemorySettingsResponse | null>(null);
  const [provider, setProvider] = useState("");
  const [embeddingProviders, setEmbeddingProviders] = useState<string[]>([]);
  const [model, setModel] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"toggle" | "embedding" | null>(null);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const apply = useCallback((next: MemorySettingsResponse) => {
    setSettings(next);
    setProvider(next.embedding.provider ?? "");
    setModel(next.embedding.model ?? "");
  }, []);

  const load = useCallback(async () => {
    try {
      const [next, modelSettings] = await Promise.all([
        api.memorySettings(),
        api.modelSettings(),
      ]);
      apply(next);
      setEmbeddingProviders(
        modelSettings.providers
          .filter((item) => item.supportsEmbedding)
          .map((item) => item.id),
      );
      setNotice(null);
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setLoading(false);
    }
  }, [apply]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleToggleAuto = useCallback(async () => {
    if (!settings || busy) return;
    setBusy("toggle");
    setNotice(null);
    try {
      const next = await api.updateMemorySettings({
        autoExtract: !settings.autoExtract,
      });
      apply(next);
      setNotice({
        kind: "ok",
        text: t(
          next.autoExtract
            ? "Automatic Memory extraction enabled."
            : "Automatic Memory extraction disabled.",
        ),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  }, [apply, busy, settings, t]);

  const handleSaveEmbedding = useCallback(async () => {
    if (busy) return;
    setBusy("embedding");
    setNotice(null);
    try {
      const next = await api.updateMemorySettings(
        provider === ""
          ? { embeddingProvider: null, embeddingModel: null }
          : {
              embeddingProvider: provider,
              embeddingModel:
                model.trim() || EMBEDDING_MODEL_DEFAULTS[provider] || "",
            },
      );
      apply(next);
      setNotice({
        kind: "ok",
        text: t(
          next.embedding.configured
            ? "Hybrid FTS5 + vector Memory ranking enabled."
            : "Cloud Memory embeddings disabled; FTS5 full-text search remains active.",
        ),
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  }, [apply, busy, model, provider, t]);

  const selectProvider = useCallback((next: string) => {
    setProvider(next);
    if (next) setModel(EMBEDDING_MODEL_DEFAULTS[next] ?? "");
  }, []);

  return {
    settings,
    provider,
    setProvider,
    selectProvider,
    embeddingProviders,
    model,
    setModel,
    loading,
    busy,
    notice,
    load,
    handleToggleAuto,
    handleSaveEmbedding,
  };
}
