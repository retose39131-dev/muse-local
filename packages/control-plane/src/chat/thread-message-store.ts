import { and, eq } from "drizzle-orm";
import type {
  AttachmentDto,
  ChatMessageDto,
  ThreadDto,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { messageReactions, messages, threads } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";
import {
  cleanProvisionalSideTitle,
  isDefaultSideTitle,
} from "./activity-summarizer.js";
import { toThreadDto, type MessageRow, type ThreadRow } from "./run-model.js";
import {
  countThreadOwnerMessages,
  countUnreadAssistantMessages,
  findLatestOwnerQuery,
  findThreadMessageRow,
  findThreadRow,
  listDisplayThreadMessageRows,
  listMessageReactions,
  listThreadMessageRows,
  matchesThreadQuery,
  requireThreadMessageRow,
  requireThreadRow,
  resolveMessageOption,
  serializeThreadMessage,
} from "./thread-message-queries.js";

export interface ThreadMessageStoreOptions {
  db: MuseDatabase;
  clock: () => Date;
  realtime: RealtimeHub;
}

export class ThreadMessageStore {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly realtime: RealtimeHub;

  constructor(options: ThreadMessageStoreOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.realtime = options.realtime;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private broadcastReactions(threadId: string, row: MessageRow): ChatMessageDto {
    const reactions = listMessageReactions(this.db, row.id);
    this.realtime.broadcast({
      type: "message.reaction.updated",
      threadId,
      messageId: row.id,
      reactions,
    });
    return this.serializeMessage(row);
  }

  unreadCountFor(row: ThreadRow): number {
    return countUnreadAssistantMessages(this.db, row);
  }

  appendMessageToThread(input: {
    threadId: string;
    content: string;
    role: "owner" | "assistant";
  }): { thread: ThreadDto; message: ChatMessageDto } {
    const thread = requireThreadRow(this.db, input.threadId);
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
    const updatedThread = findThreadRow(this.db, input.threadId) ?? thread;
    const message = this.serializeMessage(inserted);
    this.realtime.broadcast({
      type: "thread.message.created",
      threadId: input.threadId,
      runId: null,
      message,
    });
    const threadDto = toThreadDto(
      updatedThread,
      this.unreadCountFor(updatedThread),
    );
    this.realtime.broadcast({ type: "thread.updated", thread: threadDto });
    return { thread: threadDto, message };
  }

  serializeMessage(
    row: MessageRow,
    attachmentList: AttachmentDto[] = [],
  ): ChatMessageDto {
    return serializeThreadMessage(this.db, row, attachmentList);
  }

  getMessageRow(
    threadId: string,
    messageId: number,
  ): MessageRow | undefined {
    return findThreadMessageRow(this.db, threadId, messageId);
  }

  requireMessageRow(threadId: string, messageId: number): MessageRow {
    return requireThreadMessageRow(this.db, threadId, messageId);
  }

  threadMatchesQuery(row: ThreadRow, query: string): boolean {
    return matchesThreadQuery(this.db, row, query);
  }

  selectMessageOption(
    threadId: string,
    messageId: number,
    option: string,
  ): { message: ChatMessageDto; selected: boolean } {
    const row = this.requireMessageRow(threadId, messageId);
    const normalized = resolveMessageOption(row, option);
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
    const row = this.requireMessageRow(threadId, messageId);
    const now = this.nowMs();
    this.db
      .insert(messageReactions)
      .values({ messageId, emoji: emoji.trim(), createdAt: now })
      .onConflictDoNothing()
      .run();
    return this.broadcastReactions(threadId, row);
  }

  removeMessageReaction(
    threadId: string,
    messageId: number,
    emoji: string,
  ): ChatMessageDto {
    const row = this.requireMessageRow(threadId, messageId);
    this.db
      .delete(messageReactions)
      .where(
        and(
          eq(messageReactions.messageId, messageId),
          eq(messageReactions.emoji, emoji.trim()),
        ),
      )
      .run();
    return this.broadcastReactions(threadId, row);
  }

  deleteMessage(threadId: string, messageId: number): void {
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
  }

  listMessages(threadId: string): MessageRow[] {
    return listThreadMessageRows(this.db, threadId);
  }

  listDisplayMessages(threadId: string): MessageRow[] {
    return listDisplayThreadMessageRows(this.db, threadId);
  }

  countOwnerMessages(threadId: string): number {
    return countThreadOwnerMessages(this.db, threadId);
  }

  latestOwnerQuery(threadId: string): string {
    return findLatestOwnerQuery(this.db, threadId);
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
    return candidate;
  }
}
