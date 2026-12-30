import { useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { ArtifactDto } from "@muse/shared";
import { useArtifactDocument } from "../../hooks/use-artifact-document";
import { useDockedDiscussion } from "../../hooks/use-docked-discussion";
import { downloadTextFile } from "../../lib/download";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { DockedDiscussionPane } from "../common/docked-discussion-pane";
import { DocumentEditor } from "../common/document-editor";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { IconButton } from "../ui/icon-button";
import { Spinner } from "../ui/spinner";

export interface ArtifactDocumentStageProps {
  artifact: ArtifactDto;
  onBack: () => void;
  onArtifactUpdated?: (artifact: ArtifactDto) => void;
  onDeleteArtifact?: (artifact: ArtifactDto) => Promise<boolean | void> | boolean | void;
  deleteError?: string | null;
  onDocumentOpenChange?: (open: boolean) => void;
}

/**
 * Fullscreen Markdown Document editor stage for Library -> Documents Artifacts.
 * Mirrors SystemFilesWorkspace: live DocumentEditor + docked side discussion
 * with selection quoting, plus Shell fullscreen notification.
 */
export function ArtifactDocumentStage({
  artifact,
  onBack,
  onArtifactUpdated,
  onDeleteArtifact,
  deleteError = null,
  onDocumentOpenChange,
}: ArtifactDocumentStageProps) {
  const { t } = useI18n();
  const doc = useArtifactDocument(artifact, { onUpdated: onArtifactUpdated });
  const discussion = useDockedDiscussion();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const mountedRef = useRef(true);
  const deleteBusyRef = useRef(false);
  const discussionArtifactIdRef = useRef(artifact.id);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    onDocumentOpenChange?.(true);
    return () => onDocumentOpenChange?.(false);
  }, [onDocumentOpenChange]);

  useEffect(() => {
    if (discussionArtifactIdRef.current === artifact.id) return;
    discussionArtifactIdRef.current = artifact.id;
    if (discussion.target !== null) discussion.close();
  }, [artifact.id, discussion.close, discussion.target]);

  if (doc.loading) {
    return (
      <div
        data-testid="artifact-document-loading"
        className="flex min-h-full w-full flex-col bg-bg-primary text-text-primary"
      >
        <header className="flex h-[60px] shrink-0 items-center gap-2 border-b border-fill-divider px-2.5">
          <IconButton
            icon={ArrowLeft}
            label={t("Back")}
            size={36}
            testId="document-back"
            onClick={onBack}
          />
          <h1
            data-testid="document-title"
            className="min-w-0 truncate text-body-emphasized text-text-primary"
          >
            {artifact.title}
          </h1>
        </header>
        <div className="flex flex-1 items-center justify-center gap-2 text-subheadline text-text-secondary">
          <Spinner />
          {t("Loading Document…")}
        </div>
      </div>
    );
  }

  const sideChatOpen = discussion.target !== null;
  const toggleSideChat = () => {
    if (sideChatOpen) {
      discussion.close();
      return;
    }
    void discussion.open({
      key: `artifact:${artifact.id}`,
      title: artifact.title,
      summary: artifact.fileName,
    });
  };
  const discussSelection = (selectedText: string) => {
    const excerpt = selectedText.trim();
    if (!excerpt) return;
    void discussion.open({
      key: `artifact:${artifact.id}`,
      title: artifact.title,
      summary: excerpt,
    });
  };

  const handleDownload = () => {
    downloadTextFile(
      artifact.fileName,
      doc.content,
      `${artifact.mimeType || "text/markdown"};charset=utf-8`,
    );
  };

  const confirmDelete = async () => {
    if (!onDeleteArtifact || deleteBusyRef.current) return;
    deleteBusyRef.current = true;
    setDeleting(true);
    try {
      const deleted = await onDeleteArtifact(artifact);
      if (mountedRef.current) {
        setDeleteOpen(false);
        if (deleted !== false) onBack();
      }
    } finally {
      deleteBusyRef.current = false;
      if (mountedRef.current) setDeleting(false);
    }
  };

  return (
    <>
      <div className="flex min-h-full w-full">
        <DockedDiscussionPane
          open={sideChatOpen}
          onClose={discussion.close}
          targetTitle={discussion.target?.title ?? null}
          targetSummary={discussion.target?.summary ?? null}
          messages={discussion.messages}
          loading={discussion.loading}
          sending={discussion.sending}
          error={discussion.error}
          quoteDismissed={discussion.quoteDismissed}
          onDismissQuote={discussion.dismissQuote}
          draft={discussion.draft}
          onDraftChange={discussion.setDraft}
          onSubmit={discussion.submitDraft}
          inputId="document-dock-composer"
          formTestId="document-dock-composer-form"
          messageTestId="document-dock-message"
        />
        <div className={cn("min-w-0 flex-1", sideChatOpen && "max-md:hidden")}>
          <DocumentEditor
            documentKey={artifact.id}
            revision={doc.revision}
            title={artifact.title}
            value={doc.content}
            dirty={doc.dirty}
            saving={doc.saving}
            readOnly={false}
            canDelete={Boolean(onDeleteArtifact)}
            error={doc.error ?? deleteError}
            sideChatOpen={sideChatOpen}
            onChange={doc.setContent}
            onSave={() => void doc.save()}
            onRevert={doc.revert}
            onDownload={handleDownload}
            onDelete={() => setDeleteOpen(true)}
            onBack={onBack}
            onToggleSideChat={toggleSideChat}
            onDiscussSelection={discussSelection}
          />
        </div>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        title={t("Delete {title}?", { title: artifact.title })}
        description={t(
          "This permanently deletes this Document. This action cannot be undone.",
        )}
        confirmLabel={t("Delete")}
        cancelLabel={t("Cancel")}
        busy={deleting}
        testId="artifact-document-delete-dialog"
        onCancel={() => {
          if (!deleting) setDeleteOpen(false);
        }}
        onConfirm={() => void confirmDelete()}
      />
    </>
  );
}
