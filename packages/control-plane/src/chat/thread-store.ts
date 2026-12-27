import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  DEFAULT_SIDE_THREAD_TITLE,
  MAIN_THREAD_ID,
  MAX_THREAD_TITLE_LENGTH,
  type AttachmentDto,
  type ChatMessageDto,
  type ThreadArchiveFilter,
  type ThreadDto,
  type ThreadKind,
  type ThreadUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { threads } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";
import { toThreadDto, type MessageRow, type ThreadRow } from "./run-model.js";
import { ThreadMessageStore } from "./thread-message-store.js";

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
  private readonly messages: ThreadMessageStore;

  constructor(options: ThreadStoreOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.realtime = options.realtime;
    this.onThreadDeleting = options.onThreadDeleting;
    this.messages = new ThreadMessageStore({
      db: options.db,
      clock: options.clock,
      realtime: options.realtime,
    });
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

  threadDto(row: ThreadRow): ThreadDto {
    return toThreadDto(row, this.messages.unreadCountFor(row));
  }

  serializeMessage(
    row: MessageRow,
    attachmentList: AttachmentDto[] = [],
  ): ChatMessageDto {
    return this.messages.serializeMessage(row, attachmentList);
  }

  getMessageRow(
    threadId: string,
    messageId: number,
  ): MessageRow | undefined {
    return this.messages.getMessageRow(threadId, messageId);
  }

  requireMessageRow(threadId: string, messageId: number): MessageRow {
    return this.messages.requireMessageRow(threadId, messageId);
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
      if (kind === "main") return this.messages.threadMatchesQuery(row, query);
      if (archived === "active" && row.archived) return false;
      if (archived === "archived" && !row.archived) return false;
      return this.messages.threadMatchesQuery(row, query);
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
    return this.messages.appendMessageToThread(input);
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
    return this.messages.selectMessageOption(threadId, messageId, option);
  }

  addMessageReaction(
    threadId: string,
    messageId: number,
    emoji: string,
  ): ChatMessageDto {
    this.ensureMainThread();
    this.requireThreadRow(threadId);
    return this.messages.addMessageReaction(threadId, messageId, emoji);
  }

  removeMessageReaction(
    threadId: string,
    messageId: number,
    emoji: string,
  ): ChatMessageDto {
    this.ensureMainThread();
    this.requireThreadRow(threadId);
    return this.messages.removeMessageReaction(threadId, messageId, emoji);
  }

  deleteMessage(threadId: string, messageId: number): void {
    this.ensureMainThread();
    this.requireThreadRow(threadId);
    this.messages.deleteMessage(threadId, messageId);
    this.broadcastThreadUpdated(threadId);
  }

  listMessages(threadId: string): MessageRow[] {
    return this.messages.listMessages(threadId);
  }

  listDisplayMessages(threadId: string): MessageRow[] {
    return this.messages.listDisplayMessages(threadId);
  }

  countOwnerMessages(threadId: string): number {
    return this.messages.countOwnerMessages(threadId);
  }

  latestOwnerQuery(threadId: string): string {
    return this.messages.latestOwnerQuery(threadId);
  }

  applyProvisionalSideTitle(thread: ThreadRow, content: string): string | null {
    const candidate = this.messages.applyProvisionalSideTitle(thread, content);
    if (!candidate) return null;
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
