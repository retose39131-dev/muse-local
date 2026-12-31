import type {
  BackgroundSubagentKind,
  BackgroundSubagentStatus,
} from "@muse/shared";
import type { AgentToolRegistry } from "../agent/tools.js";
import type { LlmGateway } from "../llm/gateway.js";
import type { LlmRetryPolicy } from "../llm/retry.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { SentinelService } from "../sentinel/service.js";
import type { UsageService } from "../usage/service.js";
import { performBackgroundSubagentHandoff } from "./background-subagent-handoff.js";
import { runBackgroundSubagentLoop } from "./background-subagent-loop.js";
import { deriveSubagentStatusPhrase } from "./presentation.js";
import type { RunStepLedger } from "./run-step-ledger.js";
import {
  clampBackgroundSummary,
  type BackgroundSubagentRow,
  type BackgroundSubagentStore,
} from "./background-subagent-store.js";
import type {
  BackgroundSubagentServiceOptions,
  QueuedSubagentJob,
} from "./background-subagent-service-contract.js";

export interface BackgroundSubagentJobExecutionDeps {
  clock: () => Date;
  models: ModelSettingsService;
  gateway: LlmGateway;
  usage: UsageService;
  tools: AgentToolRegistry;
  sentinel: SentinelService;
  runSteps: RunStepLedger;
  store: BackgroundSubagentStore;
  maxStepsPerSubagent: number;
  llmRetryPolicy?: Partial<LlmRetryPolicy>;
  onHandoffFollowupRun?: BackgroundSubagentServiceOptions["onHandoffFollowupRun"];
  onHandoffNotify?: BackgroundSubagentServiceOptions["onHandoffNotify"];
  isClosed: () => boolean;
  clearRunSteps: (workerRunId: string) => void;
  onJobSettled: (jobId: string) => void;
}

export async function executeBackgroundSubagentJob(
  deps: BackgroundSubagentJobExecutionDeps,
  job: QueuedSubagentJob,
  initialRow: BackgroundSubagentRow,
  workerRunId: string,
  controller: AbortController,
): Promise<void> {
  const nowMs = () => deps.clock().getTime();
  const startPhrase = deriveSubagentStatusPhrase(initialRow.label, initialRow.task);
  deps.store.startWorkerRun(initialRow, workerRunId, startPhrase, nowMs());

  const proxyAuth = deps.sentinel.issueRunProxyToken(workerRunId);
  if (initialRow.parentRunId) {
    for (const source of deps.sentinel.taint.sources(initialRow.parentRunId)) {
      deps.sentinel.taint.mark(workerRunId, source);
    }
  }

  let timedOut = false;
  const timeoutErrorMessage = `Background sub-agent timed out after ${job.timeoutMs}ms`;
  const timeoutTimer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(timeoutErrorMessage));
  }, job.timeoutMs);
  timeoutTimer.unref?.();

  let finalStatus: BackgroundSubagentStatus = "completed";
  let summary: string | null = null;
  let resultValue: unknown = null;
  let errorMessage: string | null = null;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;

  try {
    const kind = initialRow.kind as BackgroundSubagentKind;
    if (job.customRunner) {
      const output = await job.customRunner({
        id: initialRow.id,
        threadId: initialRow.threadId,
        parentRunId: initialRow.parentRunId,
        workerRunId,
        label: initialRow.label,
        task: initialRow.task,
        kind,
        signal: controller.signal,
        proxyAuth,
        updateStatusPhrase: (phrase) => {
          if (!deps.isClosed()) {
            deps.store.updateStatusPhrase(
              initialRow.id,
              workerRunId,
              phrase,
              nowMs(),
            );
          }
        },
      });
      if (timedOut && !deps.isClosed()) {
        finalStatus = "failed";
        errorMessage = timeoutErrorMessage;
      } else if (deps.isClosed() || controller.signal.aborted) {
        finalStatus = "cancelled";
        errorMessage = "Background Sub-agent aborted";
      } else {
        const currentWorkerRun = deps.store.getRunRow(workerRunId);
        finalStatus = "completed";
        summary = clampBackgroundSummary(output.summary ?? "");
        resultValue = output.result ?? null;
        totalInputTokens = Math.max(
          0,
          Math.round(output.inputTokens ?? currentWorkerRun?.inputTokens ?? 0),
        );
        totalOutputTokens = Math.max(
          0,
          Math.round(output.outputTokens ?? currentWorkerRun?.outputTokens ?? 0),
        );
      }
    } else {
      const outcome = await runBackgroundSubagentLoop(
        {
          clock: deps.clock,
          models: deps.models,
          gateway: deps.gateway,
          usage: deps.usage,
          tools: deps.tools,
          sentinel: deps.sentinel,
          runSteps: deps.runSteps,
          store: deps.store,
          maxStepsPerSubagent: deps.maxStepsPerSubagent,
          llmRetryPolicy: deps.llmRetryPolicy,
          isClosed: deps.isClosed,
        },
        {
          row: initialRow,
          workerRunId,
          controller,
          proxyAuth,
          isTimedOut: () => timedOut,
          timeoutErrorMessage,
        },
      );
      finalStatus = outcome.status;
      summary = outcome.summary;
      errorMessage = outcome.error;
      totalInputTokens = outcome.inputTokens;
      totalOutputTokens = outcome.outputTokens;
    }
  } catch (error) {
    if (timedOut && !deps.isClosed()) {
      finalStatus = "failed";
      summary = null;
      errorMessage = timeoutErrorMessage;
    } else if (
      deps.isClosed() ||
      controller.signal.aborted ||
      (error instanceof Error && error.name === "AbortError")
    ) {
      finalStatus = "cancelled";
      errorMessage = "Background Sub-agent aborted";
    } else {
      finalStatus = "failed";
      errorMessage = error instanceof Error ? error.message : String(error);
    }
  } finally {
    clearTimeout(timeoutTimer);
    deps.sentinel.revokeRunProxyToken(workerRunId);
    const finalPhrase =
      finalStatus === "completed"
        ? `${initialRow.label}：已完成`
        : finalStatus === "failed"
          ? `${initialRow.label}：执行失败`
          : `${initialRow.label}：已取消`;
    const finalizedDto = !deps.isClosed()
      ? deps.store.finalizeWorkerRun({
          id: job.id,
          workerRunId,
          status: finalStatus,
          statusPhrase: finalPhrase,
          summary,
          resultValue,
          error: errorMessage,
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
          completedAt: nowMs(),
        })
      : null;
    if (finalizedDto && !deps.isClosed() && finalizedDto.status !== "cancelled") {
      await performBackgroundSubagentHandoff({
        subagent: finalizedDto,
        workerRunId,
        sentinel: deps.sentinel,
        store: deps.store,
        nowMs,
        isClosed: deps.isClosed,
        onHandoffFollowupRun: deps.onHandoffFollowupRun,
        onHandoffNotify: deps.onHandoffNotify,
      });
    }
    deps.clearRunSteps(workerRunId);
    deps.onJobSettled(job.id);
  }
}
