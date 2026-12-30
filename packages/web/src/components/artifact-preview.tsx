import { Download, Music2, Pencil, X } from "lucide-react";
import type { ArtifactDto } from "@muse/shared";
import { useArtifactPreview } from "../hooks/use-artifact-preview";
import { isHtmlArtifact } from "../lib/artifacts";
import { formatBytes } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { artifactContentUrl } from "../lib/urls";
import { CsvPreview } from "./artifact/csv-preview";
import { ARTIFACT_KIND_LABELS, ArtifactCard } from "./artifact/artifact-card";
import { AlertBanner } from "./ui/alert-banner";
import { Button } from "./ui/button";
import { MarkdownContent } from "./ui/markdown-content";
import { ModalDialog } from "./ui/modal-dialog";
import { Spinner } from "./ui/spinner";

export { ARTIFACT_KIND_LABELS, ArtifactCard };

function PreviewBody({
  artifact, text, loading, error,
}: {
  artifact: ArtifactDto; text: string | null; loading: boolean; error: string | null;
}) {
  const { t } = useI18n();
  if (artifact.kind === "image") {
    return (
      <img data-testid="artifact-preview-image" src={artifactContentUrl(artifact.id)} alt={artifact.title} className="mx-auto max-h-[65vh] max-w-full rounded-xl object-contain" />
    );
  }
  if (artifact.kind === "audio") {
    return (
      <div data-testid="artifact-preview-audio" className="flex flex-col items-center gap-4 rounded-2xl border border-fill-divider bg-fill-secondary p-6">
        <Music2 className="size-10 text-text-secondary" strokeWidth={1.5} />
        <audio controls preload="metadata" src={artifactContentUrl(artifact.id)} className="w-full max-w-xl" />
      </div>
    );
  }
  if (artifact.kind === "video") {
    return (
      <video data-testid="artifact-preview-video" controls preload="metadata" src={artifactContentUrl(artifact.id)} className="mx-auto max-h-[65vh] w-full rounded-xl bg-black" />
    );
  }
  if (artifact.kind === "pdf") {
    return (
      <iframe data-testid="artifact-preview-pdf" src={artifactContentUrl(artifact.id)} title={artifact.title} className="h-[65vh] w-full rounded-xl border border-fill-divider" />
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
  if (error) return <AlertBanner tone="error">{error}</AlertBanner>;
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
  if (artifact.kind === "csv") return <CsvPreview text={text ?? ""} />;
  if (isHtmlArtifact(artifact)) {
    return (
      <iframe
        data-testid="artifact-preview-html"
        sandbox="allow-scripts"
        srcDoc={text ?? ""}
        title={`${artifact.title} ${t("preview")}`}
        referrerPolicy="no-referrer"
        className="h-[65vh] w-full rounded-xl border border-fill-divider bg-fill-primary"
      />
    );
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
  onEditDocument,
}: {
  artifact: ArtifactDto;
  onClose: () => void;
  onIterateSpace?: (prompt: string) => void;
  onEditDocument?: (artifact: ArtifactDto) => void;
}) {
  const { t } = useI18n();
  const { text, loading, error } = useArtifactPreview(artifact);

  return (
    <ModalDialog
      title={`${artifact.title} ${t("preview")}`}
      onClose={onClose}
      testId="artifact-preview-modal"
      overlayClassName="bg-fill-inverted backdrop-blur-sm"
      className="p-4 sm:p-4"
      panelClassName="flex max-h-[88vh] max-w-3xl flex-col overflow-hidden rounded-3xl border border-fill-divider shadow-2xl"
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
        {artifact.kind === "markdown" && onEditDocument ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="artifact-preview-edit"
            className="shrink-0"
            onClick={() => onEditDocument(artifact)}
          >
            <Pencil data-icon="inline-start" />
            {t("Edit")}
          </Button>
        ) : null}
        <Button variant="outline" size="sm" asChild className="shrink-0">
          <a
            data-testid="artifact-preview-download"
            href={artifactContentUrl(artifact.id, true)}
            download={artifact.fileName}
          >
            <Download data-icon="inline-start" />
            {t("Download")}
          </a>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          data-testid="artifact-preview-close"
          aria-label={t("Close Artifact preview")}
          onClick={onClose}
        >
          <X />
        </Button>
      </header>
      <div className="muse-scrollbar min-h-0 flex-1 overflow-auto p-5">
        <PreviewBody artifact={artifact} text={text} loading={loading} error={error} />
      </div>
    </ModalDialog>
  );
}
