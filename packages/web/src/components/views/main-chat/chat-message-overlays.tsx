import type { MessageOverlaysController } from "../../../hooks/use-message-overlays";
import { ArtifactPreviewModal } from "../../artifact-preview";
import { MessageShareDialog } from "../../common/message-share-dialog";
import { MessageSourcesDialog } from "../../common/message-sources-dialog";
import { TaskDetailModal } from "../../task-detail-modal";

export interface ChatMessageOverlaysProps {
  overlays: MessageOverlaysController;
}

/**
 * Overlay stack for MainChatView (Artifact preview, Run details, View Sources,
 * and Share Page modals) wired to `useMessageOverlays`.
 */
export function ChatMessageOverlays({ overlays }: ChatMessageOverlaysProps) {
  return (
    <>
      {overlays.previewArtifact ? (
        <ArtifactPreviewModal
          artifact={overlays.previewArtifact}
          onClose={overlays.closeArtifact}
        />
      ) : null}
      {overlays.taskDetailRunId ? (
        <TaskDetailModal
          runId={overlays.taskDetailRunId}
          onClose={overlays.closeTaskDetail}
        />
      ) : null}
      {overlays.sourcesTarget ? (
        <MessageSourcesDialog
          sources={overlays.sources}
          loading={overlays.sourcesLoading}
          error={overlays.sourcesError}
          hasRunDetail={Boolean(overlays.sourcesTarget.runId)}
          onOpenTaskDetail={
            overlays.sourcesTarget.runId
              ? overlays.openSourcesTaskDetail
              : undefined
          }
          onClose={overlays.closeSources}
        />
      ) : null}
      {overlays.shareTarget ? (
        <MessageShareDialog
          previewText={overlays.shareTarget.content}
          sourceCount={overlays.shareSources.length}
          loadingSources={overlays.shareLoading}
          copiedKind={overlays.shareCopied}
          onCopyMarkdown={overlays.copyShareMarkdown}
          onDownloadHtml={overlays.downloadShareHtml}
          onCopyLink={overlays.copyShareLink}
          onClose={overlays.closeShare}
        />
      ) : null}
    </>
  );
}
