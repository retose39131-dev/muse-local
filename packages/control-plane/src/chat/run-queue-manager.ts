import { eq } from "drizzle-orm";
import { MAIN_THREAD_ID, type AttachmentDto, type RunDto, type SendMessageResponse } from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { runs } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { NotificationService } from "../notifications/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SentinelService } from "../sentinel/service.js";
import type { BudgetExceededKind } from "../usage/service.js";
import type { ActivitySummarizer } from "./activity-summarizer.js";
import { isDetachedBackgroundSubagentRun } from "./activity-projector.js";
import type { ApprovalCoordinator } from "./approval-coordinator.js";
import type { AttachmentService } from "./attachment-service.js";
import { DeferredHandoffQueue } from "./deferred-handoff-queue.js";
import { deriveRunTitle } from "./presentation.js";
import { createRunEnqueuer, type RunEnqueuer } from "./run-enqueue.js";
import {
  createRunLifecycleOps, type RunLifecycleOps, type RunTerminalEvent, type RunTerminalListener,
} from "./run-lifecycle-ops.js";
import { resolveRunKind, type RunRow, type RunTerminalStatus } from "./run-model.js";
import type { RunStepLedger } from "./run-step-ledger.js";
import type { TakeoverController } from "./takeover-controller.js";
import type { ThreadStore } from "./thread-store.js";

export type { RunTerminalEvent, RunTerminalListener } from "./run-lifecycle-ops.js";

type RunQueueThreadStore = Pick<
  ThreadStore,
  | "applyProvisionalSideTitle" | "broadcastThreadUpdated" | "ensureMainThread"
  | "getMessageRow" | "getThreadRow" | "requireThreadRow" | "serializeMessage"
>;

export interface RunQueueManagerOptions {
  db: MuseDatabase;
  clock: () => Date;
  models: Pick<ModelSettingsService, "resolveRoute">;
  realtime: RealtimeHub;
  threadStore: RunQueueThreadStore;
  runSteps: Pick<RunStepLedger, "insert" | "emit" | "clear">;
  activitySummarizer: Pick<ActivitySummarizer, "latestAssistantSummary" | "scheduleSideTitleRefinement">;
  attachments?: Pick<AttachmentService, "validateForLink" | "linkToMessage" | "listForMessage">;
  notifications?: Pick<NotificationService, "notifyBudgetExceeded" | "track">;
  sentinel: Pick<SentinelService, "revokeRunProxyToken"> & Partial<Pick<SentinelService, "taint">>;
  approvals: Pick<ApprovalCoordinator, "cancelPendingForRun" | "cancelPendingProxyForRun">;
  takeover: Pick<TakeoverController, "onRunStopped">;
  getRunRow: (runId: string) => RunRow | undefined;
  getActiveRunRow: (threadId: string) => RunRow | undefined;
  getRunDto: (runId: string) => RunDto;
  emitRunUpdated: (runId: string) => void;
  scheduleRun: (runId: string) => void;
  onCancelBackgroundByWorkerRunId?: (workerRunId: string) => boolean;
  onCancelBackgroundForThread?: (threadId: string) => void;
}

/**
 * Owns Run enqueueing, the AbortController registry, terminal listener delivery
 * and run-level cleanup; lifecycle transitions are delegated to run-lifecycle-ops.
 */
export class RunQueueManager {
  private readonly db: MuseDatabase;
  private readonly models: RunQueueManagerOptions["models"];
  private readonly threadStore: RunQueueThreadStore;
  private readonly activitySummarizer: RunQueueManagerOptions["activitySummarizer"];
  private readonly attachments?: RunQueueManagerOptions["attachments"];
  private readonly sentinel: RunQueueManagerOptions["sentinel"];
  private readonly approvals: RunQueueManagerOptions["approvals"];
  private readonly getRunRow: (runId: string) => RunRow | undefined;
  private readonly getActiveRunRow: (threadId: string) => RunRow | undefined;
  private readonly getRunDto: (runId: string) => RunDto;
  private readonly enqueuer: RunEnqueuer;
  private readonly lifecycle: RunLifecycleOps;
  private readonly deferredHandoffs: DeferredHandoffQueue;
  private readonly onCancelBackgroundForThread?: (threadId: string) => void;
  private readonly activeControllers = new Map<string, AbortController>();
  private readonly runTerminalListeners: RunTerminalListener[] = [];

