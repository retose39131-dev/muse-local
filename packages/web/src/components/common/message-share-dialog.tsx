import { Check, Copy, Download, Link2 } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { Button } from "../ui/button";
import { DialogHeader } from "../ui/dialog-header";
import { ModalDialog } from "../ui/modal-dialog";
import { Spinner } from "../ui/spinner";

export interface MessageShareDialogProps {
  previewText: string;
  sourceCount: number;
  loadingSources?: boolean;
  copiedKind: "markdown" | "link" | null;
  onCopyMarkdown: () => void;
  onDownloadHtml: () => void;
  onCopyLink: () => void;
  onClose: () => void;
}

/**
 * Pure presentational Share Page dialog for exporting or copying a message as
 * clean Markdown, a standalone HTML page, or a local Thread link.
 */
export function MessageShareDialog({
  previewText,
  sourceCount,
  loadingSources = false,
  copiedKind,
  onCopyMarkdown,
  onDownloadHtml,
  onCopyLink,
  onClose,
}: MessageShareDialogProps) {
  const { t } = useI18n();
  return (
    <ModalDialog
      title={t("Share page")}
      size="sm"
      onClose={onClose}
      testId="message-share-dialog"
      panelClassName="flex flex-col gap-4 p-5"
    >
      <DialogHeader
        title={t("Share page")}
        closeLabel={t("Close")}
        onClose={onClose}
        closeTestId="close-message-share"
      />

      <p className="text-footnote text-text-secondary">
        {t(
          "Share this reply as clean Markdown, a standalone HTML page, or a local Thread link.",
        )}
      </p>

      <div className="rounded-16 border border-fill-divider bg-fill-secondary/60 px-3.5 py-2.5 text-footnote text-text-secondary">
        <p className="line-clamp-3 whitespace-pre-wrap break-words text-text-primary">
          {previewText}
        </p>
        {loadingSources ? (
          <div className="mt-1.5 flex items-center gap-1.5 text-caption-1 text-text-tertiary">
            <Spinner />
            <span>{t("Loading sources…")}</span>
          </div>
        ) : sourceCount > 0 ? (
          <p className="mt-1.5 text-caption-1 text-text-tertiary">
            {t("{count} sources included", { count: sourceCount })}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <Button
          type="button"
          variant="primary"
          data-testid="share-copy-markdown"
          onClick={onCopyMarkdown}
          className="w-full justify-center"
        >
          {copiedKind === "markdown" ? (
            <Check data-icon="inline-start" aria-hidden="true" />
          ) : (
            <Copy data-icon="inline-start" aria-hidden="true" />
          )}
          {copiedKind === "markdown"
            ? t("Markdown copied")
            : t("Copy shareable Markdown")}
        </Button>

        <Button
          type="button"
          variant="secondary"
          data-testid="share-download-html"
          onClick={onDownloadHtml}
          className="w-full justify-center"
        >
          <Download data-icon="inline-start" aria-hidden="true" />
          {t("Download standalone HTML")}
        </Button>

        <Button
          type="button"
          variant="ghost"
          data-testid="share-copy-link"
          onClick={onCopyLink}
          className="w-full justify-center"
        >
          {copiedKind === "link" ? (
            <Check data-icon="inline-start" aria-hidden="true" />
          ) : (
            <Link2 data-icon="inline-start" aria-hidden="true" />
          )}
          {copiedKind === "link" ? t("Link copied") : t("Copy Thread link")}
        </Button>
      </div>
    </ModalDialog>
  );
}
