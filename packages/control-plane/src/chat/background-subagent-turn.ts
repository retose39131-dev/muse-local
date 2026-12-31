import type {
  LlmConversationMessage,
  LlmToolDescriptor,
} from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import { streamModelTurn, type ModelStreamTurn } from "./model-stream.js";
import { deriveModelStatusPhrase } from "./presentation.js";
import type { BackgroundSubagentRow } from "./background-subagent-store.js";
import type { BackgroundSubagentLoopDeps } from "./background-subagent-loop-contract.js";

const BACKGROUND_SUBAGENT_SYSTEM_PROMPT =
  "You are an isolated background Sub-agent inside Muse Local. Complete the assigned task using the permitted workspace, browser, web, or connector tools. Follow Sentinel policies strictly and return a clear, concise summary of your findings and results.";

export function buildBackgroundSubagentMessages(
  task: string,
): LlmConversationMessage[] {
  return [
    { role: "system", content: BACKGROUND_SUBAGENT_SYSTEM_PROMPT },
    { role: "user", content: task },
  ];
}

export type BackgroundModelRouteResolution =
  | { ok: true; route: ReturnType<ModelSettingsService["resolveRoute"]> }
  | { ok: false; message: string };

export function resolveBackgroundModelRoute(
  models: ModelSettingsService,
): BackgroundModelRouteResolution {
  try {
    return { ok: true, route: models.resolveRoute("reasoning") };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

export interface BackgroundModelTurnInput {
  row: BackgroundSubagentRow;
  workerRunId: string;
  route: ReturnType<ModelSettingsService["resolveRoute"]>;
  messages: readonly LlmConversationMessage[];
  descriptorList: LlmToolDescriptor[];
  controller: AbortController;
  isTimedOut: () => boolean;
  timeoutErrorMessage: string;
}

export type BackgroundModelTurnResult =
  | {
      status: "completed";
      turn: ModelStreamTurn;
      stepId: number;
      stepCompletedAt: number;
    }
  | {
      status: "failed" | "cancelled";
      summary: string | null;
      error: string;
    };

export async function runBackgroundModelTurn(
  deps: BackgroundSubagentLoopDeps,
  input: BackgroundModelTurnInput,
): Promise<BackgroundModelTurnResult> {
  const { row, workerRunId, route, controller } = input;
  const nowMs = () => deps.clock().getTime();
  const stepRow = deps.runSteps.insert({
    runId: workerRunId,
    kind: "model",
    status: "running",
    provider: route.provider,
    model: route.model,
    detail: null,
    subagentIndex: 1,
    subagentLabel: row.label,
    startedAt: nowMs(),
  });
  deps.runSteps.emit(stepRow);
  if (!deps.isClosed()) {
    deps.store.updateStatusPhrase(
      row.id,
      workerRunId,
      `${row.label}：${deriveModelStatusPhrase()}`,
      nowMs(),
    );
  }

  let turn: ModelStreamTurn;
  try {
    turn = await streamModelTurn({
      gateway: deps.gateway,
      request: {
        role: route.role,
        provider: route.provider,
        model: route.model,
        threadId: row.threadId,
        runId: workerRunId,
        routineId: null,
        step: deps.usage.countModelSteps(workerRunId),
        messages: [...input.messages],
        tools: input.descriptorList,
        signal: controller.signal,
      },
      signal: controller.signal,
      ...(deps.llmRetryPolicy ? { retryPolicy: deps.llmRetryPolicy } : {}),
    });
  } catch (error) {
    const timedOut = input.isTimedOut() && !deps.isClosed();
    const aborted =
      deps.isClosed() ||
      controller.signal.aborted ||
      (error instanceof Error && error.name === "AbortError");
    const message = timedOut
      ? input.timeoutErrorMessage
      : aborted
        ? "Background Sub-agent aborted"
        : error instanceof Error
          ? error.message
          : String(error);
    const failedStep = deps.runSteps.update(stepRow.id, {
      status: timedOut ? "failed" : aborted ? "cancelled" : "failed",
      error: timedOut ? message : aborted ? null : message,
      completedAt: nowMs(),
    });
    if (failedStep) deps.runSteps.emit(failedStep);
    return {
      status: timedOut ? "failed" : aborted ? "cancelled" : "failed",
      summary: timedOut || aborted ? null : message,
      error: message,
    };
  }

  return {
    status: "completed",
    turn,
    stepId: stepRow.id,
    stepCompletedAt: nowMs(),
  };
}
