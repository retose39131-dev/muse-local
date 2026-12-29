import { SPAWN_SUBAGENT_TOOL_NAME } from "../agent/control-tools.js";
import type { LlmToolCall } from "../llm/gateway.js";
import type {
  PolicyDecision,
  SentinelAction,
} from "../sentinel/policy.js";
import type { RunStepRow } from "./run-model.js";
import type { SubagentRuntime } from "./subagent-executor.js";
import type {
  ToolCallFailure,
  ToolCallRuntimeDeps,
} from "./tool-call-approval-ops.js";

export {
  beginApprovalWait,
  ownerDeniedFailure,
  reopenToolStep,
  resumeRunAfterApproval,
  updateToolStep,
  type ToolCallFailure,
  type ToolCallRuntimeDeps,
} from "./tool-call-approval-ops.js";

export type ResolvedToolCall =
  | { kind: "failure"; failure: ToolCallFailure }
  | {
      kind: "decision";
      params: Record<string, unknown>;
      action: SentinelAction;
      decision: PolicyDecision;
    };

export function resolveToolCall(
  deps: Pick<ToolCallRuntimeDeps, "tools" | "sentinel" | "clock">,
  input: {
    runId: string;
    threadId: string;
    call: LlmToolCall;
    rawParams: Record<string, unknown>;
    subagent?: SubagentRuntime;
  },
): ResolvedToolCall {
  const { runId, threadId, call, rawParams, subagent } = input;
  if (
    subagent &&
    (!subagent.allowedTools.has(call.name) ||
      call.name === SPAWN_SUBAGENT_TOOL_NAME)
  ) {
    const reason =
      call.name === SPAWN_SUBAGENT_TOOL_NAME
        ? "Sub-agent depth limit reached (max depth 1): sub-agents cannot spawn further sub-agents"
        : `Tool ${call.name} is not available to sub-agents`;
    return {
      kind: "failure",
      failure: {
        status: "failed",
        content: JSON.stringify({ error: reason }),
        error: reason,
      },
    };
  }

  const tool = deps.tools.get(call.name);
  if (!tool) {
    const message = `Unknown tool: ${call.name}`;
    return {
      kind: "failure",
      failure: {
        status: "failed",
        content: JSON.stringify({ error: message }),
        error: message,
      },
    };
  }

  const validation = deps.tools.validate(call.name, rawParams);
  if (!validation.ok) {
    return {
      kind: "failure",
      failure: {
        status: "failed",
        content: JSON.stringify({
          error: "Invalid tool arguments",
          issues: validation.issues,
        }),
        error: `Invalid tool arguments: ${validation.issues
          .map((issue) => `${issue.path} ${issue.message}`)
          .join("; ")}`,
      },
    };
  }

  const params = validation.data;
  const action = tool.buildAction(params);
  const decision = deps.sentinel.evaluate(action, { runId });
  if (decision.effect === "deny") {
    deps.sentinel.audit.append(action, decision, {
      threadId,
      runId,
      toolCallId: call.id,
      toolName: call.name,
      approvalId: null,
      createdAt: deps.clock().getTime(),
    });
    return {
      kind: "failure",
      failure: {
        status: "denied",
        content: JSON.stringify({
          error: `Sentinel denied this action: ${decision.reason}`,
          decision: "deny",
          policy: decision.policyName,
        }),
        error: decision.reason,
      },
    };
  }
  return { kind: "decision", params, action, decision };
}

export function recordToolFailure(
  deps: Pick<ToolCallRuntimeDeps, "clock" | "toolExecution" | "runSteps">,
  input: {
    runId: string;
    threadId: string;
    callId: string;
    toolName: string;
    toolStep: RunStepRow;
    failure: ToolCallFailure;
    nextStepIndex: number;
    subagent?: SubagentRuntime;
  },
): number {
  deps.toolExecution.recordToolResultMessage({
    threadId: input.threadId,
    runId: input.runId,
    toolCallId: input.callId,
    toolName: input.toolName,
    content: input.failure.content,
    now: deps.clock().getTime(),
    ...(input.subagent ? { subagent: input.subagent } : {}),
  });
  const updated = deps.runSteps.update(input.toolStep.id, {
    status: input.failure.status,
    error: input.failure.error,
    completedAt: deps.clock().getTime(),
  });
  if (updated) deps.runSteps.emit(updated);
  return Math.max(
    input.nextStepIndex,
    deps.runSteps.peekNextStepIndex(input.runId),
  );
}

export async function executeToolCall(
  deps: Pick<
    ToolCallRuntimeDeps,
    "toolExecution" | "isClosed" | "runSteps"
  >,
  input: {
    runId: string;
    threadId: string;
    callId: string;
    toolName: string;
    toolStep: RunStepRow;
    params: Record<string, unknown>;
    controller: AbortController;
    nextStepIndex: number;
    subagent?: SubagentRuntime;
  },
): Promise<{ nextStepIndex: number; stopped: boolean }> {
  const outcome = await deps.toolExecution.executeSafely({
    runId: input.runId,
    threadId: input.threadId,
    toolCallId: input.callId,
    toolName: input.toolName,
    params: input.params,
    controller: input.controller,
    ...(input.subagent ? { subagent: input.subagent } : {}),
  });
  if (deps.isClosed()) {
    return { nextStepIndex: input.nextStepIndex, stopped: true };
  }
  const recorded = deps.toolExecution.recordOutcome({
    runId: input.runId,
    threadId: input.threadId,
    toolCallId: input.callId,
    toolName: input.toolName,
    toolStep: input.toolStep,
    params: input.params,
    outcome,
    ...(input.subagent ? { subagent: input.subagent } : {}),
  });
  if (recorded.stopped) {
    return { nextStepIndex: input.nextStepIndex, stopped: true };
  }
  return {
    nextStepIndex: Math.max(
      input.nextStepIndex,
      deps.runSteps.peekNextStepIndex(input.runId),
    ),
    stopped: false,
  };
}
