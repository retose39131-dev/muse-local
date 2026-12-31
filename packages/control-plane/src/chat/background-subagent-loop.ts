import type {
  BackgroundSubagentStatus,
  SandboxProxyAuth,
} from "@muse/shared";
import { ToolExecutionError, type AgentToolRegistry } from "../agent/tools.js";
import type {
  LlmConversationMessage,
  LlmGateway,
  LlmToolCall,
} from "../llm/gateway.js";
import type { LlmRetryPolicy } from "../llm/retry.js";
import type { ModelSettingsService } from "../llm/settings.js";
import {
  detectPromptInjection,
  isUntrustedOutputTool,
  wrapUntrustedToolOutput,
} from "../sentinel/prompt-injection.js";
import type { SentinelService } from "../sentinel/service.js";
import { classifyTaintSource } from "../sentinel/taint.js";
import type { UsageService } from "../usage/service.js";
import { streamModelTurn } from "./model-stream.js";
import {
  deriveModelStatusPhrase,
  deriveToolStatusPhrase,
} from "./presentation.js";
import {
  buildModelStepDetail,
  clampStoredOutput,
  normalizeArguments,
  serializeToolResult,
  toolStepDetail,
} from "./run-model.js";
import type { RunStepLedger } from "./run-step-ledger.js";
import { subagentAllowedToolNames } from "./subagent-policy.js";
import { recordBackgroundPromptInjectionAudit } from "./background-subagent-handoff.js";
import {
  BACKGROUND_SUBAGENT_DENIED_TOOLS,
  clampBackgroundSummary,
  type BackgroundSubagentRow,
  type BackgroundSubagentStore,
} from "./background-subagent-store.js";

export interface BackgroundSubagentLoopDeps {
  clock: () => Date;
  models: ModelSettingsService;
  gateway: LlmGateway;
  usage: UsageService;
  tools: AgentToolRegistry;
  sentinel: SentinelService;
  runSteps: Pick<RunStepLedger, "insert" | "update" | "emit">;
  store: Pick<BackgroundSubagentStore, "updateStatusPhrase" | "updateTokens">;
  maxStepsPerSubagent: number;
  llmRetryPolicy?: Partial<LlmRetryPolicy>;
  isClosed: () => boolean;
}

export interface BackgroundSubagentLoopInput {
  row: BackgroundSubagentRow;
  workerRunId: string;
  controller: AbortController;
  proxyAuth: SandboxProxyAuth;
  isTimedOut: () => boolean;
  timeoutErrorMessage: string;
}

export interface BackgroundSubagentLoopOutcome {
  status: BackgroundSubagentStatus;
  summary: string | null;
  error: string | null;
  inputTokens: number;
  outputTokens: number;
}

function resolveAllowedTools(tools: AgentToolRegistry): Set<string> {
  const allowed = subagentAllowedToolNames(tools);
  for (const denied of BACKGROUND_SUBAGENT_DENIED_TOOLS) {
    allowed.delete(denied);
  }
  return allowed;
}

