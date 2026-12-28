import { and, eq } from "drizzle-orm";
import type { ApprovalDto } from "@muse/shared";
import { SPAWN_SUBAGENT_TOOL_NAME } from "../agent/control-tools.js";
import type { AgentToolRegistry } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import { runs } from "../db/schema.js";
import type { LlmToolCall } from "../llm/gateway.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type {
  PolicyDecision,
  SentinelAction,
} from "../sentinel/policy.js";
import type { SentinelService } from "../sentinel/service.js";
import {
  normalizeArguments,
  toolStepDetail,
  type RunRow,
  type RunStepRow,
  type UpdateRunStepPatch,
} from "./run-model.js";
import type { RunStepLedger } from "./run-step-ledger.js";
import type { SubagentRuntime } from "./subagent-executor.js";
import type { ToolExecutionService } from "./tool-execution.js";

export interface ToolCallRuntimeDeps {
  db: MuseDatabase;
  clock: () => Date;
  tools: AgentToolRegistry;
  sentinel: SentinelService;
  realtime: RealtimeHub;
  approvalTimeoutMs: number;
  toolExecution: Pick<
    ToolExecutionService,
    "recordToolResultMessage" | "executeSafely" | "recordOutcome"
  >;
  runSteps: Pick<
    RunStepLedger,
    "update" | "emit" | "peekNextStepIndex"
  >;
  getRunRow: (runId: string) => RunRow | undefined;
  emitRunUpdated: (runId: string) => void;
  isClosed: () => boolean;
}

export interface ToolCallFailure {
  status: "failed" | "denied";
  content: string;
  error: string;
}

export type ResolvedToolCall =
  | { kind: "failure"; failure: ToolCallFailure }
  | {
      kind: "decision";
      params: Record<string, unknown>;
      action: SentinelAction;
      decision: PolicyDecision;
    };

export function parseToolCallArguments(
  call: LlmToolCall,
): Record<string, unknown> {
  return normalizeArguments(call.arguments);
}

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

export function beginApprovalWait(
  deps: Pick<
    ToolCallRuntimeDeps,
    | "clock"
    | "sentinel"
    | "db"
    | "runSteps"
    | "emitRunUpdated"
    | "realtime"
    | "approvalTimeoutMs"
  >,
  input: {
    runId: string;
    threadId: string;
    callId: string;
    toolName: string;
    toolStep: RunStepRow;
    action: SentinelAction;
    decision: PolicyDecision;
  },
): ApprovalDto {
  const createdAt = deps.clock().getTime();
  const approval = deps.sentinel.approvals.create({
    runId: input.runId,
    threadId: input.threadId,
    toolCallId: input.callId,
    toolName: input.toolName,
    action: input.action,
    createdAt,
    expiresAt: createdAt + deps.approvalTimeoutMs,
  });
  deps.sentinel.audit.append(input.action, input.decision, {
    threadId: input.threadId,
    runId: input.runId,
    toolCallId: input.callId,
    toolName: input.toolName,
    approvalId: approval.id,
    createdAt,
  });
  deps.db
    .update(runs)
    .set({ status: "waiting_approval" })
    .where(and(eq(runs.id, input.runId), eq(runs.status, "running")))
    .run();
  const waitingStep = deps.runSteps.update(input.toolStep.id, {
    status: "waiting_approval",
  });
  if (waitingStep) deps.runSteps.emit(waitingStep);
  deps.emitRunUpdated(input.runId);
  deps.realtime.broadcast({
    type: "approval.created",
    threadId: input.threadId,
    runId: input.runId,
    approval,
  });
  return approval;
}

export function resumeRunAfterApproval(
  deps: Pick<ToolCallRuntimeDeps, "db" | "emitRunUpdated">,
  runId: string,
): void {
  deps.db
    .update(runs)
    .set({ status: "running" })
    .where(and(eq(runs.id, runId), eq(runs.status, "waiting_approval")))
    .run();
  deps.emitRunUpdated(runId);
}

export function updateToolStep(
  deps: Pick<ToolCallRuntimeDeps, "runSteps">,
  toolStep: RunStepRow,
  patch: UpdateRunStepPatch,
): RunStepRow | null {
  const updated = deps.runSteps.update(toolStep.id, patch);
  if (updated) deps.runSteps.emit(updated);
  return updated;
}

export function reopenToolStep(
  deps: Pick<ToolCallRuntimeDeps, "runSteps" | "tools">,
  toolStep: RunStepRow,
  toolName: string,
  effectiveParams: Record<string, unknown>,
): RunStepRow {
  const updated =
    deps.runSteps.update(toolStep.id, {
      status: "running",
      detail: toolStepDetail(
        toolName,
        effectiveParams,
        deps.tools.get(toolName),
      ),
    }) ?? toolStep;
  deps.runSteps.emit(updated);
  return updated;
}

export function ownerDeniedFailure(approval: ApprovalDto): ToolCallFailure {
  const suffix = approval.feedback ? `: ${approval.feedback}` : "";
  return {
    status: "denied",
    content: JSON.stringify({
      error: `Owner denied this action${suffix}`,
      decision: "denied",
      feedback: approval.feedback,
    }),
    error: `Denied by Owner${suffix}`,
  };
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
