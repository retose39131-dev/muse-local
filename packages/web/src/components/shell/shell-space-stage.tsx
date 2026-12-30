import { useCallback, useMemo, useRef } from "react";
import type { ArtifactDto, SpaceIconId } from "@muse/shared";
import { useArtifactPreview } from "../../hooks/use-artifact-preview";
import { useSpaceActions } from "../../hooks/use-space-actions";
import { useSpaceState } from "../../hooks/use-space-state";
import { useTransientToast } from "../../hooks/use-transient-toast";
import { copyTextToClipboard } from "../../lib/clipboard";
import { triggerDownload } from "../../lib/download";
import { useI18n } from "../../lib/i18n";
import { injectSpaceRuntimeBridge } from "../../lib/space-bridge";
import { artifactContentUrl } from "../../lib/urls";
import { SpaceActionDialogs } from "../common/space-action-dialogs";
import { SpaceWorkspace } from "../common/space-workspace";

export interface ShellSpaceStageProps {
  artifact: ArtifactDto;
  sideChatOpen: boolean;
  onToggleSideChat: () => void;
  onClose: () => void;
  onIterateSpace?: (artifact: ArtifactDto) => void;
  onRenameSpace: (artifactId: string, title: string) => Promise<ArtifactDto | null>;
  onChangeSpaceIcon: (artifactId: string, icon: SpaceIconId) => Promise<ArtifactDto | null>;
  onTogglePinSpace: (artifact: ArtifactDto) => Promise<ArtifactDto | null>;
  onDeleteSpace: (artifactId: string) => Promise<boolean>;
}

/**
 * Container binding Space HTML loading, persistent state bridge, share/download
 * side effects, and metadata mutation dialogs to the pure `<SpaceWorkspace>`.
 * Always mount keyed by `artifact.id` so Space switches never cross-bleed state.
 */
export function ShellSpaceStage({
  artifact,
  sideChatOpen,
  onToggleSideChat,
  onClose,
  onIterateSpace,
  onRenameSpace,
  onChangeSpaceIcon,
  onTogglePinSpace,
  onDeleteSpace,
}: ShellSpaceStageProps) {
  const { t } = useI18n();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const { text, loading, error } = useArtifactPreview(artifact);
  const { initialState, stateReady, saveStatus } = useSpaceState(
    artifact.id,
    true,
    iframeRef,
  );
  const toast = useTransientToast(2200);
  const spaceActions = useSpaceActions({
    onRename: onRenameSpace,
    onChangeIcon: onChangeSpaceIcon,
    onDelete: onDeleteSpace,
  });

  const srcDoc = useMemo(() => {
    if (!text || !stateReady) return "";
    return injectSpaceRuntimeBridge(text, artifact.id, initialState);
  }, [artifact.id, initialState, stateReady, text]);

  const showToast = toast.show;
  const handleShare = useCallback(() => {
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/?space=${encodeURIComponent(artifact.id)}`
        : `/?space=${encodeURIComponent(artifact.id)}`;
    void copyTextToClipboard(url)
      .then(() => showToast(t("Link copied")))
      .catch(() => undefined);
  }, [artifact.id, showToast, t]);

  const handleDownload = useCallback(() => {
    triggerDownload(artifactContentUrl(artifact.id, true), artifact.fileName);
  }, [artifact.fileName, artifact.id]);

  return (
    <>
      <SpaceWorkspace
        artifact={artifact}
        srcDoc={srcDoc}
        loading={loading || !stateReady}
        error={error}
        saveStatus={saveStatus}
        iframeRef={iframeRef}
        sideChatOpen={sideChatOpen}
        toastMessage={toast.message}
        onToggleSideChat={onToggleSideChat}
        onClose={onClose}
        onIterate={onIterateSpace ? () => onIterateSpace(artifact) : undefined}
        onShare={handleShare}
        onDownload={handleDownload}
        onRename={() => spaceActions.openRename(artifact)}
        onChangeIcon={() => spaceActions.openChangeIcon(artifact)}
        onTogglePin={() => void onTogglePinSpace(artifact)}
        onDelete={() => spaceActions.openDelete(artifact)}
      />

      <SpaceActionDialogs
        renameTarget={spaceActions.renameTarget}
        iconTarget={spaceActions.iconTarget}
        deleteTarget={spaceActions.deleteTarget}
        busy={spaceActions.dialogBusy}
        deleteTestId="space-delete-dialog"
        onCloseRename={spaceActions.closeRename}
        onConfirmRename={spaceActions.confirmRename}
        onCloseChangeIcon={spaceActions.closeChangeIcon}
        onConfirmChangeIcon={spaceActions.confirmChangeIcon}
        onCloseDelete={spaceActions.closeDelete}
        onConfirmDelete={spaceActions.confirmDelete}
      />
    </>
  );
}
