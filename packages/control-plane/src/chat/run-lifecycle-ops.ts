import { and, asc, eq, sql } from "drizzle-orm";
import {
  isActiveRunStatus,
  type RunDto,
  type RunKind,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { runs, runSteering } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { NotificationService } from "../notifications/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SentinelService } from "../sentinel/service.js";
import type { BudgetExceededKind } from "../usage/service.js";
import type { ApprovalCoordinator } from "./approval-coordinator.js";
import { isDetachedBackgroundSubagentRun } from "./activity-projector.js";
import {
  cancelActiveRunsOnShutdown,
  recoverInterruptedRuns,
} from "./run-recovery.js";
import type { RunRow, RunTerminalStatus } from "./run-model.js";
import type { RunStepLedger } from "./run-step-ledger.js";
import type { TakeoverController } from "./takeover-controller.js";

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

export interface RunLifecycleOptions {
  db: MuseDatabase;
  clock: () => Date;
  realtime: RealtimeHub;
  runSteps: Pick<RunStepLedger, "insert" | "emit" | "clear">;
  notifications?: Pick<
    NotificationService,
    "notifyBudgetExceeded" | "track"
  >;
  sentinel: Pick<SentinelService, "revokeRunProxyToken">;
  approvals: Pick<ApprovalCoordinator, "cancelPendingForRun"> &
    Partial<Pick<ApprovalCoordinator, "cancelPendingProxyForRun">>;
  takeover: Pick<TakeoverController, "onRunStopped">;
  getRunRow: (runId: string) => RunRow | undefined;
  getRunDto: (runId: string) => RunDto;
  emitRunUpdated: (runId: string) => void;
  onCancelBackgroundByWorkerRunId?: (workerRunId: string) => boolean;
}

export interface RunLifecycleCallbacks {
  emitRunTerminal(
    runId: string,
    details: {
      status: RunTerminalStatus;
      budgetKind?: BudgetExceededKind | null;
    },
  ): void;
  abortController(runId: string): void;
}

export interface RunLifecycleOps {
  stopRun(runId: string, target: "paused" | "cancelled"): RunDto;
  pendingSteeringCount(runId: string): number;
  consumePendingSteering(
    runId: string,
    startStepIndex: number,
  ): { count: number; nextStepIndex: number };
  updateRunStatusPhrase(runId: string, phrase: string): void;
  markRunBudgetExceeded(
    runId: string,
    message: string,
    budgetKind?: BudgetExceededKind | null,
  ): void;
  failRun(runId: string, message: string): void;
  closeActiveRuns(runIds: readonly string[]): void;
}

export function createRunLifecycleOps(
  options: RunLifecycleOptions,
  callbacks: RunLifecycleCallbacks,
): RunLifecycleOps {
  const nowMs = (): number => options.clock().getTime();
  recoverInterruptedRuns(options.db, nowMs());

  return {
    stopRun(runId, target) {
      const row = options.getRunRow(runId);
      if (!row) {
        throw new AppError(
          404,
          "RUN_NOT_FOUND",
          `Run ${runId} was not found`,
        );
      }
      if (row.status === target) {
        return options.getRunDto(runId);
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
      if (
        target === "cancelled" &&
        isDetachedBackgroundSubagentRun(row) &&
        options.onCancelBackgroundByWorkerRunId?.(runId)
      ) {
        return options.getRunDto(runId);
      }
      const now = nowMs();
      options.db
        .update(runs)
        .set({ status: target, completedAt: now })
        .where(eq(runs.id, runId))
        .run();
      options.takeover.onRunStopped(runId);
      options.approvals.cancelPendingForRun(runId, now);
      options.sentinel.revokeRunProxyToken(runId);
      callbacks.abortController(runId);
      if (target === "cancelled") {
        options.runSteps.clear(runId);
      }
      const run = options.getRunDto(runId);
      options.realtime.broadcast({
        type: "run.updated",
        threadId: row.threadId,
        run,
      });
      callbacks.emitRunTerminal(runId, { status: target });
      return run;
    },

    pendingSteeringCount(runId) {
      const row = options.db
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
    },

    consumePendingSteering(runId, startStepIndex) {
      const pending = options.db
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
      const now = nowMs();
      for (const item of pending) {
        options.db
          .update(runSteering)
          .set({ status: "consumed", consumedAt: now })
          .where(eq(runSteering.id, item.id))
          .run();
        const step = options.runSteps.insert({
          runId,
          kind: "steering",
          status: "completed",
          provider: null,
          model: null,
          detail: item.content,
          startedAt: now,
          completedAt: now,
        });
        options.runSteps.emit(step);
        nextStepIndex = step.stepIndex + 1;
      }
      return { count: pending.length, nextStepIndex };
    },

    updateRunStatusPhrase(runId, phrase) {
      const trimmed = phrase.trim();
      if (!trimmed) return;
      const row = options.getRunRow(runId);
      if (!row) return;
      if (!isActiveRunStatus(row.status)) return;
      if (row.statusPhrase === trimmed) return;
      options.db
        .update(runs)
        .set({ statusPhrase: trimmed })
        .where(eq(runs.id, runId))
        .run();
      options.emitRunUpdated(runId);
    },

    markRunBudgetExceeded(runId, message, budgetKind = null) {
      const now = nowMs();
      const result = options.db
        .update(runs)
        .set({
          status: "budget_exceeded",
          error: message,
          completedAt: now,
        })
        .where(and(eq(runs.id, runId), eq(runs.status, "running")))
        .run();
      if (result.changes > 0) {
        options.emitRunUpdated(runId);
        const row = options.getRunRow(runId);
        if (row && options.notifications) {
          options.notifications.track(
            options.notifications.notifyBudgetExceeded({
              runId,
              threadId: row.threadId,
              message,
            }),
          );
        }
        callbacks.emitRunTerminal(runId, {
          status: "budget_exceeded",
          budgetKind,
        });
      }
    },

    failRun(runId, message) {
      const now = nowMs();
      const result = options.db
        .update(runs)
        .set({ status: "failed", error: message, completedAt: now })
        .where(eq(runs.id, runId))
        .run();
      options.emitRunUpdated(runId);
      if (result.changes > 0) {
        options.approvals.cancelPendingProxyForRun?.(runId, now);
        options.runSteps.clear(runId);
        callbacks.emitRunTerminal(runId, { status: "failed" });
      }
    },

    closeActiveRuns(runIds) {
      const now = nowMs();
      const cancelledIds = cancelActiveRunsOnShutdown(options.db, now);
      const uniqueIds = new Set([...runIds, ...cancelledIds]);
      for (const runId of uniqueIds) {
        options.approvals.cancelPendingForRun(runId, now);
        options.sentinel.revokeRunProxyToken(runId);
      }
    },
  };
}
