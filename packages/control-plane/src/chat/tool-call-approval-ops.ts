import { and, eq } from "drizzle-orm";
import type { ApprovalDto } from "@muse/shared";
import type { AgentToolRegistry } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import { runs } from "../db/schema.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type {
  PolicyDecision,
  SentinelAction,
} from "../sentinel/policy.js";
import type { SentinelService } from "../sentinel/service.js";
import {
  toolStepDetail,
  type RunStepRow,
  type UpdateRunStepPatch,
} from "./run-model.js";
import type { RunStepLedger } from "./run-step-ledger.js";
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
  emitRunUpdated: (runId: string) => void;
  isClosed: () => boolean;
}

export interface ToolCallFailure {
  status: "failed" | "denied";
  content: string;
  error: string;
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

export function approvalExpiredFailure(approval: ApprovalDto): ToolCallFailure {
  const message = "Approval expired before the Owner responded";
  return {
    status: "failed",
    content: JSON.stringify({
      error: message,
      decision: "expired",
      approvalId: approval.id,
    }),
    error: message,
  };
}
