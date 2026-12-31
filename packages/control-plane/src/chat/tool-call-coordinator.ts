import { SPAWN_SUBAGENT_TOOL_NAME } from "../agent/control-tools.js";
import type { AgentToolRegistry } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import type { LlmToolCall } from "../llm/gateway.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SentinelService } from "../sentinel/service.js";
import { deriveToolStatusPhrase } from "./presentation.js";
import { normalizeArguments, toolStepDetail, type RunRow } from "./run-model.js";
import type { ApprovalCoordinator } from "./approval-coordinator.js";
import type { RunStepLedger } from "./run-step-ledger.js";
import type { SubagentExecutor, SubagentRuntime } from "./subagent-executor.js";
import type { TakeoverController } from "./takeover-controller.js";
import type { ToolExecutionService } from "./tool-execution.js";
import { approvalExpiredFailure } from "./tool-call-approval-ops.js";
import {
  beginApprovalWait, executeToolCall, ownerDeniedFailure, recordToolFailure,
  reopenToolStep, resolveToolCall, resumeRunAfterApproval, updateToolStep,
  type ToolCallRuntimeDeps,
} from "./tool-call-resolution.js";

export interface ToolCallCoordinatorOptions {
  db: MuseDatabase;
  clock: () => Date;
  tools: AgentToolRegistry;
  sentinel: SentinelService;
  realtime: RealtimeHub;
  approvals: ApprovalCoordinator;
  takeover: TakeoverController;
  toolExecution: Pick<
    ToolExecutionService,
    "recordToolResultMessage" | "executeSafely" | "recordOutcome"
  >;
  subagents: Pick<
    SubagentExecutor,
    "runConcurrentToolBatch" | "setStatusPhrase"
  >;
  runSteps: RunStepLedger;
  getRunRow: (runId: string) => RunRow | undefined;
  updateRunStatusPhrase: (runId: string, phrase: string) => void;
  emitRunUpdated: (runId: string) => void;
  isClosed: () => boolean;
}

export class ToolCallCoordinator {
  private readonly clock: () => Date;
  private readonly tools: AgentToolRegistry;
  private readonly sentinel: SentinelService;
  private readonly approvals: ApprovalCoordinator;
  private readonly takeover: TakeoverController;
  private readonly subagents: Pick<
    SubagentExecutor,
    "runConcurrentToolBatch" | "setStatusPhrase"
  >;
  private readonly runSteps: RunStepLedger;
  private readonly getRunRow: (runId: string) => RunRow | undefined;
  private readonly updateRunStatusPhrase: (runId: string, phrase: string) => void;
  private readonly isClosed: () => boolean;
  private readonly resolution: ToolCallRuntimeDeps;

