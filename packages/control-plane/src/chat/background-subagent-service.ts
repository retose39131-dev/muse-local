import { randomUUID } from "node:crypto";
import {
  MAX_BACKGROUND_SUBAGENT_TIMEOUT_MS,
  type BackgroundSubagentDto,
  type BackgroundSubagentHandoffMode,
  type BackgroundSubagentKind,
  type BackgroundSubagentStatus,
  type SandboxProxyAuth,
} from "@muse/shared";
import type { AgentToolRegistry } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import { AppError } from "../errors.js";
import type { LlmGateway } from "../llm/gateway.js";
import type { LlmRetryPolicy } from "../llm/retry.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SentinelService } from "../sentinel/service.js";
import type { UsageService } from "../usage/service.js";
import { deriveSubagentStatusPhrase } from "./presentation.js";
import { RunStepLedger } from "./run-step-ledger.js";
import {
  performBackgroundSubagentHandoff,
  type BackgroundSubagentHandoffFollowupInput,
  type BackgroundSubagentHandoffNotifyInput,
} from "./background-subagent-handoff.js";
import { runBackgroundSubagentLoop } from "./background-subagent-loop.js";
import {
  BackgroundSubagentStore,
  TERMINAL_BACKGROUND_SUBAGENT_STATUSES,
  clampBackgroundSummary,
  validateSpawnFields,
  type BackgroundSubagentRow,
} from "./background-subagent-store.js";

export {
  BACKGROUND_SUBAGENT_DENIED_TOOLS,
  type BackgroundSubagentRow,
} from "./background-subagent-store.js";
export type {
  BackgroundSubagentHandoffFollowupInput,
  BackgroundSubagentHandoffNotifyInput,
} from "./background-subagent-handoff.js";

export interface BackgroundSubagentRunnerContext {
  id: string;
  threadId: string;
  parentRunId: string | null;
  workerRunId: string;
  label: string;
  task: string;
  kind: BackgroundSubagentKind;
  signal: AbortSignal;
  proxyAuth: SandboxProxyAuth;
  updateStatusPhrase: (phrase: string) => void;
}

export interface BackgroundSubagentRunnerResult {
  summary: string;
  result?: unknown;
  inputTokens?: number;
  outputTokens?: number;
}

export type BackgroundSubagentRunner = (
  ctx: BackgroundSubagentRunnerContext,
) => Promise<BackgroundSubagentRunnerResult>;

export interface BackgroundSubagentServiceOptions {
  db: MuseDatabase;
  clock?: () => Date;
  models: ModelSettingsService;
  gateway: LlmGateway;
  usage: UsageService;
  tools: AgentToolRegistry;
  sentinel: SentinelService;
  realtime: Pick<RealtimeHub, "broadcast">;
  maxConcurrent?: number;
  maxStepsPerSubagent?: number;
  maxQueuedTotal?: number;
  maxQueuedPerThread?: number;
  defaultTimeoutMs?: number;
  llmRetryPolicy?: Partial<LlmRetryPolicy>;
  onHandoffFollowupRun?: (
    input: BackgroundSubagentHandoffFollowupInput,
  ) => Promise<{ runId: string } | null> | { runId: string } | null;
  onHandoffNotify?: (
    input: BackgroundSubagentHandoffNotifyInput,
  ) => Promise<void> | void;
}

export interface SpawnBackgroundSubagentInput {
  threadId: string;
  parentRunId?: string | null;
  task: string;
  label?: string;
  kind?: BackgroundSubagentKind;
  handoffMode?: BackgroundSubagentHandoffMode;
  timeoutMs?: number;
  customRunner?: BackgroundSubagentRunner;
}

interface QueuedSubagentJob {
  id: string;
  threadId: string;
  timeoutMs: number;
  customRunner?: BackgroundSubagentRunner;
}

interface ActiveSubagentRuntime {
  threadId: string;
  controller: AbortController;
  workerRunId: string;
}

const DEFAULT_TIMEOUT_MS = 5 * 60_000;
const DEFAULT_MAX_QUEUED_TOTAL = 64;
const DEFAULT_MAX_QUEUED_PER_THREAD = 16;

/**
 * Facade and queue orchestrator for non-blocking background Sub-agents:
 * enforces bounded queue depth, concurrency caps, execution timeouts,
 * bidirectional Sentinel taint propagation, and lifecycle cancellation.
 */