async function executeBackgroundToolCall(
  deps: BackgroundSubagentLoopDeps,
  input: {
    subagentId: string;
    label: string;
    threadId: string;
    workerRunId: string;
    call: LlmToolCall;
    allowedTools: ReadonlySet<string>;
    controller: AbortController;
    proxyAuth: SandboxProxyAuth;
    isTimedOut: () => boolean;
    timeoutErrorMessage: string;
  },
): Promise<LlmConversationMessage> {
  const {
    subagentId,
    label,
    threadId,
    workerRunId,
    call,
    allowedTools,
    controller,
    proxyAuth,
  } = input;
  const nowMs = () => deps.clock().getTime();
  const rawParams = normalizeArguments(call.arguments);
  const tool = deps.tools.get(call.name);
  const toolStep = deps.runSteps.insert({
    runId: workerRunId,
    kind: "tool",
    status: "running",
    provider: null,
    model: null,
    toolName: call.name,
    detail: toolStepDetail(call.name, rawParams, tool),
    output: null,
    subagentIndex: 1,
    subagentLabel: label,
    startedAt: nowMs(),
  });
  deps.runSteps.emit(toolStep);
  if (!deps.isClosed()) {
    deps.store.updateStatusPhrase(
      subagentId,
      workerRunId,
      `${label}：${deriveToolStatusPhrase(call.name)}`,
      nowMs(),
    );
  }

  const failStep = (
    status: "failed" | "denied",
    errorMessage: string,
    payload: Record<string, unknown>,
    output: string | null = null,
  ): LlmConversationMessage => {
    const updated = deps.runSteps.update(toolStep.id, {
      status,
      error: errorMessage,
      output: output ? clampStoredOutput(output) : null,
      completedAt: nowMs(),
    });
    if (updated) deps.runSteps.emit(updated);
    return {
      role: "tool",
      toolCallId: call.id,
      toolName: call.name,
      content: JSON.stringify(payload),
    };
  };

  if (
    BACKGROUND_SUBAGENT_DENIED_TOOLS.has(call.name) ||
    !allowedTools.has(call.name)
  ) {
    const reason = `Tool ${call.name} is not permitted for background Sub-agents`;
    return failStep("denied", reason, { error: reason, decision: "deny" });
  }

  if (!tool) {
    const reason = `Unknown tool: ${call.name}`;
    return failStep("failed", reason, { error: reason });
  }

  const validation = deps.tools.validate(call.name, rawParams);
  if (!validation.ok) {
    const reason = `Invalid tool arguments: ${validation.issues
      .map((issue) => `${issue.path} ${issue.message}`)
      .join("; ")}`;
    return failStep("failed", reason, {
      error: "Invalid tool arguments",
      issues: validation.issues,
    });
  }

  const params = validation.data;
  const action = tool.buildAction(params);
  const taintRecord = deps.sentinel.taint.record(workerRunId);
  const runTaintSources = taintRecord?.sources ?? [];
  const runTainted = runTaintSources.length > 0;
  const decision = deps.sentinel.evaluate(action, {
    runId: workerRunId,
    runTainted,
    runTaintSources,
  });
  deps.sentinel.audit.append(action, decision, {
    threadId,
    runId: workerRunId,
    toolCallId: call.id,
    toolName: call.name,
    approvalId: null,
    createdAt: nowMs(),
  });

  if (decision.effect !== "allow") {
    const reasonText =
      decision.effect === "ask"
        ? `Sentinel requires approval for ${call.name}: ${decision.reason}`
        : `Sentinel blocked ${call.name}: ${decision.reason}`;
    return failStep("denied", decision.reason, {
      error: reasonText,
      decision: decision.effect,
      policy: decision.policyName,
    });
  }

  try {
    const result = await tool.execute(params, {
      runId: workerRunId,
      threadId,
      toolCallId: call.id,
      signal: controller.signal,
      proxyAuth,
    });
    try {
      const taintSource = classifyTaintSource(action);
      if (taintSource) {
        deps.sentinel.markRunTainted(workerRunId, taintSource);
      }
    } catch {
      // Taint marking must never break a completed tool result.
    }
    let serialized = serializeToolResult(result);
    if (isUntrustedOutputTool(call.name)) {
      const detection = detectPromptInjection(serialized);
      if (detection.detected) {
        recordBackgroundPromptInjectionAudit({
          sentinel: deps.sentinel,
          nowMs,
          threadId,
          workerRunId,
          toolCallId: call.id,
          toolName: call.name,
          action,
          sourceLabel: call.name,
          detection,
        });
        serialized = wrapUntrustedToolOutput({
          toolName: call.name,
          content: serialized,
          detection,
        });
      }
    }
    const completedStep = deps.runSteps.update(toolStep.id, {
      status: "completed",
      detail: toolStepDetail(call.name, params, tool, result),
      output: clampStoredOutput(serialized),
      completedAt: nowMs(),
    });
    if (completedStep) deps.runSteps.emit(completedStep);
    return {
      role: "tool",
      toolCallId: call.id,
      toolName: call.name,
      content: serialized,
    };
  } catch (error) {
    if (controller.signal.aborted) {
      const timedOut = input.isTimedOut() && !deps.isClosed();
      const stopped = deps.runSteps.update(toolStep.id, {
        status: timedOut ? "failed" : "cancelled",
        error: timedOut ? input.timeoutErrorMessage : null,
        completedAt: nowMs(),
      });
      if (stopped) deps.runSteps.emit(stopped);
      throw error;
    }
    const rawOutput =
      error instanceof ToolExecutionError
        ? error.output
        : error &&
            typeof error === "object" &&
            "output" in error &&
            typeof (error as { output?: unknown }).output === "string"
          ? (error as { output: string }).output
          : "";
    const rawError = error instanceof Error ? error.message : String(error);
    let finalError = rawError;
    let finalOutput = rawOutput;
    if (isUntrustedOutputTool(call.name)) {
      const combined = rawOutput ? `${rawError}\n${rawOutput}` : rawError;
      const detection = detectPromptInjection(combined);
      if (detection.detected) {
        recordBackgroundPromptInjectionAudit({
          sentinel: deps.sentinel,
          nowMs,
          threadId,
          workerRunId,
          toolCallId: call.id,
          toolName: call.name,
          action,
          sourceLabel: call.name,
          detection,
        });
        finalError = wrapUntrustedToolOutput({
          toolName: call.name,
          content: rawError,
          detection,
        });
        if (rawOutput) {
          finalOutput = wrapUntrustedToolOutput({
            toolName: call.name,
            content: rawOutput,
            detection,
          });
        }
      }
    }
    return failStep(
      "failed",
      finalError,
      {
        error: finalError,
        ...(finalOutput ? { output: finalOutput } : {}),
      },
      finalOutput || null,
    );
  }
}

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

  const localMessages: LlmConversationMessage[] = [
    {
      role: "system",
      content:
        "You are an isolated background Sub-agent inside Muse Local. Complete the assigned task using the permitted workspace, browser, web, or connector tools. Follow Sentinel policies strictly and return a clear, concise summary of your findings and results.",
    },
    { role: "user", content: row.task },
  ];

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

    let route: ReturnType<ModelSettingsService["resolveRoute"]>;
    try {
      route = deps.models.resolveRoute("reasoning");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        status: "failed",
        summary: message,
        error: message,
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
      };
    }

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

    let turn: Awaited<ReturnType<typeof streamModelTurn>>;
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
          messages: [...localMessages],
          tools: descriptorList,
          signal: controller.signal,
        },
        signal: controller.signal,
        ...(deps.llmRetryPolicy ? { retryPolicy: deps.llmRetryPolicy } : {}),
      });
    } catch (error) {
      const timedOut = isTimedOut() && !deps.isClosed();
      const aborted =
        deps.isClosed() ||
        controller.signal.aborted ||
        (error instanceof Error && error.name === "AbortError");
      const message = timedOut
        ? timeoutErrorMessage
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
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
      };
    }

    stepsUsed += 1;
    const stepCompletedAt = nowMs();
    deps.usage.record({
      provider: route.provider,
      model: route.model,
      role: route.role,
      threadId: row.threadId,
      runId: workerRunId,
      routineId: null,
      inputTokens: turn.inputTokens,
      outputTokens: turn.outputTokens,
      createdAt: stepCompletedAt,
    });
    totalInputTokens += turn.inputTokens;
    totalOutputTokens += turn.outputTokens;

    const completedStep = deps.runSteps.update(stepRow.id, {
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
