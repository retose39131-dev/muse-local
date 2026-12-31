import {
  EVENT_HOOK_FETCH_TOOL_NAME,
  formatSentinelReason,
  type EventHookDetectedItem,
} from "@muse/shared";
import { AppError } from "../errors.js";
import { formatEventHookSourceName } from "../sentinel/approval-provenance.js";
import {
  detectPromptInjection,
  type PromptInjectionDetection,
} from "../sentinel/prompt-injection.js";
import {
  formatEventHookNotifyMessage,
  formatEventHookTriggerPrompt,
} from "./baseline.js";
import { buildHookAction, toEventHookDto, type EventHookRow } from "./mapper.js";
import type { EventHookRunnerDeps } from "./runner-contract.js";
import {
  formatScriptHookNotifyMessage,
  formatScriptHookTriggerPrompt,
} from "./script-runner.js";

function isModelUnavailableError(error: unknown): boolean {
  if (!(error instanceof AppError)) return false;
  return (
    error.code === "MODEL_ROUTE_NOT_CONFIGURED" ||
    error.code === "PROVIDER_NOT_CONFIGURED" ||
    error.code === "NO_MODEL_CONFIGURED" ||
    error.status === 412
  );
}

function recordPromptInjectionAudit(
  deps: EventHookRunnerDeps,
  row: EventHookRow,
  injection: PromptInjectionDetection,
  runId: string | null,
  nowMs: number,
): void {
  const categories = injection.categories.join(", ");
  deps.sentinel.audit.append(
    buildHookAction(row),
    {
      effect: "ask",
      source: "security",
      policyId: null,
      policyName: null,
      reason: formatSentinelReason("prompt_injection_detected", {
        source: formatEventHookSourceName(row.name),
        categories,
      }),
      reasonCode: "prompt_injection_detected",
      reasonParams: {
        source: formatEventHookSourceName(row.name),
        categories,
      },
    },
    {
      threadId: row.threadId,
      runId,
      toolCallId: null,
      toolName: EVENT_HOOK_FETCH_TOOL_NAME,
      approvalId: null,
      createdAt: nowMs,
    },
  );
}

function dispatchNotify(
  deps: EventHookRunnerDeps,
  row: EventHookRow,
  newItems: readonly EventHookDetectedItem[],
  nowMs: number,
  context: {
    summary?: string | null;
    isScript: boolean;
    promptInjection: PromptInjectionDetection;
  },
): void {
  if (context.promptInjection.detected) {
    recordPromptInjectionAudit(deps, row, context.promptInjection, null, nowMs);
  }
  const content = context.isScript
    ? formatScriptHookNotifyMessage({
        hookName: row.name,
        summary: context.summary ?? null,
        newItems,
        promptInjection: context.promptInjection,
      })
    : formatEventHookNotifyMessage({
        hookName: row.name,
        url: row.url,
        newItems,
        promptInjection: context.promptInjection,
      });
  deps.orchestrator.appendMessageToThread({
    threadId: row.threadId,
    role: "assistant",
    content,
  });
  deps.notifications.track(
    deps.notifications.notifyRunCompleted({
      runId: null,
      threadId: row.threadId,
      summary: content.slice(0, 240),
      routineName: formatEventHookSourceName(row.name),
      runKind: "event_hook",
    }),
  );
}

export function dispatchTrigger(
  deps: EventHookRunnerDeps,
  row: EventHookRow,
  newItems: readonly EventHookDetectedItem[],
  nowMs: number,
  context: {
    summary?: string | null;
    isScript?: boolean;
    promptInjection?: PromptInjectionDetection;
  } = {},
): string | null {
  const mode = toEventHookDto(row).actionMode;
  const isScript = context.isScript === true || row.kind === "script";
  const injection =
    context.promptInjection ??
    detectPromptInjection(
      JSON.stringify({ summary: context.summary ?? null, items: newItems }),
    );
  if (mode === "run") {
    try {
      const prompt = isScript
        ? formatScriptHookTriggerPrompt({
            hookName: row.name,
            scriptPath: row.scriptPath ?? "script",
            url: row.url,
            instruction: row.instruction,
            summary: context.summary ?? null,
            newItems,
          })
        : formatEventHookTriggerPrompt({
            hookName: row.name,
            url: row.url,
            instruction: row.instruction,
            newItems,
          });
      const run = deps.orchestrator.startEventHookRun({
        eventHookId: row.id,
        hookName: row.name,
        threadId: row.threadId,
        content: prompt,
      });
      if (injection.detected) {
        deps.sentinel.markRunTainted(run.id, "prompt_injection_detected");
        recordPromptInjectionAudit(deps, row, injection, run.id, nowMs);
      }
      return run.id;
    } catch (error) {
      if (!isModelUnavailableError(error)) throw error;
    }
  }
  dispatchNotify(deps, row, newItems, nowMs, {
    summary: context.summary ?? null,
    isScript,
    promptInjection: injection,
  });
  return null;
}
