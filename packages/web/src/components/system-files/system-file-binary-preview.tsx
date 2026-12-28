import { ArrowLeft, Download, FileQuestion } from "lucide-react";
import type { SystemFileContentResponse } from "@muse/shared";
import { formatBytes } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { sandboxFileRawUrl } from "../../lib/urls";
import { Button } from "../ui/button";

export interface SystemFileBinaryPreviewProps {
  document: Pick<
    SystemFileContentResponse,
    "name" | "path" | "mimeType" | "size"
  >;
  onBack: () => void;
}

export function SystemFileBinaryPreview({
  document,
  onBack,
}: SystemFileBinaryPreviewProps) {
  const { t } = useI18n();
  const isImage = document.mimeType.toLowerCase().startsWith("image/");

  return (
    <div
      data-testid="system-file-binary"
      className="flex min-h-full w-full flex-col bg-background text-foreground"
    >
      <header
        data-print-hidden
        className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background/95 px-3 backdrop-blur"
      >
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          data-testid="system-file-binary-back"
          aria-label={t("Back to system files")}
          title={t("Back to system files")}
          onClick={onBack}
        >
          <ArrowLeft />
        </Button>
        <h1 className="min-w-0 flex-1 truncate text-[14px] font-semibold">
          {document.name}
        </h1>
        <Button variant="outline" size="sm" asChild>
          <a
            data-testid="system-file-binary-download"
            href={sandboxFileRawUrl(document.path, true)}
            download={document.name}
          >
            <Download data-icon="inline-start" />
            {t("Download")}
          </a>
        </Button>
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
              {t(
                "This binary file cannot be edited inline. Download it to open locally.",
              )}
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
