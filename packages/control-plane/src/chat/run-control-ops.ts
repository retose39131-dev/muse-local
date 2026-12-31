import { and, desc, eq } from "drizzle-orm";
import type { ChatMessageDto } from "@muse/shared";
import { ToolExecutionError } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import { eventHooks, messages, routines, runs } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { MemoryService } from "../memory/service.js";
import { isNoActionSummary } from "../notifications/anti-noise.js";
import type { NotificationService } from "../notifications/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { ActivitySummarizer } from "./activity-summarizer.js";
import { parsePresentedOptions } from "./presentation.js";
import { resolveRunKind, type RunRow } from "./run-model.js";
import type { ThreadStore } from "./thread-store.js";

export interface RunControlOpsOptions {
  db: MuseDatabase;
  clock: () => Date;
  realtime: RealtimeHub;
  threadStore: ThreadStore;
  activitySummarizer: Pick<
    ActivitySummarizer,
    "completionFor" | "latestAssistantSummary" | "scheduleRunSummaryRefinement"
  >;
  memory?: MemoryService;
  notifications?: NotificationService;
}

/**
 * Owns per-Run control-tool state and side effects (`nothing_to_do` silent
 * suppression/cleanup, `react_to_user_message` Owner reactions, and Run
 * completion finalization/notification gating) outside ChatOrchestrator so
 * the main Run loop stays concise.
 */
export class RunControlOps {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly realtime: RealtimeHub;
  private readonly threadStore: ThreadStore;
  private readonly activitySummarizer: RunControlOpsOptions["activitySummarizer"];
  private readonly memory?: MemoryService;
  private readonly notifications?: NotificationService;
  private readonly silentRuns = new Set<string>();

  constructor(options: RunControlOpsOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.realtime = options.realtime;
    this.threadStore = options.threadStore;
    this.activitySummarizer = options.activitySummarizer;
    this.memory = options.memory;
    this.notifications = options.notifications;
  }

  markNothingToDo(runId: string): void {
    this.silentRuns.add(runId);
  }

  isSilentRun(runId: string): boolean {
    return this.silentRuns.has(runId);
  }

  clearRun(runId: string): void {
    this.silentRuns.delete(runId);
  }

  clearAll(): void {
    this.silentRuns.clear();
  }

  persistDeferredSilentMessage(input: {
    threadId: string;
    runId: string;
    content: string;
    serializedCalls: string | null;
    cumulativeInput: number;
    cumulativeOutput: number;
    completedAt: number;
  }): boolean {
    if (
      input.content.trim().length === 0 ||
      isNoActionSummary(input.content)
    ) {
      return false;
    }
    const row = this.db
      .insert(messages)
      .values({
        threadId: input.threadId,
        role: "assistant",
        content: input.content,
        status: "complete",
        runId: input.runId,
        toolCallId: null,
        toolName: null,
        toolCalls: input.serializedCalls,
        inputTokens: input.cumulativeInput,
        outputTokens: input.cumulativeOutput,
        createdAt: input.completedAt,
        updatedAt: input.completedAt,
      })
      .returning()
      .get();
    this.realtime.broadcast({
      type: "thread.message.created",
      threadId: input.threadId,
      runId: input.runId,
      message: this.threadStore.serializeMessage(row),
    });
    this.threadStore.broadcastThreadUpdated(input.threadId, input.completedAt);
    return true;
  }

  cleanupSilentMessages(runId: string, threadId: string): void {
    const rows = this.db
      .select()
      .from(messages)
      .where(and(eq(messages.runId, runId), eq(messages.role, "assistant")))
      .all();
    let changed = false;
    const now = this.clock().getTime();
    for (const row of rows) {
      if (parsePresentedOptions(row.options).length > 0) continue;
      if (row.content.trim().length === 0) continue;
      if (!isNoActionSummary(row.content)) continue;
      if (row.toolCalls) {
        this.db
          .update(messages)
          .set({ content: "", updatedAt: now })
          .where(eq(messages.id, row.id))
          .run();
      } else {
        this.db
          .update(messages)
          .set({ replyToMessageId: null })
          .where(eq(messages.replyToMessageId, row.id))
          .run();
        this.db.delete(messages).where(eq(messages.id, row.id)).run();
      }
      this.realtime.broadcast({
        type: "thread.message.deleted",
        threadId,
        messageId: row.id,
      });
      changed = true;
    }
    if (changed) {
      this.threadStore.broadcastThreadUpdated(threadId);
    }
  }

