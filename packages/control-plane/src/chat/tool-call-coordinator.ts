import { and, eq } from "drizzle-orm";
import type { RunStepStatus } from "@muse/shared";
import { SPAWN_SUBAGENT_TOOL_NAME } from "../agent/control-tools.js";
import type { AgentToolRegistry } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import { runs } from "../db/schema.js";
import type { LlmToolCall } from "../llm/gateway.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SentinelService } from "../sentinel/service.js";
import { deriveToolStatusPhrase } from "./presentation.js";
import {
  normalizeArguments,
  toolStepDetail,
  type RunRow,
} from "./run-model.js";
import type { ApprovalCoordinator } from "./approval-coordinator.js";
import type { RunStepLedger } from "./run-step-ledger.js";
import type { SubagentExecutor, SubagentRuntime } from "./subagent-executor.js";
import type { TakeoverController } from "./takeover-controller.js";
import type { ToolExecutionService } from "./tool-execution.js";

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
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly tools: AgentToolRegistry;
  private readonly sentinel: SentinelService;
  private readonly realtime: RealtimeHub;
  private readonly approvals: ApprovalCoordinator;
  private readonly takeover: TakeoverController;
  private readonly toolExecution: Pick<
    ToolExecutionService,
    "recordToolResultMessage" | "executeSafely" | "recordOutcome"
  >;
  private readonly subagents: Pick<
    SubagentExecutor,
    "runConcurrentToolBatch" | "setStatusPhrase"
  >;
  private readonly runSteps: RunStepLedger;
  private readonly getRunRow: (runId: string) => RunRow | undefined;
  private readonly updateRunStatusPhrase: (runId: string, phrase: string) => void;
  private readonly emitRunUpdated: (runId: string) => void;
  private readonly isClosed: () => boolean;

  constructor(options: ToolCallCoordinatorOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.tools = options.tools;
    this.sentinel = options.sentinel;
    this.realtime = options.realtime;
    this.approvals = options.approvals;
    this.takeover = options.takeover;
    this.toolExecution = options.toolExecution;
    this.subagents = options.subagents;
    this.runSteps = options.runSteps;
    this.getRunRow = options.getRunRow;
    this.updateRunStatusPhrase = options.updateRunStatusPhrase;
    this.emitRunUpdated = options.emitRunUpdated;
    this.isClosed = options.isClosed;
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
          await this.approvals.waitForApprovalPhase(
            runId,
            controller.signal,
          );
        } catch {
          return { nextStepIndex };
        }
        currentRun = this.getRunRow(runId);
      }
      if (currentRun?.status === "waiting_takeover") {
        try {
          await this.takeover.waitForRunResume(
            runId,
            controller.signal,
          );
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
      const toolStepStartedAt = this.nowMs();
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
        startedAt: toolStepStartedAt,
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

      if (
        subagent &&
        (!subagent.allowedTools.has(call.name) ||
          call.name === SPAWN_SUBAGENT_TOOL_NAME)
      ) {
        const reason =
          call.name === SPAWN_SUBAGENT_TOOL_NAME
            ? "Sub-agent depth limit reached (max depth 1): sub-agents cannot spawn further sub-agents"
            : `Tool ${call.name} is not available to sub-agents`;
        this.toolExecution.recordToolResultMessage({
          threadId,
          runId,
          toolCallId: call.id,
          toolName: call.name,
          content: JSON.stringify({ error: reason }),
          now: this.nowMs(),
          subagent,
        });
        const updated = this.runSteps.update(toolStep.id, {
          status: "failed",
          error: reason,
          completedAt: this.nowMs(),
        });
        if (updated) this.runSteps.emit(updated);
        nextStepIndex = Math.max(nextStepIndex, this.runSteps.peekNextStepIndex(runId));
        continue;
      }

      const tool = this.tools.get(call.name);
      if (!tool) {
        const content = JSON.stringify({
          error: `Unknown tool: ${call.name}`,
        });
        this.toolExecution.recordToolResultMessage({
          threadId,
          runId,
          toolCallId: call.id,
          toolName: call.name,
          content,
          now: this.nowMs(),
          ...(subagent ? { subagent } : {}),
        });
        const updated = this.runSteps.update(toolStep.id, {
          status: "failed",
          error: `Unknown tool: ${call.name}`,
          completedAt: this.nowMs(),
        });
        if (updated) this.runSteps.emit(updated);
        nextStepIndex = Math.max(nextStepIndex, this.runSteps.peekNextStepIndex(runId));
        continue;
      }

      const validation = this.tools.validate(call.name, rawParams);
      if (!validation.ok) {
        const content = JSON.stringify({
          error: "Invalid tool arguments",
          issues: validation.issues,
        });
        this.toolExecution.recordToolResultMessage({
          threadId,
          runId,
          toolCallId: call.id,
          toolName: call.name,
          content,
          now: this.nowMs(),
          ...(subagent ? { subagent } : {}),
        });
        const updated = this.runSteps.update(toolStep.id, {
          status: "failed",
          error: `Invalid tool arguments: ${validation.issues
            .map((issue) => `${issue.path} ${issue.message}`)
            .join("; ")}`,
          completedAt: this.nowMs(),
        });
        if (updated) this.runSteps.emit(updated);
        nextStepIndex = Math.max(nextStepIndex, this.runSteps.peekNextStepIndex(runId));
        continue;
      }

      const params = validation.data;
      const action = tool.buildAction(params);
      const decision = this.sentinel.evaluate(action, { runId });

      if (decision.effect === "deny") {
        this.sentinel.audit.append(action, decision, {
          threadId,
          runId,
          toolCallId: call.id,
          toolName: call.name,
          approvalId: null,
          createdAt: this.nowMs(),
        });
        const content = JSON.stringify({
          error: `Sentinel denied this action: ${decision.reason}`,
          decision: "deny",
          policy: decision.policyName,
        });
        this.toolExecution.recordToolResultMessage({
          threadId,
          runId,
          toolCallId: call.id,
          toolName: call.name,
          content,
          now: this.nowMs(),
          ...(subagent ? { subagent } : {}),
        });
        const updated = this.runSteps.update(toolStep.id, {
          status: "denied",
          error: decision.reason,
          completedAt: this.nowMs(),
        });
        if (updated) this.runSteps.emit(updated);
        nextStepIndex = Math.max(nextStepIndex, this.runSteps.peekNextStepIndex(runId));
        continue;
      }

      if (decision.effect === "ask") {
        const createdAt = this.nowMs();
        const approval = this.sentinel.approvals.create({
          runId,
          threadId,
          toolCallId: call.id,
          toolName: call.name,
          action,
          createdAt,
          expiresAt: createdAt + this.approvals.approvalTimeoutMs,
        });
        this.sentinel.audit.append(action, decision, {
          threadId,
          runId,
          toolCallId: call.id,
          toolName: call.name,
          approvalId: approval.id,
          createdAt,
        });
        this.db
          .update(runs)
          .set({ status: "waiting_approval" })
          .where(and(eq(runs.id, runId), eq(runs.status, "running")))
          .run();
        const waitingStep = this.runSteps.update(toolStep.id, {
          status: "waiting_approval",
        });
        if (waitingStep) this.runSteps.emit(waitingStep);
        this.emitRunUpdated(runId);
        this.realtime.broadcast({
          type: "approval.created",
          threadId,
          runId,
          approval,
        });

        const decided = await this.approvals.waitForApproval(
          approval.id,
        );
        if (this.isClosed()) return { nextStepIndex };
        const afterRun = this.getRunRow(runId);
        if (!decided || !afterRun || afterRun.status !== "waiting_approval") {
          const stopAt = this.nowMs();
          const finalStatus: RunStepStatus =
            afterRun?.status === "paused" ? "paused" : "cancelled";
          const stopped = this.runSteps.update(toolStep.id, {
            status: finalStatus,
            completedAt: stopAt,
          });
          if (stopped) this.runSteps.emit(stopped);
          return { nextStepIndex };
        }

        this.db
          .update(runs)
          .set({ status: "running" })
          .where(and(eq(runs.id, runId), eq(runs.status, "waiting_approval")))
          .run();
        this.emitRunUpdated(runId);

        if (decided.status === "denied") {
          const content = JSON.stringify({
            error: `Owner denied this action${decided.feedback ? `: ${decided.feedback}` : ""}`,
            decision: "denied",
            feedback: decided.feedback,
          });
          this.toolExecution.recordToolResultMessage({
            threadId,
            runId,
            toolCallId: call.id,
            toolName: call.name,
            content,
            now: this.nowMs(),
            ...(subagent ? { subagent } : {}),
          });
          const updated = this.runSteps.update(toolStep.id, {
            status: "denied",
            error: `Denied by Owner${decided.feedback ? `: ${decided.feedback}` : ""}`,
            completedAt: this.nowMs(),
          });
          if (updated) this.runSteps.emit(updated);
          nextStepIndex = Math.max(nextStepIndex, this.runSteps.peekNextStepIndex(runId));
          continue;
        }

        if (decided.status === "approved" || decided.status === "edited") {
          const effectiveParams =
            decided.status === "edited"
              ? (decided.editedParams ?? params)
              : params;
          toolStep =
            this.runSteps.update(toolStep.id, {
              status: "running",
              detail: toolStepDetail(
                call.name,
                effectiveParams,
                this.tools.get(call.name),
              ),
            }) ?? toolStep;
          this.runSteps.emit(toolStep);
          const outcome = await this.toolExecution.executeSafely({
            runId,
            threadId,
            toolCallId: call.id,
            toolName: call.name,
            params: effectiveParams,
            controller,
            ...(subagent ? { subagent } : {}),
          });
          if (this.isClosed()) return { nextStepIndex };
          const recorded = this.toolExecution.recordOutcome({
            runId,
            threadId,
            toolCallId: call.id,
            toolName: call.name,
            toolStep,
            params: effectiveParams,
            outcome,
            ...(subagent ? { subagent } : {}),
          });
          if (recorded.stopped) return { nextStepIndex };
          nextStepIndex = Math.max(nextStepIndex, this.runSteps.peekNextStepIndex(runId));
          continue;
        }

        // Approval was cancelled/expired while resuming.
        const stopAt = this.nowMs();
        const stopped = this.runSteps.update(toolStep.id, {
          status: "cancelled",
          completedAt: stopAt,
        });
        if (stopped) this.runSteps.emit(stopped);
        return { nextStepIndex };
      }

      // Allow
      this.sentinel.audit.append(action, decision, {
        threadId,
        runId,
        toolCallId: call.id,
        toolName: call.name,
        approvalId: null,
        createdAt: this.nowMs(),
      });
      const outcome = await this.toolExecution.executeSafely({
        runId,
        threadId,
        toolCallId: call.id,
        toolName: call.name,
        params,
        controller,
        ...(subagent ? { subagent } : {}),
      });
      if (this.isClosed()) return { nextStepIndex };
      const recorded = this.toolExecution.recordOutcome({
        runId,
        threadId,
        toolCallId: call.id,
        toolName: call.name,
        toolStep,
        params,
        outcome,
        ...(subagent ? { subagent } : {}),
      });
      if (recorded.stopped) return { nextStepIndex };
      nextStepIndex = Math.max(nextStepIndex, this.runSteps.peekNextStepIndex(runId));
    }

    return { nextStepIndex };
  }
}
