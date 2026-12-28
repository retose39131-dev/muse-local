import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type {
  BrowserReleaseResponse,
  BrowserTakeoverResponse,
  RunDto,
} from "@muse/shared";
import type { BrowserSessionService } from "../browser/service.js";
import type { MuseDatabase } from "../db/client.js";
import { runs } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { NotificationService } from "../notifications/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import {
  clampStoredOutput,
  createAbortError,
  type MessageRow,
  type RunRow,
  type ThreadRow,
} from "./run-model.js";
import type { RunStepLedger } from "./run-step-ledger.js";
import {
  createTakeoverBrowserOps,
  type TakeoverActivation,
  type TakeoverBrowserOps,
  type TakeoverSyncPayload,
} from "./takeover-browser-ops.js";

export interface TakeoverControllerOptions {
  db: MuseDatabase;
  clock: () => Date;
  realtime: RealtimeHub;
  browserSession?: BrowserSessionService;
  notifications?: NotificationService;
  getRunRow: (runId: string) => RunRow | undefined;
  getRunDto: (runId: string) => RunDto;
  getActiveRunRow: (threadId: string) => RunRow | undefined;
  getThreadRow: (threadId: string) => ThreadRow | undefined;
  ensureMainThread: () => void;
  runSteps: RunStepLedger;
  insertToolResultMessage: (input: {
    threadId: string;
    runId: string;
    toolCallId: string;
    toolName: string;
    content: string;
    now: number;
    injectionDetection?: TakeoverSyncPayload["injectionDetection"]; preFenced?: boolean;
  }) => MessageRow;
  emitRunUpdated: (runId: string) => void;
  scheduleRun: (runId: string) => void;
}

export class TakeoverController {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly realtime: RealtimeHub;
  private readonly notifications?: NotificationService;
  private readonly browserOps: TakeoverBrowserOps;
  private readonly getRunRow: (runId: string) => RunRow | undefined;
  private readonly getRunDto: (runId: string) => RunDto;
  private readonly runSteps: RunStepLedger;
  private readonly insertToolResultMessage: TakeoverControllerOptions["insertToolResultMessage"];
  private readonly emitRunUpdated: (runId: string) => void;
  private readonly scheduleRun: (runId: string) => void;
  private readonly takeoverWaiters = new Map<string, () => void>();
  private readonly pendingTakeoverSync = new Map<string, TakeoverSyncPayload>();
  private activeTakeover: TakeoverActivation | null = null;

  constructor(options: TakeoverControllerOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.realtime = options.realtime;
    this.notifications = options.notifications;
    this.getRunRow = options.getRunRow;
    this.getRunDto = options.getRunDto;
    this.runSteps = options.runSteps;
    this.insertToolResultMessage = options.insertToolResultMessage;
    this.emitRunUpdated = options.emitRunUpdated;
    this.scheduleRun = options.scheduleRun;
    this.browserOps = createTakeoverBrowserOps(options, {
      getActiveTakeover: () => this.activeTakeover,
      setActiveTakeover: (active) => {
        this.activeTakeover = active;
      },
      storePendingSync: (runId, payload) => {
        this.pendingTakeoverSync.set(runId, payload);
      },
      clearPendingSync: (runId) => {
        this.pendingTakeoverSync.delete(runId);
      },
      resolveWaiter: (runId) => this.resolveWaiter(runId),
    });
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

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
      throw new AppError(409, "RUN_NOT_WAITING_TAKEOVER", `Run is ${row.status} and is not waiting for Takeover`);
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
    this.scheduleRun(runId);
    return run;
  }

  onRunStopped(runId: string): void {
    this.browserOps.releaseOnRunStopped(runId);
    this.resolveWaiter(runId);
  }

  resolveWaiter(runId: string): void {
    const waiter = this.takeoverWaiters.get(runId);
    if (!waiter) return;
    this.takeoverWaiters.delete(runId);
    waiter();
  }

  waitForRunResume(runId: string, signal: AbortSignal): Promise<void> {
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

  consumePendingSync(
    runId: string,
    threadId: string,
    nextStepIndex: number,
  ): { consumed: boolean; nextStepIndex: number } {
    const sync = this.pendingTakeoverSync.get(runId);
    if (!sync) return { consumed: false, nextStepIndex };
    this.pendingTakeoverSync.delete(runId);
    const now = this.nowMs();
    const messageRow = this.insertToolResultMessage({
      threadId,
      runId,
      toolCallId: `takeover-sync-${randomUUID()}`,
      toolName: "browser_takeover_sync",
      content: sync.content,
      now,
      injectionDetection: sync.injectionDetection, preFenced: true,
    });
    const step = this.runSteps.insert({
      runId,
      kind: "tool",
      status: "completed",
      provider: null,
      model: null,
      toolName: "browser_takeover_sync",
      detail: `browser_takeover_sync ${sync.summary}`,
      output: clampStoredOutput(messageRow.content),
      startedAt: now,
      completedAt: now,
    });
    this.runSteps.emit(step);
    return { consumed: true, nextStepIndex: step.stepIndex + 1 };
  }

  async startBrowserTakeover(input: {
    threadId?: string;
    runId?: string;
  }): Promise<BrowserTakeoverResponse> {
    return this.browserOps.startBrowserTakeover(input);
  }

  async endBrowserTakeover(input: {
    threadId?: string;
    runId?: string;
  }): Promise<BrowserReleaseResponse> {
    return this.browserOps.endBrowserTakeover(input);
  }

  close(): void {
    for (const runId of [...this.takeoverWaiters.keys()]) {
      this.resolveWaiter(runId);
    }
  }
}
