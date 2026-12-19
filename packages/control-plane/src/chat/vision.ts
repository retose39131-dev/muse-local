import { normalizeMimeType, type AttachmentDto } from "@muse/shared";
import type { LlmImageContentPart } from "../llm/gateway.js";

/** Upper bound for a single image forwarded to a multimodal model call. */
export const MAX_VISION_IMAGE_BYTES = 5 * 1024 * 1024;

const VISION_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

function normalizeImageMimeType(raw: string): string {
  const mime = normalizeMimeType(raw);
  return mime === "image/jpg" ? "image/jpeg" : mime;
}

function isVisionImageMimeType(raw: string): boolean {
  return VISION_IMAGE_MIME_TYPES.has(normalizeImageMimeType(raw));
}

export interface VisionAttachmentPreparation {
  imageParts: LlmImageContentPart[];
  notices: string[];
}

/**
 * Plans multimodal image parts for the compatible image attachment types.
 * Oversized or unreadable images degrade to a text notice pointing at the
 * Sandbox path instead of failing the whole Run.
 */
export async function prepareVisionAttachments(
  attachments: AttachmentDto[],
  readBytes: (attachment: AttachmentDto) => Promise<Uint8Array>,
): Promise<VisionAttachmentPreparation> {
  const imageParts: LlmImageContentPart[] = [];
  const notices: string[] = [];
  for (const attachment of attachments) {
    if (!isVisionImageMimeType(attachment.mimeType)) continue;
    const mimeType = normalizeImageMimeType(attachment.mimeType);
    if (attachment.size > MAX_VISION_IMAGE_BYTES) {
      notices.push(
        `[Image attachment "${attachment.name}" omitted from vision input: size ${attachment.size} bytes exceeds the ${MAX_VISION_IMAGE_BYTES}-byte limit. It remains readable in the Sandbox at ${attachment.workspacePath}.]`,
      );
      continue;
    }
    try {
      const bytes = await readBytes(attachment);
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_VISION_IMAGE_BYTES) {
        notices.push(
          `[Image attachment "${attachment.name}" omitted from vision input: ${
            bytes.byteLength === 0
              ? "file is empty"
              : "size exceeds the vision limit"
          }. It remains readable in the Sandbox at ${attachment.workspacePath}.]`,
        );
        continue;
      }
      imageParts.push({
        type: "image",
        image: Buffer.from(bytes).toString("base64"),
        mimeType,
      });
    } catch {
      notices.push(
        `[Image attachment "${attachment.name}" omitted from vision input: unable to read it from the Sandbox at ${attachment.workspacePath}.]`,
      );
    }
  }
  return { imageParts, notices };
}
