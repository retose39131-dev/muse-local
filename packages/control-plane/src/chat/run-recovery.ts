import { and, inArray } from "drizzle-orm";
import { ACTIVITY_RUN_STATUSES } from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import {
  runs,
  runSteps,
  runSubagents,
  sentinelApprovals,
} from "../db/schema.js";

const ACTIVE_STEP_STATUSES = [
  "running",
  "waiting_approval",
  "waiting_takeover",
] as const;

/**
 * Reconciles orphaned active Runs (including queued / waiting_approval /
 * waiting_takeover), active steps, running subagents, and orphaned pending
 * approvals left behind by an unclean process exit or container restart.
 */
export function recoverInterruptedRuns(
  db: MuseDatabase,
  nowMs: number,
  reason = "Interrupted when Control Plane restarted",
): number {
  return db.transaction(() => {
    const staleRuns = db
      .select({ id: runs.id })
      .from(runs)
      .where(inArray(runs.status, [...ACTIVITY_RUN_STATUSES]))
      .all();
    const runIds = staleRuns.map((row) => row.id);

    if (runIds.length > 0) {
      db.update(runs)
        .set({ status: "cancelled", error: reason, completedAt: nowMs })
        .where(inArray(runs.id, runIds))
        .run();
      db.update(runSteps)
        .set({ status: "cancelled", completedAt: nowMs })
        .where(
          and(
            inArray(runSteps.runId, runIds),
            inArray(runSteps.status, [...ACTIVE_STEP_STATUSES]),
          ),
        )
        .run();
      db.update(runSubagents)
        .set({ status: "cancelled", completedAt: nowMs })
        .where(
          and(
            inArray(runSubagents.runId, runIds),
            inArray(runSubagents.status, ["running"]),
          ),
        )
        .run();
    }

    // Cancel any leftover pending approvals from dead pre-restart runs or
    // dropped proxy connections (runId === null or already-terminal runs).
    db.update(sentinelApprovals)
      .set({
        status: "cancelled",
        feedback: reason,
        decidedAt: nowMs,
      })
      .where(inArray(sentinelApprovals.status, ["pending"]))
      .run();

    return runIds.length;
  });
}

/**
 * Marks all active Runs (including queued Runs without an attached controller),
 * active steps, and running subagents cancelled in SQLite on graceful shutdown.
 */
export function cancelActiveRunsOnShutdown(
  db: MuseDatabase,
  nowMs: number,
  reason = "Control Plane stopped",
): string[] {
  return db.transaction(() => {
    const activeRuns = db
      .select({ id: runs.id })
      .from(runs)
      .where(inArray(runs.status, [...ACTIVITY_RUN_STATUSES]))
      .all();
    const runIds = activeRuns.map((row) => row.id);
    if (runIds.length === 0) return [];
    db.update(runs)
      .set({ status: "cancelled", error: reason, completedAt: nowMs })
      .where(inArray(runs.id, runIds))
      .run();
    db.update(runSteps)
      .set({ status: "cancelled", completedAt: nowMs })
      .where(
        and(
          inArray(runSteps.runId, runIds),
          inArray(runSteps.status, [...ACTIVE_STEP_STATUSES]),
        ),
      )
      .run();
    db.update(runSubagents)
      .set({ status: "cancelled", completedAt: nowMs })
      .where(
        and(
          inArray(runSubagents.runId, runIds),
          inArray(runSubagents.status, ["running"]),
        ),
      )
      .run();
    return runIds;
  });
}
