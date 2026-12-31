import { and, eq } from "drizzle-orm";
import {
  type ActiveRunSummary, type ActivitiesResponse, type ApprovalDecisionRequest,
  type ApprovalDenyAllRequest, type ApprovalDenyAllResponse, type ApprovalDto,
  type ApprovalRevokeResponse, type BrowserReleaseResponse, type BrowserTakeoverResponse,
  type BudgetRelaxRequest, type ChatMessageDto, type ChatMessageStatus,
  type MainChatStateResponse, type RunDetailResponse, type RunDto,
  type SendMessageResponse, type SystemFileName, type ThreadArchiveFilter,
  type ThreadCommandRequest, type ThreadCommandResponse, type ThreadDto,
  type ThreadKind, type ThreadUpdateRequest,
} from "@muse/shared";
import type { ToolNamespaceCatalog } from "../agent/tool-namespaces.js";
import { AgentToolRegistry } from "../agent/tools.js";
import type { BrowserSessionService } from "../browser/service.js";
import type { AttachmentService } from "./attachment-service.js";
import type { MuseDatabase } from "../db/client.js";
import { messages, runSteps, runs } from "../db/schema.js";
import { deriveModelStatusPhrase } from "./presentation.js";
import type { LlmConversationMessage, LlmGateway, LlmToolCall } from "../llm/gateway.js";
import type { LlmRetryPolicy } from "../llm/retry.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { MemoryService } from "../memory/service.js";
import type { ArtifactService } from "../artifacts/service.js";
import type { ChatWidgetService } from "../widgets/service.js";
import type { NotificationService } from "../notifications/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SentinelService } from "../sentinel/service.js";
import type { UsageService } from "../usage/service.js";
import { ActivityProjector } from "./activity-projector.js";
import { ActivitySummarizer } from "./activity-summarizer.js";
import { ApprovalCoordinator } from "./approval-coordinator.js";
import { AutoCompactionCoordinator, streamModelTurnWithAutoCompaction } from "./auto-compaction.js";
import { ContextCompactor } from "./context-compactor.js";
import { buildModelStepDetail, type RunRow } from "./run-model.js";
import { RunControlOps } from "./run-control-ops.js";
import { RunDetailProjector } from "./run-detail-projector.js";
import {
  RunQueueManager,
  type RunTerminalListener,
} from "./run-queue-manager.js";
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

