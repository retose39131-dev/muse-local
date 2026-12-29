import { Select } from "../ui/select";
import { Brain, RefreshCw, Save } from "lucide-react";
import { useMemorySettings } from "../../hooks/use-memory-settings";
import { AlertBanner } from "../ui/alert-banner";
import { Skeleton } from "../ui/skeleton";
import { Spinner } from "../ui/spinner";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

export function MemorySettingsPanel() {
  const { t } = useI18n();
  const {
    settings,
    provider,
    selectProvider,
    embeddingProviders,
    model,
    setModel,
    loading,
    busy,
    notice,
    handleToggleAuto,
    handleSaveEmbedding,
  } = useMemorySettings();

  if (loading) {
    return <Skeleton className="mt-10 h-4 w-48" />;
  }

  if (!settings) {
    return (
      <section className="mt-10 rounded-2xl border border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] px-4 py-3 text-xs text-text-destructive">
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
        <Brain className="size-4 text-text-tertiary" />
        <h2
          id="memory-settings-heading"
          className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary"
        >
          {t("Memory distillation & embeddings")}
        </h2>
      </div>

      {notice ? (
        <AlertBanner tone={notice.kind} testId="memory-settings-notice" className="mt-3">
          {t(notice.text)}
        </AlertBanner>
      ) : null}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-fill-divider bg-fill-primary p-4 backdrop-blur">
          <h3 className="text-[13.5px] font-semibold text-text-primary">
            {t("Automatic extraction")}
          </h3>
          <p className="mt-1 text-[11.5px] leading-5 text-text-secondary">
            {t(
              "After each completed Run, the memory-role model distills durable candidates in the background and dedupes them against existing entries.",
            )}
          </p>
          <div className="mt-3 flex items-center gap-2">
            <span
              data-testid="memory-auto-extract-value"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium",
                settings.autoExtract
                  ? "border-transparent bg-status-success-tint text-text-success"
                  : "border-fill-divider bg-fill-secondary text-text-secondary",
              )}
            >
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  settings.autoExtract ? "bg-text-success" : "bg-text-tertiary",
                )}
              />
              {t(settings.autoExtract ? "Enabled" : "Disabled")}
            </span>
            <Button
              type="button"
              size="sm"
              data-testid="memory-auto-extract-toggle"
              aria-busy={busy === "toggle"}
              disabled={busy !== null}
              onClick={() => void handleToggleAuto()}
              className="ml-auto h-8 rounded-lg"
            >
              {busy === "toggle" ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <RefreshCw data-icon="inline-start" />
              )}
              {t(settings.autoExtract ? "Disable" : "Enable")}
            </Button>
          </div>
        </div>

        <div className="rounded-2xl border border-fill-divider bg-fill-primary p-4 backdrop-blur">
          <h3 className="text-[13.5px] font-semibold text-text-primary">
            {t("Cloud embeddings (optional)")}
          </h3>
          <p className="mt-1 text-[11.5px] leading-5 text-text-secondary">
            {t(
              "FTS5 full-text retrieval works out of the box. Add an embedding model that shares a configured provider key to enable hybrid FTS5 + vector ranking.",
            )}
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-[120px_1fr]">
            <Select
              data-testid="memory-embedding-provider"
              aria-label={t("Memory embedding provider")}
              value={provider}
              disabled={busy !== null}
              onChange={(event) => selectProvider(event.target.value)}
              className="h-9 rounded-xl border border-fill-divider bg-fill-primary px-2.5 text-[12.5px]"
            >
              <option value="">{t("Off (FTS5 only)")}</option>
              {embeddingProviders.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </Select>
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
                settings.embedding.configured ? "text-text-success" : "text-text-tertiary",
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
              aria-busy={busy === "embedding"}
              disabled={busy !== null}
              onClick={() => void handleSaveEmbedding()}
              className="ml-auto h-8 rounded-lg"
            >
              {busy === "embedding" ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Save data-icon="inline-start" />
              )}
              {t("Save embedding")}
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
