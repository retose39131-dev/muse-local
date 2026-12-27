import { useState } from "react";
import { Download, FileText, Film, Music2 } from "lucide-react";
import type { AttachmentDto } from "@muse/shared";
import { attachmentMediaKind } from "../../lib/attachments";
import { formatBytes } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { attachmentRawUrl } from "../../lib/urls";
import { cn } from "../../lib/utils";
import { DialogHeader } from "../ui/dialog-header";
import { ModalDialog } from "../ui/modal-dialog";

export interface AttachmentGalleryProps {
  attachments: AttachmentDto[];
  className?: string;
}

/**
 * Pure presentation for uploaded message attachments: image thumbnails open a
 * lightbox, audio/video use native playback controls and other files remain
 * downloadable cards.
 */
export function AttachmentGallery({
  attachments,
  className,
}: AttachmentGalleryProps) {
  const { t } = useI18n();
  const [lightbox, setLightbox] = useState<AttachmentDto | null>(null);

  if (attachments.length === 0) return null;

  return (
    <>
      <div
        data-testid="message-attachments"
        className={cn("mt-2 flex flex-wrap items-start gap-2", className)}
      >
        {attachments.map((attachment) => {
          const kind = attachmentMediaKind(attachment);
          if (kind === "image") {
            return (
              <button
                key={attachment.id}
                type="button"
                data-testid="message-attachment"
                data-attachment-id={attachment.id}
                data-attachment-kind="image"
                data-workspace-path={attachment.workspacePath}
                aria-label={`${t("Preview image")} ${attachment.name}`}
                onClick={() => setLightbox(attachment)}
                className="group relative block h-24 w-36 overflow-hidden rounded-12 border border-fill-divider bg-fill-primary text-left shadow-elevation-1 outline-none transition duration-150 hover:shadow-elevation-2 focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                <img
                  data-testid="message-attachment-image"
                  src={attachmentRawUrl(attachment.id)}
                  alt={attachment.name}
                  loading="lazy"
                  className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                />
                <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/65 to-transparent px-2 pb-1 pt-4 text-caption-2 text-white">
                  {attachment.name}
                </span>
              </button>
            );
          }
          if (kind === "audio") {
            return (
              <div
                key={attachment.id}
                data-testid="message-attachment"
                data-attachment-id={attachment.id}
                data-attachment-kind="audio"
                data-workspace-path={attachment.workspacePath}
                className="w-[min(340px,100%)] rounded-14 border border-fill-divider bg-fill-primary/85 p-2"
              >
                <div className="mb-1 flex items-center gap-1.5 text-caption-1 font-medium text-text-primary">
                  <Music2 className="size-3.5 shrink-0 text-text-secondary" />
                  <span className="min-w-0 flex-1 truncate">{attachment.name}</span>
                  <span className="shrink-0 text-text-secondary">
                    {formatBytes(attachment.size)}
                  </span>
                </div>
                <audio
                  data-testid="message-attachment-audio"
                  controls
                  preload="metadata"
                  src={attachmentRawUrl(attachment.id)}
                  className="h-9 w-full"
                />
              </div>
            );
          }
          if (kind === "video") {
            return (
              <div
                key={attachment.id}
                data-testid="message-attachment"
                data-attachment-id={attachment.id}
                data-attachment-kind="video"
                data-workspace-path={attachment.workspacePath}
                className="w-[min(420px,100%)] overflow-hidden rounded-14 border border-fill-divider bg-fill-primary/85"
              >
                <video
                  data-testid="message-attachment-video"
                  controls
                  preload="metadata"
                  src={attachmentRawUrl(attachment.id)}
                  className="max-h-[320px] w-full bg-black"
                />
                <div className="flex items-center gap-1.5 px-2 py-1.5 text-caption-1 font-medium text-text-primary">
                  <Film className="size-3.5 shrink-0 text-text-secondary" />
                  <span className="min-w-0 flex-1 truncate">{attachment.name}</span>
                  <span className="shrink-0 text-text-secondary">
                    {formatBytes(attachment.size)}
                  </span>
                </div>
              </div>
            );
          }
          return (
            <a
              key={attachment.id}
              data-testid="message-attachment"
              data-attachment-id={attachment.id}
              data-attachment-kind="file"
              data-workspace-path={attachment.workspacePath}
              href={attachmentRawUrl(attachment.id, true)}
              download={attachment.name}
              className="inline-flex max-w-full items-center gap-1.5 rounded-10 border border-fill-divider bg-fill-primary/75 px-2 py-1 text-caption-1 font-medium text-text-primary transition-colors duration-150 hover:bg-fill-primary"
            >
              <FileText className="size-3.5 shrink-0 text-text-secondary" />
              <span className="truncate">{attachment.name}</span>
              <span className="shrink-0 text-text-secondary">
                {formatBytes(attachment.size)}
              </span>
              <Download className="size-3.5 shrink-0 text-text-secondary" />
            </a>
          );
        })}
      </div>

      {lightbox ? (
        <ModalDialog
          title={`${lightbox.name} ${t("preview")}`}
          onClose={() => setLightbox(null)}
          testId="attachment-lightbox"
          size="xl"
          overlayClassName="bg-fill-dialog-overlay backdrop-blur-sm"
          className="p-4"
          panelClassName="flex max-h-[92vh] max-w-5xl flex-col overflow-hidden rounded-3xl border border-fill-divider bg-bg-primary"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-fill-divider px-4 py-3">
            <DialogHeader
              title={lightbox.name}
              closeLabel={t("Close image preview")}
              onClose={() => setLightbox(null)}
              closeTestId="attachment-lightbox-close"
              className="min-w-0 flex-1"
            />
            <a
              data-testid="attachment-lightbox-download"
              href={attachmentRawUrl(lightbox.id, true)}
              download={lightbox.name}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-fill-divider px-2.5 text-caption-1 font-medium text-text-primary transition-colors duration-150 hover:bg-fill-secondary"
            >
              <Download className="size-3.5" />
              {t("Download")}
            </a>
          </header>
          <div className="muse-scrollbar flex min-h-0 flex-1 items-center justify-center overflow-auto bg-fill-secondary/60 p-4">
            <img
              data-testid="attachment-lightbox-image"
              src={attachmentRawUrl(lightbox.id)}
              alt={lightbox.name}
              className="max-h-[75vh] max-w-full rounded-xl object-contain shadow-elevation-1"
            />
          </div>
        </ModalDialog>
      ) : null}
    </>
  );
}
