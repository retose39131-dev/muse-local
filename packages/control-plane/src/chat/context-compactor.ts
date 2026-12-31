import { asc, eq } from "drizzle-orm";
import type { MuseDatabase } from "../db/client.js";
import { messages, threadContextState } from "../db/schema.js";
import type { LlmConversationMessage, LlmGateway } from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { UsageService } from "../usage/service.js";
import type { AttachmentService } from "./attachment-service.js";
import {
  buildCompactionPromptMessages,
  buildConversationMessages,
  type ThreadContextSnapshot,
} from "./context-compactor-helpers.js";
import { attachBrowserScreenshotVision } from "./vision-tool-results.js";

export type { ThreadContextSnapshot } from "./context-compactor-helpers.js";

export interface ContextCompactorOptions {
  db: MuseDatabase;
  clock: () => Date;
  models: ModelSettingsService;
  gateway: LlmGateway;
  usage: UsageService;
  isClosed: () => boolean;
  hasActiveRun: (threadId: string) => boolean;
  attachments?: AttachmentService;
  readSandboxFileBytes?: (workspacePath: string, signal?: AbortSignal) => Promise<Uint8Array>;
}

export class ContextCompactor {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly models: ModelSettingsService;
  private readonly gateway: LlmGateway;
  private readonly usage: UsageService;
  private readonly isClosed: () => boolean;
  private readonly hasActiveRun: (threadId: string) => boolean;
  private readonly attachments?: AttachmentService;
  private readonly readSandboxFileBytes?: ContextCompactorOptions["readSandboxFileBytes"];

  constructor(options: ContextCompactorOptions) {
    this.db = options.db; this.clock = options.clock; this.models = options.models;
    this.gateway = options.gateway; this.usage = options.usage;
    this.isClosed = options.isClosed; this.hasActiveRun = options.hasActiveRun;
    this.attachments = options.attachments;
    this.readSandboxFileBytes = options.readSandboxFileBytes;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  snapshot(threadId: string): ThreadContextSnapshot {
    const state = this.db
      .select()
      .from(threadContextState)
      .where(eq(threadContextState.threadId, threadId))
      .get();
    const boundary = Math.max(
      state?.clearedAfterMessageId ?? 0,
      state?.summaryThroughMessageId ?? 0,
    );
    const rows = this.db
      .select()
      .from(messages)
      .where(eq(messages.threadId, threadId))
      .orderBy(asc(messages.id))
      .all()
      .filter((row) => row.id > boundary && row.command === null);
    return {
      boundary,
      summary: state?.summary?.trim() || null,
      messages: rows,
    };
  }

  clear(threadId: string, messageId: number, now: number): void {
    this.db
      .insert(threadContextState)
      .values({
        threadId,
        clearedAfterMessageId: messageId,
        summary: null,
        summaryThroughMessageId: null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: threadContextState.threadId,
        set: {
          clearedAfterMessageId: messageId,
          summary: null,
          summaryThroughMessageId: null,
          updatedAt: now,
        },
      })
      .run();
  }

  saveSummary(
    threadId: string,
    messageId: number,
    summary: string,
    now: number,
  ): void {
    const existing = this.db
      .select()
      .from(threadContextState)
      .where(eq(threadContextState.threadId, threadId))
      .get();
    this.db
      .insert(threadContextState)
      .values({
        threadId,
        clearedAfterMessageId: existing?.clearedAfterMessageId ?? null,
        summary,
        summaryThroughMessageId: messageId,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: threadContextState.threadId,
        set: {
          summary,
          summaryThroughMessageId: messageId,
          updatedAt: now,
        },
      })
      .run();
  }

  async compact(threadId: string): Promise<{
    content: string;
    summary?: string;
  }> {
    if (this.hasActiveRun(threadId)) {
      return {
        content: "当前有任务正在运行，无法压缩上下文，请稍后再试。",
      };
    }
    const snapshot = this.snapshot(threadId);
    const promptMessages = buildCompactionPromptMessages(snapshot);
    if (!promptMessages) {
      return { content: "当前没有可压缩的对话上下文。" };
    }

    let route: ReturnType<ModelSettingsService["resolveRoute"]>;
    try {
      route = this.models.resolveRoute("reasoning");
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return { content: `无法压缩对话上下文：${detail}` };
    }

    let raw = "";
    try {
      for await (const event of this.gateway.stream({
        role: route.role,
        provider: route.provider,
        model: route.model,
        threadId,
        runId: `command-compact:${threadId}`,
        step: 0,
        purpose: "context_compaction",
        messages: promptMessages,
      })) {
        if (this.isClosed()) {
          return { content: "无法压缩对话上下文：控制面正在关闭。" };
        }
        if (event.type === "text-delta") {
          raw += event.text;
        } else if (event.type === "done") {
          if (event.usage.inputTokens > 0 || event.usage.outputTokens > 0) {
            this.usage.record({
              provider: route.provider,
              model: route.model,
              role: route.role,
              threadId,
              runId: null,
              routineId: null,
              inputTokens: event.usage.inputTokens,
              outputTokens: event.usage.outputTokens,
              createdAt: this.nowMs(),
            });
          }
        }
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return { content: `无法压缩对话上下文：${detail}` };
    }
    const summary = raw.trim();
    if (!summary) {
      return { content: "对话上下文压缩失败：模型未返回摘要。" };
    }
    if (this.hasActiveRun(threadId)) {
      return {
        content: "当前有任务正在运行，无法压缩上下文，请稍后再试。",
      };
    }
    return { content: "对话上下文已压缩。", summary };
  }

  async buildConversation(threadId: string, signal?: AbortSignal): Promise<LlmConversationMessage[]> {
    const snapshot = this.snapshot(threadId);
    const attachmentsService = this.attachments;
    const attachmentsByMessageId = attachmentsService ? attachmentsService.listByMessageIds(threadId) : undefined;
    const base = await buildConversationMessages(snapshot, {
      attachmentsByMessageId,
      readAttachmentBytes: attachmentsService
        ? (attachment) => attachmentsService.readBytesForAttachment(attachment, { signal })
        : undefined,
    });
    return this.readSandboxFileBytes
      ? attachBrowserScreenshotVision(base, { readSandboxFileBytes: this.readSandboxFileBytes, signal })
      : base;
  }
}
