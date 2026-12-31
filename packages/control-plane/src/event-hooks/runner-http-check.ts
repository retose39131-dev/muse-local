import { eq } from "drizzle-orm";
import type { EventHookCheckResponse } from "@muse/shared";
import { eventHooks } from "../db/schema.js";
import { formatEventHookSourceName } from "../sentinel/approval-provenance.js";
import { diffBaseline } from "./baseline.js";
import { extractFromResponse } from "./extractor.js";
import { fetchEventHookEndpoint } from "./fetcher.js";
import { parseSeenIds, toEventHookDto, type EventHookRow } from "./mapper.js";
import type {
  EventHookCheckOptions,
  EventHookRunnerDeps,
} from "./runner-contract.js";
import { dispatchTrigger } from "./runner-delivery.js";
import { recordHookEvent, recordHookFailure } from "./runner-state.js";

export async function executeFetchAndDiffCheck(
  deps: EventHookRunnerDeps,
  row: EventHookRow,
  options: EventHookCheckOptions,
): Promise<EventHookCheckResponse> {
  const initialDto = toEventHookDto(row);
  try {
    const fetched = await fetchEventHookEndpoint({
      hookId: row.id,
      hookSourceName: formatEventHookSourceName(row.name),
      url: row.url,
      method: initialDto.method,
      headers: deps.readHookHeaders(row.id),
      body: row.body,
      sentinel: deps.sentinel,
      fetchFn: deps.fetchFn,
      threadId: row.threadId,
      runId: options.runId ?? null,
      signal: options.signal,
    });
    const nowMs = deps.clock().getTime();
    const latest = deps.getRow(row.id);
    if (!latest) {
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
    // Discard stale fetch result if URL changed or baseline was reset mid-flight.
    if (
      latest.url !== row.url ||
      (row.baselineStatus === "seeded" && latest.baselineStatus === "unseeded")
    ) {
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

    const latestDto = toEventHookDto(latest);
    const extracted = extractFromResponse(
      {
        url: latest.url,
        extractMode: latestDto.extractMode,
        itemsPath: latest.itemsPath,
        idField: latest.idField,
        titleField: latest.titleField,
        urlField: latest.urlField,
        urlTemplate: latest.urlTemplate,
        summaryField: latest.summaryField,
        regexMatch: latest.regexMatch,
      },
      fetched.body,
      fetched.contentType,
    );
    const diff = diffBaseline(
      {
        baselineStatus: latestDto.baselineStatus,
        seenIds: parseSeenIds(latest.seenIds),
        lastDigest: latest.lastDigest,
      },
      extracted,
      latest.seedOnFirstRun,
    );
    if (diff.outcome === "baseline_seeded") {
      deps.db
        .update(eventHooks)
        .set({
          baselineStatus: "seeded",
          seenIds: JSON.stringify(diff.nextSeenIds),
          lastDigest: diff.nextDigest,
          lastSnapshot: JSON.stringify(diff.nextSnapshot),
          consecutiveFailures: 0,
          backoffUntil: null,
          pendingApprovalId: null,
          lastCheckedAt: nowMs,
          lastStatus: "baseline_seeded",
          lastError: null,
          updatedAt: nowMs,
        })
        .where(eq(eventHooks.id, latest.id))
        .run();
      recordHookEvent(deps, {
        hookId: latest.id,
        kind: "baseline_seeded",
        newItemCount: diff.baselineCount,
        summary: null,
      });
      const hook = deps.broadcastUpdated(deps.requireRow(latest.id));
      return {
        hook,
        outcome: "baseline_seeded",
        baselineCount: diff.baselineCount,
        newItems: [],
        runId: null,
        approvalId: null,
        error: null,
      };
    }
    if (diff.outcome === "no_change") {
      deps.db
        .update(eventHooks)
        .set({
          consecutiveFailures: 0,
          backoffUntil: null,
          pendingApprovalId: null,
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
        baselineCount: diff.baselineCount,
        newItems: [],
        runId: null,
        approvalId: null,
        error: null,
      };
    }

    const runId = dispatchTrigger(deps, latest, diff.newItems, nowMs);
    const disableNow = latest.disableAfterRun === true;
    deps.db
      .update(eventHooks)
      .set({
        baselineStatus: "seeded",
        seenIds: JSON.stringify(diff.nextSeenIds),
        lastDigest: diff.nextDigest,
        lastSnapshot: JSON.stringify(diff.nextSnapshot),
        consecutiveFailures: 0,
        backoffUntil: null,
        pendingApprovalId: null,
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
    const summary = diff.newItems
      .slice(0, 3)
      .map((item) => item.title ?? item.id)
      .join(", ");
    const event = recordHookEvent(deps, {
      hookId: latest.id,
      kind: "triggered",
      newItemCount: diff.newItems.length,
      items: diff.newItems,
      runId,
      summary,
    });
    const hook = deps.broadcastUpdated(deps.requireRow(latest.id));
    deps.realtime.broadcast({ type: "event_hook.triggered", hook, event });
    return {
      hook,
      outcome: "triggered",
      baselineCount: diff.baselineCount,
      newItems: diff.newItems,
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
