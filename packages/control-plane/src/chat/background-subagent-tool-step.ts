import type { SandboxProxyAuth } from "@muse/shared";
import {
  ToolExecutionError,
  type AgentToolRegistry,
} from "../agent/tools.js";
import type {
  LlmConversationMessage,
  LlmToolCall,
} from "../llm/gateway.js";
import {
  detectPromptInjection,
  isUntrustedOutputTool,
  wrapUntrustedToolOutput,
} from "../sentinel/prompt-injection.js";
import { classifyTaintSource } from "../sentinel/taint.js";
import { recordBackgroundPromptInjectionAudit } from "./background-subagent-handoff.js";
import { BACKGROUND_SUBAGENT_DENIED_TOOLS } from "./background-subagent-store.js";
import { deriveToolStatusPhrase } from "./presentation.js";
import {
  clampStoredOutput,
  normalizeArguments,
  serializeToolResult,
  toolStepDetail,
} from "./run-model.js";
import { subagentAllowedToolNames } from "./subagent-policy.js";
import type { BackgroundSubagentLoopDeps } from "./background-subagent-loop-contract.js";

export interface ExecuteBackgroundToolCallInput {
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
}

export function resolveAllowedTools(tools: AgentToolRegistry): Set<string> {
  const allowed = subagentAllowedToolNames(tools);
  for (const denied of BACKGROUND_SUBAGENT_DENIED_TOOLS) {
    allowed.delete(denied);
  }
  return allowed;
}

export async function executeBackgroundToolCall(
  deps: BackgroundSubagentLoopDeps,
  input: ExecuteBackgroundToolCallInput,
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
