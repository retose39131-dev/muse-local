import { randomUUID } from "node:crypto";
import { and, asc, eq, type SQL } from "drizzle-orm";
import {
  DEFAULT_CHAT_WIDGET_HEIGHT,
  MAX_CHAT_WIDGET_CAPTION_LENGTH,
  MAX_CHAT_WIDGET_HEIGHT,
  MAX_CHAT_WIDGET_HTML_BYTES,
  MAX_CHAT_WIDGET_TITLE_LENGTH,
  MIN_CHAT_WIDGET_HEIGHT,
  type ChatWidgetDto,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { chatWidgets, threads } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";

export type ChatWidgetRow = typeof chatWidgets.$inferSelect;

export interface ChatWidgetServiceOptions {
  db: MuseDatabase;
  realtime?: Pick<RealtimeHub, "broadcast">;
  clock?: () => Date;
}

export interface CreateChatWidgetInput {
  threadId: string;
  runId?: string | null;
  messageId?: number | null;
  title: string;
  html: string;
  height?: number;
  caption?: string | null;
}

export interface ChatWidgetListFilter {
  threadId?: string;
  runId?: string;
}

function clampWidgetHeight(height: number | undefined): number {
  if (typeof height !== "number" || !Number.isFinite(height)) {
    return DEFAULT_CHAT_WIDGET_HEIGHT;
  }
  return Math.min(
    MAX_CHAT_WIDGET_HEIGHT,
    Math.max(MIN_CHAT_WIDGET_HEIGHT, Math.round(height)),
  );
}

function normalizeTitle(raw: unknown): string {
  const title = typeof raw === "string" ? raw.trim() : "";
  if (!title) {
    throw new AppError(400, "VALIDATION_ERROR", "Widget title is required");
  }
  if (title.length > MAX_CHAT_WIDGET_TITLE_LENGTH) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `Widget title must be at most ${MAX_CHAT_WIDGET_TITLE_LENGTH} characters`,
    );
  }
  return title;
}

function normalizeHtml(raw: unknown): string {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new AppError(400, "VALIDATION_ERROR", "Widget HTML is required");
  }
  if (Buffer.byteLength(raw, "utf8") > MAX_CHAT_WIDGET_HTML_BYTES) {
    throw new AppError(
      413,
      "WIDGET_HTML_TOO_LARGE",
      `Widget HTML exceeds maximum size of ${MAX_CHAT_WIDGET_HTML_BYTES} bytes`,
    );
  }
  return raw;
}

function normalizeCaption(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_CHAT_WIDGET_CAPTION_LENGTH) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `Widget caption must be at most ${MAX_CHAT_WIDGET_CAPTION_LENGTH} characters`,
    );
  }
  return trimmed;
}

function toChatWidgetDto(row: ChatWidgetRow): ChatWidgetDto {
  return {
    id: row.id,
    threadId: row.threadId,
    runId: row.runId,
    messageId: row.messageId,
    title: row.title,
    caption: row.caption,
    html: row.html,
    height: row.height,
    kind: "html",
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

/**
 * Persistence and realtime broadcast service for inline HTML Chat Widgets
 * stored in the `chat_widgets` table.
 */
export class ChatWidgetService {
  private readonly db: MuseDatabase;
  private readonly realtime?: Pick<RealtimeHub, "broadcast">;
  private readonly clock: () => Date;

  constructor(options: ChatWidgetServiceOptions) {
    this.db = options.db;
    this.realtime = options.realtime;
    this.clock = options.clock ?? (() => new Date());
  }

  private assertThreadExists(threadId: string): void {
    const found = this.db
      .select({ id: threads.id })
      .from(threads)
      .where(eq(threads.id, threadId))
      .get();
    if (!found) {
      throw new AppError(
        404,
        "THREAD_NOT_FOUND",
        `Thread ${threadId} was not found`,
      );
    }
  }

  private getRow(widgetId: string): ChatWidgetRow {
    const row = this.db
      .select()
      .from(chatWidgets)
      .where(eq(chatWidgets.id, widgetId))
      .get();
    if (!row) {
      throw new AppError(
        404,
        "WIDGET_NOT_FOUND",
        `Widget ${widgetId} was not found`,
      );
    }
    return row;
  }

  create(input: CreateChatWidgetInput): ChatWidgetDto {
    const threadId = typeof input.threadId === "string" ? input.threadId.trim() : "";
    if (!threadId) {
      throw new AppError(404, "THREAD_NOT_FOUND", "Thread was not found");
    }
    this.assertThreadExists(threadId);

    const title = normalizeTitle(input.title);
    const html = normalizeHtml(input.html);
    const height = clampWidgetHeight(input.height);
    const caption = normalizeCaption(input.caption);
    const runId =
      typeof input.runId === "string" && input.runId.trim().length > 0
        ? input.runId.trim()
        : null;
    const messageId =
      typeof input.messageId === "number" &&
      Number.isInteger(input.messageId) &&
      input.messageId > 0
        ? input.messageId
        : null;

    const row = this.db
      .insert(chatWidgets)
      .values({
        id: randomUUID(),
        threadId,
        runId,
        messageId,
        title,
        caption,
        html,
        height,
        kind: "html",
        createdAt: this.clock().getTime(),
      })
      .returning()
      .get();

    const dto = toChatWidgetDto(row);
    this.realtime?.broadcast({
      type: "widget.created",
      threadId: dto.threadId,
      widget: dto,
    });
    return dto;
  }

  list(filter: ChatWidgetListFilter = {}): ChatWidgetDto[] {
    const conditions: SQL[] = [];
    if (filter.threadId?.trim()) {
      conditions.push(eq(chatWidgets.threadId, filter.threadId.trim()));
    }
    if (filter.runId?.trim()) {
      conditions.push(eq(chatWidgets.runId, filter.runId.trim()));
    }
    const baseQuery = this.db.select().from(chatWidgets);
    const rows =
      conditions.length > 0
        ? baseQuery
            .where(and(...conditions))
            .orderBy(asc(chatWidgets.createdAt), asc(chatWidgets.id))
            .all()
        : baseQuery
            .orderBy(asc(chatWidgets.createdAt), asc(chatWidgets.id))
            .all();
    return rows.map(toChatWidgetDto);
  }

  get(widgetId: string): ChatWidgetDto {
    return toChatWidgetDto(this.getRow(widgetId));
  }

  delete(widgetId: string): void {
    const row = this.getRow(widgetId);
    this.db.delete(chatWidgets).where(eq(chatWidgets.id, row.id)).run();
    this.realtime?.broadcast({
      type: "widget.deleted",
      threadId: row.threadId,
      widgetId: row.id,
    });
  }
}
