import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import {
  isActiveRunStatus,
  MAIN_THREAD_ID,
  type AttachmentDto,
  type RunDto,
  type RunKind,
  type SendMessageResponse,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { messages, runs, runSteering } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { NotificationService } from "../notifications/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SentinelService } from "../sentinel/service.js";
import type { BudgetExceededKind } from "../usage/service.js";
import type { ActivitySummarizer } from "./activity-summarizer.js";
import type { ApprovalCoordinator } from "./approval-coordinator.js";
import type { AttachmentService } from "./attachment-service.js";
import { deriveRunTitle } from "./presentation.js";
import {
  resolveRunKind,
  type RunRow,
  type RunTerminalStatus,
} from "./run-model.js";
import type { RunStepLedger } from "./run-step-ledger.js";
import type { TakeoverController } from "./takeover-controller.js";
import type { ThreadStore } from "./thread-store.js";

export interface RunTerminalEvent {
  runId: string;
  threadId: string;
  routineId: string | null;
  runKind: RunKind;
  status: RunTerminalStatus;
  error: string | null;
  budgetKind: BudgetExceededKind | null;
  summary: string | null;
}

export type RunTerminalListener = (event: RunTerminalEvent) => void;

type RunQueueThreadStore = Pick<
  ThreadStore,
  | "applyProvisionalSideTitle"
  | "broadcastThreadUpdated"
  | "ensureMainThread"
  | "getMessageRow"
  | "getThreadRow"
  | "requireThreadRow"
  | "serializeMessage"
>;

export interface RunQueueManagerOptions {
  db: MuseDatabase;
  clock: () => Date;
  models: Pick<ModelSettingsService, "resolveRoute">;
  realtime: RealtimeHub;
  threadStore: RunQueueThreadStore;
  runSteps: Pick<RunStepLedger, "insert" | "emit" | "clear">;
  activitySummarizer: Pick<
    ActivitySummarizer,
    "latestAssistantSummary" | "scheduleSideTitleRefinement"
  >;
  attachments?: Pick<
    AttachmentService,
    "validateForLink" | "linkToMessage" | "listForMessage"
  >;
  notifications?: Pick<
    NotificationService,
    "notifyBudgetExceeded" | "track"
  >;
  sentinel: Pick<SentinelService, "revokeRunProxyToken">;
  approvals: Pick<ApprovalCoordinator, "cancelPendingForRun">;
  takeover: Pick<TakeoverController, "onRunStopped">;
  getRunRow: (runId: string) => RunRow | undefined;
  getActiveRunRow: (threadId: string) => RunRow | undefined;
  getRunDto: (runId: string) => RunDto;
  emitRunUpdated: (runId: string) => void;
  scheduleRun: (runId: string) => void;
}

/**
 * Owns Run creation/enqueueing, pause/cancel transitions, the abort-controller
 * registry, steering consumption and run-level cleanup (approval cancellation,
 * proxy-token revocation and terminal listener delivery).
 */
export class RunQueueManager {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly models: RunQueueManagerOptions["models"];
  private readonly realtime: RealtimeHub;
  private readonly threadStore: RunQueueThreadStore;
  private readonly runSteps: RunQueueManagerOptions["runSteps"];
  private readonly activitySummarizer: RunQueueManagerOptions["activitySummarizer"];
  private readonly attachments?: RunQueueManagerOptions["attachments"];
  private readonly notifications?: RunQueueManagerOptions["notifications"];
  private readonly sentinel: RunQueueManagerOptions["sentinel"];
  private readonly approvals: RunQueueManagerOptions["approvals"];
  private readonly takeover: RunQueueManagerOptions["takeover"];
  private readonly getRunRow: (runId: string) => RunRow | undefined;
  private readonly getActiveRunRow: (threadId: string) => RunRow | undefined;
  private readonly getRunDto: (runId: string) => RunDto;
  private readonly emitRunUpdated: (runId: string) => void;
  private readonly scheduleRun: (runId: string) => void;
  private readonly activeControllers = new Map<string, AbortController>();
  private readonly runTerminalListeners: RunTerminalListener[] = [];

  constructor(options: RunQueueManagerOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.models = options.models;
    this.realtime = options.realtime;
    this.threadStore = options.threadStore;
    this.runSteps = options.runSteps;
    this.activitySummarizer = options.activitySummarizer;
    this.attachments = options.attachments;
    this.notifications = options.notifications;
    this.sentinel = options.sentinel;
    this.approvals = options.approvals;
    this.takeover = options.takeover;
    this.getRunRow = options.getRunRow;
    this.getActiveRunRow = options.getActiveRunRow;
    this.getRunDto = options.getRunDto;
    this.emitRunUpdated = options.emitRunUpdated;
    this.scheduleRun = options.scheduleRun;
  }

  private nowMs(): number {
    return this.clock().getTime();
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
      try {
        listener(event);
      } catch {
        // Routine bookkeeping must never break the Run state machine.
      }
    }
  }

  attachController(runId: string): AbortController {
    const controller = new AbortController();
    this.activeControllers.set(runId, controller);
    return controller;
  }

  releaseController(runId: string): void {
    this.activeControllers.delete(runId);
  }

  cleanupThreadRuns(threadId: string, now: number): void {
    const threadRuns = this.db
      .select()
      .from(runs)
      .where(eq(runs.threadId, threadId))
      .all();
    for (const run of threadRuns) {
      this.approvals.cancelPendingForRun(run.id, now);
      this.sentinel.revokeRunProxyToken(run.id);
      this.activeControllers.get(run.id)?.abort();
    }
  }

  close(): void {
    for (const [runId, controller] of this.activeControllers) {
      controller.abort();
      this.sentinel.revokeRunProxyToken(runId);
    }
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

    const activeRun = this.getActiveRunRow(threadId);
    if (activeRun) {
      const now = this.nowMs();
      const inserted = this.db
        .insert(messages)
        .values({
          threadId,
          role: "owner",
          content,
          status: "complete",
          runId: activeRun.id,
          toolCallId: null,
          toolName: null,
          toolCalls: null,
          replyToMessageId,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      if (linkIds.length > 0) {
        this.attachments?.linkToMessage(linkIds, inserted.id);
      }
      this.db
        .insert(runSteering)
        .values({
          runId: activeRun.id,
          messageId: inserted.id,
          content,
          status: "pending",
          createdAt: now,
          consumedAt: null,
        })
        .run();
      this.threadStore.broadcastThreadUpdated(threadId, now);
      const message = this.threadStore.serializeMessage(
        inserted,
        this.attachments?.listForMessage(inserted.id) ?? [],
      );
      this.realtime.broadcast({
        type: "thread.message.created",
        threadId,
        runId: activeRun.id,
        message,
      });
      return {
        message,
        run: this.getRunDto(activeRun.id),
        steering: true,
      };
    }

    this.models.resolveRoute("reasoning");

    const now = this.nowMs();
    const runId = randomUUID();
    const inserted = this.db
      .insert(messages)
      .values({
        threadId,
        role: "owner",
        content,
        status: "complete",
        runId,
        toolCallId: null,
        toolName: null,
        toolCalls: null,
        replyToMessageId,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    if (linkIds.length > 0) {
      this.attachments?.linkToMessage(linkIds, inserted.id);
    }
    this.db
      .insert(runs)
      .values({
        id: runId,
        threadId,
        status: "queued",
        title: deriveRunTitle(content),
        activitySummary: null,
        statusPhrase: "排队中…",
        summary: null,
        triggerMessageId: inserted.id,
        runKind: "chat",
        error: null,
        inputTokens: 0,
        outputTokens: 0,
        createdAt: now,
        startedAt: null,
        completedAt: null,
      })
      .run();
    this.threadStore.broadcastThreadUpdated(threadId, now);

    const message = this.threadStore.serializeMessage(
      inserted,
      this.attachments?.listForMessage(inserted.id) ?? [],
    );
    const run = this.getRunDto(runId);
    this.realtime.broadcast({
      type: "thread.message.created",
      threadId,
      runId,
      message,
    });
    this.realtime.broadcast({
      type: "run.updated",
      threadId,
      run,
    });

    if (provisionalSideTitle) {
      this.activitySummarizer.scheduleSideTitleRefinement({
        threadId,
        content,
        provisionalTitle: provisionalSideTitle,
        runId,
      });
    }

    this.scheduleRun(runId);
    return { message, run, steering: false };
  }

  startRoutineRun(input: {
    routineId: string;
    routineName: string;
    threadId: string;
    instruction: string;
  }): RunDto {
    this.threadStore.ensureMainThread();
    this.threadStore.requireThreadRow(input.threadId);
    this.models.resolveRoute("reasoning");
    const now = this.nowMs();
    const runId = randomUUID();
    const content = `[Routine: ${input.routineName.trim()}]\n${input.instruction.trim()}`;
    const inserted = this.db
      .insert(messages)
      .values({
        threadId: input.threadId,
        role: "owner",
        content,
        status: "complete",
        runId,
        toolCallId: null,
        toolName: null,
        toolCalls: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    this.db
      .insert(runs)
      .values({
        id: runId,
        threadId: input.threadId,
        status: "queued",
        title: deriveRunTitle(input.routineName.trim() || input.instruction, {
          preserveExact: true,
        }),
        activitySummary: null,
        statusPhrase: "排队中…",
        summary: null,
        triggerMessageId: inserted.id,
        routineId: input.routineId,
        runKind: "routine",
        error: null,
        inputTokens: 0,
        outputTokens: 0,
        createdAt: now,
        startedAt: null,
        completedAt: null,
      })
      .run();
    this.threadStore.broadcastThreadUpdated(input.threadId, now);
    const message = this.threadStore.serializeMessage(inserted);
    const run = this.getRunDto(runId);
    this.realtime.broadcast({
      type: "thread.message.created",
      threadId: input.threadId,
      runId,
      message,
    });
    this.realtime.broadcast({
      type: "run.updated",
      threadId: input.threadId,
      run,
    });
    this.scheduleRun(runId);
    return run;
  }

  startHeartbeatRun(input: {
    instruction: string;
    content: string;
  }): RunDto {
    this.threadStore.ensureMainThread();
    this.models.resolveRoute("reasoning");
    const now = this.nowMs();
    const runId = randomUUID();
    const content = `[Heartbeat]\n${input.instruction.trim()}\n\n${input.content.trim()}`;
    const inserted = this.db
      .insert(messages)
      .values({
        threadId: MAIN_THREAD_ID,
        role: "owner",
        content,
        status: "complete",
        runId,
        toolCallId: null,
        toolName: null,
        toolCalls: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    this.db
      .insert(runs)
      .values({
        id: runId,
        threadId: MAIN_THREAD_ID,
        status: "queued",
        title: "Heartbeat",
        activitySummary: null,
        statusPhrase: "排队中…",
        summary: null,
        triggerMessageId: inserted.id,
        routineId: null,
        runKind: "heartbeat",
        error: null,
        inputTokens: 0,
        outputTokens: 0,
        createdAt: now,
        startedAt: null,
        completedAt: null,
      })
      .run();
    this.threadStore.broadcastThreadUpdated(MAIN_THREAD_ID, now);
    const message = this.threadStore.serializeMessage(inserted);
    const run = this.getRunDto(runId);
    this.realtime.broadcast({
      type: "thread.message.created",
      threadId: MAIN_THREAD_ID,
      runId,
      message,
    });
    this.realtime.broadcast({
      type: "run.updated",
      threadId: MAIN_THREAD_ID,
      run,
    });
    this.scheduleRun(runId);
    return run;
  }

  pauseRun(runId: string): RunDto {
    return this.stopRun(runId, "paused");
  }

  cancelRun(runId: string): RunDto {
    return this.stopRun(runId, "cancelled");
  }

  private stopRun(runId: string, target: "paused" | "cancelled"): RunDto {
    const row = this.getRunRow(runId);
    if (!row) {
      throw new AppError(404, "RUN_NOT_FOUND", `Run ${runId} was not found`);
    }
    if (row.status === target) {
      return this.getRunDto(runId);
    }
    if (
      row.status !== "queued" &&
      row.status !== "running" &&
      row.status !== "waiting_approval" &&
      row.status !== "budget_exceeded" &&
      row.status !== "waiting_takeover"
    ) {
      throw new AppError(
        409,
        "RUN_NOT_ACTIVE",
        `Run is already ${row.status} and cannot be ${target}`,
      );
    }
    const now = this.nowMs();
    this.db
      .update(runs)
      .set({ status: target, completedAt: now })
      .where(eq(runs.id, runId))
      .run();
    this.takeover.onRunStopped(runId);
    this.approvals.cancelPendingForRun(runId, now);
    this.sentinel.revokeRunProxyToken(runId);
    this.activeControllers.get(runId)?.abort();
    if (target === "cancelled") {
      this.runSteps.clear(runId);
    }
    const run = this.getRunDto(runId);
    this.realtime.broadcast({
      type: "run.updated",
      threadId: row.threadId,
      run,
    });
    this.emitRunTerminal(runId, { status: target });
    return run;
  }

  pendingSteeringCount(runId: string): number {
    const row = this.db
      .select({ count: sql<number>`count(*)` })
      .from(runSteering)
      .where(
        and(
          eq(runSteering.runId, runId),
          eq(runSteering.status, "pending"),
        ),
      )
      .get();
    return Number(row?.count ?? 0);
  }

  consumePendingSteering(
    runId: string,
    startStepIndex: number,
  ): { count: number; nextStepIndex: number } {
    const pending = this.db
      .select()
      .from(runSteering)
      .where(
        and(eq(runSteering.runId, runId), eq(runSteering.status, "pending")),
      )
      .orderBy(asc(runSteering.id))
      .all();
    if (pending.length === 0) {
      return { count: 0, nextStepIndex: startStepIndex };
    }
    let nextStepIndex = startStepIndex;
    const now = this.nowMs();
    for (const item of pending) {
      this.db
        .update(runSteering)
        .set({ status: "consumed", consumedAt: now })
        .where(eq(runSteering.id, item.id))
        .run();
      const step = this.runSteps.insert({
        runId,
        kind: "steering",
        status: "completed",
        provider: null,
        model: null,
        detail: item.content,
        startedAt: now,
        completedAt: now,
      });
      this.runSteps.emit(step);
      nextStepIndex = step.stepIndex + 1;
    }
    return { count: pending.length, nextStepIndex };
  }

  updateRunStatusPhrase(runId: string, phrase: string): void {
    const trimmed = phrase.trim();
    if (!trimmed) return;
    const row = this.getRunRow(runId);
    if (!row) return;
    if (!isActiveRunStatus(row.status)) return;
    if (row.statusPhrase === trimmed) return;
    this.db
      .update(runs)
      .set({ statusPhrase: trimmed })
      .where(eq(runs.id, runId))
      .run();
    this.emitRunUpdated(runId);
  }

  markRunBudgetExceeded(
    runId: string,
    message: string,
    budgetKind: BudgetExceededKind | null = null,
  ): void {
    const now = this.nowMs();
    const result = this.db
      .update(runs)
      .set({
        status: "budget_exceeded",
        error: message,
        completedAt: now,
      })
      .where(and(eq(runs.id, runId), eq(runs.status, "running")))
      .run();
    if (result.changes > 0) {
      this.emitRunUpdated(runId);
      const row = this.getRunRow(runId);
      if (row && this.notifications) {
        this.notifications.track(
          this.notifications.notifyBudgetExceeded({
            runId,
            threadId: row.threadId,
            message,
          }),
        );
      }
      this.emitRunTerminal(runId, { status: "budget_exceeded", budgetKind });
    }
  }

  failRun(runId: string, message: string): void {
    const now = this.nowMs();
    const result = this.db
      .update(runs)
      .set({ status: "failed", error: message, completedAt: now })
      .where(eq(runs.id, runId))
      .run();
    this.emitRunUpdated(runId);
    if (result.changes > 0) {
      this.runSteps.clear(runId);
      this.emitRunTerminal(runId, { status: "failed" });
    }
  }
}