export class BackgroundSubagentService {
  private readonly clock: () => Date;
  private readonly models: ModelSettingsService;
  private readonly gateway: LlmGateway;
  private readonly usage: UsageService;
  private readonly tools: AgentToolRegistry;
  private readonly sentinel: SentinelService;
  private readonly maxConcurrent: number;
  private readonly maxStepsPerSubagent: number;
  private readonly maxQueuedTotal: number;
  private readonly maxQueuedPerThread: number;
  private readonly defaultTimeoutMs: number;
  private readonly llmRetryPolicy?: Partial<LlmRetryPolicy>;
  private readonly onHandoffFollowupRun?: BackgroundSubagentServiceOptions["onHandoffFollowupRun"];
  private readonly onHandoffNotify?: BackgroundSubagentServiceOptions["onHandoffNotify"];
  private readonly runSteps: RunStepLedger;
  private readonly store: BackgroundSubagentStore;
  private readonly pendingQueue: QueuedSubagentJob[] = [];
  private readonly activeJobs = new Map<string, ActiveSubagentRuntime>();
  private readonly waiters = new Map<string, Set<() => void>>();
  private closed = false;

  constructor(options: BackgroundSubagentServiceOptions) {
    this.clock = options.clock ?? (() => new Date());
    this.models = options.models;
    this.gateway = options.gateway;
    this.usage = options.usage;
    this.tools = options.tools;
    this.sentinel = options.sentinel;
    this.maxConcurrent = Math.max(1, Math.floor(options.maxConcurrent ?? 4));
    this.maxStepsPerSubagent = Math.max(1, Math.floor(options.maxStepsPerSubagent ?? 12));
    this.maxQueuedTotal = Math.max(1, Math.floor(options.maxQueuedTotal ?? DEFAULT_MAX_QUEUED_TOTAL));
    this.maxQueuedPerThread = Math.max(
      1,
      Math.floor(options.maxQueuedPerThread ?? DEFAULT_MAX_QUEUED_PER_THREAD),
    );
    this.defaultTimeoutMs = Math.max(
      1,
      Math.min(
        MAX_BACKGROUND_SUBAGENT_TIMEOUT_MS,
        Math.floor(options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS),
      ),
    );
    this.llmRetryPolicy = options.llmRetryPolicy;
    this.onHandoffFollowupRun = options.onHandoffFollowupRun;
    this.onHandoffNotify = options.onHandoffNotify;
    this.runSteps = new RunStepLedger({
      db: options.db,
      realtime: options.realtime as RealtimeHub,
      getRunRow: (runId) => this.store.getRunRow(runId),
    });
    this.store = new BackgroundSubagentStore({
      db: options.db,
      realtime: options.realtime,
      runSteps: this.runSteps,
    });
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private notifyWaiters(id: string): void {
    const bucket = this.waiters.get(id);
    if (!bucket) return;
    this.waiters.delete(id);
    for (const resolve of bucket) resolve();
  }

  spawn(input: SpawnBackgroundSubagentInput): BackgroundSubagentDto {
    if (this.closed) {
      throw new AppError(503, "SERVICE_CLOSED", "BackgroundSubagentService is closed");
    }
    this.store.assertThreadExists(input.threadId);
    const fields = validateSpawnFields(input, this.defaultTimeoutMs);

    if (this.pendingQueue.length >= this.maxQueuedTotal) {
      throw new AppError(
        429,
        "SUBAGENT_QUEUE_FULL",
        `Background Sub-agent queue is full (limit ${this.maxQueuedTotal} queued total)`,
      );
    }
    const queuedForThread = this.pendingQueue.filter(
      (job) => job.threadId === input.threadId,
    ).length;
    if (queuedForThread >= this.maxQueuedPerThread) {
      throw new AppError(
        429,
        "SUBAGENT_QUEUE_FULL",
        `Background Sub-agent queue for Thread ${input.threadId} is full (limit ${this.maxQueuedPerThread} queued per Thread)`,
      );
    }

    const id = randomUUID();
    const dto = this.store.insertQueued({
      id,
      threadId: input.threadId,
      parentRunId: input.parentRunId ?? null,
      label: fields.label,
      task: fields.task,
      kind: fields.kind,
      handoffMode: fields.handoffMode,
      now: this.nowMs(),
    });
    this.pendingQueue.push({
      id,
      threadId: input.threadId,
      timeoutMs: fields.timeoutMs,
      ...(input.customRunner ? { customRunner: input.customRunner } : {}),
    });
    queueMicrotask(() => { this.drainQueue(); });
    return dto;
  }

  list(filter: { threadId?: string; status?: BackgroundSubagentStatus; limit?: number } = {}): BackgroundSubagentDto[] {
    return this.store.list(filter);
  }

  get(id: string): BackgroundSubagentDto {
    return this.store.get(id);
  }

  private cancelSingleRow(row: BackgroundSubagentRow, reason: string): BackgroundSubagentDto {
    if (TERMINAL_BACKGROUND_SUBAGENT_STATUSES.has(row.status as BackgroundSubagentStatus)) {
      return this.store.toDto(row);
    }
    const queueIndex = this.pendingQueue.findIndex((job) => job.id === row.id);
    if (queueIndex !== -1) this.pendingQueue.splice(queueIndex, 1);

    const now = this.nowMs();
    const cancelPhrase = `${row.label}：已取消`;
    const active = this.activeJobs.get(row.id);
    const workerRunId = active?.workerRunId ?? row.workerRunId;

    this.store.cancelSubagentsInDb([row.id], cancelPhrase, reason, now);
    const updatedRow = this.store.getRow(row.id);
    if (workerRunId) {
      this.store.cancelWorkerRunsInDb([workerRunId], cancelPhrase, reason, now);
      this.sentinel.revokeRunProxyToken(workerRunId);
      this.store.broadcastWorkerRun(workerRunId);
    }
    if (active) active.controller.abort();

    const dto = updatedRow ? this.store.broadcastSubagent(updatedRow) : this.store.get(row.id);
    if (!active) this.notifyWaiters(row.id);
    return dto;
  }

  cancel(id: string): BackgroundSubagentDto {
    const row = this.store.getRow(id);
    if (!row) {
      throw new AppError(404, "SUBAGENT_NOT_FOUND", `Background Sub-agent ${id} was not found`);
    }
    return this.cancelSingleRow(row, "Cancelled by Owner");
  }

  cancelByWorkerRunId(workerRunId: string): boolean {
    const trimmed = workerRunId.trim();
    if (!trimmed) return false;
    let subagentId: string | null = null;
    for (const [id, runtime] of this.activeJobs.entries()) {
      if (runtime.workerRunId === trimmed) {
        subagentId = id;
        break;
      }
    }
    const row = subagentId ? this.store.getRow(subagentId) : this.store.getRowByWorkerRunId(trimmed);
    if (!row || TERMINAL_BACKGROUND_SUBAGENT_STATUSES.has(row.status as BackgroundSubagentStatus)) {
      return false;
    }
    this.cancelSingleRow(row, "Cancelled by Owner");
    return true;
  }

  cancelForThread(threadId: string): number {
    const targetIds = new Set<string>();
    for (let i = this.pendingQueue.length - 1; i >= 0; i -= 1) {
      if (this.pendingQueue[i]!.threadId === threadId) {
        targetIds.add(this.pendingQueue[i]!.id);
        this.pendingQueue.splice(i, 1);
      }
    }
    for (const [id, runtime] of this.activeJobs.entries()) {
      if (runtime.threadId === threadId) targetIds.add(id);
    }
    for (const row of this.store.listNonTerminal(threadId)) targetIds.add(row.id);
    return this.cancelTargetIds(targetIds, "Cancelled because Thread was deleted or stopped");
  }

  cancelAll(): number {
    const targetIds = new Set<string>();
    for (const job of this.pendingQueue.splice(0)) targetIds.add(job.id);
    for (const id of this.activeJobs.keys()) targetIds.add(id);
    for (const row of this.store.listNonTerminal()) targetIds.add(row.id);
    return this.cancelTargetIds(targetIds, "Cancelled all background Sub-agents");
  }

  private cancelTargetIds(targetIds: ReadonlySet<string>, reason: string): number {
    let cancelledCount = 0;
    for (const id of targetIds) {
      const row = this.store.getRow(id);
      if (!row || TERMINAL_BACKGROUND_SUBAGENT_STATUSES.has(row.status as BackgroundSubagentStatus)) {
        continue;
      }
      this.cancelSingleRow(row, reason);
      cancelledCount += 1;
    }
    return cancelledCount;
  }

  recoverOrphans(): number {
    return this.store.recoverOrphans(this.nowMs());
  }

  waitFor(id: string, timeoutMs = 10_000): Promise<BackgroundSubagentDto> {
    const current = this.get(id);
    if (TERMINAL_BACKGROUND_SUBAGENT_STATUSES.has(current.status) && !this.activeJobs.has(id)) {
      return Promise.resolve(current);
    }
    return new Promise<BackgroundSubagentDto>((resolve, reject) => {
      let settled = false;
      let bucket = this.waiters.get(id);
      if (!bucket) {
        bucket = new Set();
        this.waiters.set(id, bucket);
      }
      const waiterBucket = bucket;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        waiterBucket.delete(onNotify);
        if (waiterBucket.size === 0) this.waiters.delete(id);
        reject(new Error(`Timed out waiting for background Sub-agent ${id} after ${timeoutMs}ms`));
      }, timeoutMs);
      const onNotify = () => {
        if (settled) return;
        const latest = this.store.getRow(id);
        if (!latest) {
          settled = true;
          clearTimeout(timer);
          reject(new AppError(404, "SUBAGENT_NOT_FOUND", `Background Sub-agent ${id} was not found`));
          return;
        }
        if (
          TERMINAL_BACKGROUND_SUBAGENT_STATUSES.has(latest.status as BackgroundSubagentStatus) &&
          !this.activeJobs.has(id)
        ) {
          settled = true;
          clearTimeout(timer);
          resolve(this.store.toDto(latest));
        }
      };
      waiterBucket.add(onNotify);
    });
  }

  close(): void {
    this.closed = true;
    const now = this.nowMs();
    const phrase = "控制面关闭，已取消";
    const reason = "Control Plane stopped";
    const queuedIds = this.pendingQueue.splice(0).map((job) => job.id);
    const activeEntries = [...this.activeJobs.entries()];
    this.activeJobs.clear();
    try {
      this.store.cancelSubagentsInDb(
        [...queuedIds, ...activeEntries.map(([id]) => id)],
        phrase,
        reason,
        now,
      );
      this.store.cancelWorkerRunsInDb(
        activeEntries.map(([, runtime]) => runtime.workerRunId),
        phrase,
        reason,
        now,
      );
    } catch {
      // Ignore if database is already closing.
    }
    for (const id of queuedIds) this.notifyWaiters(id);
    for (const [id, runtime] of activeEntries) {
      this.sentinel.revokeRunProxyToken(runtime.workerRunId);
      runtime.controller.abort();
      this.notifyWaiters(id);
    }
  }

  private drainQueue(): void {
    if (this.closed) return;
    while (this.activeJobs.size < this.maxConcurrent && this.pendingQueue.length > 0) {
      const next = this.pendingQueue.shift()!;
      const row = this.store.getRow(next.id);
      if (!row || row.status !== "queued") continue;
      const workerRunId = randomUUID();
      const controller = new AbortController();
      this.activeJobs.set(next.id, { threadId: row.threadId, controller, workerRunId });
      void this.executeJob(next, row, workerRunId, controller);
    }
  }

  private async executeJob(
    job: QueuedSubagentJob,
    initialRow: BackgroundSubagentRow,
    workerRunId: string,
    controller: AbortController,
  ): Promise<void> {
    const startPhrase = deriveSubagentStatusPhrase(initialRow.label, initialRow.task);
    this.store.startWorkerRun(initialRow, workerRunId, startPhrase, this.nowMs());

    const proxyAuth = this.sentinel.issueRunProxyToken(workerRunId);
    if (initialRow.parentRunId) {
      for (const source of this.sentinel.taint.sources(initialRow.parentRunId)) {
        this.sentinel.taint.mark(workerRunId, source);
      }
    }

    let timedOut = false;
    const timeoutErrorMessage = `Background sub-agent timed out after ${job.timeoutMs}ms`;
    const timeoutTimer = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error(timeoutErrorMessage));
    }, job.timeoutMs);
    timeoutTimer.unref?.();

    let finalStatus: BackgroundSubagentStatus = "completed";
    let summary: string | null = null;
    let resultValue: unknown = null;
    let errorMessage: string | null = null;
    let totalInputTokens = 0;
    let totalOutputTokens = 0;

    try {
      const kind = initialRow.kind as BackgroundSubagentKind;
      if (job.customRunner) {
        const output = await job.customRunner({
          id: initialRow.id,
          threadId: initialRow.threadId,
          parentRunId: initialRow.parentRunId,
          workerRunId,
          label: initialRow.label,
          task: initialRow.task,
          kind,
          signal: controller.signal,
          proxyAuth,
          updateStatusPhrase: (phrase) => {
            if (!this.closed) {
              this.store.updateStatusPhrase(initialRow.id, workerRunId, phrase, this.nowMs());
            }
          },
        });
        if (timedOut && !this.closed) {
          finalStatus = "failed";
          errorMessage = timeoutErrorMessage;
        } else if (this.closed || controller.signal.aborted) {
          finalStatus = "cancelled";
          errorMessage = "Background Sub-agent aborted";
        } else {
          const currentWorkerRun = this.store.getRunRow(workerRunId);
          finalStatus = "completed";
          summary = clampBackgroundSummary(output.summary ?? "");
          resultValue = output.result ?? null;
          totalInputTokens = Math.max(0, Math.round(output.inputTokens ?? currentWorkerRun?.inputTokens ?? 0));
          totalOutputTokens = Math.max(0, Math.round(output.outputTokens ?? currentWorkerRun?.outputTokens ?? 0));
        }
      } else {
        const outcome = await runBackgroundSubagentLoop(
          {
            clock: this.clock,
            models: this.models,
            gateway: this.gateway,
            usage: this.usage,
            tools: this.tools,
            sentinel: this.sentinel,
            runSteps: this.runSteps,
            store: this.store,
            maxStepsPerSubagent: this.maxStepsPerSubagent,
            llmRetryPolicy: this.llmRetryPolicy,
            isClosed: () => this.closed,
          },
          {
            row: initialRow,
            workerRunId,
            controller,
            proxyAuth,
            isTimedOut: () => timedOut,
            timeoutErrorMessage,
          },
        );
        finalStatus = outcome.status;
        summary = outcome.summary;
        errorMessage = outcome.error;
        totalInputTokens = outcome.inputTokens;
        totalOutputTokens = outcome.outputTokens;
      }
    } catch (error) {
      if (timedOut && !this.closed) {
        finalStatus = "failed";
        summary = null;
        errorMessage = timeoutErrorMessage;
      } else if (
        this.closed ||
        controller.signal.aborted ||
        (error instanceof Error && error.name === "AbortError")
      ) {
        finalStatus = "cancelled";
        errorMessage = "Background Sub-agent aborted";
      } else {
        finalStatus = "failed";
        errorMessage = error instanceof Error ? error.message : String(error);
      }
    } finally {
      clearTimeout(timeoutTimer);
      this.sentinel.revokeRunProxyToken(workerRunId);
      const finalPhrase =
        finalStatus === "completed"
          ? `${initialRow.label}：已完成`
          : finalStatus === "failed"
            ? `${initialRow.label}：执行失败`
            : `${initialRow.label}：已取消`;
      const finalizedDto = !this.closed
        ? this.store.finalizeWorkerRun({
            id: job.id,
            workerRunId,
            status: finalStatus,
            statusPhrase: finalPhrase,
            summary,
            resultValue,
            error: errorMessage,
            inputTokens: totalInputTokens,
            outputTokens: totalOutputTokens,
            completedAt: this.nowMs(),
          })
        : null;
      if (finalizedDto && !this.closed && finalizedDto.status !== "cancelled") {
        await performBackgroundSubagentHandoff({
          subagent: finalizedDto,
          workerRunId,
          sentinel: this.sentinel,
          store: this.store,
          nowMs: () => this.nowMs(),
          isClosed: () => this.closed,
          onHandoffFollowupRun: this.onHandoffFollowupRun,
          onHandoffNotify: this.onHandoffNotify,
        });
      }
      this.runSteps.clear(workerRunId);
      this.activeJobs.delete(job.id);
      this.notifyWaiters(job.id);
      this.drainQueue();
    }
  }
}
