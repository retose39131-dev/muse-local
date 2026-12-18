import { useState } from "react";
import type { AttachmentDto } from "@muse/shared";
import { api } from "../lib/api";
import { translateError, useI18n } from "../lib/i18n";

export function useAttachmentUpload(threadId: string) {
  const { t } = useI18n();
  const [pendingAttachments, setPendingAttachments] = useState<AttachmentDto[]>(
    [],
  );
  const [uploading, setUploading] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);

  const uploadFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setUploading(true);
    setAttachmentError(null);
    try {
      for (const file of files) {
        const response = await api.uploadAttachment(threadId, file);
        setPendingAttachments((current) => [
          ...current,
          response.attachment,
        ]);
      }
    } catch (caught) {
      setAttachmentError(
        caught instanceof Error
          ? translateError(caught.message)
          : t("Unable to upload attachment"),
      );
    } finally {
      setUploading(false);
    }
  };

  return {
    pendingAttachments,
    setPendingAttachments,
    uploading,
    attachmentError,
    setAttachmentError,
    uploadFiles,
  };
}
