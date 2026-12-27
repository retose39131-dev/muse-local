import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import {
  DEFAULT_SIDE_THREAD_TITLE,
  MAIN_THREAD_ID,
  MAX_THREAD_TITLE_LENGTH,
  type AttachmentDto,
  type ChatMessageDto,
  type MessageReactionDto,
  type ReplyPreviewDto,
  type ThreadArchiveFilter,
  type ThreadDto,
  type ThreadKind,
  type ThreadUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { messageReactions, messages, threads } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";
import {
  cleanProvisionalSideTitle,
  isDefaultSideTitle,
} from "./activity-summarizer.js";
import { parsePresentedOptions } from "./presentation.js";
import {
  replySnippet,
  toMessageDto,
  toThreadDto,
  type MessageRow,
  type ThreadRow,
} from "./run-model.js";

export interface ThreadStoreOptions {
  db: MuseDatabase;
  clock: () => Date;
  realtime: RealtimeHub;
  onThreadDeleting?: (threadId: string, now: number) => void;
}

export class ThreadStore {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly realtime: RealtimeHub;
  private readonly onThreadDeleting?: (threadId: string, now: number) => void;

  constructor(options: ThreadStoreOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.realtime = options.realtime;
    this.onThreadDeleting = options.onThreadDeleting;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  ensureMainThread(): ThreadDto {
    const existing = this.getThreadRow(MAIN_THREAD_ID);
    if (existing) return this.threadDto(existing);
    const now = this.nowMs();
    this.db
      .insert(threads)
      .values({
        id: MAIN_THREAD_ID,
        kind: "main",
        title: "Main Chat",
        pinned: false,
        titleManuallySet: false,
        archived: false,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();
    const row = this.getThreadRow(MAIN_THREAD_ID);
    if (!row) {
      throw new Error("Unable to create Main Chat thread");
    }
    return this.threadDto(row);
  }

  getThreadRow(id: string): ThreadRow | undefined {
    return this.db.select().from(threads).where(eq(threads.id, id)).get();
  }

  requireThreadRow(threadId: string): ThreadRow {
    const row = this.getThreadRow(threadId);
    if (!row) {
      throw new AppError(
        404,
        "THREAD_NOT_FOUND",
        `Thread ${threadId} was not found`,
      );
    }
    return row;
  }

  private unreadCountFor(row: ThreadRow): number {
    const cutoff = row.lastReadAt ?? 0;
    const result = this.db
      .select({ value: sql<number>`count(*)` })
      .from(messages)
      .where(
        and(
          eq(messages.threadId, row.id),
          eq(messages.role, "assistant"),
          sql`${messages.createdAt} > ${cutoff}`,
          sql`(${messages.content} != '' OR (${messages.options} IS NOT NULL AND ${messages.options} != '[]'))`,
        ),
      )
      .get();
    return Number(result?.value ?? 0);
  }

  threadDto(row: ThreadRow): ThreadDto {
    return toThreadDto(row, this.unreadCountFor(row));
  }

  private reactionsFor(messageId: number): MessageReactionDto[] {
    return this.db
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

  private replyPreviewFor(row: MessageRow): ReplyPreviewDto | null {
    if (row.replyToMessageId === null || row.replyToMessageId === undefined) {
      return null;
    }
    const target = this.db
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

  serializeMessage(
    row: MessageRow,
    attachmentList: AttachmentDto[] = [],
  ): ChatMessageDto {
    return toMessageDto(
      row,
      attachmentList,
      this.reactionsFor(row.id),
      this.replyPreviewFor(row),
    );
  }

  getMessageRow(
    threadId: string,
    messageId: number,
  ): MessageRow | undefined {
    return this.db
      .select()
      .from(messages)
      .where(and(eq(messages.id, messageId), eq(messages.threadId, threadId)))
      .get();
  }

  requireMessageRow(threadId: string, messageId: number): MessageRow {
    const row = this.getMessageRow(threadId, messageId);
    if (!row) {
      throw new AppError(
        404,
        "MESSAGE_NOT_FOUND",
        `Message ${messageId} was not found in this Thread`,
      );
    }
    return row;
  }

  broadcastThreadUpdated(threadId: string, now?: number): void {
    if (now !== undefined) {
      this.db
        .update(threads)
        .set({ updatedAt: now })
        .where(eq(threads.id, threadId))
        .run();
    }
    const row = this.getThreadRow(threadId);
    if (row) {
      this.realtime.broadcast({
        type: "thread.updated",
        thread: this.threadDto(row),
      });
    }
  }

  private threadMatchesQuery(row: ThreadRow, query: string): boolean {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    if ((row.title ?? "").toLowerCase().includes(needle)) return true;
    const match = this.db
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.threadId, row.id),
          sql`instr(lower(${messages.content}), ${needle}) > 0`,
        ),
      )
      .limit(1)
      .get();
    return match !== undefined;
  }

  listThreads(
    filter: {
      q?: string;
      archived?: ThreadArchiveFilter;
      kind?: ThreadKind;
    } = {},
  ): ThreadDto[] {
    this.ensureMainThread();
    const archived = filter.archived ?? "active";
    const query = filter.q?.trim() ?? "";
    const rows = this.db.select().from(threads).all();
    const filtered = rows.filter((row) => {
      const kind: ThreadKind = row.kind === "side" ? "side" : "main";
      if (filter.kind && filter.kind !== kind) return false;
      if (kind === "main") return this.threadMatchesQuery(row, query);
      if (archived === "active" && row.archived) return false;
      if (archived === "archived" && !row.archived) return false;
      return this.threadMatchesQuery(row, query);
    });
    return filtered
      .map((row) => this.threadDto(row))
      .sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "main" ? -1 : 1;
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (a.updatedAt !== b.updatedAt) {
          return a.updatedAt < b.updatedAt ? 1 : -1;
        }
        if (a.createdAt !== b.createdAt) {
          return a.createdAt < b.createdAt ? 1 : -1;
        }
        return a.id.localeCompare(b.id);
      });
  }

  createSideThread(
    title?: string,
    options: { pinned?: boolean } = {},
  ): ThreadDto {
    this.ensureMainThread();
    const normalized = title?.trim();
    if (normalized && normalized.length > MAX_THREAD_TITLE_LENGTH) {
      throw new AppError(400, "VALIDATION_ERROR", "Thread title is too long");
    }
    const now = this.nowMs();
    const row = this.db
      .insert(threads)
      .values({
        id: `side-${randomUUID()}`,
        kind: "side",
        title: normalized || DEFAULT_SIDE_THREAD_TITLE,
        pinned: options.pinned ?? false,
        titleManuallySet: Boolean(normalized),
        archived: false,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    const dto = this.threadDto(row);
    this.realtime.broadcast({ type: "thread.created", thread: dto });
    return dto;
  }

  appendMessageToThread(input: {
    threadId: string;
    content: string;
    role: "owner" | "assistant";
  }): { thread: ThreadDto; message: ChatMessageDto } {
    this.ensureMainThread();
    const thread = this.getThreadRow(input.threadId);
    if (!thread) {
      throw new AppError(
        404,
        "THREAD_NOT_FOUND",
        `Thread ${input.threadId} was not found`,
      );
    }
    const content = input.content.trim();
    if (!content) {
      throw new AppError(400, "VALIDATION_ERROR", "Message cannot be empty");
    }
    const now = this.nowMs();
    const inserted = this.db
      .insert(messages)
      .values({
        threadId: input.threadId,
        role: input.role,
        content,
        status: "complete",
        runId: null,
        toolCallId: null,
        toolName: null,
        toolCalls: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    this.db
      .update(threads)
      .set({ updatedAt: now })
      .where(eq(threads.id, input.threadId))
      .run();
    const updatedThread = this.getThreadRow(input.threadId) ?? thread;
    const message = this.serializeMessage(inserted);
    this.realtime.broadcast({
      type: "thread.message.created",
      threadId: input.threadId,
      runId: null,
      message,
    });
    this.realtime.broadcast({
      type: "thread.updated",
      thread: this.threadDto(updatedThread),
    });
    return { thread: this.threadDto(updatedThread), message };
  }

  updateThread(threadId: string, request: ThreadUpdateRequest): ThreadDto {
    this.ensureMainThread();
    const row = this.getThreadRow(threadId);
    if (!row) {
      throw new AppError(
        404,
        "THREAD_NOT_FOUND",
        `Thread ${threadId} was not found`,
      );
    }
    if (row.kind !== "side") {
      throw new AppError(
        409,
        "MAIN_THREAD_IMMUTABLE",
        "Main Chat is fixed at the top and cannot be renamed, archived or deleted",
      );
    }
    let title = row.title;
    if (request.title !== undefined) {
      const normalized = request.title.trim();
      if (!normalized) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "Thread title cannot be empty",
        );
      }
      if (normalized.length > MAX_THREAD_TITLE_LENGTH) {
        throw new AppError(400, "VALIDATION_ERROR", "Thread title is too long");
      }
      title = normalized;
    }
    const updated = this.db
      .update(threads)
      .set({
        title,
        pinned: request.pinned ?? row.pinned,
        titleManuallySet:
          request.title !== undefined ? true : (row.titleManuallySet ?? false),
        archived: request.archived ?? row.archived,
        updatedAt: this.nowMs(),
      })
      .where(eq(threads.id, threadId))
      .returning()
      .get();
    const dto = this.threadDto(updated);
    this.realtime.broadcast({ type: "thread.updated", thread: dto });
    return dto;
  }

  deleteThread(threadId: string): void {
    this.ensureMainThread();
    const row = this.getThreadRow(threadId);
    if (!row) {
      throw new AppError(
        404,
        "THREAD_NOT_FOUND",
        `Thread ${threadId} was not found`,
      );
    }
    if (row.kind !== "side") {
      throw new AppError(
        409,
        "MAIN_THREAD_IMMUTABLE",
        "Main Chat is fixed at the top and cannot be deleted",
      );
    }
    const now = this.nowMs();
    this.onThreadDeleting?.(threadId, now);
    this.db.delete(threads).where(eq(threads.id, threadId)).run();
    this.realtime.broadcast({ type: "thread.deleted", threadId });
  }

  markThreadRead(threadId: string): ThreadDto {
    this.ensureMainThread();
    const row = this.requireThreadRow(threadId);
    const now = this.nowMs();
    this.db
      .update(threads)
      .set({ lastReadAt: now })
      .where(eq(threads.id, threadId))
      .run();
    const updated = this.getThreadRow(threadId) ?? row;
    this.realtime.broadcast({
      type: "thread.updated",
      thread: this.threadDto(updated),
    });
    return this.threadDto(updated);
  }

  selectMessageOption(
    threadId: string,
    messageId: number,
    option: string,
  ): { message: ChatMessageDto; selected: boolean } {
    this.ensureMainThread();
    this.requireThreadRow(threadId);
    const row = this.requireMessageRow(threadId, messageId);
    if (row.role !== "assistant") {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Only assistant option groups can be answered",
      );
    }
    const options = parsePresentedOptions(row.options);
    const normalized = option.trim();
    if (!options.some((item) => item.sendText === normalized)) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Option does not belong to this message",
      );
    }
    if (row.selectedOption) {
      return { message: this.serializeMessage(row), selected: false };
    }
    const now = this.nowMs();
    this.db
      .update(messages)
      .set({ selectedOption: normalized, selectedOptionAt: now, updatedAt: now })
      .where(eq(messages.id, row.id))
      .run();
    const updated = this.getMessageRow(threadId, messageId) ?? row;
    const dto = this.serializeMessage(updated);
    this.realtime.broadcast({
      type: "thread.message.updated",
      threadId,
      message: dto,
    });
    return { message: dto, selected: true };
  }

  addMessageReaction(
    threadId: string,
    messageId: number,
    emoji: string,
  ): ChatMessageDto {
    this.ensureMainThread();
    this.requireThreadRow(threadId);
    const row = this.requireMessageRow(threadId, messageId);
    const normalized = emoji.trim();
    const now = this.nowMs();
    this.db
      .insert(messageReactions)
      .values({ messageId, emoji: normalized, createdAt: now })
      .onConflictDoNothing()
      .run();
    const reactions = this.reactionsFor(messageId);
    this.realtime.broadcast({
      type: "message.reaction.updated",
      threadId,
      messageId,
      reactions,
    });
    return this.serializeMessage(row);
  }

  removeMessageReaction(
    threadId: string,
    messageId: number,
    emoji: string,
  ): ChatMessageDto {
    this.ensureMainThread();
    this.requireThreadRow(threadId);
    const row = this.requireMessageRow(threadId, messageId);
    const normalized = emoji.trim();
    this.db
      .delete(messageReactions)
      .where(
        and(
          eq(messageReactions.messageId, messageId),
          eq(messageReactions.emoji, normalized),
        ),
      )
      .run();
    const reactions = this.reactionsFor(messageId);
    this.realtime.broadcast({
      type: "message.reaction.updated",
      threadId,
      messageId,
      reactions,
    });
    return this.serializeMessage(row);
  }

  deleteMessage(threadId: string, messageId: number): void {
    this.ensureMainThread();
    this.requireThreadRow(threadId);
    const row = this.requireMessageRow(threadId, messageId);
    if (row.status === "streaming") {
      throw new AppError(
        409,
        "MESSAGE_STREAMING",
        "A streaming message cannot be deleted while its Run is active",
      );
    }
    this.db
      .update(messages)
      .set({ replyToMessageId: null })
      .where(eq(messages.replyToMessageId, messageId))
      .run();
    this.db.delete(messages).where(eq(messages.id, messageId)).run();
    this.realtime.broadcast({
      type: "thread.message.deleted",
      threadId,
      messageId,
    });
    this.broadcastThreadUpdated(threadId);
  }

  listMessages(threadId: string): MessageRow[] {
    return this.db
      .select()
      .from(messages)
      .where(eq(messages.threadId, threadId))
      .orderBy(asc(messages.id))
      .all();
  }

  listDisplayMessages(threadId: string): MessageRow[] {
    return this.listMessages(threadId).filter((row) => {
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

  countOwnerMessages(threadId: string): number {
    return this.db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.threadId, threadId), eq(messages.role, "owner")))
      .all().length;
  }

  latestOwnerQuery(threadId: string): string {
    const rows = this.db
      .select()
      .from(messages)
      .where(eq(messages.threadId, threadId))
      .orderBy(desc(messages.id))
      .all();
    return (
      rows.find((row) => row.role === "owner" && row.command === null)
        ?.content ?? ""
    );
  }

  applyProvisionalSideTitle(thread: ThreadRow, content: string): string | null {
    const shouldAutoTitle =
      thread.kind === "side" &&
      !(thread.titleManuallySet ?? false) &&
      isDefaultSideTitle(thread.title) &&
      this.countOwnerMessages(thread.id) === 0;
    if (!shouldAutoTitle) return null;
    const candidate = cleanProvisionalSideTitle(content);
    if (!candidate) return null;
    const titleNow = this.nowMs();
    this.db
      .update(threads)
      .set({ title: candidate, updatedAt: titleNow })
      .where(eq(threads.id, thread.id))
      .run();
    const titleRow = this.getThreadRow(thread.id);
    if (titleRow) {
      this.realtime.broadcast({
        type: "thread.updated",
        thread: this.threadDto(titleRow),
      });
    }
    return candidate;
  }
}
