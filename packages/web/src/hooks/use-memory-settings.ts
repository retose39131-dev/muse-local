import { useCallback, useEffect, useRef, useState } from "react";
import {
  EMBEDDING_MODEL_DEFAULTS,
  type MemorySettingsResponse,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";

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
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const providersLoadSeqRef = useRef(0);
  const busyRef = useRef<"toggle" | "embedding" | null>(null);

  const apply = useCallback((next: MemorySettingsResponse) => {
    setSettings(next);
    setProvider(next.embedding.provider ?? "");
    setModel(next.embedding.model ?? "");
  }, []);

  const load = useCallback(async () => {
    const requestId = ++loadSeqRef.current;
    const providersRequestId = ++providersLoadSeqRef.current;
    try {
      const [next, modelSettings] = await Promise.all([
        api.memorySettings(),
        api.modelSettings(),
      ]);
      if (!mountedRef.current) return;
      if (providersRequestId === providersLoadSeqRef.current) {
        setEmbeddingProviders(
          modelSettings.providers
            .filter((item) => item.supportsEmbedding)
            .map((item) => item.id),
        );
      }
      if (requestId !== loadSeqRef.current) return;
      apply(next);
      setNotice(null);
    } catch (error) {
      if (!mountedRef.current || requestId !== loadSeqRef.current) return;
      setNotice({ kind: "error", text: translateError(errorMessage(error)) });
    } finally {
      if (mountedRef.current && requestId === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [apply]);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
      providersLoadSeqRef.current += 1;
    };
  }, [load]);

  const handleToggleAuto = useCallback(async () => {
    if (!settings || busyRef.current !== null) return;
    busyRef.current = "toggle";
    setBusy("toggle");
    setNotice(null);
    try {
      const next = await api.updateMemorySettings({
        autoExtract: !settings.autoExtract,
      });
      if (!mountedRef.current) return;
      loadSeqRef.current += 1;
      setLoading(false);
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
      if (mountedRef.current) {
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      }
    } finally {
      busyRef.current = null;
      if (mountedRef.current) setBusy(null);
    }
  }, [apply, settings, t]);

  const handleSaveEmbedding = useCallback(async () => {
    if (busyRef.current !== null) return;
    busyRef.current = "embedding";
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
      if (!mountedRef.current) return;
      loadSeqRef.current += 1;
      setLoading(false);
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
      if (mountedRef.current) {
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      }
    } finally {
      busyRef.current = null;
      if (mountedRef.current) setBusy(null);
    }
  }, [apply, model, provider, t]);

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
