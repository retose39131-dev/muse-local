import { useMemo, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import type { ArtifactDto } from "@muse/shared";
import { artifactKindIcon } from "../../lib/artifact-icons";
import { isHtmlArtifact } from "../../lib/artifacts";
import { useI18n } from "../../lib/i18n";
import { injectSpacePreviewStyles } from "../../lib/space-bridge";
import { formatRelativeTime } from "../../lib/time";
import { artifactContentUrl } from "../../lib/urls";
import { cn } from "../../lib/utils";
import { ARTIFACT_KIND_LABELS } from "../artifact-preview";
import { Checkbox } from "../ui/checkbox";
import { FloatingMenu, menuPositionFromTrigger } from "../ui/floating-menu";
import { Skeleton } from "../ui/skeleton";
import {
  buildArtifactCardMenuItems,
  handleArtifactCardMenuSelect,
} from "./artifact-card-menu";

export interface SpaceListRowProps {
  artifact: ArtifactDto;
  htmlPreview?: string | null;
  selecting: boolean;
  selected: boolean;
  deleting: boolean;
  onOpen: () => void;
  onPreview?: () => void;
  onIterate?: () => void;
  onToggleSelect: () => void;
  onDelete: () => void;
  onRename?: () => void;
  onChangeIcon?: () => void;
  onTogglePin?: () => void;
}

/**
 * Single-column Library list row matching live Meta Muse "以列表形式查看":
 * 44×44 rounded miniature page thumbnail + title + "Space · relative time" +
 * hover "..." menu, keyboard accessible via Enter / Space.
 */
export function SpaceListRow({
  artifact,
  htmlPreview = null,
  selecting,
  selected,
  deleting,
  onOpen,
  onPreview,
  onIterate,
  onToggleSelect,
  onDelete,
  onRename,
  onChangeIcon,
  onTogglePin,
}: SpaceListRowProps) {
  const { t, locale } = useI18n();
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const isHtml = isHtmlArtifact(artifact);
  const KindIcon = artifactKindIcon(artifact.kind);
  const kindLabel = isHtml ? t("Space") : t(ARTIFACT_KIND_LABELS[artifact.kind]);
  const timestamp = artifact.lastOpenedAt ?? artifact.updatedAt ?? artifact.createdAt;
  const metaLine = `${kindLabel} · ${formatRelativeTime(timestamp, new Date(), locale)}`;
  const previewDoc = useMemo(
    () => (isHtml ? injectSpacePreviewStyles(htmlPreview) : ""),
    [htmlPreview, isHtml],
  );
  const activate = () => {
    if (selecting) onToggleSelect();
    else onOpen();
  };

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        data-testid="library-artifact-list-row"
      data-artifact-id={artifact.id}
      data-selected={selected ? "true" : "false"}
      onClick={activate}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          activate();
        }
      }}
      className={cn(
        "group relative flex cursor-pointer items-center gap-3 rounded-12 px-2 py-2 transition-colors duration-150 hover:bg-fill-secondary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
        selecting && !selected && "opacity-65",
        selected && "bg-fill-secondary",
      )}
    >
      {selecting ? (
        <span onClick={(event) => event.stopPropagation()}>
          <Checkbox
            checked={selected}
            onCheckedChange={() => onToggleSelect()}
            ariaLabel={`${t("Select")} ${artifact.title}`}
            testId="library-artifact-checkbox"
          />
        </span>
      ) : null}

      <div className="relative size-11 shrink-0 overflow-hidden rounded-8 border border-fill-divider bg-fill-secondary">
        {isHtml ? (
          htmlPreview === null ? (
            <Skeleton className="size-full rounded-none" />
          ) : (
            <iframe
              sandbox="allow-scripts"
              srcDoc={previewDoc}
              title={artifact.title}
              scrolling="no"
              tabIndex={-1}
              referrerPolicy="no-referrer"
              style={{
                width: "1200px",
                height: "1200px",
                transform: "scale(0.037)",
                transformOrigin: "top left",
              }}
              className="pointer-events-none block border-0"
            />
          )
        ) : artifact.kind === "image" ? (
          <img
            src={artifactContentUrl(artifact.id)}
            alt={artifact.title}
            className="size-full object-cover"
          />
        ) : (
          <span className="flex size-full items-center justify-center text-text-secondary">
            <KindIcon className="size-4" strokeWidth={1.6} aria-hidden="true" />
          </span>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          data-testid="library-artifact-card-title"
          className="truncate text-subheadline-medium text-text-primary"
        >
          {artifact.title}
        </span>
        <span
          data-testid="library-artifact-card-meta"
          className="truncate text-footnote text-text-secondary"
        >
          {metaLine}
        </span>
      </div>

      {!selecting ? (
        <button
          type="button"
          data-testid="library-artifact-card-more"
          aria-label={t("More options")}
          disabled={deleting}
          onClick={(event) => {
            event.stopPropagation();
            const trigger = event.currentTarget;
            setMenuPos((current) =>
              current ? null : menuPositionFromTrigger(trigger, 240),
            );
          }}
          className={cn(
            "inline-flex size-7 shrink-0 items-center justify-center rounded-full text-text-secondary transition-opacity duration-150 hover:bg-fill-secondary hover:text-text-primary",
            menuPos
              ? "bg-fill-secondary opacity-100"
              : "focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100",
          )}
        >
          <MoreHorizontal className="size-4" />
        </button>
      ) : null}
      </div>

      <FloatingMenu
        position={menuPos}
        width={240}
        onClose={() => setMenuPos(null)}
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
          setMenuPos(null);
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
    </>
  );
}
