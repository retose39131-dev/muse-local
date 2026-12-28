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
import { SandboxRpcError } from "../sandbox/client.js";
import {
  detectPromptInjection,
  wrapUntrustedToolOutput,
  type PromptInjectionDetection,
} from "../sentinel/prompt-injection.js";
import type { RunRow, ThreadRow } from "./run-model.js";
import type { RunStepLedger } from "./run-step-ledger.js";

export interface TakeoverPageSnapshot {
  url: string;
  title: string;
  text: string;
}

export interface TakeoverSyncPayload {
  content: string;
  summary: string;
  injectionDetection: PromptInjectionDetection;
}

export interface TakeoverActivation {
  threadId: string | null;
  runId: string | null;
}

export function mapBrowserRpcError(error: unknown): AppError {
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

export function formatTakeoverHandbackContent(
  page: TakeoverPageSnapshot | null,
): string {
  return page
    ? [
        "Owner completed manual browser Takeover and handed control back to Muse.",
        `Current URL: ${page.url}`,
        `Current title: ${page.title || "(untitled)"}`,
        "Latest page text snapshot:",
        page.text,
      ].join("\n")
    : "Owner completed manual browser Takeover and handed control back to Muse. No active page snapshot was available.";
}

export function buildTakeoverSyncPayload(
  page: TakeoverPageSnapshot | null,
): TakeoverSyncPayload {
  const content = formatTakeoverHandbackContent(page);
  const injectionDetection = detectPromptInjection(content);
  return {
    content: wrapUntrustedToolOutput({
      toolName: "browser_takeover_sync",
      content,
      detection: injectionDetection,
    }),
    summary: page ? `${page.url} — ${page.title}` : "(no page)",
    injectionDetection,
  };
}

export function toTakeoverPageSnapshot(
  page: TakeoverPageSnapshot | null,
): TakeoverPageSnapshot | null {
  return page ? { url: page.url, title: page.title, text: page.text } : null;
}

export interface TakeoverBrowserOpsDeps {
  db: MuseDatabase;
  browserSession?: BrowserSessionService;
  notifications?: NotificationService;
  getRunRow: (runId: string) => RunRow | undefined;
  getRunDto: (runId: string) => RunDto;
  getActiveRunRow: (threadId: string) => RunRow | undefined;
  getThreadRow: (threadId: string) => ThreadRow | undefined;
  ensureMainThread: () => void;
  runSteps: RunStepLedger;
  emitRunUpdated: (runId: string) => void;
}

export interface TakeoverBrowserOpsCallbacks {
  getActiveTakeover: () => TakeoverActivation | null;
  setActiveTakeover: (active: TakeoverActivation | null) => void;
  storePendingSync: (runId: string, payload: TakeoverSyncPayload) => void;
  clearPendingSync: (runId: string) => void;
  resolveWaiter: (runId: string) => void;
}

export interface TakeoverBrowserOps {
  startBrowserTakeover(input: {
    threadId?: string;
    runId?: string;
  }): Promise<BrowserTakeoverResponse>;
  endBrowserTakeover(input: {
    threadId?: string;
    runId?: string;
  }): Promise<BrowserReleaseResponse>;
  releaseOnRunStopped(runId: string): void;
}

export function createTakeoverBrowserOps(
  deps: TakeoverBrowserOpsDeps,
  callbacks: TakeoverBrowserOpsCallbacks,
): TakeoverBrowserOps {
  return {
    async startBrowserTakeover(input) {
      deps.ensureMainThread();
      if (!deps.browserSession || !deps.browserSession.hasBrowser()) {
        throw new AppError(
          409,
          "BROWSER_UNAVAILABLE",
          "Sandbox browser control is not available",
        );
      }
      if (callbacks.getActiveTakeover()) {
        throw new AppError(
          409,
          "TAKEOVER_ALREADY_ACTIVE",
          "Owner Takeover is already active",
        );
      }

      let runRow: RunRow | undefined;
      let threadId: string | null = input.threadId ?? null;
      if (input.runId) {
        runRow = deps.getRunRow(input.runId);
        if (!runRow) {
          throw new AppError(
            404,
            "RUN_NOT_FOUND",
            `Run ${input.runId} was not found`,
          );
        }
        threadId = runRow.threadId;
      } else {
        if (!threadId) threadId = MAIN_THREAD_ID;
        const thread = deps.getThreadRow(threadId);
        if (!thread) {
          throw new AppError(
            404,
            "THREAD_NOT_FOUND",
            `Thread ${threadId} was not found`,
          );
        }
        const activeRun = deps.getActiveRunRow(threadId);
        runRow =
          activeRun && activeRun.status === "running"
            ? activeRun
            : activeRun?.status === "waiting_takeover"
              ? activeRun
              : undefined;
      }

      try {
        await deps.browserSession.lockTakeover();
      } catch (error) {
        throw mapBrowserRpcError(error);
      }
      callbacks.setActiveTakeover({
        threadId,
        runId: runRow?.id ?? null,
      });
      deps.browserSession.noteTakeover(threadId, runRow?.id ?? null);

      // Broadcast the locked browser state before signalling the waiting_takeover
      // Run so Owner UIs cannot observe the new Run status without Takeover.
      const browser = await deps.browserSession.broadcastState(threadId);

      if (runRow) {
        const updated = deps.db
          .update(runs)
          .set({ status: "waiting_takeover" })
          .where(and(eq(runs.id, runRow.id), eq(runs.status, "running")))
          .run();
        if (updated.changes > 0) {
          const stepRows = deps.runSteps.list(runRow.id);
          const runningStep = [...stepRows]
            .reverse()
            .find((step) => step.status === "running");
          if (runningStep) {
            const patched = deps.runSteps.update(runningStep.id, {
              status: "waiting_takeover",
            });
            if (patched) deps.runSteps.emit(patched);
          }
          deps.emitRunUpdated(runRow.id);
          if (deps.notifications) {
            deps.notifications.track(
              deps.notifications.notifyWaitingTakeover({
                runId: runRow.id,
                threadId: runRow.threadId,
              }),
            );
          }
        }
      }

      const currentRun = runRow ? deps.getRunRow(runRow.id) : undefined;
      return {
        browser,
        run: currentRun ? deps.getRunDto(currentRun.id) : null,
      };
    },

    async endBrowserTakeover(input) {
      if (!deps.browserSession || !deps.browserSession.hasBrowser()) {
        throw new AppError(
          409,
          "BROWSER_UNAVAILABLE",
          "Sandbox browser control is not available",
        );
      }
      const active = callbacks.getActiveTakeover();
      if (!active) {
        throw new AppError(
          409,
          "TAKEOVER_NOT_ACTIVE",
          "No Owner Takeover is currently active",
        );
      }
      if (
        input.threadId &&
        active.threadId &&
        input.threadId !== active.threadId
      ) {
        throw new AppError(
          409,
          "TAKEOVER_THREAD_MISMATCH",
          "Takeover is active on a different Thread",
        );
      }

      let released;
      try {
        released = await deps.browserSession.releaseTakeover();
      } catch (error) {
        throw mapBrowserRpcError(error);
      }
      callbacks.setActiveTakeover(null);
      deps.browserSession.clearTakeover();

      const page = released.page;
      const runId = active.runId ?? input.runId ?? null;
      let runDto: RunDto | null = null;
      if (runId) {
        const row = deps.getRunRow(runId);
        if (row) {
          if (row.status === "waiting_takeover") {
            callbacks.storePendingSync(runId, buildTakeoverSyncPayload(page));
            deps.db
              .update(runs)
              .set({ status: "running" })
              .where(
                and(eq(runs.id, runId), eq(runs.status, "waiting_takeover")),
              )
              .run();
            deps.emitRunUpdated(runId);
            callbacks.resolveWaiter(runId);
          }
          const updatedRow = deps.getRunRow(runId);
          runDto = updatedRow ? deps.getRunDto(updatedRow.id) : null;
        }
      }

      const browser = await deps.browserSession.broadcastState(active.threadId);
      return {
        browser,
        run: runDto,
        page: toTakeoverPageSnapshot(page),
      };
    },

    releaseOnRunStopped(runId) {
      const active = callbacks.getActiveTakeover();
      if (!active || active.runId !== runId) return;
      callbacks.setActiveTakeover(null);
      callbacks.clearPendingSync(runId);
      deps.browserSession?.clearTakeover();
      void deps.browserSession
        ?.releaseTakeover()
        .then(() => deps.browserSession?.broadcastState())
        .catch(() => undefined);
    },
  };
}