  constructor(options: ToolCallCoordinatorOptions) {
    this.clock = options.clock;
    this.tools = options.tools;
    this.sentinel = options.sentinel;
    this.approvals = options.approvals;
    this.takeover = options.takeover;
    this.subagents = options.subagents;
    this.runSteps = options.runSteps;
    this.getRunRow = options.getRunRow;
    this.updateRunStatusPhrase = options.updateRunStatusPhrase;
    this.isClosed = options.isClosed;
    this.resolution = {
      db: options.db,
      clock: options.clock,
      tools: options.tools,
      sentinel: options.sentinel,
      realtime: options.realtime,
      approvalTimeoutMs: options.approvals.approvalTimeoutMs,
      toolExecution: options.toolExecution,
      runSteps: options.runSteps,
      emitRunUpdated: options.emitRunUpdated,
      isClosed: options.isClosed,
    };
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  async handleToolCalls(input: {
    runId: string;
    threadId: string;
    toolCalls: LlmToolCall[];
    nextStepIndex: number;
    controller: AbortController;
    subagent?: SubagentRuntime;
  }): Promise<{ nextStepIndex: number }> {
    const spawnCount = input.toolCalls.filter(
      (call) => call.name === SPAWN_SUBAGENT_TOOL_NAME,
    ).length;
    if (!input.subagent && spawnCount > 1) {
      await this.subagents.runConcurrentToolBatch({
        runId: input.runId,
        threadId: input.threadId,
        toolCalls: input.toolCalls,
        controller: input.controller,
        handleSingle: async (call) => {
          await this.handleToolCalls({
            runId: input.runId,
            threadId: input.threadId,
            toolCalls: [call],
            nextStepIndex: this.runSteps.peekNextStepIndex(input.runId),
            controller: input.controller,
          });
        },
      });
      return { nextStepIndex: this.runSteps.peekNextStepIndex(input.runId) };
    }
    let nextStepIndex = input.nextStepIndex;
    const { runId, threadId, controller, subagent } = input;
    const subagentFields = subagent
      ? {
          subagentIndex: subagent.index,
          subagentLabel: subagent.label,
        }
      : {};

    for (const call of input.toolCalls) {
      if (this.isClosed() || controller.signal.aborted) {
        return { nextStepIndex };
      }
      let currentRun = this.getRunRow(runId);
      if (!currentRun) return { nextStepIndex };
      if (currentRun.status === "waiting_approval") {
        try {
          await this.approvals.waitForApprovalPhase(runId, controller.signal);
        } catch {
          return { nextStepIndex };
        }
        currentRun = this.getRunRow(runId);
      }
      if (currentRun?.status === "waiting_takeover") {
        try {
          await this.takeover.waitForRunResume(runId, controller.signal);
        } catch {
          return { nextStepIndex };
        }
        currentRun = this.getRunRow(runId);
      }
      if (!currentRun || currentRun.status !== "running") {
        return { nextStepIndex };
      }

      // Nested Sub-agent steps may have been inserted since the previous call.
      nextStepIndex = Math.max(nextStepIndex, this.runSteps.peekNextStepIndex(runId));

      const rawParams = normalizeArguments(call.arguments);
      let toolStep = this.runSteps.insert({
        runId,
        kind: "tool",
        status: "running",
        provider: null,
        model: null,
        toolName: call.name,
        detail: toolStepDetail(call.name, rawParams, this.tools.get(call.name)),
        output: null,
        ...subagentFields,
        startedAt: this.nowMs(),
      });
      this.runSteps.emit(toolStep);
      const toolPhrase = deriveToolStatusPhrase(call.name);
      if (subagent) {
        this.subagents.setStatusPhrase(
          runId,
          subagent.index,
          `${subagent.label}：${toolPhrase}`,
        );
      } else {
        this.updateRunStatusPhrase(runId, toolPhrase);
      }

      const resolved = resolveToolCall(this.resolution, {
        runId,
        threadId,
        call,
        rawParams,
        ...(subagent ? { subagent } : {}),
      });
      if (resolved.kind === "failure") {
        nextStepIndex = recordToolFailure(this.resolution, {
          runId,
          threadId,
          callId: call.id,
          toolName: call.name,
          toolStep,
          failure: resolved.failure,
          nextStepIndex,
          ...(subagent ? { subagent } : {}),
        });
        continue;
      }
      const { params, action, decision } = resolved;

      if (decision.effect === "ask") {
        const approval = beginApprovalWait(this.resolution, {
          runId,
          threadId,
          callId: call.id,
          toolName: call.name,
          toolStep,
          action,
          decision,
        });
        const decided = await this.approvals.waitForApproval(approval.id, { resumeOnExpiry: true });
        if (this.isClosed()) return { nextStepIndex };
        const afterRun = this.getRunRow(runId);
        if (!decided || !afterRun || (afterRun.status !== "waiting_approval" && afterRun.status !== "running")) {
          updateToolStep(this.resolution, toolStep, {
            status: afterRun?.status === "paused" ? "paused" : "cancelled",
            completedAt: this.nowMs(),
          });
          return { nextStepIndex };
        }
        resumeRunAfterApproval(this.resolution, runId);

        if (decided.status === "denied" || decided.status === "expired") {
          nextStepIndex = recordToolFailure(this.resolution, {
            runId, threadId, callId: call.id, toolName: call.name, toolStep,
            failure: decided.status === "expired" ? approvalExpiredFailure(decided) : ownerDeniedFailure(decided),
            nextStepIndex, ...(subagent ? { subagent } : {}),
          });
          continue;
        }
        if (decided.status === "approved" || decided.status === "edited") {
          const effectiveParams =
            decided.status === "edited"
              ? (decided.editedParams ?? params)
              : params;
          toolStep = reopenToolStep(
            this.resolution,
            toolStep,
            call.name,
            effectiveParams,
          );
          const executed = await executeToolCall(this.resolution, {
            runId,
            threadId,
            callId: call.id,
            toolName: call.name,
            toolStep,
            params: effectiveParams,
            controller,
            nextStepIndex,
            ...(subagent ? { subagent } : {}),
          });
          if (executed.stopped) return { nextStepIndex };
          nextStepIndex = executed.nextStepIndex;
          continue;
        }
        updateToolStep(this.resolution, toolStep, {
          status: "cancelled",
          completedAt: this.nowMs(),
        });
        return { nextStepIndex };
      }

      this.sentinel.audit.append(action, decision, {
        threadId,
        runId,
        toolCallId: call.id,
        toolName: call.name,
        approvalId: null,
        createdAt: this.nowMs(),
      });
      const executed = await executeToolCall(this.resolution, {
        runId,
        threadId,
        callId: call.id,
        toolName: call.name,
        toolStep,
        params,
        controller,
        nextStepIndex,
        ...(subagent ? { subagent } : {}),
      });
      if (executed.stopped) return { nextStepIndex };
      nextStepIndex = executed.nextStepIndex;
    }

    return { nextStepIndex };
  }
}
