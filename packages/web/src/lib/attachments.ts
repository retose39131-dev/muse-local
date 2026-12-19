import { normalizeMimeType, type AttachmentDto } from "@muse/shared";

export type AttachmentMediaKind = "image" | "audio" | "video" | "file";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "m4a", "ogg", "aac", "flac"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov"]);

function extensionOf(name: string): string {
  const base = name.replace(/\\/g, "/").split("/").pop() ?? "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return "";
  return base.slice(dot + 1).toLowerCase();
}

export function normalizedAttachmentMime(
  mimeType: string | null | undefined,
): string {
  return normalizeMimeType(mimeType);
}

export function attachmentMediaKind(
  attachment: Pick<AttachmentDto, "mimeType" | "name">,
): AttachmentMediaKind {
  const mime = normalizedAttachmentMime(attachment.mimeType);
  if (mime.startsWith("image/")) {
    return mime === "image/svg+xml" ? "file" : "image";
  }
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  const extension = extensionOf(attachment.name);
  if (IMAGE_EXTENSIONS.has(extension)) return "image";
  if (AUDIO_EXTENSIONS.has(extension)) return "audio";
  if (VIDEO_EXTENSIONS.has(extension)) return "video";
  return "file";
}
