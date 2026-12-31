import { eq } from "drizzle-orm";
import type { EventHookCheckResponse } from "@muse/shared";
import { eventHooks } from "../db/schema.js";
import { toEventHookDto, type EventHookRow } from "./mapper.js";
import { computeRetryAfterBackoffUntil } from "./runner-backoff.js";
import type {
  EventHookCheckOptions,
  EventHookRunnerDeps,
} from "./runner-contract.js";
import { dispatchTrigger } from "./runner-delivery.js";
import { recordHookEvent, recordHookFailure } from "./runner-state.js";
import {
  cleanupScriptHookStateFile,
  executeScriptEventHook,
  scriptHookStatePath,
} from "./script-runner.js";

export async function executeScriptHookCheck(
  deps: EventHookRunnerDeps,
  row: EventHookRow,
  options: EventHookCheckOptions,
): Promise<EventHookCheckResponse> {
  const initialDto = toEventHookDto(row);
  try {
    const result = await executeScriptEventHook({
      row,
      dryRun: false,
      sandboxClient: deps.sandboxClient,
      sentinel: deps.sentinel,
      signal: options.signal,
    });
    const nowMs = deps.clock().getTime();
    const latest = deps.getRow(row.id);
    if (!latest) {
      cleanupScriptHookStateFile(deps.sandboxClient, row.id);
      return {
        hook: initialDto,
        outcome: "no_change",
        baselineCount: initialDto.seenCount,
        newItems: [],
        runId: null,
        approvalId: null,
        error: null,
      };
    }
    if (
      latest.kind !== "script" ||
      latest.scriptPath !== row.scriptPath ||
      latest.scriptCommand !== row.scriptCommand ||
      (row.baselineStatus === "seeded" && latest.baselineStatus === "unseeded")
    ) {
      if (
        latest.scriptPath !== row.scriptPath ||
        (row.baselineStatus === "seeded" && latest.baselineStatus === "unseeded")
      ) {
        cleanupScriptHookStateFile(deps.sandboxClient, row.id);
      }
      const dto = toEventHookDto(latest);
      return {
        hook: dto,
        outcome: "no_change",
        baselineCount: dto.seenCount,
        newItems: [],
        runId: null,
        approvalId: null,
        error: null,
      };
    }

    if (result.stateSerialized !== null && deps.sandboxClient) {
      const statePath = scriptHookStatePath(latest.id);
      if (statePath) {
        await deps.sandboxClient.writeFile(
          statePath,
          result.stateSerialized,
          { signal: options.signal },
        );
      }
    }

    const nextBackoffUntil = computeRetryAfterBackoffUntil(
      nowMs,
      result.retryAfterSeconds,
    );
    const nextSnapshot =
      result.state !== undefined
        ? JSON.stringify(result.state)
        : result.summary !== null
          ? JSON.stringify(result.summary)
          : latest.lastSnapshot;

    if (result.decision === "silent") {
      deps.db
        .update(eventHooks)
        .set({
          baselineStatus: "seeded",
          lastSnapshot: nextSnapshot,
          consecutiveFailures: 0,
          pendingApprovalId: null,
          backoffUntil: nextBackoffUntil,
          lastCheckedAt: nowMs,
          lastStatus: "no_change",
          lastError: null,
          updatedAt: nowMs,
        })
        .where(eq(eventHooks.id, latest.id))
        .run();
      const hook = deps.broadcastUpdated(deps.requireRow(latest.id));
      return {
        hook,
        outcome: "no_change",
        baselineCount: hook.seenCount,
        newItems: [],
        runId: null,
        approvalId: null,
        error: null,
      };
    }

    const runId = dispatchTrigger(deps, latest, result.items, nowMs, {
      summary: result.summary,
      isScript: true,
      promptInjection: result.promptInjection,
    });
    const disableNow = latest.disableAfterRun === true;
    deps.db
      .update(eventHooks)
      .set({
        baselineStatus: "seeded",
        lastSnapshot: nextSnapshot,
        consecutiveFailures: 0,
        pendingApprovalId: null,
        backoffUntil: disableNow ? null : nextBackoffUntil,
        triggerCount: latest.triggerCount + 1,
        lastCheckedAt: nowMs,
        lastTriggeredAt: nowMs,
        lastRunId: runId,
        lastStatus: "triggered",
        lastError: null,
        ...(disableNow
          ? { enabled: false, pausedReason: "completed" as const }
          : {}),
        updatedAt: nowMs,
      })
      .where(eq(eventHooks.id, latest.id))
      .run();
    const summary =
      result.summary ??
      (result.items
        .slice(0, 3)
        .map((item) => item.title ?? item.id)
        .join(", ") || null);
    const event = recordHookEvent(deps, {
      hookId: latest.id,
      kind: "triggered",
      newItemCount: result.items.length,
      items: result.items,
      runId,
      summary,
    });
    const hook = deps.broadcastUpdated(deps.requireRow(latest.id));
    deps.realtime.broadcast({ type: "event_hook.triggered", hook, event });
    return {
      hook,
      outcome: "triggered",
      baselineCount: hook.seenCount,
      newItems: result.items,
      runId,
      approvalId: null,
      error: null,
    };
  } catch (error) {
    return recordHookFailure(
      deps,
      row.id,
      initialDto,
      error,
      deps.clock().getTime(),
    );
  }
}
