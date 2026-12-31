import { randomUUID } from "node:crypto";
import type {
  BackgroundSubagentDto,
  BackgroundSubagentStatus,
} from "@muse/shared";
import { AppError } from "../errors.js";
import type { SentinelService } from "../sentinel/service.js";
import {
  TERMINAL_BACKGROUND_SUBAGENT_STATUSES,
  type BackgroundSubagentRow,
  type BackgroundSubagentStore,
} from "./background-subagent-store.js";
import type {
  ActiveSubagentRuntime,
  QueuedSubagentJob,
} from "./background-subagent-service-contract.js";

export type BackgroundSubagentJobRunner = (
  job: QueuedSubagentJob,
  row: BackgroundSubagentRow,
  workerRunId: string,
  controller: AbortController,
) => Promise<void>;

export interface BackgroundSubagentLifecycleOptions {
  store: BackgroundSubagentStore;
  sentinel: Pick<SentinelService, "revokeRunProxyToken">;
  clock: () => Date;
  maxConcurrent: number;
  runJob: BackgroundSubagentJobRunner;
}

/**
 * Queue, concurrency, cancellation, and waiter orchestration for detached
 * background Sub-agent workers.
 */
export class BackgroundSubagentLifecycle {
  private readonly store: BackgroundSubagentStore;
  private readonly sentinel: Pick<SentinelService, "revokeRunProxyToken">;
  private readonly clock: () => Date;
  private readonly maxConcurrent: number;
  private readonly runJob: BackgroundSubagentJobRunner;
  private readonly pendingQueue: QueuedSubagentJob[] = [];
  private readonly activeJobs = new Map<string, ActiveSubagentRuntime>();
  private readonly waiters = new Map<string, Set<() => void>>();
  private closed = false;

  constructor(options: BackgroundSubagentLifecycleOptions) {
    this.store = options.store;
    this.sentinel = options.sentinel;
    this.clock = options.clock;
    this.maxConcurrent = options.maxConcurrent;
    this.runJob = options.runJob;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  isClosed(): boolean {
    return this.closed;
  }

  queuedCount(threadId?: string): number {
    if (threadId === undefined) return this.pendingQueue.length;
    return this.pendingQueue.filter((job) => job.threadId === threadId).length;
  }

  enqueue(job: QueuedSubagentJob): void {
    this.pendingQueue.push(job);
    queueMicrotask(() => {
      this.drainQueue();
    });
  }

  completeJob(jobId: string): void {
    this.activeJobs.delete(jobId);
    this.notifyWaiters(jobId);
    this.drainQueue();
  }

  private notifyWaiters(id: string): void {
    const bucket = this.waiters.get(id);
    if (!bucket) return;
    this.waiters.delete(id);
    for (const resolve of bucket) resolve();
  }

  private drainQueue(): void {
    if (this.closed) return;
    while (this.activeJobs.size < this.maxConcurrent && this.pendingQueue.length > 0) {
      const next = this.pendingQueue.shift()!;
      const row = this.store.getRow(next.id);
      if (!row || row.status !== "queued") continue;
      const workerRunId = randomUUID();
      const controller = new AbortController();
      this.activeJobs.set(next.id, {
        threadId: row.threadId,
        controller,
        workerRunId,
      });
      void this.runJob(next, row, workerRunId, controller);
    }
  }

  private cancelSingleRow(
    row: BackgroundSubagentRow,
    reason: string,
  ): BackgroundSubagentDto {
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
      throw new AppError(
        404,
        "SUBAGENT_NOT_FOUND",
        `Background Sub-agent ${id} was not found`,
      );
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
    const row = subagentId
      ? this.store.getRow(subagentId)
      : this.store.getRowByWorkerRunId(trimmed);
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
    return this.cancelTargetIds(
      targetIds,
      "Cancelled because Thread was deleted or stopped",
    );
  }

  cancelAll(): number {
    const targetIds = new Set<string>();
    for (const job of this.pendingQueue.splice(0)) targetIds.add(job.id);
    for (const id of this.activeJobs.keys()) targetIds.add(id);
    for (const row of this.store.listNonTerminal()) targetIds.add(row.id);
    return this.cancelTargetIds(
      targetIds,
      "Cancelled all background Sub-agents",
    );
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

  waitFor(id: string, timeoutMs: number): Promise<BackgroundSubagentDto> {
    const current = this.store.get(id);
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
}
