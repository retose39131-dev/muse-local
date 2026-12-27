import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  ACTIVE_RUN_STATUSES,
  ACTIVITY_RUN_STATUSES,
  isActiveRunStatus,
  MAIN_THREAD_ID,
  type ActiveRunSummary,
  type ActivitiesResponse,
  type ApprovalDecisionRequest,
  type ApprovalDto,
  type BrowserReleaseResponse,
  type BrowserTakeoverResponse,
  type BudgetRelaxRequest,
  type AttachmentDto,
  type ChatMessageDto,
  type ChatMessageStatus,
  type MainChatStateResponse,
  type RunDetailResponse,
  type RunDto,
  type RunKind,
  type ApprovalRevokeResponse,
  type RunStatus,
  type SendMessageResponse,
  type SystemFileName,
  type ThreadArchiveFilter,
  type ThreadCommandRequest,
  type ThreadCommandResponse,
  type ThreadDto,
  type ThreadKind,
  type ThreadUpdateRequest,
} from "@muse/shared";
import { AgentToolRegistry } from "../agent/tools.js";
import type { BrowserSessionService } from "../browser/service.js";
import type { AttachmentService } from "./attachment-service.js";
import type { MuseDatabase } from "../db/client.js";
import {
  messages,
  routines,
  runSteering,
  runSteps,
  runs,
} from "../db/schema.js";
import {
  deriveModelStatusPhrase,
  deriveRunTitle,
} from "./presentation.js";
import { AppError } from "../errors.js";
import type {
  LlmConversationMessage,
  LlmGateway,
  LlmToolCall,
} from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { MemoryService } from "../memory/service.js";
import type { ArtifactService } from "../artifacts/service.js";
import type { NotificationService } from "../notifications/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SentinelService } from "../sentinel/service.js";
import type { BudgetExceededKind, UsageService } from "../usage/service.js";
import { ActivitySummarizer } from "./activity-summarizer.js";
import { ApprovalCoordinator } from "./approval-coordinator.js";
import { ContextCompactor } from "./context-compactor.js";
import { streamModelTurn } from "./model-stream.js";
import {
  buildModelStepDetail,
  resolveRunKind,
  toStepDto,
  type RunRow,
  type RunTerminalStatus,
} from "./run-model.js";
import { RunDetailProjector } from "./run-detail-projector.js";
import { RunStepLedger } from "./run-step-ledger.js";
import { SlashCommandEngine } from "./slash-commands.js";
import {
  SubagentExecutor,
  type SubagentRuntime,
} from "./subagent-executor.js";
import { buildSystemPromptMessages } from "./system-prompt.js";
import { TakeoverController } from "./takeover-controller.js";
import { ToolCallCoordinator } from "./tool-call-coordinator.js";
import { ThreadStore } from "./thread-store.js";
import { ToolExecutionService } from "./tool-execution.js";

export type { RunTerminalStatus } from "./run-model.js";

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

export interface ChatOrchestratorOptions {
  db: MuseDatabase;
  clock: () => Date;
  models: ModelSettingsService;
  gateway: LlmGateway;
  realtime: RealtimeHub;
  sentinel: SentinelService;
  usage: UsageService;
  memory?: MemoryService;
  tools?: AgentToolRegistry;
  attachments?: AttachmentService;
  browserSession?: BrowserSessionService;
  notifications?: NotificationService;
  artifacts?: ArtifactService;
  approvalTimeoutMs?: number;
  approvalSweepIntervalMs?: number;
  soulProvider?: () => string;
  systemFilesProvider?: () => Partial<Record<SystemFileName, string>>;
  ownerTimezoneProvider?: () => string;
  feedGuidanceProvider?: () => string | null;
}

export class ChatOrchestrator {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly models: ModelSettingsService;
  private readonly gateway: LlmGateway;
  private readonly realtime: RealtimeHub;
  private readonly sentinel: SentinelService;
  private readonly usage: UsageService;
  private readonly memory?: MemoryService;
  private readonly tools: AgentToolRegistry;
  private readonly attachments?: AttachmentService;
  private readonly browserSession?: BrowserSessionService;
  private readonly notifications?: NotificationService;
  private readonly artifacts?: ArtifactService;
  private readonly soulProvider?: () => string;
  private readonly systemFilesProvider?: () => Partial<
    Record<SystemFileName, string>
  >;
  private readonly ownerTimezoneProvider?: () => string;
  private readonly feedGuidanceProvider?: () => string | null;
  private readonly contextCompactor: ContextCompactor;
  private readonly slashCommands: SlashCommandEngine;
  private readonly activitySummarizer: ActivitySummarizer;
  private readonly toolExecution: ToolExecutionService;
  private readonly runStepLedger: RunStepLedger;
  private readonly threadStore: ThreadStore;
  private readonly runDetailProjector: RunDetailProjector;
  private readonly subagents: SubagentExecutor;
  private readonly takeoverController: TakeoverController;
  private readonly approvalCoordinator: ApprovalCoordinator;
  private readonly toolCallCoordinator: ToolCallCoordinator;
  private readonly activeControllers = new Map<string, AbortController>();
  private readonly runTerminalListeners: RunTerminalListener[] = [];
  private closed = false;

