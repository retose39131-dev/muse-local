import { useState } from "react";
import { AlertCircle, Download, Maximize2, Minimize2, Music2, X } from "lucide-react";
import type { ArtifactDto } from "@muse/shared";
import { useArtifactPreview } from "../hooks/use-artifact-preview";
import { isHtmlArtifact } from "../lib/artifacts";
import { formatBytes } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { artifactContentUrl } from "../lib/urls";
import { cn } from "../lib/utils";
import { CsvPreview } from "./artifact/csv-preview";
import { ARTIFACT_KIND_LABELS, ArtifactCard } from "./artifact/artifact-card";
import { Button } from "./ui/button";
import { MarkdownContent } from "./ui/markdown-content";
import { ModalDialog } from "./ui/modal-dialog";
import { Spinner } from "./ui/spinner";

export { ARTIFACT_KIND_LABELS, ArtifactCard };

function PreviewBody({
  artifact,
  text,
  loading,
  error,
  fullscreen = false,
}: {
  artifact: ArtifactDto;
  text: string | null;
  loading: boolean;
  error: string | null;
  fullscreen?: boolean;
}) {
  const { t } = useI18n();
  if (artifact.kind === "image") {
    return (
      <img
        data-testid="artifact-preview-image"
        src={artifactContentUrl(artifact.id)}
        alt={artifact.title}
        className="mx-auto max-h-[65vh] max-w-full rounded-xl object-contain"
      />
    );
  }
  if (artifact.kind === "audio") {
    return (
      <div
        data-testid="artifact-preview-audio"
        className="flex flex-col items-center gap-4 rounded-2xl border border-fill-divider bg-fill-secondary p-6"
      >
        <Music2 className="size-10 text-text-secondary" strokeWidth={1.5} />
        <audio
          controls
          preload="metadata"
          src={artifactContentUrl(artifact.id)}
          className="w-full max-w-xl"
        />
      </div>
    );
  }
  if (artifact.kind === "video") {
    return (
      <video
        data-testid="artifact-preview-video"
        controls
        preload="metadata"
        src={artifactContentUrl(artifact.id)}
        className="mx-auto max-h-[65vh] w-full rounded-xl bg-black"
      />
    );
  }
  if (artifact.kind === "pdf") {
    return (
      <iframe
        data-testid="artifact-preview-pdf"
        src={artifactContentUrl(artifact.id)}
        title={artifact.title}
        className="h-[65vh] w-full rounded-xl border border-fill-divider"
      />
    );
  }
  if (loading) {
    return (
      <div className="flex items-center gap-2 py-10 text-sm text-text-tertiary">
        <Spinner />
        {t("Loading preview…")}
      </div>
    );
  }
  if (error) {
    return (
      <p
        role="alert"
        className="flex items-start gap-2 rounded-xl border border-[color-mix(in_srgb,var(--text-destructive)_25%,transparent)] bg-[color-mix(in_srgb,var(--text-destructive)_10%,transparent)] px-3 py-2.5 text-xs text-text-destructive"
      >
        <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
        {error}
      </p>
    );
  }
  if (isHtmlArtifact(artifact)) {
    return (
      <iframe
        data-testid="artifact-preview-html"
        sandbox="allow-scripts"
        srcDoc={text ?? ""}
        title={`${artifact.title} ${t("preview")}`}
        referrerPolicy="no-referrer"
        className={cn(
          "w-full rounded-xl border border-fill-divider bg-fill-primary",
          fullscreen ? "min-h-0 flex-1" : "h-[65vh]",
        )}
      />
    );
  }
  if (artifact.kind === "markdown") {
    return (
      <div
        data-testid="artifact-preview-markdown"
        className="muse-scrollbar max-h-[65vh] overflow-auto rounded-xl border border-fill-divider bg-fill-primary p-4"
      >
        <MarkdownContent content={text ?? ""} />
      </div>
    );
  }
  if (artifact.kind === "csv") {
    return <CsvPreview text={text ?? ""} />;
  }
  if (artifact.kind === "code") {
    return (
      <pre
        data-testid="artifact-preview-code"
        className="muse-scrollbar max-h-[65vh] overflow-auto rounded-xl border border-fill-divider bg-fill-secondary p-4 font-mono text-[12px] leading-5 text-text-secondary"
      >
        <code>{text ?? ""}</code>
      </pre>
    );
  }
  return (
    <p className="py-8 text-center text-sm text-text-tertiary">
      {t("Preview is not available for this file type. Use download to open it locally.")}
    </p>
  );
}

export function ArtifactPreviewModal({
  artifact,
  onClose,
}: {
  artifact: ArtifactDto;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { text, loading, error } = useArtifactPreview(artifact);
  const [fullscreen, setFullscreen] = useState(false);
  const isHtml = isHtmlArtifact(artifact);
  const fullscreenLabel = fullscreen ? t("Exit fullscreen") : t("Fullscreen");

  return (
    <ModalDialog
      title={`${artifact.title} ${t("preview")}`}
      onClose={onClose}
      testId="artifact-preview-modal"
      overlayClassName="bg-fill-inverted backdrop-blur-sm"
      className={fullscreen ? "p-1 sm:p-2" : "p-4 sm:p-4"}
      panelClassName={cn(
        "flex flex-col overflow-hidden rounded-3xl border border-fill-divider shadow-2xl",
        fullscreen
          ? "h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-none"
          : "max-h-[88vh] max-w-3xl",
      )}
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-fill-divider px-5 py-3.5">
        <span className="min-w-0 flex-1">
          <span
            data-testid="artifact-preview-title"
            className="block truncate text-[15px] font-semibold text-text-primary"
          >
            {artifact.title}
          </span>
          <span className="text-[11px] text-text-tertiary">
            {t(ARTIFACT_KIND_LABELS[artifact.kind])} · {formatBytes(artifact.size)} ·{" "}
            {artifact.fileName}
          </span>
        </span>
        {isHtml ? (
          <button
            type="button"
            data-testid="artifact-preview-fullscreen"
            aria-pressed={fullscreen}
            aria-label={fullscreenLabel}
            title={fullscreenLabel}
            onClick={() => setFullscreen((value) => !value)}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-fill-divider px-2.5 text-xs font-medium text-text-secondary transition hover:bg-fill-secondary"
          >
            {fullscreen ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
            {fullscreenLabel}
          </button>
        ) : null}
        <a
          data-testid="artifact-preview-download"
          href={artifactContentUrl(artifact.id, true)}
          download={artifact.fileName}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-fill-divider px-2.5 text-xs font-medium text-text-secondary transition hover:bg-fill-secondary"
        >
          <Download className="size-3.5" />
          {t("Download")}
        </a>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-testid="artifact-preview-close"
          aria-label={t("Close Artifact preview")}
          onClick={onClose}
          className="size-8"
        >
          <X className="size-4" />
        </Button>
      </header>
      <div
        className={cn(
          "muse-scrollbar min-h-0 flex-1",
          fullscreen && isHtml ? "flex flex-col overflow-hidden p-3" : "overflow-auto p-5",
        )}
      >
        <PreviewBody
          artifact={artifact}
          text={text}
          loading={loading}
          error={error}
          fullscreen={fullscreen}
        />
      </div>
    </ModalDialog>
  );
}
