import { useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  Eye,
  FileText,
  Film,
  Globe,
  Music2,
  Trash2,
} from "lucide-react";
import type { ArtifactDto } from "@muse/shared";
import { useContextMenu } from "../../hooks/use-context-menu";
import { artifactKindIcon } from "../../lib/artifact-icons";
import { isHtmlArtifact } from "../../lib/artifacts";
import { triggerDownload } from "../../lib/download";
import { formatBytes } from "../../lib/format";
import { localeCode, useI18n } from "../../lib/i18n";
import { injectSpacePreviewStyles } from "../../lib/space-bridge";
import { artifactContentUrl } from "../../lib/urls";
import { cn } from "../../lib/utils";
import { ARTIFACT_KIND_LABELS } from "../artifact-preview";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { FloatingMenu } from "../ui/floating-menu";
import { Skeleton } from "../ui/skeleton";

const SPACE_PREVIEW_WIDTH = 1200;
const SPACE_PREVIEW_HEIGHT = 900;

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(localeCode(), { month: "short", day: "numeric" });
}

function ScaledSpaceThumbnail({
  title,
  html,
  selecting,
  onOpen,
}: {
  title: string;
  html: string | null;
  selecting: boolean;
  onOpen: () => void;
}) {
  const { t } = useI18n();
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.28);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const update = () => {
      const width = el.clientWidth;
      if (width > 0) setScale(width / SPACE_PREVIEW_WIDTH);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const previewDoc = useMemo(() => injectSpacePreviewStyles(html), [html]);

  return (
    <div
      ref={boxRef}
      data-testid="library-artifact-html-card-preview"
      className="relative aspect-[4/3] w-full overflow-hidden bg-fill-secondary"
    >
      {html === null ? (
        <Skeleton className="size-full rounded-none" />
      ) : (
        <iframe
          data-testid="library-artifact-card-iframe"
          sandbox="allow-scripts"
          srcDoc={previewDoc}
          title={title}
          scrolling="no"
          tabIndex={-1}
          referrerPolicy="no-referrer"
          style={{
            width: `${SPACE_PREVIEW_WIDTH}px`,
            height: `${SPACE_PREVIEW_HEIGHT}px`,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
          }}
          className="pointer-events-none block border-0"
        />
      )}
      <button
        type="button"
        data-testid="library-artifact-card-open"
        disabled={selecting}
        onClick={onOpen}
        aria-label={`${t("Open space")} ${title}`}
        title={title}
        className="absolute inset-0 z-10 cursor-pointer bg-transparent transition-colors duration-150 hover:bg-fill-inverted/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
      />
    </div>
  );
}

export interface ArtifactGridCardProps {
  artifact: ArtifactDto;
  snippet?: string | null;
  htmlPreview?: string | null;
  onOpen: () => void;
  onDelete: () => void;
  deleting: boolean;
  selecting: boolean;
  selected: boolean;
  onToggleSelect: () => void;
}

export function ArtifactGridCard({
  artifact,
  snippet = null,
  htmlPreview = null,
  onOpen,
  onDelete,
  deleting,
  selecting,
  selected,
  onToggleSelect,
}: ArtifactGridCardProps) {
  const { t } = useI18n();
  const isHtml = isHtmlArtifact(artifact);
  const menu = useContextMenu();
  const KindIcon = isHtml ? Globe : artifactKindIcon(artifact.kind);
  const kindLabel = isHtml ? t("Space") : t(ARTIFACT_KIND_LABELS[artifact.kind]);
  const metaLine = isHtml
    ? `${kindLabel} · ${formatDate(artifact.createdAt)}`
    : `${kindLabel} · ${formatDate(artifact.createdAt)} · ${formatBytes(artifact.size)}`;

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
          <span className="absolute left-2.5 top-2.5 z-30 inline-flex">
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
      ) : (
        <div className="absolute right-2.5 top-2.5 z-20 flex items-center gap-1 rounded-full bg-fill-blur-thick p-0.5 opacity-0 shadow-elevation-1 backdrop-blur-[24px] transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
          <Button asChild variant="ghost" size="icon-sm">
            <a
              data-testid="library-artifact-card-download"
              href={artifactContentUrl(artifact.id, true)}
              download={artifact.fileName}
              aria-label={`${t("Download")} ${artifact.title}`}
              title={t("Download")}
              onClick={(event) => event.stopPropagation()}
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
            onClick={(event) => {
              event.stopPropagation();
              onDelete();
            }}
            className="text-text-secondary hover:text-text-destructive"
          >
            <Trash2 data-icon="inline-start" />
          </Button>
        </div>
      )}

      {isHtml ? (
        <ScaledSpaceThumbnail
          title={artifact.title}
          html={htmlPreview}
          selecting={selecting}
          onOpen={onOpen}
        />
      ) : (
        <Button
          type="button"
          variant="ghost"
          data-testid="library-artifact-card-open"
          disabled={selecting}
          onClick={onOpen}
          className="block h-auto w-full shrink whitespace-normal rounded-none p-0 text-left"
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
                  {t(ARTIFACT_KIND_LABELS[artifact.kind])}
                </span>
              </div>
            )}
          </div>
        </Button>
      )}

      <div
        onClick={selecting ? undefined : onOpen}
        className={cn(
          "flex w-full items-center gap-3 border-t border-fill-divider/60 px-3.5 py-3 text-left transition-colors duration-150",
          !selecting && "cursor-pointer hover:bg-fill-secondary/50",
        )}
      >
        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-10 bg-fill-secondary text-text-secondary">
          <KindIcon className="size-4" aria-hidden="true" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span
            data-testid="library-artifact-card-title"
            className="block truncate text-subheadline-medium text-text-primary"
          >
            {artifact.title}
          </span>
          <span
            data-testid="library-artifact-card-meta"
            className="block truncate text-caption-1 text-text-secondary"
          >
            {metaLine}
          </span>
        </span>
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
