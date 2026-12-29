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
import type { RunRow, ThreadRow } from "./run-model.js";
import type { RunStepLedger } from "./run-step-ledger.js";
import {
  buildTakeoverSyncPayload,
  mapBrowserRpcError,
  toTakeoverPageSnapshot,
  type TakeoverActivation,
  type TakeoverSyncPayload,
} from "./takeover-browser-helpers.js";

export {
  buildTakeoverSyncPayload,
  formatTakeoverHandbackContent,
  mapBrowserRpcError,
  toTakeoverPageSnapshot,
  type TakeoverActivation,
  type TakeoverPageSnapshot,
  type TakeoverSyncPayload,
} from "./takeover-browser-helpers.js";

function requireBrowserSession(
  browserSession: BrowserSessionService | undefined,
): BrowserSessionService {
  if (!browserSession || !browserSession.hasBrowser()) {
    throw new AppError(
      409,
      "BROWSER_UNAVAILABLE",
      "Sandbox browser control is not available",
    );
  }
  return browserSession;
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
      const browserSession = requireBrowserSession(deps.browserSession);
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
        await browserSession.lockTakeover();
      } catch (error) {
        throw mapBrowserRpcError(error);
      }
      callbacks.setActiveTakeover({
        threadId,
        runId: runRow?.id ?? null,
      });
      browserSession.noteTakeover(threadId, runRow?.id ?? null);

      // Broadcast the locked browser state before signalling the waiting_takeover
      // Run so Owner UIs cannot observe the new Run status without Takeover.
      const browser = await browserSession.broadcastState(threadId);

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
      const browserSession = requireBrowserSession(deps.browserSession);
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
        released = await browserSession.releaseTakeover();
      } catch (error) {
        throw mapBrowserRpcError(error);
      }
      callbacks.setActiveTakeover(null);
      browserSession.clearTakeover();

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

      const browser = await browserSession.broadcastState(active.threadId);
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
