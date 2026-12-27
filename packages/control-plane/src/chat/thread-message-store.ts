import { and, asc, desc, eq, sql } from "drizzle-orm";
import type {
  AttachmentDto,
  ChatMessageDto,
  MessageReactionDto,
  ReplyPreviewDto,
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
import { parsePresentedOptions } from "./presentation.js";
import {
  replySnippet,
  toMessageDto,
  toThreadDto,
  type MessageRow,
  type ThreadRow,
} from "./run-model.js";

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

  unreadCountFor(row: ThreadRow): number {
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

  appendMessageToThread(input: {
    threadId: string;
    content: string;
    role: "owner" | "assistant";
  }): { thread: ThreadDto; message: ChatMessageDto } {
    const thread = this.db
      .select()
      .from(threads)
      .where(eq(threads.id, input.threadId))
      .get();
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
    const updatedThread =
      this.db
        .select()
        .from(threads)
        .where(eq(threads.id, input.threadId))
        .get() ?? thread;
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

  threadMatchesQuery(row: ThreadRow, query: string): boolean {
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

  selectMessageOption(
    threadId: string,
    messageId: number,
    option: string,
  ): { message: ChatMessageDto; selected: boolean } {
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
    return candidate;
  }
}
