import { useState } from "react";
import type { ArtifactDto, SpaceIconId } from "@muse/shared";
import { useArtifactHtml, useArtifactSnippet } from "../../hooks/use-artifact-preview";
import { isHtmlArtifact } from "../../lib/artifacts";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { ArtifactGridCard, type ArtifactGridCardProps } from "./artifact-grid-card";
import type { LibraryViewMode } from "./library-toolbar";
import { ChangeSpaceIconDialog, RenameSpaceDialog } from "./space-dialogs";
import { SpaceListRow } from "./space-list-row";

function LibraryArtifactGridItem(
  props: Omit<ArtifactGridCardProps, "snippet" | "htmlPreview">,
) {
  const snippet = useArtifactSnippet(props.artifact);
  const htmlPreview = useArtifactHtml(props.artifact);
  return (
    <ArtifactGridCard {...props} snippet={snippet} htmlPreview={htmlPreview} />
  );
}

function LibraryArtifactListItem({
  artifact,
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
}: {
  artifact: ArtifactDto;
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
}) {
  const htmlPreview = useArtifactHtml(artifact);
  return (
    <SpaceListRow
      artifact={artifact}
      htmlPreview={htmlPreview}
      selecting={selecting}
      selected={selected}
      deleting={deleting}
      onOpen={onOpen}
      onPreview={onPreview}
      onIterate={onIterate}
      onToggleSelect={onToggleSelect}
      onDelete={onDelete}
      onRename={onRename}
      onChangeIcon={onChangeIcon}
      onTogglePin={onTogglePin}
    />
  );
}

export interface LibraryArtifactCollectionProps {
  artifacts: ArtifactDto[];
  viewMode: LibraryViewMode;
  sideChatOpen: boolean;
  busyId: string | null;
  selecting: boolean;
  selectedIds: Set<string>;
  onOpenArtifact: (artifact: ArtifactDto) => void;
  onPreviewArtifact?: (artifact: ArtifactDto) => void;
  onIterateSpace?: (artifact: ArtifactDto) => void;
  onToggleSelect: (artifactId: string) => void;
  onDeleteArtifact: (artifact: ArtifactDto) => void;
  onRenameSpace?: (artifactId: string, title: string) => Promise<ArtifactDto | null>;
  onChangeSpaceIcon?: (artifactId: string, icon: SpaceIconId) => Promise<ArtifactDto | null>;
  onTogglePinSpace?: (artifact: ArtifactDto) => Promise<ArtifactDto | null>;
}

/**
 * Renders the "Recent" section header + Grid (3 cols / 2 cols when side chat
 * is open) or List view along with Space rename / icon change dialogs.
 */
export function LibraryArtifactCollection({
  artifacts,
  viewMode,
  sideChatOpen,
  busyId,
  selecting,
  selectedIds,
  onOpenArtifact,
  onPreviewArtifact,
  onIterateSpace,
  onToggleSelect,
  onDeleteArtifact,
  onRenameSpace,
  onChangeSpaceIcon,
  onTogglePinSpace,
}: LibraryArtifactCollectionProps) {
  const { t } = useI18n();
  const [renameTarget, setRenameTarget] = useState<ArtifactDto | null>(null);
  const [iconTarget, setIconTarget] = useState<ArtifactDto | null>(null);
  const [dialogBusy, setDialogBusy] = useState(false);

  return (
    <>
      <h3 className="mb-4 text-[18px] font-semibold leading-[26px] text-text-primary">
        {t("Recent")}
      </h3>

      {viewMode === "list" ? (
        <div
          data-testid="library-artifact-list-rows"
          className="flex flex-col gap-1"
        >
          {artifacts.map((artifact) => {
            const isHtml = isHtmlArtifact(artifact);
            return (
              <LibraryArtifactListItem
                key={artifact.id}
                artifact={artifact}
                selecting={selecting}
                selected={selectedIds.has(artifact.id)}
                deleting={busyId === artifact.id}
                onOpen={() => {
                  if (!selecting) onOpenArtifact(artifact);
                }}
                onPreview={
                  artifact.kind === "markdown" && onPreviewArtifact
                    ? () => onPreviewArtifact(artifact)
                    : undefined
                }
                onIterate={
                  isHtml && onIterateSpace
                    ? () => onIterateSpace(artifact)
                    : undefined
                }
                onToggleSelect={() => onToggleSelect(artifact.id)}
                onDelete={() => onDeleteArtifact(artifact)}
                onRename={
                  isHtml && onRenameSpace
                    ? () => setRenameTarget(artifact)
                    : undefined
                }
                onChangeIcon={
                  isHtml && onChangeSpaceIcon
                    ? () => setIconTarget(artifact)
                    : undefined
                }
                onTogglePin={
                  isHtml && onTogglePinSpace
                    ? () => void onTogglePinSpace(artifact)
                    : undefined
                }
              />
            );
          })}
        </div>
      ) : (
        <div
          className={cn(
            "grid grid-cols-1 gap-5 sm:grid-cols-2",
            sideChatOpen ? "xl:grid-cols-2" : "xl:grid-cols-3",
          )}
        >
          {artifacts.map((artifact) => {
            const isHtml = isHtmlArtifact(artifact);
            return (
              <LibraryArtifactGridItem
                key={artifact.id}
                artifact={artifact}
                onOpen={() => {
                  if (!selecting) onOpenArtifact(artifact);
                }}
                onPreview={
                  artifact.kind === "markdown" && onPreviewArtifact
                    ? () => onPreviewArtifact(artifact)
                    : undefined
                }
                onIterate={
                  isHtml && onIterateSpace
                    ? () => onIterateSpace(artifact)
                    : undefined
                }
                onDelete={() => onDeleteArtifact(artifact)}
                onRename={
                  isHtml && onRenameSpace
                    ? () => setRenameTarget(artifact)
                    : undefined
                }
                onChangeIcon={
                  isHtml && onChangeSpaceIcon
                    ? () => setIconTarget(artifact)
                    : undefined
                }
                onTogglePin={
                  isHtml && onTogglePinSpace
                    ? () => void onTogglePinSpace(artifact)
                    : undefined
                }
                deleting={busyId === artifact.id}
                selecting={selecting}
                selected={selectedIds.has(artifact.id)}
                onToggleSelect={() => onToggleSelect(artifact.id)}
              />
            );
          })}
        </div>
      )}

      <RenameSpaceDialog
        open={renameTarget !== null}
        initialTitle={renameTarget?.title ?? ""}
        busy={dialogBusy}
        onClose={() => {
          if (!dialogBusy) setRenameTarget(null);
        }}
        onConfirm={(nextTitle) => {
          const target = renameTarget;
          if (!target || !onRenameSpace) return;
          setDialogBusy(true);
          void onRenameSpace(target.id, nextTitle)
            .then((updated) => {
              if (updated) setRenameTarget(null);
            })
            .finally(() => setDialogBusy(false));
        }}
      />

      <ChangeSpaceIconDialog
        open={iconTarget !== null}
        title={iconTarget?.title ?? ""}
        initialIcon={iconTarget?.icon}
        busy={dialogBusy}
        onClose={() => {
          if (!dialogBusy) setIconTarget(null);
        }}
        onConfirm={(nextIcon) => {
          const target = iconTarget;
          if (!target || !onChangeSpaceIcon) return;
          setDialogBusy(true);
          void onChangeSpaceIcon(target.id, nextIcon)
            .then((updated) => {
              if (updated) setIconTarget(null);
            })
            .finally(() => setDialogBusy(false));
        }}
      />
    </>
  );
}
