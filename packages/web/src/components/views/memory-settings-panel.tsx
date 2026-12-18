import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Brain,
  Check,
  RefreshCw,
  Save,
} from "lucide-react";
import {
  EMBEDDING_MODEL_DEFAULTS,
  type MemorySettingsResponse,
} from "@muse/shared";
import { ApiError, api } from "../../lib/api";
import { translateError, useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return translateError(error.message);
  if (error instanceof Error) return translateError(error.message);
  return "Something went wrong";
}

export function MemorySettingsPanel() {
  const { t } = useI18n();
  const [settings, setSettings] = useState<MemorySettingsResponse | null>(
    null,
  );
  const [provider, setProvider] = useState<string>("");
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

  const handleToggleAuto = async () => {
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
  };

  const handleSaveEmbedding = async () => {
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
  };

  if (loading) {
    return (
      <section className="mt-10 text-xs text-zinc-400">{t("Loading Memory settings…")}</section>
    );
  }

  if (!settings) {
    return (
      <section className="mt-10 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">
        {notice?.text ?? t("Unable to load Memory settings.")}
      </section>
    );
  }

  return (
    <section
      aria-labelledby="memory-settings-heading"
      data-testid="memory-settings-panel"
      className="mt-10"
    >
      <div className="flex items-center gap-2">
        <Brain className="h-4 w-4 text-zinc-400" />
        <h2
          id="memory-settings-heading"
          className="text-[13px] font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400"
        >
          {t("Memory distillation & embeddings")}
        </h2>
      </div>

      {notice ? (
        <p
          role={notice.kind === "error" ? "alert" : "status"}
          data-testid="memory-settings-notice"
          className={cn(
            "mt-3 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[12.5px]",
            notice.kind === "ok"
              ? "border-emerald-200/80 bg-emerald-50/80 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300"
              : "border-red-200/80 bg-red-50/80 text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300",
          )}
        >
          {notice.kind === "ok" ? (
            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          {t(notice.text)}
        </p>
      ) : null}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-zinc-200/80 bg-white/75 p-4 backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]">
          <h3 className="text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
            {t("Automatic extraction")}
          </h3>
          <p className="mt-1 text-[11.5px] leading-5 text-zinc-500 dark:text-zinc-400">
            {t("After each completed Run, the memory-role model distills durable candidates in the background and dedupes them against existing entries.")}
          </p>
          <div className="mt-3 flex items-center gap-2">
            <span
              data-testid="memory-auto-extract-value"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium",
                settings.autoExtract
                  ? "border-emerald-200/70 bg-emerald-50/80 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300"
                  : "border-zinc-200/80 bg-zinc-100/70 text-zinc-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-400",
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  settings.autoExtract ? "bg-emerald-500" : "bg-zinc-400",
                )}
              />
              {t(settings.autoExtract ? "Enabled" : "Disabled")}
            </span>
            <Button
              type="button"
              size="sm"
              data-testid="memory-auto-extract-toggle"
              disabled={busy !== null}
              onClick={() => void handleToggleAuto()}
              className="ml-auto h-8 rounded-lg"
            >
              {busy === "toggle" ? (
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              {t(settings.autoExtract ? "Disable" : "Enable")}
            </Button>
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-200/80 bg-white/75 p-4 backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]">
          <h3 className="text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
            {t("Cloud embeddings (optional)")}
          </h3>
          <p className="mt-1 text-[11.5px] leading-5 text-zinc-500 dark:text-zinc-400">
            {t("FTS5 full-text retrieval works out of the box. Add an embedding model that shares a configured provider key to enable hybrid FTS5 + vector ranking.")}
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-[120px_1fr]">
            <select
              data-testid="memory-embedding-provider"
              aria-label={t("Memory embedding provider")}
              value={provider}
              disabled={busy !== null}
              onChange={(event) => {
                const next = event.target.value;
                setProvider(next);
                if (next) setModel(EMBEDDING_MODEL_DEFAULTS[next] ?? "");
              }}
              className="h-9 rounded-xl border border-zinc-200 bg-white px-2.5 text-[12.5px] dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
            >
              <option value="">{t("Off (FTS5 only)")}</option>
              {embeddingProviders.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
            <Input
              data-testid="memory-embedding-model"
              aria-label={t("Memory embedding model")}
              value={model}
              disabled={busy !== null || provider === ""}
              onChange={(event) => setModel(event.target.value)}
              placeholder="text-embedding-3-small"
              className="h-9 rounded-xl font-mono text-[12px]"
            />
          </div>
          <div className="mt-3 flex items-center gap-2">
            <span
              data-testid="memory-embedding-configured"
              className={cn(
                "text-[11px]",
                settings.embedding.configured
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-zinc-400 dark:text-zinc-500",
              )}
            >
              {settings.embedding.configured
                ? t("Hybrid ranking on ({provider}/{model})", {
                    provider: settings.embedding.provider ?? "",
                    model: settings.embedding.model ?? "",
                  })
                : t("FTS5 full-text retrieval active")}
            </span>
            <Button
              type="button"
              size="sm"
              data-testid="memory-embedding-save"
              disabled={busy !== null}
              onClick={() => void handleSaveEmbedding()}
              className="ml-auto h-8 rounded-lg"
            >
              {busy === "embedding" ? (
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              {t("Save embedding")}
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
