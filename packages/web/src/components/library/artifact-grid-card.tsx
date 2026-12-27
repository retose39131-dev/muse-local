import { Download, Eye, FileText, Film, Music2, Trash2 } from "lucide-react";
import type { ArtifactDto } from "@muse/shared";
import { useArtifactHtml, useArtifactSnippet } from "../../hooks/use-artifact-preview";
import { useContextMenu } from "../../hooks/use-context-menu";
import { artifactKindIcon } from "../../lib/artifact-icons";
import { isHtmlArtifact } from "../../lib/artifacts";
import { triggerDownload } from "../../lib/download";
import { formatBytes } from "../../lib/format";
import { localeCode, useI18n } from "../../lib/i18n";
import { artifactContentUrl } from "../../lib/urls";
import { cn } from "../../lib/utils";
import { ARTIFACT_KIND_LABELS } from "../artifact-preview";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { FloatingMenu } from "../ui/floating-menu";

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(localeCode(), { month: "short", day: "numeric" });
}

export interface ArtifactGridCardProps {
  artifact: ArtifactDto;
  onOpen: () => void;
  onDelete: () => void;
  deleting: boolean;
  selecting: boolean;
  selected: boolean;
  onToggleSelect: () => void;
}

export function ArtifactGridCard({
  artifact,
  onOpen,
  onDelete,
  deleting,
  selecting,
  selected,
  onToggleSelect,
}: ArtifactGridCardProps) {
  const { t } = useI18n();
  const snippet = useArtifactSnippet(artifact);
  const isHtml = isHtmlArtifact(artifact);
  const htmlPreview = useArtifactHtml(artifact);
  const menu = useContextMenu();
  const KindIcon = artifactKindIcon(artifact.kind);

  return (
    <article
      data-testid="library-artifact-card"
      data-artifact-id={artifact.id}
      data-kind={artifact.kind}
      data-mime={artifact.mimeType}
      data-selected={selected ? "true" : "false"}
      onContextMenu={(event) => menu.openAt(event)}
      onClick={selecting ? () => onToggleSelect() : undefined}
      className={cn(
        "group relative flex min-w-0 flex-col overflow-hidden rounded-[20px] border bg-fill-primary shadow-elevation-1 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-elevation-2",
        selecting && "cursor-pointer",
        selected
          ? "border-text-primary ring-2 ring-text-primary/25"
          : "border-fill-divider",
      )}
    >
      {selecting ? (
        <>
          <span className="absolute left-2 top-2 z-30 inline-flex">
            <Checkbox
              checked={selected}
              onCheckedChange={() => onToggleSelect()}
              ariaLabel={`${t("Select")} ${artifact.title}`}
              testId="library-artifact-checkbox"
            />
          </span>
          <div
            data-testid="library-artifact-select-overlay"
            aria-hidden="true"
            className="absolute inset-0 z-20 cursor-pointer rounded-[20px] bg-transparent"
          />
        </>
      ) : null}
      {isHtml ? (
        <div className="relative block w-full">
          <div
            data-testid="library-artifact-html-card-preview"
            className="relative aspect-[4/3] w-full overflow-hidden bg-fill-primary"
          >
            <iframe
              data-testid="library-artifact-card-iframe"
              sandbox="allow-scripts"
              srcDoc={htmlPreview ?? ""}
              title={artifact.title}
              referrerPolicy="no-referrer"
              className="size-full border-0"
            />
            <Button
              type="button"
              variant="secondary"
              size="icon-sm"
              data-testid="library-artifact-card-open"
              disabled={selecting}
              onClick={onOpen}
              aria-label={`${t("preview")} ${artifact.title}`}
              title={`${t("Preview")} ${artifact.title}`}
              className="absolute right-2 top-2 z-10 bg-fill-blur-thick shadow-elevation-1 backdrop-blur-[36px] hover:bg-fill-primary"
            >
              <Eye data-icon="inline-start" />
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          variant="ghost"
          data-testid="library-artifact-card-open"
          disabled={selecting}
          onClick={onOpen}
          className="block h-auto w-full shrink whitespace-normal rounded-none bg-transparent p-0 text-left hover:bg-transparent"
        >
          <div
            className={cn(
              "relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden",
              artifact.kind === "code" || artifact.kind === "video"
                ? "bg-fill-inverted"
                : "bg-fill-secondary",
            )}
          >
            {artifact.kind === "image" ? (
              <img
                src={artifactContentUrl(artifact.id)}
                alt={artifact.title}
                className="size-full object-cover"
              />
            ) : artifact.kind === "markdown" ? (
              <div className="size-full overflow-hidden p-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-accent">
                  {artifact.title.slice(0, 40)}
                </p>
                <p className="mt-2 line-clamp-4 font-serif text-[19px] font-semibold leading-[1.15] tracking-[-0.02em] text-text-primary">
                  {snippet?.replace(/^#+\s*/gm, "").trim() || artifact.title}
                </p>
              </div>
            ) : artifact.kind === "code" ? (
              <pre className="muse-scrollbar size-full overflow-hidden whitespace-pre-wrap p-4 font-mono text-[9.5px] leading-4 text-fill-primary">
                {snippet || artifact.fileName}
              </pre>
            ) : artifact.kind === "audio" ? (
              <div className="flex flex-col items-center gap-2 text-text-secondary">
                <Music2 className="size-9" strokeWidth={1.4} />
                <span className="text-[10.5px] uppercase tracking-[0.14em]">
                  {t(ARTIFACT_KIND_LABELS.audio)}
                </span>
              </div>
            ) : artifact.kind === "video" ? (
              <div className="flex flex-col items-center gap-2 text-fill-primary/90">
                <Film className="size-9" strokeWidth={1.4} />
                <span className="text-[10.5px] uppercase tracking-[0.14em]">
                  {t(ARTIFACT_KIND_LABELS.video)}
                </span>
              </div>
            ) : artifact.kind === "csv" ? (
              <div className="size-full p-4">
                <div className="grid grid-cols-3 gap-1">
                  {Array.from({ length: 9 }).map((_, index) => (
                    <span
                      key={index}
                      className="h-4 rounded bg-accent-soft"
                      style={{ opacity: 0.45 + (index % 3) * 0.18 }}
                    />
                  ))}
                </div>
                <p className="mt-3 line-clamp-2 font-mono text-[10px] text-text-secondary">
                  {snippet || artifact.title}
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-1.5 text-text-tertiary">
                <FileText className="size-9" strokeWidth={1.4} />
                <span className="text-[10.5px] uppercase tracking-[0.14em]">
                  {artifact.kind}
                </span>
              </div>
            )}
          </div>
        </Button>
      )}
      <div className="flex items-center gap-2.5 p-3">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-12 bg-fill-secondary text-text-secondary">
          <KindIcon className="size-4" />
        </span>
        <Button
          type="button"
          variant="ghost"
          disabled={selecting}
          onClick={onOpen}
          className="h-auto min-w-0 flex-1 flex-col items-start gap-0 rounded-none bg-transparent p-0 text-left hover:bg-transparent"
        >
          <span className="block max-w-full truncate text-footnote-medium text-text-primary">
            {artifact.title}
          </span>
          <span className="mt-0.5 flex max-w-full items-center gap-1.5 truncate text-caption-1 text-text-secondary">
            <Badge tone="neutral" size="sm">
              {t(ARTIFACT_KIND_LABELS[artifact.kind])}
            </Badge>
            <span className="truncate">
              {formatDate(artifact.createdAt)} · {formatBytes(artifact.size)}
            </span>
          </span>
        </Button>
        <Button asChild variant="ghost" size="icon-sm">
          <a
            data-testid="library-artifact-card-download"
            href={artifactContentUrl(artifact.id, true)}
            download={artifact.fileName}
            aria-label={`${t("Download")} ${artifact.title}`}
            title={t("Download")}
          >
            <Download data-icon="inline-start" />
          </a>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          data-testid="library-artifact-card-delete"
          aria-label={`${t("Delete")} ${artifact.title}`}
          title={t("Delete")}
          disabled={deleting}
          onClick={onDelete}
          className="text-text-secondary hover:text-text-destructive"
        >
          <Trash2 data-icon="inline-start" />
        </Button>
      </div>
      <FloatingMenu
        position={menu.menu?.position ?? null}
        onClose={menu.close}
        items={[
          {
            id: "preview",
            label: t("Preview"),
            icon: Eye,
            testId: "library-artifact-menu-preview",
          },
          {
            id: "download",
            label: t("Download"),
            icon: Download,
            testId: "library-artifact-menu-download",
          },
          {
            id: "delete",
            label: t("Delete"),
            icon: Trash2,
            danger: true,
            testId: "library-artifact-menu-delete",
          },
        ]}
        onSelect={(id) => {
          menu.close();
          if (id === "preview") onOpen();
          else if (id === "download") {
            triggerDownload(
              artifactContentUrl(artifact.id, true),
              artifact.fileName,
            );
          } else if (id === "delete") onDelete();
        }}
      />
    </article>
  );
}
