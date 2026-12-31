import type {
  EventHookDryRunResponse,
  EventHookDto,
} from "@muse/shared";
import { formatEventHookSourceName } from "../sentinel/approval-provenance.js";
import { diffBaseline } from "./baseline.js";
import { extractFromResponse } from "./extractor.js";
import { fetchEventHookEndpoint } from "./fetcher.js";
import { parseSeenIds, type EventHookRow } from "./mapper.js";
import type {
  EventHookCheckOptions,
  EventHookRunnerDeps,
} from "./runner-contract.js";
import {
  executeScriptEventHook,
  ScriptHookExecutionError,
} from "./script-runner.js";

export async function executeScriptDryRun(
  deps: EventHookRunnerDeps,
  row: EventHookRow,
  hookDto: EventHookDto,
  options: EventHookCheckOptions,
): Promise<EventHookDryRunResponse> {
  try {
    const result = await executeScriptEventHook({
      row,
      dryRun: true,
      sandboxClient: deps.sandboxClient,
      sentinel: deps.sentinel,
      signal: options.signal,
    });
    const isWake = result.decision === "wake";
    return {
      hook: hookDto,
      dryRun: true,
      decision: result.decision,
      outcome: isWake ? "triggered" : "no_change",
      baselineCount: hookDto.seenCount,
      items: result.items,
      newItems: isWake ? result.items : [],
      summary: result.summary,
      stdout: result.stdout,
      stderr: result.stderr,
      ...(result.statePreview !== undefined
        ? { statePreview: result.statePreview }
        : {}),
      error: null,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof ScriptHookExecutionError) {
      return {
        hook: hookDto,
        dryRun: true,
        decision: "failed",
        outcome: "failed",
        baselineCount: hookDto.seenCount,
        items: [],
        newItems: [],
        summary: null,
        stdout: error.stdout,
        stderr: error.stderr,
        ...(error.statePreview !== undefined
          ? { statePreview: error.statePreview }
          : {}),
        error: message,
      };
    }
    return {
      hook: hookDto,
      dryRun: true,
      decision: "failed",
      outcome: "failed",
      baselineCount: hookDto.seenCount,
      items: [],
      newItems: [],
      summary: null,
      stdout: null,
      stderr: null,
      error: message,
    };
  }
}

export async function executeHttpDryRun(
  deps: EventHookRunnerDeps,
  row: EventHookRow,
  hookDto: EventHookDto,
  options: EventHookCheckOptions,
): Promise<EventHookDryRunResponse> {
  try {
    const fetched = await fetchEventHookEndpoint({
      hookId: row.id,
      hookSourceName: formatEventHookSourceName(row.name),
      url: row.url,
      method: hookDto.method,
      headers: deps.readHookHeaders(row.id),
      body: row.body,
      sentinel: deps.sentinel,
      fetchFn: deps.fetchFn,
      threadId: row.threadId,
      runId: options.runId ?? null,
      recordAudit: false,
      signal: options.signal,
    });
    const extracted = extractFromResponse(
      {
        url: row.url,
        extractMode: hookDto.extractMode,
        itemsPath: row.itemsPath,
        idField: row.idField,
        titleField: row.titleField,
        urlField: row.urlField,
        urlTemplate: row.urlTemplate,
        summaryField: row.summaryField,
        regexMatch: row.regexMatch,
      },
      fetched.body,
      fetched.contentType,
    );
    const diff = diffBaseline(
      {
        baselineStatus: hookDto.baselineStatus,
        seenIds: parseSeenIds(row.seenIds),
        lastDigest: row.lastDigest,
      },
      extracted,
      row.seedOnFirstRun,
    );
    const allItems =
      extracted.kind === "items" ? extracted.items : [extracted.item];
    if (diff.outcome === "baseline_seeded") {
      return {
        hook: hookDto,
        dryRun: true,
        decision: "baseline_seeded",
        outcome: "baseline_seeded",
        baselineCount: diff.baselineCount,
        items: allItems,
        newItems: [],
        summary: `Would seed baseline with ${diff.baselineCount} item(s)`,
        error: null,
      };
    }
    if (diff.outcome === "no_change") {
      return {
        hook: hookDto,
        dryRun: true,
        decision: "silent",
        outcome: "no_change",
        baselineCount: diff.baselineCount,
        items: allItems,
        newItems: [],
        summary: null,
        error: null,
      };
    }
    const summary =
      diff.newItems
        .slice(0, 3)
        .map((item) => item.title ?? item.id)
        .join(", ") || null;
    return {
      hook: hookDto,
      dryRun: true,
      decision: "wake",
      outcome: "triggered",
      baselineCount: diff.baselineCount,
      items: allItems,
      newItems: diff.newItems,
      summary,
      error: null,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      hook: hookDto,
      dryRun: true,
      decision: "failed",
      outcome: "failed",
      baselineCount: hookDto.seenCount,
      items: [],
      newItems: [],
      summary: null,
      error: message,
    };
  }
}
