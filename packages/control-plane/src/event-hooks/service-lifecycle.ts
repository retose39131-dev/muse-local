import { eq } from "drizzle-orm";
import type { EventHookDto, EventHookPauseReason } from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { eventHooks, runs } from "../db/schema.js";
import type { RealtimeHub } from "../realtime/hub.js";
import {
  computeNextRunAt,
  resolveRoutineTimezone,
} from "../routines/routine-schedule-time.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { SentinelService } from "../sentinel/service.js";
import type { Vault } from "../vault/vault.js";
import { toEventHookDto, type EventHookRow } from "./mapper.js";
import { cleanupScriptHookStateFile } from "./script-runner.js";
import {
  VAULT_EVENT_HOOK_SCOPE,
  vaultHeadersName,
} from "./service-headers.js";
import { requireEventHookRow } from "./service-queries.js";

export interface EventHookLifecycleDeps {
  db: MuseDatabase;
  vault: Vault;
  sentinel: SentinelService;
  realtime: RealtimeHub;
  sandboxClient?: SandboxClientLike;
  clock: () => Date;
  getOwnerTimezone: () => string;
  broadcastUpdated: (row: EventHookRow) => EventHookDto;
}

export function cancelPendingEventHookApproval(
  sentinel: SentinelService,
  realtime: RealtimeHub,
  approvalId: string | null,
  nowMs: number,
): void {
  if (!approvalId) return;
  const cancelled = sentinel.approvals.cancel(approvalId, nowMs);
  if (cancelled && cancelled.status === "cancelled") {
    realtime.broadcast({
      type: "approval.updated",
      threadId: cancelled.threadId,
      runId: cancelled.runId,
      approval: cancelled,
    });
  }
}

export function deleteEventHook(
  deps: EventHookLifecycleDeps,
  id: string,
): void {
  const existing = requireEventHookRow(deps.db, id);
  const pendingId = existing.pendingApprovalId;
  deps.db
    .update(runs)
    .set({ eventHookId: null })
    .where(eq(runs.eventHookId, id))
    .run();
  deps.db.delete(eventHooks).where(eq(eventHooks.id, id)).run();
  deps.vault.deleteSecret(VAULT_EVENT_HOOK_SCOPE, vaultHeadersName(id));
  cancelPendingEventHookApproval(
    deps.sentinel,
    deps.realtime,
    pendingId,
    deps.clock().getTime(),
  );
  cleanupScriptHookStateFile(deps.sandboxClient, id);
  deps.realtime.broadcast({ type: "event_hook.deleted", hookId: id });
}

export function deleteAllEventHooks(deps: EventHookLifecycleDeps): void {
  const all = deps.db.select().from(eventHooks).all();
  for (const row of all) {
    deleteEventHook(deps, row.id);
  }
}

export function enableEventHook(
  deps: EventHookLifecycleDeps,
  id: string,
): EventHookDto {
  const existing = requireEventHookRow(deps.db, id);
  const now = deps.clock();
  const nextCheckAt = computeNextRunAt(
    existing.cronExpression,
    now,
    resolveRoutineTimezone(existing.timezone, deps.getOwnerTimezone()),
  );
  deps.db
    .update(eventHooks)
    .set({
      enabled: true,
      consecutiveFailures: 0,
      pausedReason: null,
      backoffUntil: null,
      lastError: null,
      nextCheckAt,
      updatedAt: now.getTime(),
    })
    .where(eq(eventHooks.id, id))
    .run();
  return deps.broadcastUpdated(requireEventHookRow(deps.db, id));
}

export function pauseEventHook(
  deps: EventHookLifecycleDeps,
  id: string,
  reason: EventHookPauseReason,
): EventHookDto {
  const existing = requireEventHookRow(deps.db, id);
  const pendingId = existing.pendingApprovalId;
  const nowMs = deps.clock().getTime();
  deps.db
    .update(eventHooks)
    .set({
      enabled: false,
      pausedReason: reason,
      pendingApprovalId: null,
      updatedAt: nowMs,
    })
    .where(eq(eventHooks.id, id))
    .run();
  cancelPendingEventHookApproval(deps.sentinel, deps.realtime, pendingId, nowMs);
  return deps.broadcastUpdated(requireEventHookRow(deps.db, id));
}
