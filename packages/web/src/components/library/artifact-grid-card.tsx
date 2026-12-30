import { useEffect, useMemo, useRef, useState } from "react";
import {
  FileText,
  Film,
  MoreHorizontal,
  Music2,
} from "lucide-react";
import type { ArtifactDto } from "@muse/shared";
import { useContextMenu } from "../../hooks/use-context-menu";
import { artifactKindIcon } from "../../lib/artifact-icons";
import { isHtmlArtifact } from "../../lib/artifacts";
import { localeCode, useI18n } from "../../lib/i18n";
import { injectSpacePreviewStyles } from "../../lib/space-bridge";
import { formatRelativeTime } from "../../lib/time";
import { artifactContentUrl } from "../../lib/urls";
import { cn } from "../../lib/utils";
import { ARTIFACT_KIND_LABELS } from "../artifact-preview";
import { SpaceIcon } from "../common/space-icon";
import { Checkbox } from "../ui/checkbox";
import { FloatingMenu, menuPositionFromTrigger } from "../ui/floating-menu";
import { Skeleton } from "../ui/skeleton";
import {
  buildArtifactCardMenuItems,
  handleArtifactCardMenuSelect,
} from "./artifact-card-menu";

const SPACE_PREVIEW_WIDTH = 1200;
const SPACE_PREVIEW_HEIGHT = 750;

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
      className="relative aspect-[16/10] w-full overflow-hidden bg-fill-secondary"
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
        className="absolute inset-0 z-10 cursor-pointer bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
      />
    </div>
  );
}

export interface ArtifactGridCardProps {
  artifact: ArtifactDto;
  snippet?: string | null;
  htmlPreview?: string | null;
  onOpen: () => void;
  onPreview?: () => void;
  onIterate?: () => void;
  onDelete: () => void;
  onRename?: () => void;
  onChangeIcon?: () => void;
  onTogglePin?: () => void;
  deleting: boolean;
  selecting: boolean;
  selected: boolean;
  onToggleSelect: () => void;
}

/**
 * Pure presentational Space / Artifact grid card matching real Meta Muse:
 * - Clean `rounded-[20px]` 1px hairline border, no heavy drop shadow, no hover
 *   top-right download/delete pill.
 * - `16:10` live preview thumbnail on top, 66px white footer with 44px colorful
 *   `<SpaceIcon>` + title + `Space · relative time` + hover `...` action menu.
 */
export function ArtifactGridCard({
  artifact,
  snippet = null,
  htmlPreview = null,
  onOpen,
  onPreview,
  onIterate,
  onDelete,
  onRename,
  onChangeIcon,
  onTogglePin,
  deleting,
  selecting,
  selected,
  onToggleSelect,
}: ArtifactGridCardProps) {
  const { t, locale } = useI18n();
  const isHtml = isHtmlArtifact(artifact);
  const menu = useContextMenu();
  const [morePos, setMorePos] = useState<{ x: number; y: number } | null>(null);
  const KindIcon = artifactKindIcon(artifact.kind);
  const kindLabel = isHtml ? t("Space") : t(ARTIFACT_KIND_LABELS[artifact.kind]);
  const timestamp = artifact.lastOpenedAt ?? artifact.updatedAt ?? artifact.createdAt;
  const metaLine = `${kindLabel} · ${formatRelativeTime(timestamp, new Date(), locale)}`;
  const activeMenuPos = morePos ?? menu.menu?.position ?? null;

  const closeMenu = () => {
    setMorePos(null);
    menu.close();
  };

  return (
    <article
      data-testid="library-artifact-card"
      data-artifact-id={artifact.id}
      data-kind={artifact.kind}
      data-mime={artifact.mimeType}
      data-selected={selected ? "true" : "false"}
      onContextMenu={(event) => {
        if (selecting) return;
        setMorePos(null);
        menu.openAt(event);
      }}
      onClick={selecting ? () => onToggleSelect() : undefined}
      className={cn(
        "group relative flex min-w-0 flex-col overflow-hidden rounded-[20px] border bg-fill-primary transition-opacity duration-150",
        selecting && "cursor-pointer",
        selecting && !selected && "opacity-60 hover:opacity-85",
        selected
          ? "border-text-primary ring-2 ring-text-primary/20"
          : "border-fill-divider",
      )}
    >
      {selecting ? (
        <>
          <span className="absolute left-3 top-3 z-30 inline-flex">
            <Checkbox
              checked={selected}
              onCheckedChange={() => onToggleSelect()}
              ariaLabel={`${t("Select")} ${artifact.title}`}
              testId="library-artifact-checkbox"
              className={cn(
                selected
                  ? "ring-2 ring-fill-primary shadow-elevation-1"
                  : "border-text-primary/50 bg-fill-primary/95 shadow-elevation-1",
              )}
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
        <ScaledSpaceThumbnail
          title={artifact.title}
          html={htmlPreview}
          selecting={selecting}
          onOpen={onOpen}
        />
      ) : (
        <button
          type="button"
          data-testid="library-artifact-card-open"
          disabled={selecting}
          onClick={onOpen}
          className="block w-full cursor-pointer bg-transparent p-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:pointer-events-none"
        >
          <div
            className={cn(
              "relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden",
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
        </button>
      )}

      <div
        onClick={selecting ? undefined : onOpen}
        className={cn(
          "flex h-[66px] w-full items-center gap-3 border-t border-fill-divider/60 bg-fill-primary px-3.5 text-left transition-colors duration-150",
          !selecting && "cursor-pointer",
        )}
      >
        {isHtml ? (
          <SpaceIcon icon={artifact.icon} title={artifact.title} size="lg" />
        ) : (
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-12 bg-fill-secondary text-text-secondary">
            <KindIcon className="size-5" strokeWidth={1.65} aria-hidden="true" />
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span
            data-testid="library-artifact-card-title"
            className="block truncate text-subheadline-medium text-text-primary"
          >
            {artifact.title}
          </span>
          <span
            data-testid="library-artifact-card-meta"
            className="block truncate text-footnote text-text-secondary"
          >
            {metaLine}
          </span>
        </span>
        {!selecting ? (
          <button
            type="button"
            data-testid="library-artifact-card-more"
            aria-label={t("More options")}
            title={t("More options")}
            disabled={deleting}
            onClick={(event) => {
              event.stopPropagation();
              menu.close();
              const trigger = event.currentTarget;
              setMorePos((current) =>
                current ? null : menuPositionFromTrigger(trigger, 232),
              );
            }}
            className={cn(
              "inline-flex size-7 shrink-0 items-center justify-center rounded-full text-text-secondary transition-opacity duration-150 hover:bg-fill-secondary hover:text-text-primary",
              activeMenuPos
                ? "bg-fill-secondary text-text-primary opacity-100"
                : "focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100",
            )}
          >
            <MoreHorizontal className="size-4" />
          </button>
        ) : null}
      </div>

      <FloatingMenu
        position={activeMenuPos}
        width={232}
        onClose={closeMenu}
        items={buildArtifactCardMenuItems({
          artifact,
          isHtml,
          t,
          onPreview,
          onIterate,
          onRename,
          onChangeIcon,
          onTogglePin,
        })}
        onSelect={(id) => {
          closeMenu();
          handleArtifactCardMenuSelect(id, artifact, {
            onPreview,
            onIterate,
            onTogglePin,
            onRename,
            onChangeIcon,
            onDelete,
          });
        }}
      />
    </article>
  );
}