export type { RunTerminalEvent, RunTerminalListener } from "./run-queue-manager.js";
export type { RunTerminalStatus } from "./run-model.js";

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
  toolNamespaces?: ToolNamespaceCatalog;
  deferredToolLoading?: boolean;
  attachments?: AttachmentService;
  browserSession?: BrowserSessionService;
  notifications?: NotificationService;
  artifacts?: ArtifactService;
  widgets?: Pick<ChatWidgetService, "list">;
  readSandboxFileBytes?: (workspacePath: string, signal?: AbortSignal) => Promise<Uint8Array>;
  autoCompactThresholdTokens?: number; llmRetryPolicy?: Partial<LlmRetryPolicy>;
  onCancelBackgroundByWorkerRunId?: (workerRunId: string) => boolean; onCancelBackgroundForThread?: (threadId: string) => void;
  approvalTimeoutMs?: number; approvalSweepIntervalMs?: number;
  soulProvider?: () => string;
  systemFilesProvider?: () => Partial<Record<SystemFileName, string>>;
  ownerTimezoneProvider?: () => string; feedGuidanceProvider?: () => string | null;
  skillsCatalogProvider?: (signal?: AbortSignal) => Promise<string | null> | string | null; connectorsSummaryProvider?: () => string | null;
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
  private readonly toolNamespaces?: ToolNamespaceCatalog;
  private readonly deferredToolLoading: boolean;
  private readonly attachments?: AttachmentService;
  private readonly browserSession?: BrowserSessionService;
  private readonly notifications?: NotificationService;
  private readonly artifacts?: ArtifactService;
  private readonly soulProvider?: () => string;
  private readonly systemFilesProvider?: () => Partial<Record<SystemFileName, string>>;
  private readonly ownerTimezoneProvider?: () => string; private readonly feedGuidanceProvider?: () => string | null;
  private readonly skillsCatalogProvider?: (signal?: AbortSignal) => Promise<string | null> | string | null; private readonly connectorsSummaryProvider?: () => string | null;
  private readonly contextCompactor: ContextCompactor;
  private readonly autoCompactor: AutoCompactionCoordinator;
  private readonly llmRetryPolicy?: Partial<LlmRetryPolicy>;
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
  private readonly activity: ActivityProjector;
  private readonly runQueue: RunQueueManager;
  private readonly controlOps: RunControlOps;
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
    this.toolNamespaces = options.toolNamespaces;
    this.deferredToolLoading = options.deferredToolLoading === true;
    this.attachments = options.attachments;
    this.browserSession = options.browserSession;
    this.notifications = options.notifications;
    this.artifacts = options.artifacts;
    this.soulProvider = options.soulProvider;
    this.systemFilesProvider = options.systemFilesProvider;
    this.ownerTimezoneProvider = options.ownerTimezoneProvider; this.feedGuidanceProvider = options.feedGuidanceProvider;
    this.skillsCatalogProvider = options.skillsCatalogProvider; this.connectorsSummaryProvider = options.connectorsSummaryProvider;
    this.threadStore = new ThreadStore({
      db: options.db,
      clock: options.clock,
      realtime: options.realtime,
      onThreadDeleting: (threadId, now) =>
        this.runQueue.cleanupThreadRuns(threadId, now),
    });
    this.contextCompactor = new ContextCompactor({
      db: options.db, clock: options.clock, models: options.models, gateway: options.gateway,
      usage: options.usage, isClosed: () => this.closed,
      hasActiveRun: (threadId) => this.hasActiveRun(threadId),
      attachments: options.attachments, readSandboxFileBytes: options.readSandboxFileBytes,
    });
    this.llmRetryPolicy = options.llmRetryPolicy;
    this.autoCompactor = new AutoCompactionCoordinator({
      contextCompactor: this.contextCompactor, clock: options.clock, models: options.models,
      gateway: options.gateway, usage: options.usage, isClosed: () => this.closed,
      ...(options.autoCompactThresholdTokens !== undefined ? { softThresholdTokens: options.autoCompactThresholdTokens } : {}),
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
      onRunUpdated: (runId) => this.activity.emitRunUpdated(runId),
      onActivityUpdated: (runId) => this.activity.emitActivityUpdated(runId),
      onThreadUpdated: (threadId) => this.threadStore.broadcastThreadUpdated(threadId),
    });
    this.runStepLedger = new RunStepLedger({
      db: options.db,
      realtime: options.realtime,
      getRunRow: (runId) => this.getRunRow(runId),
    });
    this.activity = new ActivityProjector({
      db: options.db,
      realtime: options.realtime,
      activitySummarizer: this.activitySummarizer,
      runSteps: this.runStepLedger,
      threadStore: this.threadStore,
      sentinel: this.sentinel,
      attachments: options.attachments,
      artifacts: options.artifacts,
      widgets: options.widgets,
      getRunRow: (runId) => this.getRunRow(runId),
      ensureMainThread: () => this.ensureMainThread(),
    });
    this.runDetailProjector = new RunDetailProjector({
      db: options.db,
      activitySummarizer: this.activitySummarizer,
      runSteps: this.runStepLedger,
      artifacts: options.artifacts,
      browserSession: options.browserSession,
      getRunRow: (runId) => this.getRunRow(runId),
      toRunDto: (row) => this.activity.toRunDto(row),
      ensureMainThread: () => this.ensureMainThread(),
    });
    this.takeoverController = new TakeoverController({
      db: options.db,
      clock: options.clock,
      realtime: options.realtime,
      browserSession: options.browserSession,
      notifications: options.notifications,
      getRunRow: (runId) => this.getRunRow(runId),
      getRunDto: (runId) => this.activity.getRunDto(runId),
      getActiveRunRow: (threadId) => this.activity.getActiveRunRow(threadId),
      getThreadRow: (threadId) => this.threadStore.getThreadRow(threadId),
      ensureMainThread: () => this.ensureMainThread(),
      runSteps: this.runStepLedger,
      insertToolResultMessage: (input) =>
        this.toolExecution.insertToolResultMessage(input),
      emitRunUpdated: (runId) => this.activity.emitRunUpdated(runId),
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
          this.runQueue.updateRunStatusPhrase(runId, phrase),
        emitRunUpdated: (runId) => this.activity.emitRunUpdated(runId),
        markRunBudgetExceeded: (runId, message, budgetKind) =>
          this.runQueue.markRunBudgetExceeded(runId, message, budgetKind),
        handleToolCalls: (input) => this.handleToolCalls(input),
      },
    });
    this.controlOps = new RunControlOps({
      db: options.db, clock: options.clock, realtime: options.realtime,
      threadStore: this.threadStore, activitySummarizer: this.activitySummarizer,
      memory: options.memory, notifications: options.notifications,
    });
    this.toolExecution = new ToolExecutionService({
      db: options.db, clock: options.clock, tools: this.tools, realtime: options.realtime,
      taint: this.sentinel.taint, audit: this.sentinel.audit,
      resolveProxyAuth: (runId) => this.sentinel.issueRunProxyToken(runId),
      getRunRow: (runId) => this.getRunRow(runId),
      serializeMessage: (row) => this.threadStore.serializeMessage(row),
      executeSubagent: (input) => this.subagents.execute(input),
      markNothingToDo: (input) => this.controlOps.markNothingToDo(input.runId),
      reactToOwnerMessage: (input) => this.controlOps.reactToOwnerMessage(input),
      updateRunStep: (stepId, patch) => this.runStepLedger.update(stepId, patch),
      emitRunStep: (step) => this.runStepLedger.emit(step),
      emitRunUpdated: (runId) => this.activity.emitRunUpdated(runId),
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
      toRunDto: (row) => this.activity.toRunDto(row),
      emitRunTerminal: (runId, details) =>
        this.runQueue.emitRunTerminal(runId, details),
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
        this.runQueue.updateRunStatusPhrase(runId, phrase),
      emitRunUpdated: (runId) => this.activity.emitRunUpdated(runId),
      isClosed: () => this.closed,
    });
    this.runQueue = new RunQueueManager({
      db: options.db,
      clock: options.clock,
      models: options.models,
      realtime: options.realtime,
      threadStore: this.threadStore,
      runSteps: this.runStepLedger,
      activitySummarizer: this.activitySummarizer,
      attachments: options.attachments,
      notifications: options.notifications,
      sentinel: this.sentinel,
      approvals: this.approvalCoordinator,
      takeover: this.takeoverController,
      getRunRow: (runId) => this.getRunRow(runId),
      getActiveRunRow: (threadId) => this.activity.getActiveRunRow(threadId),
      getRunDto: (runId) => this.activity.getRunDto(runId),
      emitRunUpdated: (runId) => this.activity.emitRunUpdated(runId),
      onCancelBackgroundByWorkerRunId: options.onCancelBackgroundByWorkerRunId, onCancelBackgroundForThread: options.onCancelBackgroundForThread,
      scheduleRun: (runId) =>
        queueMicrotask(() => {
          void this.processRun(runId);
        }),
    });
    this.ensureMainThread();
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  registerRunTerminalListener(listener: RunTerminalListener): () => void {
    return this.runQueue.registerRunTerminalListener(listener);
  }

  ensureMainThread(): ThreadDto {
    return this.threadStore.ensureMainThread();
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
    return this.activity.listActiveRunSummaries();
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

  getMainChatState(): MainChatStateResponse {
    return this.activity.getMainChatState();
  }

  getThreadState(threadId: string): MainChatStateResponse {
    return this.activity.getThreadState(threadId);
  }

  getRun(runId: string): RunDto {
    return this.activity.getRunDto(runId);
  }

  listActivities(
    filter: { threadId?: string; limit?: number } = {},
  ): ActivitiesResponse {
    return this.activity.listActivities(filter);
  }

  async getRunDetail(runId: string): Promise<RunDetailResponse> {
    return this.runDetailProjector.getRunDetail(runId);
  }

  async waitForTitleRefinements(): Promise<void> {
    await this.activitySummarizer.waitForSideTitles();
  }

  async waitForActivitySummaries(): Promise<void> {
    await this.activitySummarizer.waitForRunSummaries();
  }

  hasActiveRun(threadId: string): boolean {
    return this.activity.hasActiveRun(threadId);
  }

  sendOwnerMessage(
    threadId: string,
    content: string,
    attachmentIds: string[] = [],
    replyToMessageId: number | null = null,
  ): SendMessageResponse {
    return this.runQueue.sendOwnerMessage(
      threadId,
      content,
      attachmentIds,
      replyToMessageId,
    );
  }

  /**
   * Creates a traceable background Run for a Routine trigger in the target
   * Thread. The Routine instruction is written as a visible Owner-role
   * message so the Run can be replayed from the Thread history.
   */
  startRoutineRun(input: { routineId: string; routineName: string; threadId: string; instruction: string }): RunDto {
    return this.runQueue.startRoutineRun(input);
  }

  startEventHookRun(input: { eventHookId: string; hookName: string; threadId: string; content: string }): RunDto {
    return this.runQueue.startEventHookRun(input);
  }

  startHeartbeatRun(input: { instruction: string; content: string }): RunDto {
    return this.runQueue.startHeartbeatRun(input);
  }

  startSubagentHandoffRun(input: { subagentLabel: string; threadId: string; content: string; initialTaintSources?: readonly string[] }): RunDto {
    return this.runQueue.startSubagentHandoffRun(input);
  }

  pauseRun(runId: string): RunDto {
    return this.runQueue.pauseRun(runId);
  }

  cancelRun(runId: string): RunDto {
    return this.runQueue.cancelRun(runId);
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
    this.controlOps.clearAll();
    this.runQueue.close();
    this.approvalCoordinator.close();
    this.takeoverController.close();
  }

  decideApproval(approvalId: string, request: ApprovalDecisionRequest): ApprovalDto {
    return this.approvalCoordinator.decideApproval(approvalId, request);
  }

  denyAllPendingApprovals(request?: ApprovalDenyAllRequest): ApprovalDenyAllResponse {
    return this.approvalCoordinator.denyAllPendingApprovals(request);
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

    const controller = this.runQueue.attachController(runId);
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
      this.activity.emitRunUpdated(runId);
      this.activity.emitActivityUpdated(runId);

      const existingSteps = this.runStepLedger.list(runId);
      let nextStepIndex = existingSteps.reduce(
        (max, step) => Math.max(max, step.stepIndex + 1),
        0,
      );
      let modelStepCount = this.usage.countModelSteps(runId);
      // A resumed Run (for example after an Owner budget relaxation) must make
      // the model call it was about to make when the ceiling hit.
      let continueAfterTools = modelStepCount > 0;
      let skillsCatalog: string | null = null;
      try { skillsCatalog = (await this.skillsCatalogProvider?.(controller.signal))?.trim() || null; } catch { skillsCatalog = null; }
      if (this.closed || controller.signal.aborted) return;
      let connectorsSummary: string | null = null; try { connectorsSummary = this.connectorsSummaryProvider?.()?.trim() || null; } catch { connectorsSummary = null; }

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
          this.activity.emitRunUpdated(runId);
        }

        const pendingSteering = this.runQueue.pendingSteeringCount(runId);
        if (
          modelStepCount > 0 &&
          pendingSteering === 0 &&
          !continueAfterTools
        ) {
          break;
        }

        const budget = this.usage.evaluateRunBudget(runId, this.clock());
        if (budget.exceeded) {
          this.runQueue.markRunBudgetExceeded(
            runId,
            budget.message ?? "Run budget limit reached",
            budget.kind,
          );
          return;
        }

        const steering = this.runQueue.consumePendingSteering(
          runId,
          nextStepIndex,
        );
        nextStepIndex = steering.nextStepIndex;
        continueAfterTools = false;
        if (steering.count > 0) {
          this.activity.emitRunUpdated(runId);
        }

        const readyRow = this.getRunRow(runId);
        if (!readyRow || readyRow.status !== "running") break;

        let route: ReturnType<ModelSettingsService["resolveRoute"]>;
        try {
          route = this.models.resolveRoute("reasoning");
        } catch (error) {
          this.runQueue.failRun(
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
        const baseConversation =
          await this.contextCompactor.buildConversation(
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
        try { feedGuidance = this.feedGuidanceProvider?.()?.trim() || null; } catch { feedGuidance = null; }
        const deferredNamespacesSummary =
          this.deferredToolLoading && this.toolNamespaces
            ? this.toolNamespaces.formatNamespaceSummary() || null
            : null;
        const systemMessages = buildSystemPromptMessages({
          systemFiles: this.systemFilesProvider?.() ?? {},
          soulProvider: () => this.soulProvider?.() ?? "",
          memoryContext, ownerTimezone, feedGuidance, deferredNamespacesSummary, skillsCatalog, connectorsSummary,
        });
        const buildConversationForTurn = async (): Promise<LlmConversationMessage[]> => [
          ...systemMessages,
          ...(await this.contextCompactor.buildConversation(threadId, controller.signal)),
        ];
        const conversation: LlmConversationMessage[] = [...systemMessages, ...baseConversation];
        const stepStartedAt = this.nowMs();
        nextStepIndex = Math.max(nextStepIndex, this.runStepLedger.peekNextStepIndex(runId));
        this.runQueue.updateRunStatusPhrase(runId, deriveModelStatusPhrase());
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
          const suppressStreaming = this.controlOps.isSilentRun(runId);
          const turn = await streamModelTurnWithAutoCompaction({
            autoCompactor: this.autoCompactor,
            gateway: this.gateway,
            rebuildConversation: buildConversationForTurn,
            onCompacting: () => this.runQueue.updateRunStatusPhrase(runId, "正在自动压缩较早对话上下文…"), onCompacted: () => this.runQueue.updateRunStatusPhrase(runId, deriveModelStatusPhrase()),
            retryPolicy: this.llmRetryPolicy,
            request: {
              role: route.role, provider: route.provider, model: route.model, threadId, runId,
              routineId, step: modelStepCount, messages: conversation,
              tools:
                this.deferredToolLoading && this.toolNamespaces
                  ? this.toolNamespaces.descriptorsForRun(runId, { deferredMode: true })
                  : this.tools.descriptors(),
              signal: controller.signal,
            },
            signal: controller.signal,
            onTextDelta: ({ content: nextContent, delta }) => {
              content = nextContent;
              if (suppressStreaming) return;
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
          } else if (
            suppressStreaming &&
            this.controlOps.persistDeferredSilentMessage({
              threadId,
              runId,
              content,
              serializedCalls,
              cumulativeInput,
              cumulativeOutput,
              completedAt,
            })
          ) {
            // Substantive text emitted after nothing_to_do was persisted above.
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
          this.activity.emitRunUpdated(runId);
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
            this.activity.emitRunUpdated(runId);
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
          this.runQueue.failRun(runId, errorMessage);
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
        this.controlOps.finalizeCompletedRun({
          runId,
          threadId,
          routineId,
          finalRow,
          emitUpdated: () => {
            this.activity.emitRunUpdated(runId);
            this.activity.emitActivityUpdated(runId);
          },
          onBeforePostComplete: (completedAt) => {
            this.approvalCoordinator.cancelPendingProxyForRun(runId, completedAt);
            this.runStepLedger.clear(runId);
          },
          onTerminal: () => {
            this.runQueue.emitRunTerminal(runId, { status: "completed" });
          },
        });
      }
    } finally {
      this.controlOps.clearRun(runId);
      this.runQueue.releaseController(runId);
    }
  }
}
