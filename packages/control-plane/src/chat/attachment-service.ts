import { randomUUID } from "node:crypto";
import path from "node:path";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_NAME_LENGTH,
  normalizeMimeType,
  type AttachmentDto,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { attachments, threads } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import { mapSandboxError } from "../sandbox/errors.js";
import { readSandboxFileBytes } from "../sandbox/files.js";

type AttachmentRow = typeof attachments.$inferSelect;

export interface AttachmentServiceOptions {
  db: MuseDatabase;
  sandboxClient: SandboxClientLike;
  clock?: () => Date;
}

export interface UploadAttachmentInput {
  name: string;
  mimeType?: string | null;
  bytes: Uint8Array;
}

function toDto(row: AttachmentRow): AttachmentDto {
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

function sanitizeDisplayName(raw: string): string {
  const base = path.basename(raw.replace(/\\/g, "/")).trim();
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "");
  if (!cleaned || cleaned === "." || cleaned === "..") {
    throw new AppError(400, "INVALID_ATTACHMENT_NAME", "Attachment file name is invalid");
  }
  return cleaned.slice(0, MAX_ATTACHMENT_NAME_LENGTH);
}

function sanitizeWorkspaceSegment(name: string): string {
  const segment = name
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 120);
  return segment || "file";
}

function decodeUtf8OrNull(bytes: Uint8Array): string | null {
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

export interface AttachmentRawContent {
  attachment: AttachmentDto;
  bytes: Buffer;
}

export class AttachmentService {
  private readonly db: MuseDatabase;
  private readonly sandbox: SandboxClientLike;
  private readonly clock: () => Date;

  constructor(options: AttachmentServiceOptions) {
    this.db = options.db;
    this.sandbox = options.sandboxClient;
    this.clock = options.clock ?? (() => new Date());
  }

  private getRow(attachmentId: string): AttachmentRow {
    const row = this.db
      .select()
      .from(attachments)
      .where(eq(attachments.id, attachmentId))
      .get();
    if (!row) {
      throw new AppError(404, "ATTACHMENT_NOT_FOUND", `Attachment ${attachmentId} was not found`);
    }
    return row;
  }

  async readBytesForAttachment(
    attachment: AttachmentDto,
    options: { signal?: AbortSignal } = {},
  ): Promise<Buffer> {
    try {
      const raw = await readSandboxFileBytes(
        this.sandbox,
        attachment.workspacePath,
        options,
      );
      return raw.bytes;
    } catch (error) {
      throw mapSandboxError(error);
    }
  }

  async readRaw(
    attachmentId: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<AttachmentRawContent> {
    const row = this.getRow(attachmentId);
    const attachment = toDto(row);
    const bytes = await this.readBytesForAttachment(attachment, options);
    return { attachment, bytes };
  }

  private ensureThreadExists(threadId: string): void {
    const thread = this.db
      .select({ id: threads.id })
      .from(threads)
      .where(eq(threads.id, threadId))
      .get();
    if (!thread) {
      throw new AppError(404, "THREAD_NOT_FOUND", `Thread ${threadId} was not found`);
    }
  }

  async upload(
    threadId: string,
    input: UploadAttachmentInput,
  ): Promise<AttachmentDto> {
    this.ensureThreadExists(threadId);
    const name = sanitizeDisplayName(input.name);
    const bytes = input.bytes;
    if (bytes.byteLength > MAX_ATTACHMENT_BYTES) {
      throw new AppError(413, "ATTACHMENT_TOO_LARGE", `Attachment exceeds the ${MAX_ATTACHMENT_BYTES}-byte limit`);
    }
    const mimeTypeRaw = input.mimeType?.trim();
    const normalizedMime = normalizeMimeType(mimeTypeRaw);
    const mimeType =
      normalizedMime.length <= 200 &&
      /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(
        normalizedMime,
      )
        ? normalizedMime
        : "application/octet-stream";
    const id = randomUUID();
    const workspacePath = `attachments/${id}-${sanitizeWorkspaceSegment(name)}`;

    if (typeof this.sandbox.writeFileBytes === "function") {
      await this.sandbox.writeFileBytes(workspacePath, bytes);
    } else {
      const text = decodeUtf8OrNull(bytes);
      if (text === null) {
        throw new AppError(400, "ATTACHMENT_BINARY_UNSUPPORTED", "This Sandbox connection does not support binary attachments");
      }
      await this.sandbox.writeFile(workspacePath, text);
    }

    const now = this.clock().getTime();
    try {
      const row = this.db
        .insert(attachments)
        .values({
          id,
          threadId,
          messageId: null,
          name,
          workspacePath,
          mimeType,
          size: bytes.byteLength,
          createdAt: now,
        })
        .returning()
        .get();
      return toDto(row);
    } catch (error) {
      try {
        await this.sandbox.deleteFile?.(workspacePath).catch(() => {});
      } catch {
        // Best-effort cleanup must not mask the original DB persistence error.
      }
      throw error;
    }
  }

  listForThread(threadId: string): AttachmentDto[] {
    this.ensureThreadExists(threadId);
    return this.db
      .select()
      .from(attachments)
      .where(eq(attachments.threadId, threadId))
      .orderBy(asc(attachments.createdAt), asc(attachments.id))
      .all()
      .map(toDto);
  }

  listForMessage(messageId: number): AttachmentDto[] {
    return this.db
      .select()
      .from(attachments)
      .where(eq(attachments.messageId, messageId))
      .orderBy(asc(attachments.createdAt), asc(attachments.id))
      .all()
      .map(toDto);
  }

  listByMessageIds(threadId: string): Map<number, AttachmentDto[]> {
    const map = new Map<number, AttachmentDto[]>();
    for (const attachment of this.listForThread(threadId)) {
      if (attachment.messageId === null) continue;
      const list = map.get(attachment.messageId) ?? [];
      list.push(attachment);
      map.set(attachment.messageId, list);
    }
    return map;
  }

  validateForLink(threadId: string, attachmentIds: string[]): AttachmentDto[] {
    this.ensureThreadExists(threadId);
    const uniqueIds = [...new Set(attachmentIds)];
    if (uniqueIds.length === 0) return [];
    const rows = this.db
      .select()
      .from(attachments)
      .where(inArray(attachments.id, uniqueIds))
      .all();
    if (rows.length !== uniqueIds.length) {
      throw new AppError(400, "INVALID_ATTACHMENTS", "One or more attachments do not exist");
    }
    for (const row of rows) {
      if (row.threadId !== threadId) {
        throw new AppError(400, "INVALID_ATTACHMENTS", "Attachments must belong to the same Thread");
      }
      if (row.messageId !== null) {
        throw new AppError(400, "ATTACHMENTS_ALREADY_LINKED", "Attachment has already been linked to another message");
      }
    }
    const byId = new Map(rows.map((row) => [row.id, toDto(row)]));
    return uniqueIds
      .map((id) => byId.get(id))
      .filter((row): row is AttachmentDto => row !== undefined);
  }

  linkToMessage(attachmentIds: string[], messageId: number): void {
    const uniqueIds = [...new Set(attachmentIds)];
    if (uniqueIds.length === 0) return;
    this.db
      .update(attachments)
      .set({ messageId })
      .where(
        and(inArray(attachments.id, uniqueIds), isNull(attachments.messageId)),
      )
      .run();
  }
}
