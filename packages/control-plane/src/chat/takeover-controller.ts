import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  MAIN_THREAD_ID,
  type BrowserReleaseResponse,
  type BrowserTakeoverResponse,
  type RunDto,
} from "@muse/shared";
import type { BrowserSessionService } from "../browser/service.js";
import type { MuseDatabase } from "../db/client.js";
import { runs } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { NotificationService } from "../notifications/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import { SandboxRpcError } from "../sandbox/client.js";
import {
  clampStoredOutput,
  createAbortError,
  type MessageRow,
  type RunRow,
  type ThreadRow,
} from "./run-model.js";
import type { RunStepLedger } from "./run-step-ledger.js";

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
  }) => MessageRow;
  emitRunUpdated: (runId: string) => void;
  scheduleRun: (runId: string) => void;
}

export class TakeoverController {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly realtime: RealtimeHub;
  private readonly browserSession?: BrowserSessionService;
  private readonly notifications?: NotificationService;
  private readonly getRunRow: (runId: string) => RunRow | undefined;
  private readonly getRunDto: (runId: string) => RunDto;
  private readonly getActiveRunRow: (threadId: string) => RunRow | undefined;
  private readonly getThreadRow: (threadId: string) => ThreadRow | undefined;
  private readonly ensureMainThread: () => void;
  private readonly runSteps: RunStepLedger;
  private readonly insertToolResultMessage: TakeoverControllerOptions["insertToolResultMessage"];
  private readonly emitRunUpdated: (runId: string) => void;
  private readonly scheduleRun: (runId: string) => void;
  private readonly takeoverWaiters = new Map<string, () => void>();
  private readonly pendingTakeoverSync = new Map<
    string,
    { content: string; summary: string }
  >();
  private activeTakeover: { threadId: string | null; runId: string | null } | null =
    null;

  constructor(options: TakeoverControllerOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.realtime = options.realtime;
    this.browserSession = options.browserSession;
    this.notifications = options.notifications;
    this.getRunRow = options.getRunRow;
    this.getRunDto = options.getRunDto;
    this.getActiveRunRow = options.getActiveRunRow;
    this.getThreadRow = options.getThreadRow;
    this.ensureMainThread = options.ensureMainThread;
    this.runSteps = options.runSteps;
    this.insertToolResultMessage = options.insertToolResultMessage;
    this.emitRunUpdated = options.emitRunUpdated;
    this.scheduleRun = options.scheduleRun;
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
    this.scheduleRun(runId);
    return run;
  }

  onRunStopped(runId: string): void {
    if (this.activeTakeover && this.activeTakeover.runId === runId) {
      this.activeTakeover = null;
      this.pendingTakeoverSync.delete(runId);
      this.browserSession?.clearTakeover();
      void this.browserSession
        ?.releaseTakeover()
        .then(() => this.browserSession?.broadcastState())
        .catch(() => undefined);
    }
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
        const stepRows = this.runSteps.list(runRow.id);
        const runningStep = [...stepRows]
          .reverse()
          .find((step) => step.status === "running");
        if (runningStep) {
          const patched = this.runSteps.update(runningStep.id, {
            status: "waiting_takeover",
          });
          if (patched) this.runSteps.emit(patched);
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
          this.resolveWaiter(runId);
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
    for (const runId of [...this.takeoverWaiters.keys()]) {
      this.resolveWaiter(runId);
    }
  }
}
