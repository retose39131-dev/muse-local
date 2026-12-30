import type { ArtifactDto, SpaceIconId } from "@muse/shared";
import { useArtifactHtml, useArtifactSnippet } from "../../hooks/use-artifact-preview";
import { useSpaceActions } from "../../hooks/use-space-actions";
import { isHtmlArtifact } from "../../lib/artifacts";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { SpaceActionDialogs } from "../common/space-action-dialogs";
import { ArtifactGridCard, type ArtifactGridCardProps } from "./artifact-grid-card";
import type { LibraryViewMode } from "./library-toolbar";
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
 * is open) or List view along with Space/Artifact rename and icon dialogs.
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
  const spaceActions = useSpaceActions({
    onRename: onRenameSpace,
    onChangeIcon: onChangeSpaceIcon,
  });

  const itemHandlers = (artifact: ArtifactDto) => {
    const isHtml = isHtmlArtifact(artifact);
    return {
      onOpen: () => {
        if (!selecting) onOpenArtifact(artifact);
      },
      onPreview:
        artifact.kind === "markdown" && onPreviewArtifact
          ? () => onPreviewArtifact(artifact)
          : undefined,
      onIterate:
        isHtml && onIterateSpace ? () => onIterateSpace(artifact) : undefined,
      onToggleSelect: () => onToggleSelect(artifact.id),
      onDelete: () => onDeleteArtifact(artifact),
      onRename: onRenameSpace ? () => spaceActions.openRename(artifact) : undefined,
      onChangeIcon:
        isHtml && onChangeSpaceIcon
          ? () => spaceActions.openChangeIcon(artifact)
          : undefined,
      onTogglePin:
        isHtml && onTogglePinSpace
          ? () => void onTogglePinSpace(artifact)
          : undefined,
    };
  };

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
          {artifacts.map((artifact) => (
            <LibraryArtifactListItem
              key={artifact.id}
              artifact={artifact}
              selecting={selecting}
              selected={selectedIds.has(artifact.id)}
              deleting={busyId === artifact.id}
              {...itemHandlers(artifact)}
            />
          ))}
        </div>
      ) : (
        <div
          className={cn(
            "grid grid-cols-1 gap-5 sm:grid-cols-2",
            sideChatOpen ? "xl:grid-cols-2" : "xl:grid-cols-3",
          )}
        >
          {artifacts.map((artifact) => (
            <LibraryArtifactGridItem
              key={artifact.id}
              artifact={artifact}
              deleting={busyId === artifact.id}
              selecting={selecting}
              selected={selectedIds.has(artifact.id)}
              {...itemHandlers(artifact)}
            />
          ))}
        </div>
      )}

      <SpaceActionDialogs
        renameTarget={spaceActions.renameTarget}
        iconTarget={spaceActions.iconTarget}
        busy={spaceActions.dialogBusy}
        onCloseRename={spaceActions.closeRename}
        onConfirmRename={spaceActions.confirmRename}
        onCloseChangeIcon={spaceActions.closeChangeIcon}
        onConfirmChangeIcon={spaceActions.confirmChangeIcon}
      />
    </>
  );
}