  reactToOwnerMessage(input: {
    threadId: string;
    emoji: string;
    messageId?: number;
  }): {
    reacted: true;
    threadId: string;
    messageId: number;
    emoji: string;
    reactions: ChatMessageDto["reactions"];
  } {
    let targetMessageId = input.messageId;
    if (targetMessageId !== undefined) {
      const row = this.threadStore.getMessageRow(
        input.threadId,
        targetMessageId,
      );
      if (!row) {
        throw new ToolExecutionError(
          `Message ${targetMessageId} was not found in this Thread`,
        );
      }
      if (row.role !== "owner") {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "Can only react to Owner messages",
        );
      }
    } else {
      const latestOwner = this.db
        .select({ id: messages.id })
        .from(messages)
        .where(
          and(eq(messages.threadId, input.threadId), eq(messages.role, "owner")),
        )
        .orderBy(desc(messages.id))
        .limit(1)
        .get();
      if (!latestOwner) {
        throw new ToolExecutionError(
          "No Owner message was found in this Thread to react to",
        );
      }
      targetMessageId = latestOwner.id;
    }
    const emoji = input.emoji.trim();
    const updated = this.threadStore.addMessageReaction(
      input.threadId,
      targetMessageId,
      emoji,
    );
    return {
      reacted: true,
      threadId: input.threadId,
      messageId: targetMessageId,
      emoji,
      reactions: updated.reactions,
    };
  }

  finalizeCompletedRun(input: {
    runId: string;
    threadId: string;
    routineId: string | null;
    finalRow: RunRow;
    onBeforePostComplete: (completedAt: number) => void;
    onTerminal: () => void;
    emitUpdated: () => void;
  }): void {
    const silentRun = this.isSilentRun(input.runId);
    if (silentRun) this.cleanupSilentMessages(input.runId, input.threadId);
    const completedAt = this.clock().getTime();
    const {
      rawSummary,
      summary,
      ownerContent,
      fallbackTitle,
      activitySummary,
    } = this.activitySummarizer.completionFor(input.runId, input.finalRow);
    const result = this.db
      .update(runs)
      .set({
        status: "completed",
        completedAt,
        title: fallbackTitle,
        summary: summary ?? input.finalRow.summary,
        activitySummary,
      })
      .where(and(eq(runs.id, input.runId), eq(runs.status, "running")))
      .run();
    input.emitUpdated();
    if (result.changes === 0) return;
    input.onBeforePostComplete(completedAt);
    if (!silentRun || rawSummary) {
      this.activitySummarizer.scheduleRunSummaryRefinement({
        runId: input.runId,
        threadId: input.threadId,
        routineId: input.routineId,
        ownerContent,
        assistantContent: rawSummary ?? "",
        fallbackTitle,
        heuristicSummary: activitySummary,
      });
      this.memory?.triggerExtraction({
        threadId: input.threadId,
        runId: input.runId,
        routineId: input.routineId,
      });
    }
    this.notifyRunCompletedIfAllowed({
      runId: input.runId,
      threadId: input.threadId,
      routineId: input.routineId,
      finalRow: input.finalRow,
    });
    input.onTerminal();
  }

  notifyRunCompletedIfAllowed(input: {
    runId: string;
    threadId: string;
    routineId: string | null;
    finalRow: RunRow;
  }): void {
    if (!this.notifications || this.isSilentRun(input.runId)) return;
    const routine = input.routineId
      ? this.db
          .select()
          .from(routines)
          .where(eq(routines.id, input.routineId))
          .get()
      : undefined;
    const hook = input.finalRow.eventHookId
      ? this.db
          .select()
          .from(eventHooks)
          .where(eq(eventHooks.id, input.finalRow.eventHookId))
          .get()
      : undefined;
    this.notifications.track(
      this.notifications.notifyRunCompleted({
        runId: input.runId,
        threadId: input.threadId,
        summary: this.activitySummarizer.latestAssistantSummary(input.runId),
        routineId: routine?.id ?? null,
        routineName:
          routine?.name ?? (hook ? `Event Hook: ${hook.name}` : null),
        runKind: resolveRunKind(input.finalRow.runKind, input.finalRow.routineId),
      }),
    );
  }
}
