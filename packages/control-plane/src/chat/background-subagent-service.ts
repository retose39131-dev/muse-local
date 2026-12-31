import { randomUUID } from "node:crypto";
import {
  MAX_BACKGROUND_SUBAGENT_TIMEOUT_MS,
  type BackgroundSubagentDto,
  type BackgroundSubagentStatus,
} from "@muse/shared";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";
import { RunStepLedger } from "./run-step-ledger.js";
import {
  executeBackgroundSubagentJob,
  type BackgroundSubagentJobExecutionDeps,
} from "./background-subagent-execution.js";
import { BackgroundSubagentLifecycle } from "./background-subagent-lifecycle.js";
import {
  BackgroundSubagentStore,
  validateSpawnFields,
} from "./background-subagent-store.js";
import type {
  BackgroundSubagentServiceOptions,
  SpawnBackgroundSubagentInput,
} from "./background-subagent-service-contract.js";

export {
  BACKGROUND_SUBAGENT_DENIED_TOOLS,
  type BackgroundSubagentRow,
} from "./background-subagent-store.js";
export type {
  BackgroundSubagentHandoffFollowupInput,
  BackgroundSubagentHandoffNotifyInput,
} from "./background-subagent-handoff.js";
export type {
  BackgroundSubagentRunner,
  BackgroundSubagentRunnerContext,
  BackgroundSubagentRunnerResult,
  BackgroundSubagentServiceOptions,
  SpawnBackgroundSubagentInput,
} from "./background-subagent-service-contract.js";

const DEFAULT_TIMEOUT_MS = 5 * 60_000;
const DEFAULT_MAX_QUEUED_TOTAL = 64;
const DEFAULT_MAX_QUEUED_PER_THREAD = 16;

/**
 * Public facade for non-blocking background Sub-agents: enforces bounded queue
 * depth, concurrency caps, execution timeouts, bidirectional Sentinel taint
 * propagation, and delegates queue/cancellation lifecycle to
 * `BackgroundSubagentLifecycle` and worker execution to
 * `executeBackgroundSubagentJob`.
 */
export class BackgroundSubagentService {
  private readonly clock: () => Date;
  private readonly maxQueuedTotal: number;
  private readonly maxQueuedPerThread: number;
  private readonly defaultTimeoutMs: number;
  private readonly runSteps: RunStepLedger;
  private readonly store: BackgroundSubagentStore;
  private readonly jobDeps: BackgroundSubagentJobExecutionDeps;
  private readonly lifecycle: BackgroundSubagentLifecycle;

  constructor(options: BackgroundSubagentServiceOptions) {
    this.clock = options.clock ?? (() => new Date());
    this.maxQueuedTotal = Math.max(
      1,
      Math.floor(options.maxQueuedTotal ?? DEFAULT_MAX_QUEUED_TOTAL),
    );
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
    this.jobDeps = {
      clock: this.clock,
      models: options.models,
      gateway: options.gateway,
      usage: options.usage,
      tools: options.tools,
      sentinel: options.sentinel,
      runSteps: this.runSteps,
      store: this.store,
      maxStepsPerSubagent: Math.max(1, Math.floor(options.maxStepsPerSubagent ?? 12)),
      llmRetryPolicy: options.llmRetryPolicy,
      onHandoffFollowupRun: options.onHandoffFollowupRun,
      onHandoffNotify: options.onHandoffNotify,
      isClosed: () => this.lifecycle.isClosed(),
      clearRunSteps: (workerRunId) => this.runSteps.clear(workerRunId),
      onJobSettled: (jobId) => this.lifecycle.completeJob(jobId),
    };
    this.lifecycle = new BackgroundSubagentLifecycle({
      store: this.store,
      sentinel: options.sentinel,
      clock: this.clock,
      maxConcurrent: Math.max(1, Math.floor(options.maxConcurrent ?? 4)),
      runJob: (job, row, workerRunId, controller) =>
        executeBackgroundSubagentJob(this.jobDeps, job, row, workerRunId, controller),
    });
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  spawn(input: SpawnBackgroundSubagentInput): BackgroundSubagentDto {
    if (this.lifecycle.isClosed()) {
      throw new AppError(503, "SERVICE_CLOSED", "BackgroundSubagentService is closed");
    }
    this.store.assertThreadExists(input.threadId);
    const fields = validateSpawnFields(input, this.defaultTimeoutMs);

    if (this.lifecycle.queuedCount() >= this.maxQueuedTotal) {
      throw new AppError(
        429,
        "SUBAGENT_QUEUE_FULL",
        `Background Sub-agent queue is full (limit ${this.maxQueuedTotal} queued total)`,
      );
    }
    if (this.lifecycle.queuedCount(input.threadId) >= this.maxQueuedPerThread) {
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
    this.lifecycle.enqueue({
      id,
      threadId: input.threadId,
      timeoutMs: fields.timeoutMs,
      ...(input.customRunner ? { customRunner: input.customRunner } : {}),
    });
    return dto;
  }

  list(filter: { threadId?: string; status?: BackgroundSubagentStatus; limit?: number } = {}): BackgroundSubagentDto[] {
    return this.store.list(filter);
  }

  get(id: string): BackgroundSubagentDto {
    return this.store.get(id);
  }

  cancel(id: string): BackgroundSubagentDto {
    return this.lifecycle.cancel(id);
  }

  cancelByWorkerRunId(workerRunId: string): boolean {
    return this.lifecycle.cancelByWorkerRunId(workerRunId);
  }

  cancelForThread(threadId: string): number {
    return this.lifecycle.cancelForThread(threadId);
  }

  cancelAll(): number {
    return this.lifecycle.cancelAll();
  }

  recoverOrphans(): number {
    return this.store.recoverOrphans(this.nowMs());
  }

  waitFor(id: string, timeoutMs = 10_000): Promise<BackgroundSubagentDto> {
    return this.lifecycle.waitFor(id, timeoutMs);
  }

  close(): void {
    this.lifecycle.close();
  }
}
