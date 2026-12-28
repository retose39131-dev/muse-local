import { useEffect, useRef, useState } from "react";
import type { SystemFileEntryDto } from "@muse/shared";
import { triggerDownload } from "../../lib/download";
import { sandboxFileRawUrl } from "../../lib/urls";
import { useI18n } from "../../lib/i18n";
import { useContextMenu } from "../../hooks/use-context-menu";
import { useDockedDiscussion } from "../../hooks/use-docked-discussion";
import { useSystemFiles } from "../../hooks/use-system-files";
import { cn } from "../../lib/utils";
import { DockedDiscussionPane } from "../common/docked-discussion-pane";
import { DocumentEditor } from "../common/document-editor";
import { SystemFileTable } from "../common/system-file-table";
import { SystemFileBinaryPreview } from "../system-files/system-file-binary-preview";
import {
  buildSystemFileMenuItems,
  SystemFileCreateDialog,
  SystemFileDeleteDialog,
  type DeleteTarget,
} from "../system-files/system-file-dialogs";
import { FloatingMenu } from "../ui/floating-menu";

export interface SystemFilesWorkspaceProps {
  openFilePath?: string | null;
  onOpenFileHandled?: () => void;
  onDocumentChange?: (path: string | null) => void;
}

export function SystemFilesWorkspace({
  openFilePath = null,
  onOpenFileHandled,
  onDocumentChange,
}: SystemFilesWorkspaceProps = {}) {
  const { t } = useI18n();
  const discussion = useDockedDiscussion();
  const files = useSystemFiles();
  const rowMenu = useContextMenu<SystemFileEntryDto>();
  const [now] = useState(() => new Date());
  const [createOpen, setCreateOpen] = useState(false);
  const [newFileName, setNewFileName] = useState("");
  const [createBusy, setCreateBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const mountedRef = useRef(true);
  const createBusyRef = useRef(false);
  const deleteBusyRef = useRef(false);
  const previousDocumentPath = useRef<string | null>(null);
  const discussionDocumentPathRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!openFilePath) return;
    let cancelled = false;
    void files.openPath(openFilePath).then((opened) => {
      if (cancelled) return;
      if (!opened) onDocumentChange?.(null);
      onOpenFileHandled?.();
    });
    return () => { cancelled = true; };
  }, [openFilePath, files.openPath, onDocumentChange, onOpenFileHandled]);

  const documentPath = files.document?.path ?? null;
  useEffect(() => {
    if (documentPath) {
      previousDocumentPath.current = documentPath;
      onDocumentChange?.(documentPath);
    } else if (previousDocumentPath.current) {
      previousDocumentPath.current = null;
      onDocumentChange?.(null);
    }
  }, [documentPath, onDocumentChange]);

  useEffect(() => {
    if (discussionDocumentPathRef.current === documentPath) return;
    discussionDocumentPathRef.current = documentPath;
    if (discussion.target !== null) discussion.close();
  }, [documentPath, discussion.close, discussion.target]);

  const closeCreateDialog = () => {
    setCreateOpen(false);
    setNewFileName("");
  };

  const submitCreate = async () => {
    if (!newFileName.trim() || createBusyRef.current) return;
    createBusyRef.current = true;
    setCreateBusy(true);
    try {
      const created = await files.createFile(newFileName);
      if (mountedRef.current && created) closeCreateDialog();
    } finally {
      createBusyRef.current = false;
      if (mountedRef.current) setCreateBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleteTarget.isCore || deleteBusyRef.current) return;
    deleteBusyRef.current = true;
    setDeleteBusy(true);
    try {
      await files.removeEntry(deleteTarget);
      if (mountedRef.current) setDeleteTarget(null);
    } finally {
      deleteBusyRef.current = false;
      if (mountedRef.current) setDeleteBusy(false);
    }
  };

  const deleteDialog = (
    <SystemFileDeleteDialog target={deleteTarget} busy={deleteBusy} onClose={() => setDeleteTarget(null)} onConfirm={() => void confirmDelete()} />
  );

  const document = files.document;
  if (document) {
    if (document.isBinary) {
      return <SystemFileBinaryPreview document={document} onBack={files.closeDocument} />;
    }
    const documentDescription =
      document.description ?? files.activeEntry?.description ?? null;
    const sideChatOpen = discussion.target !== null;
    const toggleSideChat = () => {
      if (sideChatOpen) {
        discussion.close();
        return;
      }
      void discussion.open({ key: document.path, title: document.name, summary: documentDescription });
    };
    const discussSelection = (selectedText: string) => {
      const excerpt = selectedText.trim();
      if (!excerpt) return;
      void discussion.open({ key: document.path, title: document.name, summary: excerpt });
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
          <div
            className={cn("min-w-0 flex-1", sideChatOpen && "max-md:hidden")}
          >
            <DocumentEditor
              documentKey={document.path}
              revision={files.revision}
              title={document.name}
              description={documentDescription}
              value={files.draft}
              dirty={files.dirty}
              saving={files.saving}
              readOnly={!document.editable}
              canDelete={files.canDelete}
              error={files.error}
              sideChatOpen={sideChatOpen}
              onChange={files.setDraft}
              onSave={() => void files.save()}
              onRevert={files.revert}
              onDownload={files.download}
              onDelete={() =>
                setDeleteTarget({ name: document.name, path: document.path, kind: "file", isCore: document.isCore })
              }
              onBack={files.closeDocument}
              onToggleSideChat={toggleSideChat}
              onDiscussSelection={discussSelection}
            />
          </div>
        </div>
        {deleteDialog}
      </>
    );
  }

  return (
    <>
      <SystemFileTable
        entries={files.entries}
        folderPath={files.folderPath}
        loading={files.loading}
        error={files.error}
        now={now}
        onOpen={(entry) => {
          if (entry.kind === "directory") void files.openFolder(entry);
          else void files.openEntry(entry);
        }}
        onContextMenu={(event, entry) => rowMenu.openAt(event, entry)}
        onUp={() => void files.browseUp()}
        onRefresh={() => void files.refresh()}
        onCreate={() => {
          setNewFileName("");
          setCreateOpen(true);
        }}
      />
      <FloatingMenu
        position={rowMenu.menu?.position ?? null}
        items={buildSystemFileMenuItems(rowMenu.menu?.payload, t)}
        onClose={rowMenu.close}
        onSelect={(id) => {
          const entry = rowMenu.menu?.payload;
          rowMenu.close();
          if (!entry) return;
          if (id === "open") {
            if (entry.kind === "directory") void files.openFolder(entry);
            else void files.openEntry(entry);
          } else if (id === "download") {
            triggerDownload(sandboxFileRawUrl(entry.path, true), entry.name);
          } else if (id === "delete" && !entry.isCore) {
            setDeleteTarget({ name: entry.name, path: entry.path, kind: entry.kind, isCore: entry.isCore });
          }
        }}
      />
      <SystemFileCreateDialog
        open={createOpen}
        fileName={newFileName}
        busy={createBusy}
        error={files.error}
        onFileNameChange={setNewFileName}
        onClose={closeCreateDialog}
        onSubmit={() => void submitCreate()}
      />
      {deleteDialog}
    </>
  );
}
