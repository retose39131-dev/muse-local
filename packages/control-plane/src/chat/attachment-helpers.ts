import path from "node:path";
import {
  MAX_ATTACHMENT_NAME_LENGTH,
  normalizeMimeType,
  type AttachmentDto,
} from "@muse/shared";
import type { attachments } from "../db/schema.js";
import { AppError } from "../errors.js";

export type AttachmentRow = typeof attachments.$inferSelect;

const VALID_MIME_TYPE_RE =
  /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;

export function toAttachmentDto(row: AttachmentRow): AttachmentDto {
  return {
    id: row.id,
    threadId: row.threadId,
    messageId: row.messageId,
    name: row.name,
    workspacePath: row.workspacePath,
    mimeType: row.mimeType,
    size: row.size,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

export function sanitizeDisplayName(raw: string): string {
  const base = path.basename(raw.replace(/\\/g, "/")).trim();
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "");
  if (!cleaned || cleaned === "." || cleaned === "..") {
    throw new AppError(
      400,
      "INVALID_ATTACHMENT_NAME",
      "Attachment file name is invalid",
    );
  }
  return cleaned.slice(0, MAX_ATTACHMENT_NAME_LENGTH);
}

export function sanitizeWorkspaceSegment(name: string): string {
  const segment = name
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 120);
  return segment || "file";
}

export function normalizeAttachmentMimeType(
  raw: string | null | undefined,
): string {
  const normalized = normalizeMimeType(raw?.trim());
  return normalized.length <= 200 && VALID_MIME_TYPE_RE.test(normalized)
    ? normalized
    : "application/octet-stream";
}

export function decodeUtf8OrNull(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export function formatAttachmentManifest(list: AttachmentDto[]): string {
  if (list.length === 0) return "";
  const lines = list.map(
    (attachment) =>
      `- ${attachment.name}: ${attachment.workspacePath} (${attachment.mimeType}, ${attachment.size} bytes)`,
  );
  return [
    "",
    "[Attachments in the Sandbox workspace — read with sandbox_read_file]",
    ...lines,
  ].join("\n");
}
