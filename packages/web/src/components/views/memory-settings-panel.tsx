import { Save } from "lucide-react";
import { useMemorySettings } from "../../hooks/use-memory-settings";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { SettingsGroup, SettingsToggleRow } from "../common/setting-row";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Skeleton } from "../ui/skeleton";
import { Spinner } from "../ui/spinner";

export function MemorySettingsPanel({
  embedded = false,
}: {
  embedded?: boolean;
} = {}) {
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
    return (
      <div
        role="status"
        aria-busy="true"
        className={cn("flex flex-col gap-3", !embedded && "mt-6")}
      >
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-24 rounded-16" />
      </div>
    );
  }

  if (!settings) {
    return (
      <section className={cn(!embedded && "mt-6")}>
        <AlertBanner tone="error" testId="memory-settings-notice">
          {notice?.text ?? t("Unable to load Memory settings.")}
        </AlertBanner>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="memory-settings-heading"
      data-testid="memory-settings-panel"
      className={cn("flex flex-col gap-4", !embedded && "mt-6")}
    >
      <h2
        id="memory-settings-heading"
        className="text-subheadline-emphasized text-text-secondary"
      >
        {t("Memory distillation & embeddings")}
      </h2>

      {notice ? (
        <AlertBanner tone={notice.kind} testId="memory-settings-notice">
          {notice.text}
        </AlertBanner>
      ) : null}

      <SettingsGroup>
        <SettingsToggleRow
          id="memory-auto-extract-switch"
          testId="memory-auto-extract-toggle"
          label={t("Automatic memory distillation")}
          ariaLabel={t("Automatic extraction")}
          description={t(
            "After each completed Run, the memory-role model distills durable candidates in the background and dedupes them against existing entries.",
          )}
          checked={settings.autoExtract}
          disabled={busy !== null}
          onCheckedChange={() => void handleToggleAuto()}
        />
        <span
          data-testid="memory-auto-extract-value"
          className="sr-only"
        >
          {t(settings.autoExtract ? "Enabled" : "Disabled")}
        </span>
      </SettingsGroup>

      <Card variant="grouped" className="p-4">
        <h3 className="text-body-emphasized text-text-primary">
          {t("Cloud embeddings (optional)")}
        </h3>
        <p className="mt-1 text-footnote text-text-secondary">
          {t(
            "FTS5 full-text retrieval works out of the box. Add an embedding model that shares a configured provider key to enable hybrid FTS5 + vector ranking.",
          )}
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-[140px_1fr]">
          <Select
            data-testid="memory-embedding-provider"
            aria-label={t("Memory embedding provider")}
            variant="outline"
            value={provider}
            disabled={busy !== null}
            onChange={(event) => selectProvider(event.target.value)}
            className="h-9 rounded-12 text-footnote"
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
            className="h-9 rounded-12 font-mono text-footnote"
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span
            data-testid="memory-embedding-configured"
            className={cn(
              "text-caption-1",
              settings.embedding.configured
                ? "text-text-success"
                : "text-text-tertiary",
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
            className="ml-auto"
          >
            {busy === "embedding" ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Save data-icon="inline-start" />
            )}
            {t("Save embedding")}
          </Button>
        </div>
      </Card>
    </section>
  );
}
