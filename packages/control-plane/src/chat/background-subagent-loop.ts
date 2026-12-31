import type { LlmConversationMessage } from "../llm/gateway.js";
import { buildModelStepDetail } from "./run-model.js";
import { executeBackgroundToolCall, resolveAllowedTools } from "./background-subagent-tool-step.js";
import {
  buildBackgroundSubagentMessages,
  resolveBackgroundModelRoute,
  runBackgroundModelTurn,
} from "./background-subagent-turn.js";
import { clampBackgroundSummary } from "./background-subagent-store.js";
import type {
  BackgroundSubagentLoopDeps,
  BackgroundSubagentLoopInput,
  BackgroundSubagentLoopOutcome,
} from "./background-subagent-loop-contract.js";

export type {
  BackgroundSubagentLoopDeps,
  BackgroundSubagentLoopInput,
  BackgroundSubagentLoopOutcome,
} from "./background-subagent-loop-contract.js";

/**
 * Isolated LLM + Sentinel-governed tool loop for a detached background
 * Sub-agent Run. Records steps with `subagentIndex: 1` so foreground Thread
 * `/status` contextUsed accounting is never clobbered by worker prompts.
 */
export async function runBackgroundSubagentLoop(
  deps: BackgroundSubagentLoopDeps,
  input: BackgroundSubagentLoopInput,
): Promise<BackgroundSubagentLoopOutcome> {
  const { row, workerRunId, controller, proxyAuth, isTimedOut, timeoutErrorMessage } = input;
  const nowMs = () => deps.clock().getTime();
  const allowedTools = resolveAllowedTools(deps.tools);
  const descriptorList = deps.tools
    .descriptors()
    .filter((descriptor) => allowedTools.has(descriptor.name));

  const localMessages = buildBackgroundSubagentMessages(row.task);

  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let stepsUsed = 0;

  const abortedOutcome = (): BackgroundSubagentLoopOutcome =>
    isTimedOut() && !deps.isClosed()
      ? {
          status: "failed",
          summary: null,
          error: timeoutErrorMessage,
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
        }
      : {
          status: "cancelled",
          summary: null,
          error: "Background Sub-agent aborted",
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
        };

  while (true) {
    if (deps.isClosed() || controller.signal.aborted) {
      return abortedOutcome();
    }

    if (stepsUsed >= deps.maxStepsPerSubagent) {
      const message = `Background Sub-agent exceeded maximum step limit (${deps.maxStepsPerSubagent})`;
      return {
        status: "failed",
        summary: message,
        error: message,
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
      };
    }

    const budget = deps.usage.evaluateRunBudget(workerRunId, deps.clock());
    if (budget.exceeded) {
      const message = budget.message ?? "Run budget limit reached";
      return {
        status: "failed",
        summary: message,
        error: message,
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
      };
    }

    const routeResult = resolveBackgroundModelRoute(deps.models);
    if (!routeResult.ok) {
      return {
        status: "failed",
        summary: routeResult.message,
        error: routeResult.message,
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
      };
    }

    const turnResult = await runBackgroundModelTurn(deps, {
      row,
      workerRunId,
      route: routeResult.route,
      messages: localMessages,
      descriptorList,
      controller,
      isTimedOut,
      timeoutErrorMessage,
    });
    if (turnResult.status !== "completed") {
      return {
        status: turnResult.status,
        summary: turnResult.summary,
        error: turnResult.error,
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
      };
    }

    const { turn, stepId, stepCompletedAt } = turnResult;
    stepsUsed += 1;
    deps.usage.record({
      provider: routeResult.route.provider,
      model: routeResult.route.model,
      role: routeResult.route.role,
      threadId: row.threadId,
      runId: workerRunId,
      routineId: null,
      inputTokens: turn.inputTokens,
      outputTokens: turn.outputTokens,
      createdAt: stepCompletedAt,
    });
    totalInputTokens += turn.inputTokens;
    totalOutputTokens += turn.outputTokens;

    const completedStep = deps.runSteps.update(stepId, {
      status: "completed",
      detail: buildModelStepDetail(turn.reasoning, turn.content, turn.toolCalls),
      inputTokens: turn.inputTokens,
      outputTokens: turn.outputTokens,
      completedAt: stepCompletedAt,
    });
    if (completedStep) deps.runSteps.emit(completedStep);

    deps.store.updateTokens(
      row.id,
      workerRunId,
      totalInputTokens,
      totalOutputTokens,
      stepCompletedAt,
    );

    const assistantTurn: LlmConversationMessage = {
      role: "assistant",
      content: turn.content,
      ...(turn.toolCalls.length > 0 ? { toolCalls: turn.toolCalls } : {}),
    };
    localMessages.push(assistantTurn);

    if (turn.toolCalls.length > 0) {
      for (const call of turn.toolCalls) {
        if (deps.isClosed() || controller.signal.aborted) {
          return abortedOutcome();
        }
        try {
          const toolMessage = await executeBackgroundToolCall(deps, {
            subagentId: row.id,
            label: row.label,
            threadId: row.threadId,
            workerRunId,
            call,
            allowedTools,
            controller,
            proxyAuth,
            isTimedOut,
            timeoutErrorMessage,
          });
          localMessages.push(toolMessage);
        } catch (error) {
          if (deps.isClosed() || controller.signal.aborted) {
            return abortedOutcome();
          }
          const message = error instanceof Error ? error.message : String(error);
          localMessages.push({
            role: "tool",
            toolCallId: call.id,
            toolName: call.name,
            content: JSON.stringify({ error: message }),
          });
        }
      }
      continue;
    }

    return {
      status: "completed",
      summary: clampBackgroundSummary(turn.content),
      error: null,
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
    };
  }
}
