import { randomUUID } from "node:crypto";
import type { ChatMessageDto, RunDto, RunKind } from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { messages, runs, runSteering } from "../db/schema.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { ActivitySummarizer } from "./activity-summarizer.js";
import type { AttachmentService } from "./attachment-service.js";
import type { ThreadStore } from "./thread-store.js";

export interface RunEnqueueDeps {
  db: MuseDatabase;
  clock: () => Date;
  realtime: RealtimeHub;
  threadStore: Pick<ThreadStore, "broadcastThreadUpdated" | "serializeMessage">;
  attachments?: Pick<AttachmentService, "linkToMessage" | "listForMessage">;
  activitySummarizer: Pick<ActivitySummarizer, "scheduleSideTitleRefinement">;
  getRunDto: (runId: string) => RunDto;
  scheduleRun: (runId: string) => void;
}

export interface EnqueueRunInput {
  threadId: string;
  content: string;
  title: string;
  runKind: RunKind;
  routineId: string | null;
  eventHookId?: string | null;
  replyToMessageId?: number | null;
  attachmentIds?: string[];
  includeAttachments?: boolean;
  provisionalSideTitle?: string | null;
}

export interface EnqueueRunResult {
  message: ChatMessageDto;
  run: RunDto;
}

export interface EnqueueSteeringMessageInput {
  threadId: string;
  content: string;
  activeRunId: string;
  replyToMessageId: number | null;
  attachmentIds: string[];
}

export interface RunEnqueuer {
  enqueueRun(input: EnqueueRunInput): EnqueueRunResult;
  recordSteeringMessage(input: EnqueueSteeringMessageInput): ChatMessageDto;
}

/**
 * Shared Run enqueueing pipeline: owner message insert, attachment linking,
 * queued Run creation, thread/message/run broadcasts and scheduling.
 */
export function createRunEnqueuer(deps: RunEnqueueDeps): RunEnqueuer {
  return {
    enqueueRun(input: EnqueueRunInput): EnqueueRunResult {
      const now = deps.clock().getTime();
      const runId = randomUUID();
      const inserted = deps.db
        .insert(messages)
        .values({
          threadId: input.threadId,
          role: "owner",
          content: input.content,
          status: "complete",
          runId,
          toolCallId: null,
          toolName: null,
          toolCalls: null,
          replyToMessageId: input.replyToMessageId ?? null,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      if (input.attachmentIds && input.attachmentIds.length > 0) {
        deps.attachments?.linkToMessage(input.attachmentIds, inserted.id);
      }
      deps.db
        .insert(runs)
        .values({
          id: runId,
          threadId: input.threadId,
          status: "queued",
          title: input.title,
          activitySummary: null,
          statusPhrase: "排队中…",
          summary: null,
          triggerMessageId: inserted.id,
          routineId: input.routineId,
          eventHookId: input.eventHookId ?? null,
          runKind: input.runKind,
          error: null,
          inputTokens: 0,
          outputTokens: 0,
          createdAt: now,
          startedAt: null,
          completedAt: null,
        })
        .run();
      deps.threadStore.broadcastThreadUpdated(input.threadId, now);
      const attachmentList = input.includeAttachments
        ? deps.attachments?.listForMessage(inserted.id) ?? []
        : [];
      const message = deps.threadStore.serializeMessage(inserted, attachmentList);
      const run = deps.getRunDto(runId);
      deps.realtime.broadcast({
        type: "thread.message.created",
        threadId: input.threadId,
        runId,
        message,
      });
      deps.realtime.broadcast({
        type: "run.updated",
        threadId: input.threadId,
        run,
      });
      if (input.provisionalSideTitle) {
        deps.activitySummarizer.scheduleSideTitleRefinement({
          threadId: input.threadId,
          content: input.content,
          provisionalTitle: input.provisionalSideTitle,
          runId,
        });
      }
      deps.scheduleRun(runId);
      return { message, run };
    },
    recordSteeringMessage(input: EnqueueSteeringMessageInput): ChatMessageDto {
      const now = deps.clock().getTime();
      const inserted = deps.db
        .insert(messages)
        .values({
          threadId: input.threadId,
          role: "owner",
          content: input.content,
          status: "complete",
          runId: input.activeRunId,
          toolCallId: null,
          toolName: null,
          toolCalls: null,
          replyToMessageId: input.replyToMessageId,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      if (input.attachmentIds.length > 0) {
        deps.attachments?.linkToMessage(input.attachmentIds, inserted.id);
      }
      deps.db
        .insert(runSteering)
        .values({
          runId: input.activeRunId,
          messageId: inserted.id,
          content: input.content,
          status: "pending",
          createdAt: now,
          consumedAt: null,
        })
        .run();
      deps.threadStore.broadcastThreadUpdated(input.threadId, now);
      const message = deps.threadStore.serializeMessage(
        inserted,
        deps.attachments?.listForMessage(inserted.id) ?? [],
      );
      deps.realtime.broadcast({
        type: "thread.message.created",
        threadId: input.threadId,
        runId: input.activeRunId,
        message,
      });
      return message;
    },
  };
}
