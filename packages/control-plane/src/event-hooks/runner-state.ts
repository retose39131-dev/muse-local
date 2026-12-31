import { eq } from "drizzle-orm";
import type {
  EventHookCheckResponse,
  EventHookDto,
  EventHookEventDto,
} from "@muse/shared";
import { eventHookEvents, eventHooks } from "../db/schema.js";
import { toEventHookEventDto } from "./mapper.js";
import { computeFailureBackoffUntil } from "./runner-backoff.js";
import type {
  EventHookEventInput,
  EventHookRunnerDeps,
} from "./runner-contract.js";

export function recordHookEvent(
  deps: EventHookRunnerDeps,
  input: EventHookEventInput,
): EventHookEventDto {
  const inserted = deps.db
    .insert(eventHookEvents)
    .values({
      hookId: input.hookId,
      kind: input.kind,
      newItemCount: input.newItemCount ?? 0,
      items: JSON.stringify((input.items ?? []).slice(0, 20)),
      runId: input.runId ?? null,
      summary: input.summary ?? null,
      createdAt: deps.clock().getTime(),
    })
    .returning()
    .get();
  return toEventHookEventDto(inserted);
}

export function recordHookFailure(
  deps: EventHookRunnerDeps,
  hookId: string,
  fallbackDto: EventHookDto,
  error: unknown,
  nowMs: number,
): EventHookCheckResponse {
  const message = error instanceof Error ? error.message : String(error);
  const current = deps.getRow(hookId);
  if (!current) {
    return {
      hook: fallbackDto,
      outcome: "failed",
      baselineCount: fallbackDto.seenCount,
      newItems: [],
      runId: null,
      approvalId: null,
      error: message,
    };
  }
  const failures = current.consecutiveFailures + 1;
  const shouldPause = current.enabled && failures >= current.failureThreshold;
  const backoffUntil = computeFailureBackoffUntil(nowMs, failures);
  deps.db
    .update(eventHooks)
    .set({
      consecutiveFailures: failures,
      backoffUntil,
      enabled: shouldPause ? false : current.enabled,
      pausedReason: shouldPause
        ? "consecutive_failures"
        : current.pausedReason,
      pendingApprovalId: null,
      lastCheckedAt: nowMs,
      lastStatus: "failed",
      lastError: message,
      updatedAt: nowMs,
    })
    .where(eq(eventHooks.id, current.id))
    .run();
  recordHookEvent(deps, {
    hookId: current.id,
    kind: "failed",
    summary: message,
  });
  const hook = deps.broadcastUpdated(deps.requireRow(current.id));
  if (shouldPause) {
    deps.notifications.track(
      deps.notifications.notifyRoutinePaused({
        routineId: current.id,
        routineName: current.name,
        threadId: current.threadId,
        reason: "consecutive_failures",
        message: `Event Hook failed ${failures} consecutive times: ${message}`,
        sourceKind: "event_hook",
      }),
    );
  }
  return {
    hook,
    outcome: "failed",
    baselineCount: hook.seenCount,
    newItems: [],
    runId: null,
    approvalId: null,
    error: message,
  };
}
