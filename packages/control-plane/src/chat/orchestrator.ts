import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  ACTIVE_RUN_STATUSES,
  ACTIVITY_RUN_STATUSES,
  isActiveRunStatus,
  formatSentinelReason,
  DEFAULT_SIDE_THREAD_TITLE,
  MAIN_THREAD_ID,
  MAX_THREAD_TITLE_LENGTH,
  SENTINEL_PROXY_TOOL_NAME,
  type ActiveRunSummary,
  type ActivitiesResponse,
  type ActivityDto,
  type ActivityGroupDto,
  type ApprovalDecisionRequest,
  type ApprovalDecisionScope,
  type ApprovalDto,
  type ArtifactDto,
  type BrowserReleaseResponse,
  type BrowserStateDto,
  type BrowserTakeoverResponse,
  type BudgetRelaxRequest,
  type AttachmentDto,
  type ChatMessageDto,
  type ChatMessageStatus,
  type MainChatStateResponse,
  type MessageReactionDto,
  type ReplyPreviewDto,
  type RunDetailResponse,
  type RunDto,
  type RunKind,
  type RunStepDetailDto,
  type ApprovalRevokeResponse,
  type RunStatus,
  type RunStepStatus,
  type SendMessageResponse,
  type SubagentDetailDto,
  type SystemFileName,
  type ThreadArchiveFilter,
  type ThreadCommandRequest,
  type ThreadCommandResponse,
  type ThreadDto,
  type ThreadKind,
  type ThreadUpdateRequest,
} from "@muse/shared";
import { SPAWN_SUBAGENT_TOOL_NAME } from "../agent/control-tools.js";
import { AgentToolRegistry } from "../agent/tools.js";
import type { BrowserSessionService } from "../browser/service.js";
import type { AttachmentService } from "./attachment-service.js";
import type { MuseDatabase } from "../db/client.js";
import {
  messageReactions,
  messages,
  routines,
  runSteering,
  runSteps,
  runSubagents,
  runs,
  threads,
} from "../db/schema.js";
import {
  deriveModelStatusPhrase,
  deriveRunTitle,
  deriveToolStatusPhrase,
  extractPublishedArtifactId,
  parseBrowserSnapshot,
  parsePresentedOptions,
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
import { SandboxRpcError } from "../sandbox/client.js";
import {
  normalizeAction,
  type SentinelAction,
} from "../sentinel/policy.js";
import {
  buildProxyActionFromParams,
  proxyApprovalParamsSchema,
} from "../sentinel/proxy-params.js";
import type { SentinelService } from "../sentinel/service.js";
import type { BudgetExceededKind, UsageService } from "../usage/service.js";
import {
  ActivitySummarizer,
  cleanProvisionalSideTitle,
  isDefaultSideTitle,
} from "./activity-summarizer.js";
import { ContextCompactor } from "./context-compactor.js";
import {
  buildModelStepDetail,
  clampStoredOutput,
  createAbortError,
  nextWithAbort,
  normalizeArguments,
  parseModelStepDetail,
  replySnippet,
  resolveRunKind,
  toMessageDto,
  toStepDto,
  toThreadDto,
  toolStepDetail,
  type MessageRow,
  type RunRow,
  type RunStepRow,
  type ThreadRow,
} from "./run-model.js";
import { RunStepLedger } from "./run-step-ledger.js";
import { SlashCommandEngine } from "./slash-commands.js";
import {
  SubagentExecutor,
  type SubagentRuntime,
} from "./subagent-executor.js";
import { buildSystemPromptMessages } from "./system-prompt.js";
import { ToolExecutionService } from "./tool-execution.js";

export type RunTerminalStatus =
  | "completed"
  | "failed"
  | "cancelled"
  | "paused"
  | "budget_exceeded";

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

function approvalToAction(approval: ApprovalDto): SentinelAction {
  const params = approval.editedParams ?? approval.params;
  if (
    approval.runId === null &&
    approval.toolName === SENTINEL_PROXY_TOOL_NAME
  ) {
    try {
      return buildProxyActionFromParams(params);
    } catch {
      // Fall back to the stored HTTP summary below.
    }
  }
  return {
    kind: approval.actionKind,
    target: approval.target,
    method: approval.method,
    path: approval.path,
    params,
  };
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
  private readonly subagents: SubagentExecutor;
  private readonly takeoverWaiters = new Map<string, () => void>();
  private readonly pendingTakeoverSync = new Map<
    string,
    { content: string; summary: string }
  >();
  private activeTakeover: { threadId: string | null; runId: string | null } | null =
    null;
  private readonly approvalTimeoutMs: number;
  private readonly activeControllers = new Map<string, AbortController>();
  private readonly approvalWaiters = new Map<
    string,
    (approval: ApprovalDto | null) => void
  >();
  private readonly runTerminalListeners: RunTerminalListener[] = [];
  private readonly approvalSweepTimer: ReturnType<typeof setInterval> | null;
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
    this.approvalTimeoutMs =
      options.approvalTimeoutMs ?? 24 * 60 * 60 * 1000;
    const sweepMs = options.approvalSweepIntervalMs ?? 5_000;
    if (sweepMs > 0) {
      this.approvalSweepTimer = setInterval(() => {
        this.expireDueApprovals();
      }, sweepMs);
      this.approvalSweepTimer.unref?.();
    } else {
      this.approvalSweepTimer = null;
    }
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
      requireThread: (threadId) => this.requireThreadRow(threadId),
      broadcastThreadUpdated: (threadId, now) =>
        this.broadcastThreadUpdated(threadId, now),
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
      onThreadUpdated: (threadId) => this.broadcastThreadUpdated(threadId),
    });
    this.runStepLedger = new RunStepLedger({
      db: options.db,
      realtime: options.realtime,
      getRunRow: (runId) => this.getRunRow(runId),
    });
    this.subagents = new SubagentExecutor({
      db: options.db,
      clock: options.clock,
      models: options.models,
      gateway: options.gateway,
      usage: options.usage,
      tools: this.tools,
      realtime: options.realtime,
      host: {
        isClosed: () => this.closed,
        getRunRow: (runId) => this.getRunRow(runId),
        waitForRunResume: (runId, signal) =>
          this.waitForRunResume(runId, signal),
        updateRunStatusPhrase: (runId, phrase) =>
          this.updateRunStatusPhrase(runId, phrase),
        emitRunUpdated: (runId) => this.emitRunUpdated(runId),
        peekNextStepIndex: (runId) => this.runStepLedger.peekNextStepIndex(runId),
        insertRunStep: (input) => this.runStepLedger.insert(input),
        updateRunStep: (stepId, patch) => this.runStepLedger.update(stepId, patch),
        emitRunStep: (step) => this.runStepLedger.emit(step),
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
      taint: this.sentinel.taint,
      getRunRow: (runId) => this.getRunRow(runId),
      serializeMessage: (row) => this.serializeMessage(row),
      executeSubagent: (input) => this.subagents.execute(input),
      updateRunStep: (stepId, patch) => this.runStepLedger.update(stepId, patch),
      emitRunStep: (step) => this.runStepLedger.emit(step),
      emitRunUpdated: (runId) => this.emitRunUpdated(runId),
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
    const existing = this.getThreadRow(MAIN_THREAD_ID);
    if (existing) return this.threadDto(existing);
    const now = this.nowMs();
    this.db
      .insert(threads)
      .values({
        id: MAIN_THREAD_ID,
        kind: "main",
        title: "Main Chat",
        pinned: false,
        titleManuallySet: false,
        archived: false,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();
    const row = this.getThreadRow(MAIN_THREAD_ID);
    if (!row) {
      throw new Error("Unable to create Main Chat thread");
    }
    return this.threadDto(row);
  }

  private getThreadRow(id: string): ThreadRow | undefined {
    return this.db.select().from(threads).where(eq(threads.id, id)).get();
  }

  private unreadCountFor(row: ThreadRow): number {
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

  private threadDto(row: ThreadRow): ThreadDto {
    return toThreadDto(row, this.unreadCountFor(row));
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

  private serializeMessage(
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

  private getMessageRow(threadId: string, messageId: number): MessageRow | undefined {
    return this.db
      .select()
      .from(messages)
      .where(and(eq(messages.id, messageId), eq(messages.threadId, threadId)))
      .get();
  }

  private requireThreadRow(threadId: string): ThreadRow {
    const row = this.getThreadRow(threadId);
    if (!row) {
      throw new AppError(
        404,
        "THREAD_NOT_FOUND",
        `Thread ${threadId} was not found`,
      );
    }
    return row;
  }

  private requireMessageRow(threadId: string, messageId: number): MessageRow {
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

  private broadcastThreadUpdated(threadId: string, now?: number): void {
    if (now !== undefined) {
      this.db
        .update(threads)
        .set({ updatedAt: now })
        .where(eq(threads.id, threadId))
        .run();
    }
    const row = this.getThreadRow(threadId);
    if (row) {
      this.realtime.broadcast({
        type: "thread.updated",
        thread: this.threadDto(row),
      });
    }
  }

  private threadMatchesQuery(row: ThreadRow, query: string): boolean {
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

  listThreads(
    filter: {
      q?: string;
      archived?: ThreadArchiveFilter;
      kind?: ThreadKind;
    } = {},
  ): ThreadDto[] {
    this.ensureMainThread();
    const archived = filter.archived ?? "active";
    const query = filter.q?.trim() ?? "";
    const rows = this.db.select().from(threads).all();
    const filtered = rows.filter((row) => {
      const kind: ThreadKind = row.kind === "side" ? "side" : "main";
      if (filter.kind && filter.kind !== kind) return false;
      if (kind === "main") return this.threadMatchesQuery(row, query);
      if (archived === "active" && row.archived) return false;
      if (archived === "archived" && !row.archived) return false;
      return this.threadMatchesQuery(row, query);
    });
    return filtered
      .map((row) => this.threadDto(row))
      .sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "main" ? -1 : 1;
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (a.updatedAt !== b.updatedAt) {
          return a.updatedAt < b.updatedAt ? 1 : -1;
        }
        if (a.createdAt !== b.createdAt) {
          return a.createdAt < b.createdAt ? 1 : -1;
        }
        return a.id.localeCompare(b.id);
      });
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
    this.ensureMainThread();
    const normalized = title?.trim();
    if (normalized && normalized.length > MAX_THREAD_TITLE_LENGTH) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "Thread title is too long",
      );
    }
    const now = this.nowMs();
    const row = this.db
      .insert(threads)
      .values({
        id: `side-${randomUUID()}`,
        kind: "side",
        title: normalized || DEFAULT_SIDE_THREAD_TITLE,
        pinned: options.pinned ?? false,
        titleManuallySet: Boolean(normalized),
        archived: false,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    const dto = this.threadDto(row);
    this.realtime.broadcast({ type: "thread.created", thread: dto });
    return dto;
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
    this.ensureMainThread();
    const thread = this.getThreadRow(input.threadId);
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
    const updatedThread = this.getThreadRow(input.threadId) ?? thread;
    const message = this.serializeMessage(inserted);
    this.realtime.broadcast({
      type: "thread.message.created",
      threadId: input.threadId,
      runId: null,
      message,
    });
    this.realtime.broadcast({
      type: "thread.updated",
      thread: this.threadDto(updatedThread),
    });
    return { thread: this.threadDto(updatedThread), message };
  }

  async executeThreadCommand(
    threadId: string,
    request: ThreadCommandRequest,
  ): Promise<ThreadCommandResponse> {
    this.ensureMainThread();
    return this.slashCommands.execute(threadId, request);
  }

  updateThread(threadId: string, request: ThreadUpdateRequest): ThreadDto {
    this.ensureMainThread();
    const row = this.getThreadRow(threadId);
    if (!row) {
      throw new AppError(
        404,
        "THREAD_NOT_FOUND",
        `Thread ${threadId} was not found`,
      );
    }
    if (row.kind !== "side") {
      throw new AppError(
        409,
        "MAIN_THREAD_IMMUTABLE",
        "Main Chat is fixed at the top and cannot be renamed, archived or deleted",
      );
    }
    let title = row.title;
    if (request.title !== undefined) {
      const normalized = request.title.trim();
      if (!normalized) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "Thread title cannot be empty",
        );
      }
      if (normalized.length > MAX_THREAD_TITLE_LENGTH) {
        throw new AppError(400, "VALIDATION_ERROR", "Thread title is too long");
      }
      title = normalized;
    }
    const updated = this.db
      .update(threads)
      .set({
        title,
        pinned: request.pinned ?? row.pinned,
        titleManuallySet:
          request.title !== undefined ? true : (row.titleManuallySet ?? false),
        archived: request.archived ?? row.archived,
        updatedAt: this.nowMs(),
      })
      .where(eq(threads.id, threadId))
      .returning()
      .get();
    const dto = this.threadDto(updated);
    this.realtime.broadcast({ type: "thread.updated", thread: dto });
    return dto;
  }

  deleteThread(threadId: string): void {
    this.ensureMainThread();
    const row = this.getThreadRow(threadId);
    if (!row) {
      throw new AppError(
        404,
        "THREAD_NOT_FOUND",
        `Thread ${threadId} was not found`,
      );
    }
    if (row.kind !== "side") {
      throw new AppError(
        409,
        "MAIN_THREAD_IMMUTABLE",
        "Main Chat is fixed at the top and cannot be deleted",
      );
    }
    const now = this.nowMs();
    const threadRuns = this.db
      .select()
      .from(runs)
      .where(eq(runs.threadId, threadId))
      .all();
    for (const run of threadRuns) {
      const cancelled = this.sentinel.approvals.cancelPendingForRun(run.id, now);
      for (const approval of cancelled) {
        this.realtime.broadcast({
          type: "approval.updated",
          threadId: approval.threadId,
          runId: approval.runId,
          approval,
        });
        this.resolveApprovalWaiter(approval.id, approval);
      }
      this.activeControllers.get(run.id)?.abort();
    }
    this.db.delete(threads).where(eq(threads.id, threadId)).run();
    this.realtime.broadcast({ type: "thread.deleted", threadId });
  }

  markThreadRead(threadId: string): ThreadDto {
    this.ensureMainThread();
    const row = this.requireThreadRow(threadId);
    const now = this.nowMs();
    this.db
      .update(threads)
      .set({ lastReadAt: now })
      .where(eq(threads.id, threadId))
      .run();
    const updated = this.getThreadRow(threadId) ?? row;
    this.realtime.broadcast({
      type: "thread.updated",
      thread: this.threadDto(updated),
    });
    return this.threadDto(updated);
  }

  selectMessageOption(
    threadId: string,
    messageId: number,
    option: string,
  ): { message: ChatMessageDto; selected: boolean } {
    this.ensureMainThread();
    this.requireThreadRow(threadId);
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
    this.ensureMainThread();
    this.requireThreadRow(threadId);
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
    this.ensureMainThread();
    this.requireThreadRow(threadId);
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
    this.ensureMainThread();
    this.requireThreadRow(threadId);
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
    this.broadcastThreadUpdated(threadId);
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

  private listMessages(threadId: string): MessageRow[] {
    return this.db
      .select()
      .from(messages)
      .where(eq(messages.threadId, threadId))
      .orderBy(asc(messages.id))
      .all();
  }

  private listDisplayMessages(threadId: string): MessageRow[] {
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

  getMainChatState(): MainChatStateResponse {
    this.ensureMainThread();
    return this.getThreadState(MAIN_THREAD_ID);
  }

  getThreadState(threadId: string): MainChatStateResponse {
    this.ensureMainThread();
    const row = this.getThreadRow(threadId);
    if (!row) {
      throw new AppError(
        404,
        "THREAD_NOT_FOUND",
        `Thread ${threadId} was not found`,
      );
    }
    const activeRow = this.getActiveRunRow(threadId);
    const latestRow = this.getLatestRunRow(threadId);
    const attachmentMap = this.attachments
      ? this.attachments.listByMessageIds(threadId)
      : new Map<number, AttachmentDto[]>();
    return {
      thread: this.threadDto(row),
      messages: this.listDisplayMessages(threadId).map((message) =>
        this.serializeMessage(message, attachmentMap.get(message.id) ?? []),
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
    this.ensureMainThread();
    const limit = Math.min(200, Math.max(1, filter.limit ?? 100));
    const rows = filter.threadId
      ? this.db
          .select()
          .from(runs)
          .where(eq(runs.threadId, filter.threadId))
          .orderBy(desc(runs.createdAt), desc(sql`runs.rowid`))
          .limit(limit)
          .all()
      : this.db
          .select()
          .from(runs)
          .orderBy(desc(runs.createdAt), desc(sql`runs.rowid`))
          .limit(limit)
          .all();
    const threadTitles = new Map(
      this.db
        .select({ id: threads.id, title: threads.title })
        .from(threads)
        .all()
        .map((row) => [row.id, row.title]),
    );
    const groups = new Map<string, ActivityDto[]>();
    for (const row of rows) {
      const createdAt = new Date(row.createdAt);
      const date = createdAt.toISOString().slice(0, 10);
      const activity = this.activitySummarizer.activityDto(
        row,
        threadTitles.get(row.threadId) ?? null,
      );
      const bucket = groups.get(date);
      if (bucket) bucket.push(activity);
      else groups.set(date, [activity]);
    }
    const ordered: ActivityGroupDto[] = [...groups.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
      .map(([date, activities]) => ({ date, activities }));
    return { groups: ordered };
  }

  async getRunDetail(runId: string): Promise<RunDetailResponse> {
    const row = this.getRunRow(runId);
    if (!row) {
      throw new AppError(404, "RUN_NOT_FOUND", `Run ${runId} was not found`);
    }
    const stepRows = this.runStepLedger.list(runId);
    const runArtifacts = this.artifacts
      ? this.artifacts
          .list({ threadId: row.threadId })
          .filter((artifact) => artifact.runId === runId)
      : [];
    const artifactById = new Map(runArtifacts.map((item) => [item.id, item]));
    const detailStep = (step: RunStepRow): RunStepDetailDto => {
      const base = toStepDto(step);
      const matchedArtifacts: ArtifactDto[] = [];
      const artifactId = extractPublishedArtifactId(step.output);
      if (artifactId) {
        const artifact = artifactById.get(artifactId);
        if (artifact) matchedArtifacts.push(artifact);
      }
      const isModelStep = base.kind === "model";
      const modelDetail = isModelStep
        ? parseModelStepDetail(step.detail)
        : null;
      const reasoning = modelDetail?.reasoning ?? null;
      const summaryText = modelDetail?.textPreview ?? null;
      const toolCalls = modelDetail?.toolCalls ?? [];
      const toolCallSummary =
        toolCalls.length > 0
          ? toolCalls
              .map((call) =>
                call.argumentsSummary
                  ? `${call.name} ${call.argumentsSummary}`
                  : call.name,
              )
              .join("\n")
          : null;
      const hasVisibleContent = modelDetail?.hasVisibleContent ?? false;
      const isEmptyModelTurn =
        isModelStep && !reasoning && !hasVisibleContent;
      return {
        ...base,
        artifacts: matchedArtifacts,
        browserSnapshot: parseBrowserSnapshot(step.output),
        reasoning,
        summaryText,
        toolCallSummary,
        toolCalls,
        hasVisibleContent,
        isEmptyModelTurn,
      };
    };
    const mainSteps = stepRows
      .filter((step) => step.subagentIndex === null)
      .map(detailStep);
    const subagentRows = this.db
      .select()
      .from(runSubagents)
      .where(eq(runSubagents.runId, runId))
      .orderBy(asc(runSubagents.subagentIndex))
      .all();
    const subagentBucket = new Map<number, RunStepRow[]>();
    for (const step of stepRows) {
      if (step.subagentIndex === null) continue;
      const bucket = subagentBucket.get(step.subagentIndex);
      if (bucket) bucket.push(step);
      else subagentBucket.set(step.subagentIndex, [step]);
    }
    const subagents: SubagentDetailDto[] = subagentRows.map((subagent) => ({
      ...this.subagents.toDto(subagent),
      steps: (subagentBucket.get(subagent.subagentIndex) ?? []).map(detailStep),
    }));
    let browser: BrowserStateDto | null = null;
    if (this.browserSession) {
      try {
        browser = await this.browserSession.getState();
      } catch {
        browser = null;
      }
    }
    const run = this.toRunDto(row);
    return {
      run,
      runId: row.id,
      threadId: row.threadId,
      title: run.title,
      activitySummary: run.activitySummary,
      statusPhrase: run.statusPhrase,
      summary: run.summary,
      status: run.status,
      routineId: row.routineId,
      runKind: resolveRunKind(row.runKind, row.routineId),
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      createdAt: run.createdAt,
      startedAt: run.startedAt,
      completedAt: run.completedAt,
      mainSteps,
      subagents,
      artifacts: runArtifacts,
      browser,
    };
  }

  private countOwnerMessages(threadId: string): number {
    return this.db
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(eq(messages.threadId, threadId), eq(messages.role, "owner")),
      )
      .all().length;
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
    const thread = this.getThreadRow(threadId);
    if (!thread) {
      throw new AppError(
        404,
        "THREAD_NOT_FOUND",
        `Thread ${threadId} was not found`,
      );
    }
    if (replyToMessageId !== null) {
      const replyTarget = this.getMessageRow(threadId, replyToMessageId);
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

    let provisionalSideTitle: string | null = null;
    const shouldAutoTitle =
      thread.kind === "side" &&
      !(thread.titleManuallySet ?? false) &&
      isDefaultSideTitle(thread.title) &&
      this.countOwnerMessages(threadId) === 0;
    if (shouldAutoTitle) {
      const candidate = cleanProvisionalSideTitle(content);
      if (candidate) {
        provisionalSideTitle = candidate;
        const titleNow = this.nowMs();
        this.db
          .update(threads)
          .set({ title: candidate, updatedAt: titleNow })
          .where(eq(threads.id, threadId))
          .run();
        const titleRow = this.getThreadRow(threadId);
        if (titleRow) {
          this.realtime.broadcast({
            type: "thread.updated",
            thread: this.threadDto(titleRow),
          });
        }
      }
    }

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
      this.broadcastThreadUpdated(threadId, now);
      const message = this.serializeMessage(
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
    this.broadcastThreadUpdated(threadId, now);

    const message = this.serializeMessage(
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
    const thread = this.getThreadRow(input.threadId);
    if (!thread) {
      throw new AppError(
        404,
        "THREAD_NOT_FOUND",
        `Thread ${input.threadId} was not found`,
      );
    }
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
    this.broadcastThreadUpdated(input.threadId, now);
    const message = this.serializeMessage(inserted);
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
    this.broadcastThreadUpdated(MAIN_THREAD_ID, now);
    const message = this.serializeMessage(inserted);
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
    const row = this.getRunRow(runId);
    if (!row) {
      throw new AppError(404, "RUN_NOT_FOUND", `Run ${runId} was not found`);
    }
    if (row.status !== "running" && row.status !== "queued") {
      throw new AppError(
        409,
        "RUN_NOT_ACTIVE",
        `Run is ${row.status} and cannot enter waiting_takeover`,
      );
    }
    this.db
      .update(runs)
      .set({ status: "waiting_takeover" })
      .where(eq(runs.id, runId))
      .run();
    const run = this.getRunDto(runId);
    this.realtime.broadcast({
      type: "run.updated",
      threadId: row.threadId,
      run,
    });
    if (this.notifications) {
      this.notifications.track(
        this.notifications.notifyWaitingTakeover({
          runId,
          threadId: row.threadId,
        }),
      );
    }
    return run;
  }

  releaseTakeover(runId: string): RunDto {
    const row = this.getRunRow(runId);
    if (!row) {
      throw new AppError(404, "RUN_NOT_FOUND", `Run ${runId} was not found`);
    }
    if (row.status !== "waiting_takeover") {
      throw new AppError(
        409,
        "RUN_NOT_WAITING_TAKEOVER",
        `Run is ${row.status} and is not waiting for Takeover`,
      );
    }
    this.db
      .update(runs)
      .set({ status: "queued" })
      .where(eq(runs.id, runId))
      .run();
    const run = this.getRunDto(runId);
    this.realtime.broadcast({
      type: "run.updated",
      threadId: row.threadId,
      run,
    });
    queueMicrotask(() => {
      void this.processRun(runId);
    });
    return run;
  }

  relaxRunBudget(runId: string, request: BudgetRelaxRequest): RunDto {
    const row = this.getRunRow(runId);
    if (!row) {
      throw new AppError(404, "RUN_NOT_FOUND", `Run ${runId} was not found`);
    }
    if (row.status !== "budget_exceeded") {
      throw new AppError(
        409,
        "RUN_NOT_BUDGET_EXCEEDED",
        `Run ${runId} is ${row.status} and does not need a budget relaxation`,
      );
    }
    this.usage.relaxRunBudget(runId, request, this.clock());
    this.db
      .update(runs)
      .set({ status: "queued", error: null, completedAt: null })
      .where(and(eq(runs.id, runId), eq(runs.status, "budget_exceeded")))
      .run();
    const run = this.getRunDto(runId);
    this.realtime.broadcast({
      type: "run.updated",
      threadId: row.threadId,
      run,
    });
    queueMicrotask(() => {
      void this.processRun(runId);
    });
    return run;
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
    if (this.activeTakeover && this.activeTakeover.runId === runId) {
      this.activeTakeover = null;
      this.pendingTakeoverSync.delete(runId);
      this.browserSession?.clearTakeover();
      void this.browserSession
        ?.releaseTakeover()
        .then(() => this.browserSession?.broadcastState())
        .catch(() => undefined);
    }
    this.resolveTakeoverWaiter(runId);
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
      this.resolveApprovalWaiter(approval.id, approval);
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

  private resolveTakeoverWaiter(runId: string): void {
    const waiter = this.takeoverWaiters.get(runId);
    if (!waiter) return;
    this.takeoverWaiters.delete(runId);
    waiter();
  }

  private waitForRunResume(
    runId: string,
    signal: AbortSignal,
  ): Promise<void> {
    const row = this.getRunRow(runId);
    if (!row || row.status !== "waiting_takeover") {
      return Promise.resolve();
    }
    if (signal.aborted) return Promise.reject(createAbortError());
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const onAbort = () => {
        if (settled) return;
        settled = true;
        this.takeoverWaiters.delete(runId);
        reject(createAbortError());
      };
      const waiter = () => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        resolve();
      };
      this.takeoverWaiters.set(runId, waiter);
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  /**
   * Waits while a sibling Sub-agent's approval holds the Run in
   * waiting_approval so concurrent tool calls resume instead of dropping
   * their pending tool result and corrupting the next model turn.
   */
  private waitForApprovalPhase(
    runId: string,
    signal: AbortSignal,
  ): Promise<void> {
    const row = this.getRunRow(runId);
    if (!row || row.status !== "waiting_approval") {
      return Promise.resolve();
    }
    if (signal.aborted) return Promise.reject(createAbortError());
    return new Promise<void>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      let settled = false;
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        timer = null;
        signal.removeEventListener("abort", onAbort);
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(createAbortError());
      };
      const check = () => {
        if (settled) return;
        const current = this.getRunRow(runId);
        if (!current || current.status !== "waiting_approval") {
          settled = true;
          cleanup();
          resolve();
          return;
        }
        timer = setTimeout(check, 25);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      check();
    });
  }

  private consumePendingTakeoverSync(
    runId: string,
    threadId: string,
    nextStepIndex: number,
  ): { consumed: boolean; nextStepIndex: number } {
    const sync = this.pendingTakeoverSync.get(runId);
    if (!sync) return { consumed: false, nextStepIndex };
    this.pendingTakeoverSync.delete(runId);
    const now = this.nowMs();
    this.toolExecution.insertToolResultMessage({
      threadId,
      runId,
      toolCallId: `takeover-sync-${randomUUID()}`,
      toolName: "browser_takeover_sync",
      content: sync.content,
      now,
    });
    const step = this.runStepLedger.insert({
      runId,
      kind: "tool",
      status: "completed",
      provider: null,
      model: null,
      toolName: "browser_takeover_sync",
      detail: `browser_takeover_sync ${sync.summary}`,
      output: clampStoredOutput(sync.content),
      startedAt: now,
      completedAt: now,
    });
    this.runStepLedger.emit(step);
    return { consumed: true, nextStepIndex: step.stepIndex + 1 };
  }

  private mapBrowserRpcError(error: unknown): AppError {
    if (error instanceof SandboxRpcError) {
      const status =
        error.code === "BROWSER_NOT_RUNNING" || error.code === "BROWSER_TAKEOVER_LOCKED"
          ? 409
          : error.status === 404 || error.status === 400 || error.status === 409
            ? error.status
            : 503;
      return new AppError(status, error.code, error.message);
    }
    return new AppError(
      503,
      "BROWSER_UNAVAILABLE",
      error instanceof Error ? error.message : String(error),
    );
  }

  async startBrowserTakeover(input: {
    threadId?: string;
    runId?: string;
  }): Promise<BrowserTakeoverResponse> {
    this.ensureMainThread();
    if (!this.browserSession || !this.browserSession.hasBrowser()) {
      throw new AppError(
        409,
        "BROWSER_UNAVAILABLE",
        "Sandbox browser control is not available",
      );
    }
    if (this.activeTakeover) {
      throw new AppError(
        409,
        "TAKEOVER_ALREADY_ACTIVE",
        "Owner Takeover is already active",
      );
    }

    let runRow: RunRow | undefined;
    let threadId: string | null = input.threadId ?? null;
    if (input.runId) {
      runRow = this.getRunRow(input.runId);
      if (!runRow) {
        throw new AppError(404, "RUN_NOT_FOUND", `Run ${input.runId} was not found`);
      }
      threadId = runRow.threadId;
    } else {
      if (!threadId) threadId = MAIN_THREAD_ID;
      const thread = this.getThreadRow(threadId);
      if (!thread) {
        throw new AppError(
          404,
          "THREAD_NOT_FOUND",
          `Thread ${threadId} was not found`,
        );
      }
      const activeRun = this.getActiveRunRow(threadId);
      runRow =
        activeRun && activeRun.status === "running"
          ? activeRun
          : activeRun?.status === "waiting_takeover"
            ? activeRun
            : undefined;
    }

    try {
      await this.browserSession.lockTakeover();
    } catch (error) {
      throw this.mapBrowserRpcError(error);
    }
    this.activeTakeover = {
      threadId,
      runId: runRow?.id ?? null,
    };
    this.browserSession.noteTakeover(threadId, runRow?.id ?? null);

    // Broadcast the locked browser state before signalling the waiting_takeover
    // Run so Owner UIs cannot observe the new Run status without Takeover.
    const browser = await this.browserSession.broadcastState(threadId);

    if (runRow) {
      const updated = this.db
        .update(runs)
        .set({ status: "waiting_takeover" })
        .where(and(eq(runs.id, runRow.id), eq(runs.status, "running")))
        .run();
      if (updated.changes > 0) {
        const stepRows = this.runStepLedger.list(runRow.id);
        const runningStep = [...stepRows]
          .reverse()
          .find((step) => step.status === "running");
        if (runningStep) {
          const patched = this.runStepLedger.update(runningStep.id, {
            status: "waiting_takeover",
          });
          if (patched) this.runStepLedger.emit(patched);
        }
        this.emitRunUpdated(runRow.id);
        if (this.notifications) {
          this.notifications.track(
            this.notifications.notifyWaitingTakeover({
              runId: runRow.id,
              threadId: runRow.threadId,
            }),
          );
        }
      }
    }

    const currentRun = runRow ? this.getRunRow(runRow.id) : undefined;
    return {
      browser,
      run: currentRun ? this.getRunDto(currentRun.id) : null,
    };
  }

  async endBrowserTakeover(input: {
    threadId?: string;
    runId?: string;
  }): Promise<BrowserReleaseResponse> {
    if (!this.browserSession || !this.browserSession.hasBrowser()) {
      throw new AppError(
        409,
        "BROWSER_UNAVAILABLE",
        "Sandbox browser control is not available",
      );
    }
    const active = this.activeTakeover;
    if (!active) {
      throw new AppError(
        409,
        "TAKEOVER_NOT_ACTIVE",
        "No Owner Takeover is currently active",
      );
    }
    if (input.threadId && active.threadId && input.threadId !== active.threadId) {
      throw new AppError(
        409,
        "TAKEOVER_THREAD_MISMATCH",
        "Takeover is active on a different Thread",
      );
    }

    let released;
    try {
      released = await this.browserSession.releaseTakeover();
    } catch (error) {
      throw this.mapBrowserRpcError(error);
    }
    this.activeTakeover = null;
    this.browserSession.clearTakeover();

    const page = released.page;
    const snapshotContent = page
      ? [
          "Owner completed manual browser Takeover and handed control back to Muse.",
          `Current URL: ${page.url}`,
          `Current title: ${page.title || "(untitled)"}`,
          "Latest page text snapshot:",
          page.text,
        ].join("\n")
      : "Owner completed manual browser Takeover and handed control back to Muse. No active page snapshot was available.";

    const runId = active.runId ?? input.runId ?? null;
    let runDto: RunDto | null = null;
    if (runId) {
      const row = this.getRunRow(runId);
      if (row) {
        if (row.status === "waiting_takeover") {
          this.pendingTakeoverSync.set(runId, {
            content: snapshotContent,
            summary: page ? `${page.url} — ${page.title}` : "(no page)",
          });
          this.db
            .update(runs)
            .set({ status: "running" })
            .where(and(eq(runs.id, runId), eq(runs.status, "waiting_takeover")))
            .run();
          this.emitRunUpdated(runId);
          this.resolveTakeoverWaiter(runId);
        }
        const updatedRow = this.getRunRow(runId);
        runDto = updatedRow ? this.getRunDto(updatedRow.id) : null;
      }
    }

    const browser = await this.browserSession.broadcastState(active.threadId);
    return {
      browser,
      run: runDto,
      page: page
        ? { url: page.url, title: page.title, text: page.text }
        : null,
    };
  }

  close(): void {
    this.closed = true;
    if (this.approvalSweepTimer) clearInterval(this.approvalSweepTimer);
    for (const controller of this.activeControllers.values()) {
      controller.abort();
    }
    this.activeControllers.clear();
    for (const [approvalId] of this.approvalWaiters) {
      this.resolveApprovalWaiter(approvalId, null);
    }
    for (const runId of [...this.takeoverWaiters.keys()]) {
      this.resolveTakeoverWaiter(runId);
    }
  }

  private resolveApprovalWaiter(
    approvalId: string,
    approval: ApprovalDto | null,
  ): void {
    const waiter = this.approvalWaiters.get(approvalId);
    if (!waiter) return;
    this.approvalWaiters.delete(approvalId);
    waiter(approval);
  }

  private waitForApproval(approvalId: string): Promise<ApprovalDto | null> {
    const current = this.sentinel.approvals.get(approvalId);
    if (!current || current.status !== "pending") {
      return Promise.resolve(current);
    }
    return new Promise<ApprovalDto | null>((resolve) => {
      this.approvalWaiters.set(approvalId, (approval) => resolve(approval));
    });
  }

  decideApproval(
    approvalId: string,
    request: ApprovalDecisionRequest,
  ): ApprovalDto {
    const existing = this.sentinel.approvals.get(approvalId);
    if (!existing) {
      throw new AppError(
        404,
        "APPROVAL_NOT_FOUND",
        `Approval ${approvalId} was not found`,
      );
    }
    if (existing.status !== "pending") {
      throw new AppError(
        409,
        "APPROVAL_NOT_PENDING",
        `Approval ${approvalId} is already ${existing.status}`,
      );
    }
    const now = this.nowMs();
    if (new Date(existing.expiresAt).getTime() <= now) {
      this.expireDueApprovals();
      throw new AppError(
        409,
        "APPROVAL_EXPIRED",
        `Approval ${approvalId} has expired`,
      );
    }

    if (request.action === "deny") {
      const updated = this.sentinel.approvals.decide(approvalId, {
        status: "denied",
        feedback: request.feedback.trim(),
        remember: false,
        decidedAt: now,
      });
      this.publishApprovalDecision(updated);
      return updated;
    }

    const isProxyApproval =
      existing.runId === null &&
      existing.toolName === SENTINEL_PROXY_TOOL_NAME;
    const tool = isProxyApproval
      ? undefined
      : this.tools.get(existing.toolName);
    let effectiveParams = existing.params;
    let status: "approved" | "edited" = "approved";
    const legacyRemember = request.remember ?? false;

    if (request.action === "edit_approve") {
      if (tool) {
        const validation = this.tools.validate(existing.toolName, request.params);
        if (!validation.ok) {
          throw new AppError(
            400,
            "INVALID_APPROVAL_PARAMS",
            "Modified parameters failed validation",
            { issues: validation.issues },
          );
        }
        effectiveParams = validation.data;
        status = "edited";
      } else if (isProxyApproval) {
        const parsed = proxyApprovalParamsSchema.safeParse({
          ...existing.params,
          ...request.params,
        });
        if (!parsed.success) {
          throw new AppError(
            400,
            "INVALID_APPROVAL_PARAMS",
            "Modified parameters failed validation",
            {
              issues: parsed.error.issues.map((issue) => ({
                path: issue.path.join("."),
                message: issue.message,
              })),
            },
          );
        }
        effectiveParams = parsed.data;
        status = "edited";
      } else {
        throw new AppError(
          409,
          "TOOL_UNAVAILABLE",
          `Tool ${existing.toolName} is not available to validate modified parameters`,
        );
      }
    }

    const action = tool
      ? tool.buildAction(effectiveParams)
      : isProxyApproval
        ? buildProxyActionFromParams(effectiveParams)
        : approvalToAction(existing);
    const scope: ApprovalDecisionScope =
      request.scope ?? (legacyRemember ? "always" : "once");
    if (scope === "task" && existing.runId === null) {
      throw new AppError(
        400,
        "TASK_SCOPE_REQUIRES_RUN",
        "Allow for this task requires an approval bound to a Run",
      );
    }

    let policyId: string | null = null;
    if (scope === "always") {
      const policy = this.sentinel.policies.rememberAllowRule(action);
      policyId = policy.id;
    } else if (scope === "site") {
      this.sentinel.policies.assertRememberable(action, "site");
      const site =
        normalizeAction(action).host ??
        (existing.site ? existing.site.toLowerCase() : null);
      if (!site) {
        throw new AppError(
          400,
          "SITE_SCOPE_UNAVAILABLE",
          "Allow for this site requires an action targeting a website host",
        );
      }
      const policy = this.sentinel.policies.rememberSiteAllowRule(site);
      policyId = policy.id;
    }

    const updated = this.sentinel.approvals.decide(approvalId, {
      status,
      editedParams: status === "edited" ? effectiveParams : null,
      feedback: null,
      remember: scope !== "once",
      decisionScope: scope,
      policyId,
      decidedAt: now,
    });
    this.publishApprovalDecision(updated);
    return updated;
  }

  private publishApprovalDecision(approval: ApprovalDto): void {
    this.realtime.broadcast({
      type: "approval.updated",
      threadId: approval.threadId,
      runId: approval.runId,
      approval,
    });
    this.resolveApprovalWaiter(approval.id, approval);
  }

  /**
   * Revokes the persistent always-allow Policy created by an Approval and
   * records the revocation in the Sentinel audit log.
   */
  revokeApprovalPolicy(approvalId: string): ApprovalRevokeResponse {
    const approval = this.sentinel.approvals.get(approvalId);
    if (!approval) {
      throw new AppError(
        404,
        "APPROVAL_NOT_FOUND",
        `Approval ${approvalId} was not found`,
      );
    }
    if (!approval.policyId) {
      throw new AppError(
        409,
        "NO_REVOCABLE_POLICY",
        `Approval ${approvalId} did not create a persistent Policy`,
      );
    }
    const policy = this.sentinel.policies.get(approval.policyId);
    let revoked = false;
    if (policy) {
      this.sentinel.policies.delete(approval.policyId);
      revoked = true;
    }
    const now = this.nowMs();
    const action = approvalToAction(approval);
    this.sentinel.audit.append(
      action,
      {
        effect: "deny",
        source: "rule",
        policyId: approval.policyId,
        policyName: policy?.name ?? "Revoked Policy",
        reason: formatSentinelReason("owner_revoked_policy", {
          policyId: approval.policyId,
          approvalId: approval.id,
        }),
        reasonCode: "owner_revoked_policy",
        reasonParams: {
          policyId: approval.policyId,
          approvalId: approval.id,
        },
      },
      {
        threadId: approval.threadId,
        runId: approval.runId,
        toolCallId: approval.toolCallId,
        toolName: approval.toolName,
        approvalId: approval.id,
        createdAt: now,
      },
    );
    const refreshed = this.sentinel.approvals.get(approvalId) ?? approval;
    this.realtime.broadcast({
      type: "approval.updated",
      threadId: refreshed.threadId,
      runId: refreshed.runId,
      approval: refreshed,
    });
    return {
      approval: refreshed,
      policyId: approval.policyId,
      revoked,
    };
  }

  /**
   * Expires every pending Approval whose deadline has passed and cancels the
   * suspended Run attached to it. Invoked both by the scheduler sweep and
   * exposed for deterministic Clock-driven tests.
   */
  expireDueApprovals(): ApprovalDto[] {
    const now = this.nowMs();
    const expired = this.sentinel.approvals.expireDue(now);
    for (const approval of expired) {
      const run = approval.runId ? this.getRunRow(approval.runId) : undefined;
      let cancelledRun = false;
      if (run && run.status === "waiting_approval") {
        const result = this.db
          .update(runs)
          .set({
            status: "cancelled",
            error: "Approval expired before the Owner responded",
            completedAt: now,
          })
          .where(eq(runs.id, run.id))
          .run();
        cancelledRun = result.changes > 0;
      }
      this.realtime.broadcast({
        type: "approval.updated",
        threadId: approval.threadId,
        runId: approval.runId,
        approval,
      });
      const updatedRun = approval.runId
        ? this.getRunRow(approval.runId)
        : undefined;
      if (updatedRun) {
        this.realtime.broadcast({
          type: "run.updated",
          threadId: updatedRun.threadId,
          run: this.toRunDto(updatedRun),
        });
      }
      if (cancelledRun && approval.runId) {
        this.emitRunTerminal(approval.runId, { status: "cancelled" });
      }
      this.resolveApprovalWaiter(approval.id, approval);
    }
    return expired;
  }

  private latestOwnerQuery(threadId: string): string {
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
    const thread = this.getThreadRow(row.threadId);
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
    const spawnCount = input.toolCalls.filter(
      (call) => call.name === SPAWN_SUBAGENT_TOOL_NAME,
    ).length;
    if (!input.subagent && spawnCount > 1) {
      await this.subagents.runConcurrentToolBatch({
        runId: input.runId,
        threadId: input.threadId,
        toolCalls: input.toolCalls,
        controller: input.controller,
        handleSingle: async (call) => {
          await this.handleToolCalls({
            runId: input.runId,
            threadId: input.threadId,
            toolCalls: [call],
            nextStepIndex: this.runStepLedger.peekNextStepIndex(input.runId),
            controller: input.controller,
          });
        },
      });
      return { nextStepIndex: this.runStepLedger.peekNextStepIndex(input.runId) };
    }
    let nextStepIndex = input.nextStepIndex;
    const { runId, threadId, controller, subagent } = input;
    const subagentFields = subagent
      ? {
          subagentIndex: subagent.index,
          subagentLabel: subagent.label,
        }
      : {};

    for (const call of input.toolCalls) {
      if (this.closed || controller.signal.aborted) {
        return { nextStepIndex };
      }
      let currentRun = this.getRunRow(runId);
      if (!currentRun) return { nextStepIndex };
      if (currentRun.status === "waiting_approval") {
        try {
          await this.waitForApprovalPhase(runId, controller.signal);
        } catch {
          return { nextStepIndex };
        }
        currentRun = this.getRunRow(runId);
      }
      if (currentRun?.status === "waiting_takeover") {
        try {
          await this.waitForRunResume(runId, controller.signal);
        } catch {
          return { nextStepIndex };
        }
        currentRun = this.getRunRow(runId);
      }
      if (!currentRun || currentRun.status !== "running") {
        return { nextStepIndex };
      }

      // Nested Sub-agent steps may have been inserted since the previous call.
      nextStepIndex = Math.max(nextStepIndex, this.runStepLedger.peekNextStepIndex(runId));

      const rawParams = normalizeArguments(call.arguments);
      const toolStepStartedAt = this.nowMs();
      let toolStep = this.runStepLedger.insert({
        runId,
        kind: "tool",
        status: "running",
        provider: null,
        model: null,
        toolName: call.name,
        detail: toolStepDetail(call.name, rawParams, this.tools.get(call.name)),
        output: null,
        ...subagentFields,
        startedAt: toolStepStartedAt,
      });
      this.runStepLedger.emit(toolStep);
      const toolPhrase = deriveToolStatusPhrase(call.name);
      if (subagent) {
        this.subagents.setStatusPhrase(
          runId,
          subagent.index,
          `${subagent.label}：${toolPhrase}`,
        );
      } else {
        this.updateRunStatusPhrase(runId, toolPhrase);
      }

      if (
        subagent &&
        (!subagent.allowedTools.has(call.name) ||
          call.name === SPAWN_SUBAGENT_TOOL_NAME)
      ) {
        const reason =
          call.name === SPAWN_SUBAGENT_TOOL_NAME
            ? "Sub-agent depth limit reached (max depth 1): sub-agents cannot spawn further sub-agents"
            : `Tool ${call.name} is not available to sub-agents`;
        this.toolExecution.recordToolResultMessage({
          threadId,
          runId,
          toolCallId: call.id,
          toolName: call.name,
          content: JSON.stringify({ error: reason }),
          now: this.nowMs(),
          subagent,
        });
        const updated = this.runStepLedger.update(toolStep.id, {
          status: "failed",
          error: reason,
          completedAt: this.nowMs(),
        });
        if (updated) this.runStepLedger.emit(updated);
        nextStepIndex = Math.max(nextStepIndex, this.runStepLedger.peekNextStepIndex(runId));
        continue;
      }

      const tool = this.tools.get(call.name);
      if (!tool) {
        const content = JSON.stringify({
          error: `Unknown tool: ${call.name}`,
        });
        this.toolExecution.recordToolResultMessage({
          threadId,
          runId,
          toolCallId: call.id,
          toolName: call.name,
          content,
          now: this.nowMs(),
          ...(subagent ? { subagent } : {}),
        });
        const updated = this.runStepLedger.update(toolStep.id, {
          status: "failed",
          error: `Unknown tool: ${call.name}`,
          completedAt: this.nowMs(),
        });
        if (updated) this.runStepLedger.emit(updated);
        nextStepIndex = Math.max(nextStepIndex, this.runStepLedger.peekNextStepIndex(runId));
        continue;
      }

      const validation = this.tools.validate(call.name, rawParams);
      if (!validation.ok) {
        const content = JSON.stringify({
          error: "Invalid tool arguments",
          issues: validation.issues,
        });
        this.toolExecution.recordToolResultMessage({
          threadId,
          runId,
          toolCallId: call.id,
          toolName: call.name,
          content,
          now: this.nowMs(),
          ...(subagent ? { subagent } : {}),
        });
        const updated = this.runStepLedger.update(toolStep.id, {
          status: "failed",
          error: `Invalid tool arguments: ${validation.issues
            .map((issue) => `${issue.path} ${issue.message}`)
            .join("; ")}`,
          completedAt: this.nowMs(),
        });
        if (updated) this.runStepLedger.emit(updated);
        nextStepIndex = Math.max(nextStepIndex, this.runStepLedger.peekNextStepIndex(runId));
        continue;
      }

      const params = validation.data;
      const action = tool.buildAction(params);
      const decision = this.sentinel.evaluate(action, { runId });

      if (decision.effect === "deny") {
        this.sentinel.audit.append(action, decision, {
          threadId,
          runId,
          toolCallId: call.id,
          toolName: call.name,
          approvalId: null,
          createdAt: this.nowMs(),
        });
        const content = JSON.stringify({
          error: `Sentinel denied this action: ${decision.reason}`,
          decision: "deny",
          policy: decision.policyName,
        });
        this.toolExecution.recordToolResultMessage({
          threadId,
          runId,
          toolCallId: call.id,
          toolName: call.name,
          content,
          now: this.nowMs(),
          ...(subagent ? { subagent } : {}),
        });
        const updated = this.runStepLedger.update(toolStep.id, {
          status: "denied",
          error: decision.reason,
          completedAt: this.nowMs(),
        });
        if (updated) this.runStepLedger.emit(updated);
        nextStepIndex = Math.max(nextStepIndex, this.runStepLedger.peekNextStepIndex(runId));
        continue;
      }

      if (decision.effect === "ask") {
        const createdAt = this.nowMs();
        const approval = this.sentinel.approvals.create({
          runId,
          threadId,
          toolCallId: call.id,
          toolName: call.name,
          action,
          createdAt,
          expiresAt: createdAt + this.approvalTimeoutMs,
        });
        this.sentinel.audit.append(action, decision, {
          threadId,
          runId,
          toolCallId: call.id,
          toolName: call.name,
          approvalId: approval.id,
          createdAt,
        });
        this.db
          .update(runs)
          .set({ status: "waiting_approval" })
          .where(and(eq(runs.id, runId), eq(runs.status, "running")))
          .run();
        const waitingStep = this.runStepLedger.update(toolStep.id, {
          status: "waiting_approval",
        });
        if (waitingStep) this.runStepLedger.emit(waitingStep);
        this.emitRunUpdated(runId);
        this.realtime.broadcast({
          type: "approval.created",
          threadId,
          runId,
          approval,
        });

        const decided = await this.waitForApproval(approval.id);
        if (this.closed) return { nextStepIndex };
        const afterRun = this.getRunRow(runId);
        if (!decided || !afterRun || afterRun.status !== "waiting_approval") {
          const stopAt = this.nowMs();
          const finalStatus: RunStepStatus =
            afterRun?.status === "paused" ? "paused" : "cancelled";
          const stopped = this.runStepLedger.update(toolStep.id, {
            status: finalStatus,
            completedAt: stopAt,
          });
          if (stopped) this.runStepLedger.emit(stopped);
          return { nextStepIndex };
        }

        this.db
          .update(runs)
          .set({ status: "running" })
          .where(and(eq(runs.id, runId), eq(runs.status, "waiting_approval")))
          .run();
        this.emitRunUpdated(runId);

        if (decided.status === "denied") {
          const content = JSON.stringify({
            error: `Owner denied this action${decided.feedback ? `: ${decided.feedback}` : ""}`,
            decision: "denied",
            feedback: decided.feedback,
          });
          this.toolExecution.recordToolResultMessage({
            threadId,
            runId,
            toolCallId: call.id,
            toolName: call.name,
            content,
            now: this.nowMs(),
            ...(subagent ? { subagent } : {}),
          });
          const updated = this.runStepLedger.update(toolStep.id, {
            status: "denied",
            error: `Denied by Owner${decided.feedback ? `: ${decided.feedback}` : ""}`,
            completedAt: this.nowMs(),
          });
          if (updated) this.runStepLedger.emit(updated);
          nextStepIndex = Math.max(nextStepIndex, this.runStepLedger.peekNextStepIndex(runId));
          continue;
        }

        if (decided.status === "approved" || decided.status === "edited") {
          const effectiveParams =
            decided.status === "edited"
              ? (decided.editedParams ?? params)
              : params;
          toolStep =
            this.runStepLedger.update(toolStep.id, {
              status: "running",
              detail: toolStepDetail(
                call.name,
                effectiveParams,
                this.tools.get(call.name),
              ),
            }) ?? toolStep;
          this.runStepLedger.emit(toolStep);
          const outcome = await this.toolExecution.executeSafely({
            runId,
            threadId,
            toolCallId: call.id,
            toolName: call.name,
            params: effectiveParams,
            controller,
            ...(subagent ? { subagent } : {}),
          });
          if (this.closed) return { nextStepIndex };
          const recorded = this.toolExecution.recordOutcome({
            runId,
            threadId,
            toolCallId: call.id,
            toolName: call.name,
            toolStep,
            params: effectiveParams,
            outcome,
            ...(subagent ? { subagent } : {}),
          });
          if (recorded.stopped) return { nextStepIndex };
          nextStepIndex = Math.max(nextStepIndex, this.runStepLedger.peekNextStepIndex(runId));
          continue;
        }

        // Approval was cancelled/expired while resuming.
        const stopAt = this.nowMs();
        const stopped = this.runStepLedger.update(toolStep.id, {
          status: "cancelled",
          completedAt: stopAt,
        });
        if (stopped) this.runStepLedger.emit(stopped);
        return { nextStepIndex };
      }

      // Allow
      this.sentinel.audit.append(action, decision, {
        threadId,
        runId,
        toolCallId: call.id,
        toolName: call.name,
        approvalId: null,
        createdAt: this.nowMs(),
      });
      const outcome = await this.toolExecution.executeSafely({
        runId,
        threadId,
        toolCallId: call.id,
        toolName: call.name,
        params,
        controller,
        ...(subagent ? { subagent } : {}),
      });
      if (this.closed) return { nextStepIndex };
      const recorded = this.toolExecution.recordOutcome({
        runId,
        threadId,
        toolCallId: call.id,
        toolName: call.name,
        toolStep,
        params,
        outcome,
        ...(subagent ? { subagent } : {}),
      });
      if (recorded.stopped) return { nextStepIndex };
      nextStepIndex = Math.max(nextStepIndex, this.runStepLedger.peekNextStepIndex(runId));
    }

    return { nextStepIndex };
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
            await this.waitForRunResume(runId, controller.signal);
          } catch {
            return;
          }
          continue;
        }
        if (statusRow.status !== "running") break;
        const takeoverSync = this.consumePendingTakeoverSync(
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
              this.latestOwnerQuery(threadId),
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
          const iterator = this.gateway
            .stream({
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
            })
            [Symbol.asyncIterator]();
          let streamFinished = false;
          try {
            while (true) {
              const result = await nextWithAbort(iterator, controller.signal);
              if (result.done) {
                streamFinished = true;
                break;
              }
              const event = result.value;
              if (controller.signal.aborted) {
                throw createAbortError();
              }
              if (event.type === "reasoning-delta") {
                reasoning += event.text;
              } else if (event.type === "text-delta") {
                content += event.text;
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
                  const createdMessage = this.serializeMessage(row);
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
                  delta: event.text,
                });
              } else if (event.type === "tool-call") {
                if ("toolCall" in event) {
                  toolCalls.push({
                    id: event.toolCall.id,
                    name: event.toolCall.name,
                    arguments: normalizeArguments(event.toolCall.arguments),
                  });
                } else {
                  toolCalls.push({
                    id: event.toolCallId,
                    name: event.toolName,
                    arguments: normalizeArguments(event.input),
                  });
                }
              } else if (event.type === "done") {
                inputTokens = event.usage.inputTokens;
                outputTokens = event.usage.outputTokens;
              }
            }
          } finally {
            if (!streamFinished) {
              try {
                const closing = iterator.return?.();
                if (closing && typeof closing.catch === "function") {
                  void closing.catch(() => undefined);
                }
              } catch {
                // Ignore iterator cleanup failures after an abort.
              }
            }
          }
          if (controller.signal.aborted) {
            throw createAbortError();
          }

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
                message: this.serializeMessage(finalMessage),
              });
            }
            this.broadcastThreadUpdated(threadId, completedAt);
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
                  message: this.serializeMessage(stoppedMessage),
                });
              }
              this.broadcastThreadUpdated(threadId, stoppedAt);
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
              message: this.serializeMessage(failedMessage),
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
              await this.waitForRunResume(runId, controller.signal);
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
