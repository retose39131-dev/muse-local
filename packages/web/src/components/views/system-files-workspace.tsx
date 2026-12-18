import { useState } from "react";
import {
  ArrowLeft,
  Download,
  Eye,
  FileQuestion,
  Trash2,
} from "lucide-react";
import type { SystemFileEntryDto } from "@muse/shared";
import { triggerDownload } from "../../lib/download";
import { sandboxFileRawUrl } from "../../lib/urls";
import { useI18n } from "../../lib/i18n";
import { useContextMenu } from "../../hooks/use-context-menu";
import { useSystemFiles } from "../../hooks/use-system-files";
import { DocumentEditor } from "../common/document-editor";
import { SystemFileTable } from "../common/system-file-table";
import { FloatingMenu } from "../ui/floating-menu";

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function SystemFilesWorkspace() {
  const { t } = useI18n();
  const files = useSystemFiles();
  const rowMenu = useContextMenu<SystemFileEntryDto>();
  const [now] = useState(() => new Date());

  const document = files.document;
  if (document) {
    const isImage = document.mimeType.toLowerCase().startsWith("image/");
    if (document.isBinary) {
      return (
        <div
          data-testid="system-file-binary"
          className="flex min-h-full w-full flex-col bg-background text-foreground"
        >
          <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background/95 px-3 backdrop-blur">
            <button
              type="button"
              data-testid="system-file-binary-back"
              aria-label={t("返回系统文件")}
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
              {t("下载")}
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
    return (
      <DocumentEditor
        documentKey={document.path}
        revision={files.revision}
        title={document.name}
        description={document.description ?? files.activeEntry?.description ?? null}
        value={files.draft}
        dirty={files.dirty}
        saving={files.saving}
        readOnly={!document.editable}
        canDelete={files.canDelete}
        error={files.error}
        onChange={files.setDraft}
        onSave={() => void files.save()}
        onRevert={files.revert}
        onDownload={files.download}
        onDelete={() => void files.remove()}
        onBack={files.closeDocument}
      />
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
              label: isDirectory ? t("打开") : t("预览"),
              icon: isDirectory ? Eye : Eye,
              testId: "system-file-menu-open",
            },
            {
              id: "download",
              label: t("下载"),
              icon: Download,
              disabled: isDirectory,
              testId: "system-file-menu-download",
            },
            {
              id: "delete",
              label: t("删除"),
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
          } else if (id === "delete") {
            void files.removeEntry(entry);
          }
        }}
      />
    </>
  );
}