  constructor(options: RunQueueManagerOptions) {
    this.db = options.db;
    this.models = options.models;
    this.threadStore = options.threadStore;
    this.activitySummarizer = options.activitySummarizer;
    this.attachments = options.attachments;
    this.sentinel = options.sentinel;
    this.approvals = options.approvals;
    this.getRunRow = options.getRunRow;
    this.getActiveRunRow = options.getActiveRunRow;
    this.getRunDto = options.getRunDto;
    this.onCancelBackgroundForThread = options.onCancelBackgroundForThread;
    this.deferredHandoffs = new DeferredHandoffQueue({
      db: options.db, taint: options.sentinel.taint,
      getRunRow: options.getRunRow, scheduleRun: options.scheduleRun,
    });
    this.lifecycle = createRunLifecycleOps(options, {
      emitRunTerminal: (runId, details) => this.emitRunTerminal(runId, details),
      abortController: (runId) => this.activeControllers.get(runId)?.abort(),
    });
    this.enqueuer = createRunEnqueuer({
      db: options.db, clock: options.clock, realtime: options.realtime,
      threadStore: options.threadStore, attachments: options.attachments,
      activitySummarizer: options.activitySummarizer, getRunDto: options.getRunDto,
      scheduleRun: (runId) => this.deferredHandoffs.handleEnqueuedRun(runId),
    });
  }

  registerRunTerminalListener(listener: RunTerminalListener): () => void {
    this.runTerminalListeners.push(listener);
    return () => {
      const index = this.runTerminalListeners.indexOf(listener);
      if (index >= 0) this.runTerminalListeners.splice(index, 1);
    };
  }

  emitRunTerminal(
    runId: string,
    details: {
      status: RunTerminalStatus;
      budgetKind?: BudgetExceededKind | null;
    },
  ): void {
    const row = this.getRunRow(runId);
    if (!row) return;
    const event: RunTerminalEvent = {
      runId,
      threadId: row.threadId,
      routineId: row.routineId,
      runKind: resolveRunKind(row.runKind, row.routineId),
      status: details.status,
      error: row.error,
      budgetKind: details.budgetKind ?? null,
      summary:
        details.status === "completed"
          ? this.activitySummarizer.latestAssistantSummary(runId)
          : null,
    };
    for (const listener of [...this.runTerminalListeners]) {
      try { listener(event); } catch { /* Routine bookkeeping must never break the Run state machine. */ }
    }
    if (!isDetachedBackgroundSubagentRun(row)) {
      this.deferredHandoffs.drainNext(row.threadId);
    }
  }

  attachController(runId: string): AbortController {
    const controller = new AbortController();
    this.activeControllers.set(runId, controller);
    return controller;
  }

  releaseController(runId: string): void { this.activeControllers.delete(runId); }

  cleanupThreadRuns(threadId: string, now: number): void {
    this.deferredHandoffs.clearThread(threadId);
    this.onCancelBackgroundForThread?.(threadId);
    const threadRuns = this.db.select().from(runs).where(eq(runs.threadId, threadId)).all();
    for (const run of threadRuns) {
      this.approvals.cancelPendingForRun(run.id, now);
      this.sentinel.revokeRunProxyToken(run.id);
      this.activeControllers.get(run.id)?.abort();
    }
  }

  close(): void {
    this.deferredHandoffs.close();
    this.lifecycle.closeActiveRuns([...this.activeControllers.keys()]);
    for (const controller of this.activeControllers.values()) controller.abort();
    this.activeControllers.clear();
  }

