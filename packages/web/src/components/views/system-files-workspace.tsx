import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Download,
  Eye,
  FileQuestion,
  Plus,
  Trash2,
} from "lucide-react";
import type { SystemFileEntryDto } from "@muse/shared";
import { triggerDownload } from "../../lib/download";
import { formatBytes } from "../../lib/format";
import { sandboxFileRawUrl } from "../../lib/urls";
import { useI18n } from "../../lib/i18n";
import { useContextMenu } from "../../hooks/use-context-menu";
import { useSystemFiles } from "../../hooks/use-system-files";
import { DocumentEditor } from "../common/document-editor";
import { DockedDiscussionPane } from "../common/docked-discussion-pane";
import { useDockedDiscussion } from "../../hooks/use-docked-discussion";
import { cn } from "../../lib/utils";
import { SystemFileTable } from "../common/system-file-table";
import { AlertBanner } from "../ui/alert-banner";
import { Button } from "../ui/button";
import { FloatingMenu } from "../ui/floating-menu";
import { Field, FieldGroup, FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { ModalDialog } from "../ui/modal-dialog";

export interface SystemFilesWorkspaceProps {
  openFilePath?: string | null;
  onOpenFileHandled?: () => void;
  onDocumentChange?: (path: string | null) => void;
}

interface DeleteTarget {
  name: string;
  path: string;
  kind: "file" | "directory";
  isCore: boolean;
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
  const previousDocumentPath = useRef<string | null>(null);
  const discussionDocumentPathRef = useRef<string | null>(null);

  useEffect(() => {
    if (!openFilePath) return;
    let cancelled = false;
    void files.openPath(openFilePath).then((opened) => {
      if (cancelled) return;
      if (!opened) onDocumentChange?.(null);
      onOpenFileHandled?.();
    });
    return () => {
      cancelled = true;
    };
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

  const submitCreate = async () => {
    if (!newFileName.trim() || createBusy) return;
    setCreateBusy(true);
    const created = await files.createFile(newFileName);
    setCreateBusy(false);
    if (created) {
      setCreateOpen(false);
      setNewFileName("");
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleteTarget.isCore || deleteBusy) return;
    setDeleteBusy(true);
    await files.removeEntry(deleteTarget);
    setDeleteBusy(false);
    setDeleteTarget(null);
  };

  const deleteDialog = deleteTarget ? (
    <ModalDialog
      title={t("Delete file?")}
      size="sm"
      onClose={() => {
        if (deleteBusy) return;
        setDeleteTarget(null);
      }}
      testId="system-file-delete-dialog"
      panelClassName="p-5"
    >
      <p className="text-body-emphasized text-text-primary">
        {t("Delete file?")}
      </p>
      <p className="mt-2 text-subheadline text-text-secondary">
        {t("This permanently deletes {name}. This action cannot be undone.", {
          name: deleteTarget.name,
        })}
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <Button
          type="button"
          variant="secondary"
          data-testid="system-file-delete-cancel"
          disabled={deleteBusy}
          onClick={() => setDeleteTarget(null)}
        >
          {t("Cancel")}
        </Button>
        <Button
          type="button"
          variant="danger"
          data-testid="system-file-delete-confirm"
          disabled={deleteBusy || deleteTarget.isCore}
          onClick={() => void confirmDelete()}
        >
          <Trash2 data-icon="inline-start" />
          {t("Delete")}
        </Button>
      </div>
    </ModalDialog>
  ) : null;

  const document = files.document;
  if (document) {
    const isImage = document.mimeType.toLowerCase().startsWith("image/");
    if (document.isBinary) {
      return (
        <div
          data-testid="system-file-binary"
          className="flex min-h-full w-full flex-col bg-background text-foreground"
        >
          <header
            data-print-hidden
            className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background/95 px-3 backdrop-blur"
          >
            <button
              type="button"
              data-testid="system-file-binary-back"
              aria-label={t("Back to system files")}
              title={t("Back to system files")}
              onClick={files.closeDocument}
              className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground"
            >
              <ArrowLeft className="size-4" />
            </button>
            <h1 className="min-w-0 flex-1 truncate text-[14px] font-semibold">
              {document.name}
            </h1>
            <a
              data-testid="system-file-binary-download"
              href={sandboxFileRawUrl(document.path, true)}
              download={document.name}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-[12px] font-medium text-foreground transition-colors duration-150 hover:bg-muted"
            >
              <Download className="size-3.5" />
              {t("Download")}
            </a>
          </header>
          <div className="muse-scrollbar flex flex-1 flex-col items-center justify-center gap-5 overflow-auto p-6 sm:p-10">
            {isImage ? (
              <img
                data-testid="system-file-image"
                src={sandboxFileRawUrl(document.path)}
                alt={document.name}
                className="max-h-[66vh] max-w-full rounded-2xl border border-border bg-muted object-contain shadow-sm"
              />
            ) : (
              <div className="flex w-full max-w-md flex-col items-center gap-3 rounded-3xl border border-border bg-muted/40 p-8 text-center">
                <span className="flex size-14 items-center justify-center rounded-2xl bg-background text-muted-foreground shadow-sm">
                  <FileQuestion className="size-7" />
                </span>
                <p className="text-[15px] font-semibold">{document.name}</p>
                <p className="text-[12.5px] text-muted-foreground">
                  {document.mimeType} · {formatBytes(document.size)}
                </p>
                <p className="max-w-xs text-[12px] leading-5 text-muted-foreground">
                  {t("This binary file cannot be edited inline. Download it to open locally.")}
                </p>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-center gap-3 text-[12px] text-muted-foreground">
              <span>{document.mimeType}</span>
              <span>·</span>
              <span>{formatBytes(document.size)}</span>
              <span>·</span>
              <span>{document.path}</span>
            </div>
          </div>
        </div>
      );
    }
    const documentDescription =
      document.description ?? files.activeEntry?.description ?? null;
    const sideChatOpen = discussion.target !== null;
    const toggleSideChat = () => {
      if (sideChatOpen) {
        discussion.close();
        return;
      }
      void discussion.open({
        key: document.path,
        title: document.name,
        summary: documentDescription,
      });
    };
    const discussSelection = (selectedText: string) => {
      const excerpt = selectedText.trim();
      if (!excerpt) return;
      void discussion.open({
        key: document.path,
        title: document.name,
        summary: excerpt,
      });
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
            className={cn(
              "min-w-0 flex-1",
              sideChatOpen && "max-md:hidden",
            )}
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
                setDeleteTarget({
                  name: document.name,
                  path: document.path,
                  kind: "file",
                  isCore: document.isCore,
                })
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
        items={(() => {
          const entry = rowMenu.menu?.payload;
          if (!entry) return [];
          const isDirectory = entry.kind === "directory";
          return [
            {
              id: "open",
              label: isDirectory ? t("Open") : t("Preview"),
              icon: isDirectory ? Eye : Eye,
              testId: "system-file-menu-open",
            },
            {
              id: "download",
              label: t("Download"),
              icon: Download,
              disabled: isDirectory,
              testId: "system-file-menu-download",
            },
            {
              id: "delete",
              label: t("Delete"),
              icon: Trash2,
              danger: true,
              disabled: entry.isCore || isDirectory,
              testId: "system-file-menu-delete",
            },
          ];
        })()}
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
            setDeleteTarget({
              name: entry.name,
              path: entry.path,
              kind: entry.kind,
              isCore: entry.isCore,
            });
          }
        }}
      />

      {createOpen ? (
        <ModalDialog
          title={t("New file")}
          size="sm"
          onClose={() => {
            if (createBusy) return;
            setCreateOpen(false);
            setNewFileName("");
          }}
          testId="system-file-create-dialog"
          panelClassName="p-5"
        >
          <p className="text-body-emphasized text-text-primary">
            {t("New file")}
          </p>
          <form
            className="mt-4 flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void submitCreate();
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="system-file-create-name">
                  {t("File name")}
                </FieldLabel>
                <Input
                  id="system-file-create-name"
                  data-testid="system-file-create-name"
                  value={newFileName}
                  autoFocus
                  onChange={(event) => setNewFileName(event.target.value)}
                  placeholder={t("e.g. notes.md")}
                />
              </Field>
            </FieldGroup>
            {files.error ? (
              <AlertBanner tone="error">{files.error}</AlertBanner>
            ) : null}
            <div className="mt-1 flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                data-testid="system-file-create-cancel"
                disabled={createBusy}
                onClick={() => {
                  setCreateOpen(false);
                  setNewFileName("");
                }}
              >
                {t("Cancel")}
              </Button>
              <Button
                type="submit"
                data-testid="system-file-create-submit"
                disabled={!newFileName.trim() || createBusy}
              >
                <Plus data-icon="inline-start" />
                {t("Create")}
              </Button>
            </div>
          </form>
        </ModalDialog>
      ) : null}

      {deleteDialog}
    </>
  );
}
