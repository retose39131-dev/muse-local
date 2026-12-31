import { and, asc, desc, eq, gt, sql } from "drizzle-orm";
import type {
  AttachmentDto,
  ChatMessageDto,
  MessageReactionDto,
  ReplyPreviewDto,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { messageReactions, messages, threads } from "../db/schema.js";
import { AppError } from "../errors.js";
import { parsePresentedOptions } from "./presentation.js";
import {
  replySnippet,
  toMessageDto,
  type MessageRow,
  type ThreadRow,
} from "./run-model.js";
import { getThreadClearBoundary } from "./thread-clear-boundary.js";

export function resolveMessageOption(row: MessageRow, option: string): string {
  if (row.role !== "assistant") {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Only assistant option groups can be answered",
    );
  }
  const normalized = option.trim();
  if (!parsePresentedOptions(row.options).some((item) => item.sendText === normalized)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Option does not belong to this message",
    );
  }
  return normalized;
}

export function findThreadRow(
  db: MuseDatabase,
  threadId: string,
): ThreadRow | undefined {
  return db.select().from(threads).where(eq(threads.id, threadId)).get();
}

export function requireThreadRow(
  db: MuseDatabase,
  threadId: string,
): ThreadRow {
  const row = findThreadRow(db, threadId);
  if (!row) {
    throw new AppError(
      404,
      "THREAD_NOT_FOUND",
      `Thread ${threadId} was not found`,
    );
  }
  return row;
}

export function listMessageReactions(
  db: MuseDatabase,
  messageId: number,
): MessageReactionDto[] {
  return db
    .select()
    .from(messageReactions)
    .where(eq(messageReactions.messageId, messageId))
    .orderBy(asc(messageReactions.createdAt), asc(messageReactions.emoji))
    .all()
    .map((reaction) => ({
      emoji: reaction.emoji,
      createdAt: new Date(reaction.createdAt).toISOString(),
    }));
}

export function getReplyPreview(
  db: MuseDatabase,
  row: MessageRow,
): ReplyPreviewDto | null {
  if (row.replyToMessageId === null || row.replyToMessageId === undefined) {
    return null;
  }
  const target = db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.id, row.replyToMessageId),
        eq(messages.threadId, row.threadId),
      ),
    )
    .get();
  if (!target) return null;
  return {
    id: target.id,
    role: target.role === "assistant" ? "assistant" : "owner",
    content: replySnippet(target.content),
  };
}

export function countUnreadAssistantMessages(
  db: MuseDatabase,
  row: ThreadRow,
): number {
  const cutoff = row.lastReadAt ?? 0;
  const clearBoundary = getThreadClearBoundary(db, row.id);
  const conditions = [
    eq(messages.threadId, row.id),
    eq(messages.role, "assistant"),
    sql`${messages.createdAt} > ${cutoff}`,
    sql`(${messages.content} != '' OR (${messages.options} IS NOT NULL AND ${messages.options} != '[]'))`,
  ];
  if (clearBoundary) {
    conditions.push(gt(messages.id, clearBoundary.clearedAfterMessageId));
  }
  const result = db
    .select({ value: sql<number>`count(*)` })
    .from(messages)
    .where(and(...conditions))
    .get();
  return Number(result?.value ?? 0);
}

export function serializeThreadMessage(
  db: MuseDatabase,
  row: MessageRow,
  attachmentList: AttachmentDto[] = [],
): ChatMessageDto {
  return toMessageDto(
    row,
    attachmentList,
    listMessageReactions(db, row.id),
    getReplyPreview(db, row),
  );
}

export function findThreadMessageRow(
  db: MuseDatabase,
  threadId: string,
  messageId: number,
): MessageRow | undefined {
  return db
    .select()
    .from(messages)
    .where(and(eq(messages.id, messageId), eq(messages.threadId, threadId)))
    .get();
}

export function requireThreadMessageRow(
  db: MuseDatabase,
  threadId: string,
  messageId: number,
): MessageRow {
  const row = findThreadMessageRow(db, threadId, messageId);
  if (!row) {
    throw new AppError(
      404,
      "MESSAGE_NOT_FOUND",
      `Message ${messageId} was not found in this Thread`,
    );
  }
  return row;
}

export function matchesThreadQuery(
  db: MuseDatabase,
  row: ThreadRow,
  query: string,
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  if ((row.title ?? "").toLowerCase().includes(needle)) return true;
  const clearBoundary = getThreadClearBoundary(db, row.id);
  const conditions = [
    eq(messages.threadId, row.id),
    sql`instr(lower(${messages.content}), ${needle}) > 0`,
  ];
  if (clearBoundary) {
    conditions.push(gt(messages.id, clearBoundary.clearedAfterMessageId));
  }
  const match = db
    .select({ id: messages.id })
    .from(messages)
    .where(and(...conditions))
    .limit(1)
    .get();
  return match !== undefined;
}

export function listThreadMessageRows(
  db: MuseDatabase,
  threadId: string,
): MessageRow[] {
  return db
    .select()
    .from(messages)
    .where(eq(messages.threadId, threadId))
    .orderBy(asc(messages.id))
    .all();
}

export function listDisplayThreadMessageRows(
  db: MuseDatabase,
  threadId: string,
): MessageRow[] {
  const clearBoundary = getThreadClearBoundary(db, threadId);
  const minId = clearBoundary?.clearedAfterMessageId ?? 0;
  return listThreadMessageRows(db, threadId).filter((row) => {
    if (minId > 0 && row.id <= minId) return false;
    if (row.role === "owner") return true;
    if (row.role !== "assistant") return false;
    if (
      row.status === "complete" &&
      row.content.length === 0 &&
      parsePresentedOptions(row.options).length === 0
    ) {
      return false;
    }
    return true;
  });
}

export function countThreadOwnerMessages(
  db: MuseDatabase,
  threadId: string,
): number {
  return db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.threadId, threadId), eq(messages.role, "owner")))
    .all().length;
}

export function findLatestOwnerQuery(
  db: MuseDatabase,
  threadId: string,
): string {
  const clearBoundary = getThreadClearBoundary(db, threadId);
  const minId = clearBoundary?.clearedAfterMessageId ?? 0;
  const rows = db
    .select()
    .from(messages)
    .where(
      minId > 0
        ? and(eq(messages.threadId, threadId), gt(messages.id, minId))
        : eq(messages.threadId, threadId),
    )
    .orderBy(desc(messages.id))
    .all();
  return (
    rows.find((row) => row.role === "owner" && row.command === null)?.content ??
    ""
  );
}