  sendOwnerMessage(
    threadId: string,
    content: string,
    attachmentIds: string[] = [],
    replyToMessageId: number | null = null,
  ): SendMessageResponse {
    this.threadStore.ensureMainThread();
    const thread = this.threadStore.requireThreadRow(threadId);
    if (replyToMessageId !== null) {
      const replyTarget = this.threadStore.getMessageRow(
        threadId,
        replyToMessageId,
      );
      if (!replyTarget) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "Reply target was not found in this Thread",
        );
      }
    }
    let attachmentsToLink: AttachmentDto[] = [];
    if (attachmentIds.length > 0) {
      if (!this.attachments) {
        throw new AppError(
          400,
          "ATTACHMENTS_UNAVAILABLE",
          "Attachment storage is not configured",
        );
      }
      attachmentsToLink = this.attachments.validateForLink(
        threadId,
        attachmentIds,
      );
    }
    const linkIds = attachmentsToLink.map((attachment) => attachment.id);

    const provisionalSideTitle = this.threadStore.applyProvisionalSideTitle(
      thread,
      content,
    );

    const activeRun = this.deferredHandoffs.resolveActiveRunForSteering(
      threadId,
      (id) => this.getActiveRunRow(id),
    );
    if (activeRun) {
      const message = this.enqueuer.recordSteeringMessage({
        threadId,
        content,
        activeRunId: activeRun.id,
        replyToMessageId,
        attachmentIds: linkIds,
      });
      return { message, run: this.getRunDto(activeRun.id), steering: true };
    }

    this.models.resolveRoute("reasoning");
    const { message, run } = this.enqueuer.enqueueRun({
      threadId,
      content,
      title: deriveRunTitle(content),
      runKind: "chat",
      routineId: null,
      replyToMessageId,
      attachmentIds: linkIds,
      includeAttachments: true,
      provisionalSideTitle,
    });
    return { message, run, steering: false };
  }

  startRoutineRun(input: { routineId: string; routineName: string; threadId: string; instruction: string }): RunDto {
    this.threadStore.ensureMainThread();
    this.threadStore.requireThreadRow(input.threadId);
    this.models.resolveRoute("reasoning");
    const content = `[Routine: ${input.routineName.trim()}]\n${input.instruction.trim()}`;
    const { run } = this.enqueuer.enqueueRun({
      threadId: input.threadId,
      content,
      title: deriveRunTitle(input.routineName.trim() || input.instruction, { preserveExact: true }),
      runKind: "routine",
      routineId: input.routineId,
    });
    return run;
  }

  startEventHookRun(input: { eventHookId: string; hookName: string; threadId: string; content: string }): RunDto {
    this.threadStore.ensureMainThread();
    this.threadStore.requireThreadRow(input.threadId);
    this.models.resolveRoute("reasoning");
    const { run } = this.enqueuer.enqueueRun({
      threadId: input.threadId,
      content: input.content.trim(),
      title: deriveRunTitle(`Event Hook: ${input.hookName.trim()}`, { preserveExact: true }),
      runKind: "event_hook",
      routineId: null,
      eventHookId: input.eventHookId,
    });
    return run;
  }

  startHeartbeatRun(input: { instruction: string; content: string }): RunDto {
    this.threadStore.ensureMainThread();
    this.models.resolveRoute("reasoning");
    const content = `[Heartbeat]\n${input.instruction.trim()}\n\n${input.content.trim()}`;
    return this.enqueuer.enqueueRun({ threadId: MAIN_THREAD_ID, content, title: "Heartbeat", runKind: "heartbeat", routineId: null }).run;
  }

  startSubagentHandoffRun(input: {
    subagentLabel: string;
    threadId: string;
    content: string;
    initialTaintSources?: readonly string[];
  }): RunDto {
    this.threadStore.ensureMainThread();
    this.threadStore.requireThreadRow(input.threadId);
    this.models.resolveRoute("reasoning");
    const defer = this.getActiveRunRow(input.threadId) !== undefined;
    return this.deferredHandoffs.runWithHandoffSchedule(
      {
        threadId: input.threadId,
        defer,
        initialTaintSources: input.initialTaintSources,
      },
      () =>
        this.enqueuer.enqueueRun({
          threadId: input.threadId,
          content: input.content.trim(),
          title: deriveRunTitle(`Sub-agent: ${input.subagentLabel.trim()}`, { preserveExact: true }),
          runKind: "subagent",
          routineId: null,
        }).run,
    );
  }

  pauseRun(runId: string): RunDto { return this.lifecycle.stopRun(runId, "paused"); }
  cancelRun(runId: string): RunDto { return this.lifecycle.stopRun(runId, "cancelled"); }
  pendingSteeringCount(runId: string): number { return this.lifecycle.pendingSteeringCount(runId); }
  consumePendingSteering(runId: string, startStepIndex: number): { count: number; nextStepIndex: number } {
    return this.lifecycle.consumePendingSteering(runId, startStepIndex);
  }
  updateRunStatusPhrase(runId: string, phrase: string): void { this.lifecycle.updateRunStatusPhrase(runId, phrase); }
  markRunBudgetExceeded(runId: string, message: string, budgetKind: BudgetExceededKind | null = null): void {
    this.lifecycle.markRunBudgetExceeded(runId, message, budgetKind);
  }
  failRun(runId: string, message: string): void { this.lifecycle.failRun(runId, message); }
}