  constructor(options: ChatOrchestratorOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.models = options.models;
    this.gateway = options.gateway;
    this.realtime = options.realtime;
    this.sentinel = options.sentinel;
    this.usage = options.usage;
    this.memory = options.memory;
    this.tools = options.tools ?? new AgentToolRegistry();
    this.attachments = options.attachments;
    this.browserSession = options.browserSession;
    this.notifications = options.notifications;
    this.artifacts = options.artifacts;
    this.soulProvider = options.soulProvider;
    this.systemFilesProvider = options.systemFilesProvider;
    this.ownerTimezoneProvider = options.ownerTimezoneProvider;
    this.feedGuidanceProvider = options.feedGuidanceProvider;
    this.threadStore = new ThreadStore({
      db: options.db,
      clock: options.clock,
      realtime: options.realtime,
      onThreadDeleting: (threadId, now) =>
        this.cleanupThreadRuns(threadId, now),
    });
    this.contextCompactor = new ContextCompactor({
      db: options.db,
      clock: options.clock,
      models: options.models,
      gateway: options.gateway,
      usage: options.usage,
      isClosed: () => this.closed,
      hasActiveRun: (threadId) => this.hasActiveRun(threadId),
      attachments: options.attachments,
    });
    this.slashCommands = new SlashCommandEngine({
      db: options.db,
      clock: options.clock,
      models: options.models,
      usage: options.usage,
      realtime: options.realtime,
      compactor: this.contextCompactor,
      requireThread: (threadId) => this.threadStore.requireThreadRow(threadId),
      broadcastThreadUpdated: (threadId, now) =>
        this.threadStore.broadcastThreadUpdated(threadId, now),
    });
    this.activitySummarizer = new ActivitySummarizer({
      db: options.db,
      clock: options.clock,
      models: options.models,
      gateway: options.gateway,
      usage: options.usage,
      isClosed: () => this.closed,
      onRunUpdated: (runId) => this.emitRunUpdated(runId),
      onActivityUpdated: (runId) => this.emitActivityUpdated(runId),
      onThreadUpdated: (threadId) =>
        this.threadStore.broadcastThreadUpdated(threadId),
    });
    this.runStepLedger = new RunStepLedger({
      db: options.db,
      realtime: options.realtime,
      getRunRow: (runId) => this.getRunRow(runId),
    });
    this.runDetailProjector = new RunDetailProjector({
      db: options.db,
      activitySummarizer: this.activitySummarizer,
      runSteps: this.runStepLedger,
      artifacts: options.artifacts,
      browserSession: options.browserSession,
      getRunRow: (runId) => this.getRunRow(runId),
      toRunDto: (row) => this.toRunDto(row),
      ensureMainThread: () => this.ensureMainThread(),
    });
    this.takeoverController = new TakeoverController({
      db: options.db,
      clock: options.clock,
      realtime: options.realtime,
      browserSession: options.browserSession,
      notifications: options.notifications,
      getRunRow: (runId) => this.getRunRow(runId),
      getRunDto: (runId) => this.getRunDto(runId),
      getActiveRunRow: (threadId) => this.getActiveRunRow(threadId),
      getThreadRow: (threadId) => this.threadStore.getThreadRow(threadId),
      ensureMainThread: () => this.ensureMainThread(),
      runSteps: this.runStepLedger,
      insertToolResultMessage: (input) =>
        this.toolExecution.insertToolResultMessage(input),
      emitRunUpdated: (runId) => this.emitRunUpdated(runId),
      scheduleRun: (runId) =>
        queueMicrotask(() => {
          void this.processRun(runId);
        }),
    });
    this.subagents = new SubagentExecutor({
      db: options.db,
      clock: options.clock,
      models: options.models,
      gateway: options.gateway,
      usage: options.usage,
      tools: this.tools,
      realtime: options.realtime,
      runSteps: this.runStepLedger,
      takeover: this.takeoverController,
      runtime: {
        isClosed: () => this.closed,
        updateRunStatusPhrase: (runId, phrase) =>
          this.updateRunStatusPhrase(runId, phrase),
        emitRunUpdated: (runId) => this.emitRunUpdated(runId),
        markRunBudgetExceeded: (runId, message, budgetKind) =>
          this.markRunBudgetExceeded(runId, message, budgetKind),
        handleToolCalls: (input) => this.handleToolCalls(input),
      },
    });
    this.toolExecution = new ToolExecutionService({
      db: options.db,
      clock: options.clock,
      tools: this.tools,
      realtime: options.realtime,
      taint: this.sentinel.taint, resolveProxyAuth: (runId) => this.sentinel.issueRunProxyToken(runId),
      getRunRow: (runId) => this.getRunRow(runId),
      serializeMessage: (row) => this.threadStore.serializeMessage(row),
      executeSubagent: (input) => this.subagents.execute(input),
      updateRunStep: (stepId, patch) => this.runStepLedger.update(stepId, patch),
      emitRunStep: (step) => this.runStepLedger.emit(step),
      emitRunUpdated: (runId) => this.emitRunUpdated(runId),
    });
    this.approvalCoordinator = new ApprovalCoordinator({
      db: options.db,
      clock: options.clock,
      realtime: options.realtime,
      sentinel: this.sentinel,
      tools: this.tools,
      usage: this.usage,
      approvalTimeoutMs: options.approvalTimeoutMs ?? 24 * 60 * 60 * 1000,
      sweepIntervalMs: options.approvalSweepIntervalMs ?? 5_000,
      getRunRow: (runId) => this.getRunRow(runId),
      toRunDto: (row) => this.toRunDto(row),
      emitRunTerminal: (runId, details) =>
        this.emitRunTerminal(runId, details),
      scheduleRun: (runId) =>
        queueMicrotask(() => {
          void this.processRun(runId);
        }),
    });
    this.toolCallCoordinator = new ToolCallCoordinator({
      db: options.db,
      clock: options.clock,
      tools: this.tools,
      sentinel: this.sentinel,
      realtime: options.realtime,
      approvals: this.approvalCoordinator,
      takeover: this.takeoverController,
      toolExecution: this.toolExecution,
      subagents: this.subagents,
      runSteps: this.runStepLedger,
      getRunRow: (runId) => this.getRunRow(runId),
      updateRunStatusPhrase: (runId, phrase) =>
        this.updateRunStatusPhrase(runId, phrase),
      emitRunUpdated: (runId) => this.emitRunUpdated(runId),
      isClosed: () => this.closed,
    });
    this.ensureMainThread();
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

  private emitRunTerminal(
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

  ensureMainThread(): ThreadDto {
    return this.threadStore.ensureMainThread();
  }

  private cleanupThreadRuns(threadId: string, now: number): void {
    const threadRuns = this.db
      .select()
      .from(runs)
      .where(eq(runs.threadId, threadId))
      .all();
    for (const run of threadRuns) {
      this.approvalCoordinator.cancelPendingForRun(run.id, now);
      this.activeControllers.get(run.id)?.abort();
    }
  }

  listThreads(
    filter: {
      q?: string;
      archived?: ThreadArchiveFilter;
      kind?: ThreadKind;
    } = {},
  ): ThreadDto[] {
    return this.threadStore.listThreads(filter);
  }

  listActiveRunSummaries(): ActiveRunSummary[] {
    this.ensureMainThread();
    return this.db
      .select({
        threadId: runs.threadId,
        runId: runs.id,
        status: runs.status,
        statusPhrase: runs.statusPhrase,
        createdAt: runs.createdAt,
      })
      .from(runs)
      .where(inArray(runs.status, [...ACTIVITY_RUN_STATUSES]))
      .orderBy(desc(runs.createdAt))
      .all()
      .map((row) => ({
        threadId: row.threadId,
        runId: row.runId,
        status: row.status as RunStatus,
        statusPhrase: row.statusPhrase ?? null,
        createdAt: new Date(row.createdAt).toISOString(),
      }));
  }

  createSideThread(
    title?: string,
    options: { pinned?: boolean } = {},
  ): ThreadDto {
    return this.threadStore.createSideThread(title, options);
  }

  /**
   * Appends a standalone message to any Thread without creating a Run. Used by
   * the built-in thread tools to post updates or seed a Side Chat.
   */
  appendMessageToThread(input: {
    threadId: string;
    content: string;
    role: "owner" | "assistant";
  }): { thread: ThreadDto; message: ChatMessageDto } {
    return this.threadStore.appendMessageToThread(input);
  }

  async executeThreadCommand(
    threadId: string,
    request: ThreadCommandRequest,
  ): Promise<ThreadCommandResponse> {
    this.ensureMainThread();
    return this.slashCommands.execute(threadId, request);
  }

  updateThread(threadId: string, request: ThreadUpdateRequest): ThreadDto {
    return this.threadStore.updateThread(threadId, request);
  }

  deleteThread(threadId: string): void {
    this.threadStore.deleteThread(threadId);
  }

  markThreadRead(threadId: string): ThreadDto {
    return this.threadStore.markThreadRead(threadId);
  }

  selectMessageOption(
    threadId: string,
    messageId: number,
    option: string,
  ): { message: ChatMessageDto; selected: boolean } {
    return this.threadStore.selectMessageOption(threadId, messageId, option);
  }

  addMessageReaction(
    threadId: string,
    messageId: number,
    emoji: string,
  ): ChatMessageDto {
    return this.threadStore.addMessageReaction(threadId, messageId, emoji);
  }

  removeMessageReaction(
    threadId: string,
    messageId: number,
    emoji: string,
  ): ChatMessageDto {
    return this.threadStore.removeMessageReaction(threadId, messageId, emoji);
  }

  deleteMessage(threadId: string, messageId: number): void {
    this.threadStore.deleteMessage(threadId, messageId);
  }

  private getRunRow(runId: string): RunRow | undefined {
    return this.db.select().from(runs).where(eq(runs.id, runId)).get();
  }

  private getRunDto(runId: string): RunDto {
    const row = this.getRunRow(runId);
    if (!row) {
      throw new AppError(404, "RUN_NOT_FOUND", `Run ${runId} was not found`);
    }
    return this.toRunDto(row);
  }

  private toRunDto(row: RunRow): RunDto {
    const title = this.activitySummarizer.titleForRun(row);
    return {
      id: row.id,
      threadId: row.threadId,
      title,
      activitySummary: this.activitySummarizer.activitySummaryForRun(row, title),
      statusPhrase: row.statusPhrase ?? null,
      summary: this.activitySummarizer.summaryForRun(row),
      status: row.status as RunStatus,
      triggerMessageId: row.triggerMessageId,
      routineId: row.routineId,
      runKind: resolveRunKind(row.runKind, row.routineId),
      error: row.error,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      createdAt: new Date(row.createdAt).toISOString(),
      startedAt:
        row.startedAt !== null ? new Date(row.startedAt).toISOString() : null,
      completedAt:
        row.completedAt !== null
          ? new Date(row.completedAt).toISOString()
          : null,
      steps: this.runStepLedger.list(row.id).map(toStepDto),
    };
  }

  private getActiveRunRow(threadId: string): RunRow | undefined {
    return this.db
      .select()
      .from(runs)
      .where(
        and(
          eq(runs.threadId, threadId),
          inArray(runs.status, [...ACTIVE_RUN_STATUSES]),
        ),
      )
      .orderBy(desc(sql`runs.rowid`))
      .get();
  }

  private getLatestRunRow(threadId: string): RunRow | undefined {
    return this.db
      .select()
      .from(runs)
      .where(eq(runs.threadId, threadId))
      .orderBy(desc(sql`runs.rowid`))
      .get();
  }

  getMainChatState(): MainChatStateResponse {
    this.ensureMainThread();
    return this.getThreadState(MAIN_THREAD_ID);
  }

  getThreadState(threadId: string): MainChatStateResponse {
    this.ensureMainThread();
    const row = this.threadStore.requireThreadRow(threadId);
    const activeRow = this.getActiveRunRow(threadId);
    const latestRow = this.getLatestRunRow(threadId);
    const attachmentMap = this.attachments
      ? this.attachments.listByMessageIds(threadId)
      : new Map<number, AttachmentDto[]>();
    return {
      thread: this.threadStore.threadDto(row),
      messages: this.threadStore.listDisplayMessages(threadId).map((message) =>
        this.threadStore.serializeMessage(
          message,
          attachmentMap.get(message.id) ?? [],
        ),
      ),
      activeRun: activeRow ? this.toRunDto(activeRow) : null,
      latestRun: latestRow ? this.toRunDto(latestRow) : null,
      approvals: this.sentinel.listApprovals({ threadId }),
      artifacts: this.artifacts ? this.artifacts.list({ threadId }) : [],
    };
  }

  getRun(runId: string): RunDto {
    return this.getRunDto(runId);
  }

  listActivities(
    filter: { threadId?: string; limit?: number } = {},
  ): ActivitiesResponse {
    return this.runDetailProjector.listActivities(filter);
  }

  async getRunDetail(runId: string): Promise<RunDetailResponse> {
    return this.runDetailProjector.getRunDetail(runId);
  }

  private updateRunStatusPhrase(runId: string, phrase: string): void {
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

  async waitForTitleRefinements(): Promise<void> {
    await this.activitySummarizer.waitForSideTitles();
  }

  async waitForActivitySummaries(): Promise<void> {
    await this.activitySummarizer.waitForRunSummaries();
  }

  hasActiveRun(threadId: string): boolean {
    this.ensureMainThread();
    return this.getActiveRunRow(threadId) !== undefined;
  }

  sendOwnerMessage(
    threadId: string,
    content: string,
    attachmentIds: string[] = [],
    replyToMessageId: number | null = null,
  ): SendMessageResponse {
    this.ensureMainThread();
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

    queueMicrotask(() => {
      void this.processRun(runId);
    });

    return { message, run, steering: false };
  }

  /**
   * Creates a traceable background Run for a Routine trigger in the target
   * Thread. The Routine instruction is written as a visible Owner-role
   * message so the Run can be replayed from the Thread history.
   */
  startRoutineRun(input: {
    routineId: string;
    routineName: string;
    threadId: string;
    instruction: string;
  }): RunDto {
    this.ensureMainThread();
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
    queueMicrotask(() => {
      void this.processRun(runId);
    });
    return run;
  }

  startHeartbeatRun(input: {
    instruction: string;
    content: string;
  }): RunDto {
    this.ensureMainThread();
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
    queueMicrotask(() => {
      void this.processRun(runId);
    });
    return run;
  }

  pauseRun(runId: string): RunDto {
    return this.stopRun(runId, "paused");
  }

  cancelRun(runId: string): RunDto {
    return this.stopRun(runId, "cancelled");
  }

  /**
   * Suspends an active Run while the Owner manually operates the Live Browser.
   * The notification is dispatched asynchronously so the state transition is
   * never blocked by push/webhook delivery.
   */
  enterTakeover(runId: string): RunDto {
    return this.takeoverController.enterTakeover(runId);
  }

  releaseTakeover(runId: string): RunDto {
    return this.takeoverController.releaseTakeover(runId);
  }

  relaxRunBudget(runId: string, request: BudgetRelaxRequest): RunDto {
    return this.approvalCoordinator.relaxRunBudget(runId, request);
  }

  private countPendingSteering(runId: string): number {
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

  private markRunBudgetExceeded(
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

  private stopRun(runId: string, target: "paused" | "cancelled"): RunDto {
    const row = this.getRunRow(runId);
    if (!row) {
      throw new AppError(404, "RUN_NOT_FOUND", `Run ${runId} was not found`);
    }
    if (row.status === target) {
      return this.toRunDto(row);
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
    this.takeoverController.onRunStopped(runId);
    const cancelledApprovals = this.sentinel.approvals.cancelPendingForRun(
      runId,
      now,
    );
    this.activeControllers.get(runId)?.abort();
    for (const approval of cancelledApprovals) {
      this.realtime.broadcast({
        type: "approval.updated",
        threadId: approval.threadId,
        runId: approval.runId,
        approval,
      });
      this.approvalCoordinator.resolveWaiter(approval.id, approval);
    }
    if (target === "cancelled") {
      this.runStepLedger.clear(runId);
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

  async startBrowserTakeover(input: {
    threadId?: string;
    runId?: string;
  }): Promise<BrowserTakeoverResponse> {
    return this.takeoverController.startBrowserTakeover(input);
  }

  async endBrowserTakeover(input: {
    threadId?: string;
    runId?: string;
  }): Promise<BrowserReleaseResponse> {
    return this.takeoverController.endBrowserTakeover(input);
  }

  close(): void {
    this.closed = true;
    for (const controller of this.activeControllers.values()) {
      controller.abort();
    }
    this.activeControllers.clear();
    this.approvalCoordinator.close();
    this.takeoverController.close();
  }

  decideApproval(
    approvalId: string,
    request: ApprovalDecisionRequest,
  ): ApprovalDto {
    return this.approvalCoordinator.decideApproval(approvalId, request);
  }

  /**
   * Revokes the persistent always-allow Policy created by an Approval and
   * records the revocation in the Sentinel audit log.
   */
  revokeApprovalPolicy(approvalId: string): ApprovalRevokeResponse {
    return this.approvalCoordinator.revokeApprovalPolicy(approvalId);
  }

  /**
   * Expires every pending Approval whose deadline has passed and cancels the
   * suspended Run attached to it. Invoked both by the scheduler sweep and
   * exposed for deterministic Clock-driven tests.
   */
  expireDueApprovals(): ApprovalDto[] {
    return this.approvalCoordinator.expireDueApprovals();
  }

  private async buildConversation(
    threadId: string,
    signal?: AbortSignal,
  ): Promise<LlmConversationMessage[]> {
    return this.contextCompactor.buildConversation(threadId, signal);
  }

  private consumePendingSteering(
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
      const step = this.runStepLedger.insert({
        runId,
        kind: "steering",
        status: "completed",
        provider: null,
        model: null,
        detail: item.content,
        startedAt: now,
        completedAt: now,
      });
      this.runStepLedger.emit(step);
      nextStepIndex = step.stepIndex + 1;
    }
    return { count: pending.length, nextStepIndex };
  }

  private emitActivityUpdated(runId: string): void {
    const row = this.getRunRow(runId);
    if (!row) return;
    const thread = this.threadStore.getThreadRow(row.threadId);
    this.realtime.broadcast({
      type: "activity.updated",
      threadId: row.threadId,
      activity: this.activitySummarizer.activityDto(row, thread?.title ?? null),
    });
  }

  private emitRunUpdated(runId: string): void {
    const row = this.getRunRow(runId);
    if (!row) return;
    this.realtime.broadcast({
      type: "run.updated",
      threadId: row.threadId,
      run: this.toRunDto(row),
    });
  }

  private failRun(runId: string, message: string): void {
    const now = this.nowMs();
    const result = this.db
      .update(runs)
      .set({ status: "failed", error: message, completedAt: now })
      .where(eq(runs.id, runId))
      .run();
    this.emitRunUpdated(runId);
    if (result.changes > 0) {
      this.runStepLedger.clear(runId);
      this.emitRunTerminal(runId, { status: "failed" });
    }
  }

  private async handleToolCalls(input: {
    runId: string;
    threadId: string;
    toolCalls: LlmToolCall[];
    nextStepIndex: number;
    controller: AbortController;
    subagent?: SubagentRuntime;
  }): Promise<{ nextStepIndex: number }> {
    return this.toolCallCoordinator.handleToolCalls(input);
  }

  private async processRun(runId: string): Promise<void> {
    if (this.closed) return;
    const initial = this.getRunRow(runId);
    if (!initial || initial.status !== "queued") return;

    const controller = new AbortController();
    this.activeControllers.set(runId, controller);
    const threadId = initial.threadId;
    const routineId = initial.routineId;

    try {
      const startedAt = this.nowMs();
      const startResult = this.db
        .update(runs)
        .set({
          status: "running",
          startedAt: initial.startedAt ?? startedAt,
          completedAt: null,
          error: null,
          statusPhrase: deriveModelStatusPhrase(),
        })
        .where(and(eq(runs.id, runId), eq(runs.status, "queued")))
        .run();
      if (startResult.changes === 0) return;
      this.emitRunUpdated(runId);
      this.emitActivityUpdated(runId);

      const existingSteps = this.runStepLedger.list(runId);
      let nextStepIndex = existingSteps.reduce(
        (max, step) => Math.max(max, step.stepIndex + 1),
        0,
      );
      let modelStepCount = this.usage.countModelSteps(runId);
      // A resumed Run (for example after an Owner budget relaxation) must make
      // the model call it was about to make when the ceiling hit.
      let continueAfterTools = modelStepCount > 0;

      while (true) {
        if (this.closed) return;
        let statusRow = this.getRunRow(runId);
        if (!statusRow) break;
        if (statusRow.status === "waiting_takeover") {
          try {
            await this.takeoverController.waitForRunResume(
              runId,
              controller.signal,
            );
          } catch {
            return;
          }
          continue;
        }
        if (statusRow.status !== "running") break;
        const takeoverSync = this.takeoverController.consumePendingSync(
          runId,
          threadId,
          nextStepIndex,
        );
        nextStepIndex = takeoverSync.nextStepIndex;
        if (takeoverSync.consumed) {
          this.emitRunUpdated(runId);
        }

        const pendingSteering = this.countPendingSteering(runId);
        if (
          modelStepCount > 0 &&
          pendingSteering === 0 &&
          !continueAfterTools
        ) {
          break;
        }

        const budget = this.usage.evaluateRunBudget(runId, this.clock());
        if (budget.exceeded) {
          this.markRunBudgetExceeded(
            runId,
            budget.message ?? "Run budget limit reached",
            budget.kind,
          );
          return;
        }

        const steering = this.consumePendingSteering(runId, nextStepIndex);
        nextStepIndex = steering.nextStepIndex;
        continueAfterTools = false;
        if (steering.count > 0) {
          this.emitRunUpdated(runId);
        }

        const readyRow = this.getRunRow(runId);
        if (!readyRow || readyRow.status !== "running") break;

        let route: ReturnType<ModelSettingsService["resolveRoute"]>;
        try {
          route = this.models.resolveRoute("reasoning");
        } catch (error) {
          this.failRun(
            runId,
            error instanceof Error ? error.message : String(error),
          );
          return;
        }

        let memoryContext: string | null = null;
        if (this.memory) {
          try {
            memoryContext = await this.memory.retrieveContext(
              this.threadStore.latestOwnerQuery(threadId),
              { threadId, runId, routineId },
            );
          } catch {
            memoryContext = null;
          }
          if (this.closed) return;
        }
        const baseConversation = await this.buildConversation(
          threadId,
          controller.signal,
        );
        let ownerTimezone: string | null = null;
        try {
          ownerTimezone = this.ownerTimezoneProvider?.()?.trim() || null;
        } catch {
          ownerTimezone = null;
        }
        let feedGuidance: string | null = null;
        try {
          feedGuidance = this.feedGuidanceProvider?.()?.trim() || null;
        } catch {
          feedGuidance = null;
        }
        const systemMessages = buildSystemPromptMessages({
          systemFiles: this.systemFilesProvider?.() ?? {},
          soulProvider: () => this.soulProvider?.() ?? "",
          memoryContext,
          ownerTimezone,
          feedGuidance,
        });
        const conversation: LlmConversationMessage[] = [
          ...systemMessages,
          ...baseConversation,
        ];
        const stepStartedAt = this.nowMs();
        nextStepIndex = Math.max(nextStepIndex, this.runStepLedger.peekNextStepIndex(runId));
        this.updateRunStatusPhrase(runId, deriveModelStatusPhrase());
        const stepRow = this.runStepLedger.insert({
          runId,
          kind: "model",
          status: "running",
          provider: route.provider,
          model: route.model,
          detail: null,
          startedAt: stepStartedAt,
        });
        this.runStepLedger.emit(stepRow);

        let content = "";
        let reasoning = "";
        let assistantRowId: number | null = null;
        let inputTokens = 0;
        let outputTokens = 0;
        const toolCalls: LlmToolCall[] = [];
        let streamSucceeded = false;

        try {
          const turn = await streamModelTurn({
            gateway: this.gateway,
            request: {
              role: route.role,
              provider: route.provider,
              model: route.model,
              threadId,
              runId,
              routineId,
              step: modelStepCount,
              messages: conversation,
              tools: this.tools.descriptors(),
              signal: controller.signal,
            },
            signal: controller.signal,
            onTextDelta: ({ content: nextContent, delta }) => {
              content = nextContent;
              const updatedAt = this.nowMs();
              if (assistantRowId === null) {
                const row = this.db
                  .insert(messages)
                  .values({
                    threadId,
                    role: "assistant",
                    content,
                    status: "streaming",
                    runId,
                    toolCallId: null,
                    toolName: null,
                    toolCalls: null,
                    createdAt: updatedAt,
                    updatedAt,
                  })
                  .returning()
                  .get();
                assistantRowId = row.id;
                // Announce the streaming assistant message with an empty
                // body; the first chunk arrives in the delta right below so
                // clients that append deltas never duplicate the first text.
                const createdMessage = this.threadStore.serializeMessage(row);
                this.realtime.broadcast({
                  type: "thread.message.created",
                  threadId,
                  runId,
                  message: { ...createdMessage, content: "" },
                });
              } else {
                this.db
                  .update(messages)
                  .set({ content, updatedAt })
                  .where(eq(messages.id, assistantRowId))
                  .run();
              }
              this.realtime.broadcast({
                type: "thread.message.delta",
                threadId,
                runId,
                messageId: assistantRowId,
                delta,
              });
            },
          });
          content = turn.content;
          reasoning = turn.reasoning;
          toolCalls.push(...turn.toolCalls);
          inputTokens = turn.inputTokens;
          outputTokens = turn.outputTokens;

          const completedAt = this.nowMs();
          const runBefore = this.getRunRow(runId);
          const cumulativeInput =
            (runBefore?.inputTokens ?? 0) + inputTokens;
          const cumulativeOutput =
            (runBefore?.outputTokens ?? 0) + outputTokens;
          const serializedCalls =
            toolCalls.length > 0 ? JSON.stringify(toolCalls) : null;
          if (assistantRowId !== null) {
            this.db
              .update(messages)
              .set({
                content,
                status: "complete",
                toolCalls: serializedCalls,
                inputTokens: cumulativeInput,
                outputTokens: cumulativeOutput,
                updatedAt: completedAt,
              })
              .where(eq(messages.id, assistantRowId))
              .run();
            const finalMessage = this.db
              .select()
              .from(messages)
              .where(eq(messages.id, assistantRowId))
              .get();
            if (finalMessage) {
              this.realtime.broadcast({
                type: "thread.message.updated",
                threadId,
                message: this.threadStore.serializeMessage(finalMessage),
              });
            }
            this.threadStore.broadcastThreadUpdated(threadId, completedAt);
          } else if (serializedCalls) {
            // Persist tool-only assistant turns for conversation replay
            // without surfacing an empty bubble in the chat transcript.
            this.db
              .insert(messages)
              .values({
                threadId,
                role: "assistant",
                content: "",
                status: "complete",
                runId,
                toolCallId: null,
                toolName: null,
                toolCalls: serializedCalls,
                inputTokens: cumulativeInput,
                outputTokens: cumulativeOutput,
                createdAt: completedAt,
                updatedAt: completedAt,
              })
              .run();
          }

          this.usage.record({
            provider: route.provider,
            model: route.model,
            role: route.role,
            threadId,
            runId,
            routineId,
            inputTokens,
            outputTokens,
            createdAt: completedAt,
          });

          this.db
            .update(runSteps)
            .set({
              status: "completed",
              detail: buildModelStepDetail(reasoning, content, toolCalls),
              inputTokens,
              outputTokens,
              completedAt,
            })
            .where(eq(runSteps.id, stepRow.id))
            .run();
          const completedStep = this.db
            .select()
            .from(runSteps)
            .where(eq(runSteps.id, stepRow.id))
            .get();
          if (completedStep) this.runStepLedger.emit(completedStep);

          const runRow = this.getRunRow(runId);
          if (runRow) {
            this.db
              .update(runs)
              .set({
                inputTokens: cumulativeInput,
                outputTokens: cumulativeOutput,
              })
              .where(eq(runs.id, runId))
              .run();
          }
          modelStepCount += 1;
          this.emitRunUpdated(runId);
          streamSucceeded = true;
        } catch (error) {
          if (this.closed) return;
          const currentRun = this.getRunRow(runId);
          if (!currentRun) return;
          if (
            currentRun.status === "paused" ||
            currentRun.status === "cancelled"
          ) {
            const stoppedAt = this.nowMs();
            this.db
              .update(runSteps)
              .set({
                status: currentRun.status,
                completedAt: stoppedAt,
              })
              .where(eq(runSteps.id, stepRow.id))
              .run();
            const stoppedStep = this.db
              .select()
              .from(runSteps)
              .where(eq(runSteps.id, stepRow.id))
              .get();
            if (stoppedStep) this.runStepLedger.emit(stoppedStep);

            if (assistantRowId !== null) {
              const stoppedMessageStatus: ChatMessageStatus =
                content.length > 0 ? "complete" : "failed";
              this.db
                .update(messages)
                .set({
                  content,
                  status: stoppedMessageStatus,
                  updatedAt: stoppedAt,
                })
                .where(eq(messages.id, assistantRowId))
                .run();
              const stoppedMessage = this.db
                .select()
                .from(messages)
                .where(eq(messages.id, assistantRowId))
                .get();
              if (stoppedMessage) {
                this.realtime.broadcast({
                  type: "thread.message.updated",
                  threadId,
                  message: this.threadStore.serializeMessage(stoppedMessage),
                });
              }
              this.threadStore.broadcastThreadUpdated(threadId, stoppedAt);
            }
            this.emitRunUpdated(runId);
            return;
          }

          const errorMessage =
            error instanceof Error ? error.message : String(error);
          const failedAt = this.nowMs();
          if (assistantRowId === null) {
            const failedRow = this.db
              .insert(messages)
              .values({
                threadId,
                role: "assistant",
                content: "",
                status: "failed",
                runId,
                toolCallId: null,
                toolName: null,
                toolCalls: null,
                createdAt: failedAt,
                updatedAt: failedAt,
              })
              .returning()
              .get();
            assistantRowId = failedRow.id;
          } else {
            this.db
              .update(messages)
              .set({
                content,
                status: "failed",
                updatedAt: failedAt,
              })
              .where(eq(messages.id, assistantRowId))
              .run();
          }
          const failedMessage = this.db
            .select()
            .from(messages)
            .where(eq(messages.id, assistantRowId))
            .get();
          if (failedMessage) {
            this.realtime.broadcast({
              type: "thread.message.updated",
              threadId,
              message: this.threadStore.serializeMessage(failedMessage),
            });
          }
          this.db
            .update(runSteps)
            .set({
              status: "failed",
              error: errorMessage,
              completedAt: failedAt,
            })
            .where(eq(runSteps.id, stepRow.id))
            .run();
          const failedStep = this.db
            .select()
            .from(runSteps)
            .where(eq(runSteps.id, stepRow.id))
            .get();
          if (failedStep) this.runStepLedger.emit(failedStep);
          this.failRun(runId, errorMessage);
          return;
        }

        if (!streamSucceeded) continue;

        if (toolCalls.length > 0) {
          const outcome = await this.handleToolCalls({
            runId,
            threadId,
            toolCalls,
            nextStepIndex,
            controller,
          });
          nextStepIndex = Math.max(
            outcome.nextStepIndex,
            this.runStepLedger.peekNextStepIndex(runId),
          );
          let afterToolsRun = this.getRunRow(runId);
          if (afterToolsRun?.status === "waiting_takeover") {
            try {
              await this.takeoverController.waitForRunResume(
                runId,
                controller.signal,
              );
            } catch {
              return;
            }
            afterToolsRun = this.getRunRow(runId);
          }
          if (
            this.closed ||
            controller.signal.aborted ||
            !afterToolsRun ||
            afterToolsRun.status !== "running"
          ) {
            break;
          }
          continueAfterTools = true;
        }
      }

      const finalRow = this.getRunRow(runId);
      if (finalRow && finalRow.status === "running") {
        const completedAt = this.nowMs();
        const {
          rawSummary,
          summary,
          ownerContent,
          fallbackTitle,
          activitySummary,
        } = this.activitySummarizer.completionFor(runId, finalRow);
        const result = this.db
          .update(runs)
          .set({
            status: "completed",
            completedAt,
            title: fallbackTitle,
            summary: summary ?? finalRow.summary,
            activitySummary,
          })
          .where(and(eq(runs.id, runId), eq(runs.status, "running")))
          .run();
        this.emitRunUpdated(runId);
        this.emitActivityUpdated(runId);
        if (result.changes > 0) {
          this.runStepLedger.clear(runId);
          this.activitySummarizer.scheduleRunSummaryRefinement({
            runId,
            threadId,
            routineId,
            ownerContent,
            assistantContent: rawSummary ?? "",
            fallbackTitle,
            heuristicSummary: activitySummary,
          });
          this.memory?.triggerExtraction({ threadId, runId, routineId });
          if (this.notifications) {
            const routine = routineId
              ? this.db
                  .select()
                  .from(routines)
                  .where(eq(routines.id, routineId))
                  .get()
              : undefined;
            this.notifications.track(
              this.notifications.notifyRunCompleted({
                runId,
                threadId,
                summary: this.activitySummarizer.latestAssistantSummary(runId),
                routineId: routine?.id ?? null,
                routineName: routine?.name ?? null,
                runKind: resolveRunKind(finalRow.runKind, finalRow.routineId),
              }),
            );
          }
          this.emitRunTerminal(runId, { status: "completed" });
        }
      }
    } finally {
      this.activeControllers.delete(runId);
    }
  }
}
