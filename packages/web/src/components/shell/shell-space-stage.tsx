import { useMemo, useRef, useState } from "react";
import type { ArtifactDto, SpaceIconId } from "@muse/shared";
import { useArtifactPreview } from "../../hooks/use-artifact-preview";
import { useSpaceState } from "../../hooks/use-space-state";
import { useI18n } from "../../lib/i18n";
import { injectSpaceRuntimeBridge } from "../../lib/space-bridge";
import { SpaceWorkspace } from "../common/space-workspace";
import {
  ChangeSpaceIconDialog,
  RenameSpaceDialog,
} from "../library/space-dialogs";
import { ConfirmDialog } from "../ui/confirm-dialog";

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
 * Container binding Space HTML loading, persistent state bridge, and metadata
 * mutation dialogs to the pure presentational `<SpaceWorkspace>`.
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
  const [renameOpen, setRenameOpen] = useState(false);
  const [iconOpen, setIconOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const srcDoc = useMemo(() => {
    if (!text || !stateReady) return "";
    return injectSpaceRuntimeBridge(text, artifact.id, initialState);
  }, [artifact.id, initialState, stateReady, text]);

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
        onToggleSideChat={onToggleSideChat}
        onClose={onClose}
        onIterate={onIterateSpace ? () => onIterateSpace(artifact) : undefined}
        onRename={() => setRenameOpen(true)}
        onChangeIcon={() => setIconOpen(true)}
        onTogglePin={() => void onTogglePinSpace(artifact)}
        onDelete={() => setDeleteOpen(true)}
      />

      <RenameSpaceDialog
        open={renameOpen}
        initialTitle={artifact.title}
        busy={busy}
        onClose={() => {
          if (!busy) setRenameOpen(false);
        }}
        onConfirm={(nextTitle) => {
          setBusy(true);
          void onRenameSpace(artifact.id, nextTitle)
            .then((updated) => {
              if (updated) setRenameOpen(false);
            })
            .finally(() => setBusy(false));
        }}
      />

      <ChangeSpaceIconDialog
        open={iconOpen}
        title={artifact.title}
        initialIcon={artifact.icon}
        busy={busy}
        onClose={() => {
          if (!busy) setIconOpen(false);
        }}
        onConfirm={(nextIcon) => {
          setBusy(true);
          void onChangeSpaceIcon(artifact.id, nextIcon)
            .then((updated) => {
              if (updated) setIconOpen(false);
            })
            .finally(() => setBusy(false));
        }}
      />

      <ConfirmDialog
        open={deleteOpen}
        title={t("Delete {title}?", { title: artifact.title })}
        description={t("This permanently deletes this Space. This action cannot be undone.")}
        confirmLabel={t("Delete")}
        cancelLabel={t("Cancel")}
        busy={busy}
        testId="space-delete-dialog"
        onCancel={() => {
          if (!busy) setDeleteOpen(false);
        }}
        onConfirm={() => {
          setBusy(true);
          void onDeleteSpace(artifact.id)
            .then((ok) => {
              if (ok) setDeleteOpen(false);
            })
            .finally(() => setBusy(false));
        }}
      />
    </>
  );
}
