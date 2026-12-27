import { and, desc, eq } from "drizzle-orm";
import {
  formatSentinelReason,
  type ChatMessageDto,
  type PresentedOptionDto,
  type SandboxProxyAuth,
} from "@muse/shared";
import { ToolExecutionError, type AgentToolRegistry } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import { messages, threads } from "../db/schema.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { AuditService } from "../sentinel/audit-service.js";
import {
  detectPromptInjection,
  isUntrustedOutputTool,
  wrapUntrustedToolOutput,
  type PromptInjectionDetection,
} from "../sentinel/prompt-injection.js";
import {
  classifyTaintSource,
  type RunTaintService,
} from "../sentinel/taint.js";
import { serializePresentedOptions } from "./presentation.js";
import {
  clampStoredOutput,
  serializeToolResult,
  toolStepDetail,
  type MessageRow,
  type RunRow,
  type RunStepRow,
  type UpdateRunStepPatch,
} from "./run-model.js";
import type {
  SubagentExecutionResult,
  SubagentRuntime,
} from "./subagent-executor.js";

export type ToolExecutionOutcome =
  | { ok: true; output: string; rawResult: unknown }
  | { ok: false; error: string; output: string };

export interface ToolExecutionServiceOptions {
  db: MuseDatabase;
  clock: () => Date;
  tools: AgentToolRegistry;
  realtime: RealtimeHub;
  taint?: RunTaintService;
  audit?: AuditService;
  resolveProxyAuth?: (runId: string) => SandboxProxyAuth | null | undefined;
  getRunRow: (runId: string) => RunRow | undefined;
  serializeMessage: (row: MessageRow) => ChatMessageDto;
  executeSubagent: (input: {
    runId: string;
    threadId: string;
    controller: AbortController;
    task: string;
    label?: string;
  }) => Promise<SubagentExecutionResult>;
  updateRunStep: (
    stepId: number,
    patch: UpdateRunStepPatch,
  ) => RunStepRow | null;
  emitRunStep: (step: RunStepRow) => void;
  emitRunUpdated: (runId: string) => void;
}

export class ToolExecutionService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly tools: AgentToolRegistry;
  private readonly realtime: RealtimeHub;
  private readonly taint?: RunTaintService;
  private readonly audit?: AuditService;
  private readonly resolveProxyAuth?: ToolExecutionServiceOptions["resolveProxyAuth"];
  private readonly getRunRow: (runId: string) => RunRow | undefined;
  private readonly serializeMessage: (row: MessageRow) => ChatMessageDto;
  private readonly executeSubagentCallback: ToolExecutionServiceOptions["executeSubagent"];
  private readonly updateRunStepCallback: ToolExecutionServiceOptions["updateRunStep"];
  private readonly emitRunStep: (step: RunStepRow) => void;
  private readonly emitRunUpdated: (runId: string) => void;

  constructor(options: ToolExecutionServiceOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.tools = options.tools;
    this.realtime = options.realtime;
    this.taint = options.taint;
    this.audit = options.audit;
    this.resolveProxyAuth = options.resolveProxyAuth;
    this.getRunRow = options.getRunRow;
    this.serializeMessage = options.serializeMessage;
    this.executeSubagentCallback = options.executeSubagent;
    this.updateRunStepCallback = options.updateRunStep;
    this.emitRunStep = options.emitRunStep;
    this.emitRunUpdated = options.emitRunUpdated;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private recordPromptInjection(
    input: {
      runId: string;
      threadId: string;
      toolCallId: string;
      toolName: string;
      params: Record<string, unknown>;
    },
    detection: PromptInjectionDetection,
  ): void {
    if (this.taint) {
      try {
        this.taint.mark(input.runId, "prompt_injection_detected");
      } catch {
        // Taint marking must never break a completed tool result.
      }
    }
    if (!this.audit) return;
    try {
      const tool = this.tools.get(input.toolName);
      const action = tool?.buildAction(input.params) ?? {
        kind: "tool" as const,
        target: input.toolName,
        method: input.toolName,
        params: input.params,
        access: "read" as const,
      };
      const categories = detection.categories.join(",");
      const reasonParams = { source: input.toolName, categories };
      this.audit.append(
        action,
        {
          effect: "ask",
          source: "security",
          policyId: null,
          policyName: null,
          reason: formatSentinelReason(
            "prompt_injection_detected",
            reasonParams,
          ),
          reasonCode: "prompt_injection_detected",
          reasonParams,
        },
        {
          threadId: input.threadId,
          runId: input.runId,
          toolCallId: input.toolCallId,
          toolName: input.toolName,
          approvalId: null,
          createdAt: this.nowMs(),
        },
      );
    } catch {
      // Audit logging must never break a completed tool result.
    }
  }

  private guardUntrustedContent(
    input: {
      runId: string;
      threadId: string;
      toolCallId: string;
      toolName: string;
      params: Record<string, unknown>;
    },
    content: string,
  ): { content: string; detection: PromptInjectionDetection | null } {
    if (!isUntrustedOutputTool(input.toolName)) {
      return { content, detection: null };
    }
    const detection = detectPromptInjection(content);
    if (!detection.detected) {
      return { content, detection: null };
    }
    this.recordPromptInjection(input, detection);
    return {
      content: wrapUntrustedToolOutput({
        toolName: input.toolName,
        content,
        detection,
      }),
      detection,
    };
  }

  insertToolResultMessage(input: {
    threadId: string;
    runId: string;
    toolCallId: string;
    toolName: string;
    content: string;
    now: number;
    skipInjectionScan?: boolean;
  }): MessageRow {
    const guardedContent = input.skipInjectionScan
      ? input.content
      : this.guardUntrustedContent(
          {
            runId: input.runId,
            threadId: input.threadId,
            toolCallId: input.toolCallId,
            toolName: input.toolName,
            params: {},
          },
          input.content,
        ).content;
    const row = this.db
      .insert(messages)
      .values({
        threadId: input.threadId,
        role: "tool",
        content: guardedContent,
        status: "complete",
        runId: input.runId,
        toolCallId: input.toolCallId,
        toolName: input.toolName,
        toolCalls: null,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .returning()
      .get();
    this.db
      .update(threads)
      .set({ updatedAt: input.now })
      .where(eq(threads.id, input.threadId))
      .run();
    return row;
  }

  recordToolResultMessage(input: {
    threadId: string;
    runId: string;
    toolCallId: string;
    toolName: string;
    content: string;
    now: number;
    subagent?: SubagentRuntime;
  }): void {
    if (input.subagent) {
      input.subagent.messages.push({
        role: "tool",
        content: input.content,
        toolCallId: input.toolCallId,
        toolName: input.toolName,
      });
      return;
    }
    this.insertToolResultMessage({
      threadId: input.threadId,
      runId: input.runId,
      toolCallId: input.toolCallId,
      toolName: input.toolName,
      content: input.content,
      now: input.now,
      skipInjectionScan: true,
    });
  }

  private async persistPresentedOptions(input: {
    runId: string;
    threadId: string;
    options: PresentedOptionDto[];
  }): Promise<void> {
    if (input.options.length === 0) return;
    const now = this.nowMs();
    let row = this.db
      .select()
      .from(messages)
      .where(
        and(eq(messages.runId, input.runId), eq(messages.role, "assistant")),
      )
      .orderBy(desc(messages.id))
      .get();
    const serialized = serializePresentedOptions(input.options);
    if (!row) {
      const run = this.getRunRow(input.runId);
      row = this.db
        .insert(messages)
        .values({
          threadId: input.threadId,
          role: "assistant",
          content: "",
          status: "complete",
          runId: input.runId,
          toolCallId: null,
          toolName: null,
          toolCalls: null,
          inputTokens: run?.inputTokens ?? 0,
          outputTokens: run?.outputTokens ?? 0,
          options: serialized,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
    } else {
      const run = this.getRunRow(input.runId);
      const patch: {
        options: string;
        updatedAt: number;
        inputTokens?: number;
        outputTokens?: number;
      } = { options: serialized, updatedAt: now };
      if (
        row.inputTokens === 0 &&
        row.outputTokens === 0 &&
        run &&
        (run.inputTokens > 0 || run.outputTokens > 0)
      ) {
        patch.inputTokens = run.inputTokens;
        patch.outputTokens = run.outputTokens;
      }
      this.db
        .update(messages)
        .set(patch)
        .where(eq(messages.id, row.id))
        .run();
      row =
        this.db.select().from(messages).where(eq(messages.id, row.id)).get() ??
        row;
    }
    this.realtime.broadcast({
      type: "thread.message.updated",
      threadId: input.threadId,
      message: this.serializeMessage(row),
    });
  }

  async executeSafely(input: {
    runId: string;
    threadId: string;
    toolCallId: string;
    toolName: string;
    params: Record<string, unknown>;
    controller: AbortController;
    subagent?: SubagentRuntime;
  }): Promise<ToolExecutionOutcome> {
    const tool = this.tools.get(input.toolName);
    if (!tool) {
      return {
        ok: false,
        error: `Unknown tool: ${input.toolName}`,
        output: "",
      };
    }
    try {
      const proxyAuth = this.resolveProxyAuth?.(input.runId);
      const result = await tool.execute(input.params, {
        runId: input.runId,
        threadId: input.threadId,
        toolCallId: input.toolCallId,
        signal: input.controller.signal,
        ...(proxyAuth ? { proxyAuth } : {}),
        ...(input.subagent
          ? {}
          : {
              runSubagent: async (spawnInput: {
                task: string;
                label?: string;
              }) =>
                this.executeSubagentCallback({
                  runId: input.runId,
                  threadId: input.threadId,
                  controller: input.controller,
                  task: spawnInput.task,
                  ...(spawnInput.label !== undefined
                    ? { label: spawnInput.label }
                    : {}),
                }),
              presentOptions: async (options: PresentedOptionDto[]) =>
                this.persistPresentedOptions({
                  runId: input.runId,
                  threadId: input.threadId,
                  options,
                }),
            }),
      });
      if (this.taint) {
        try {
          const source = classifyTaintSource(tool.buildAction(input.params));
          if (source) this.taint.mark(input.runId, source);
        } catch {
          // Taint classification must never break a completed tool result.
        }
      }
      const serialized = serializeToolResult(result);
      const { content: output } = this.guardUntrustedContent(input, serialized);
      return {
        ok: true,
        output,
        rawResult: result,
      };
    } catch (error) {
      if (input.controller.signal.aborted) {
        return { ok: false, error: "Tool execution aborted", output: "" };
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
      if (isUntrustedOutputTool(input.toolName)) {
        const combined = rawOutput ? `${rawError}\n${rawOutput}` : rawError;
        const detection = detectPromptInjection(combined);
        if (detection.detected) {
          this.recordPromptInjection(input, detection);
          return {
            ok: false,
            error: wrapUntrustedToolOutput({
              toolName: input.toolName,
              content: rawError,
              detection,
            }),
            output: rawOutput
              ? wrapUntrustedToolOutput({
                  toolName: input.toolName,
                  content: rawOutput,
                  detection,
                })
              : "",
          };
        }
      }
      return {
        ok: false,
        error: rawError,
        output: rawOutput,
      };
    }
  }

  recordOutcome(input: {
    runId: string;
    threadId: string;
    toolCallId: string;
    toolName: string;
    toolStep: RunStepRow;
    params: Record<string, unknown>;
    outcome: ToolExecutionOutcome;
    subagent?: SubagentRuntime;
  }): { stopped: boolean } {
    const { runId, threadId, toolCallId, toolName, params, outcome } = input;
    const currentRun = this.getRunRow(runId);
    const stoppedStatus =
      currentRun?.status === "paused" || currentRun?.status === "cancelled"
        ? currentRun.status
        : null;
    const storedOutput = clampStoredOutput(outcome.output);

    if (stoppedStatus) {
      const stoppedAt = this.nowMs();
      const stopped = this.updateRunStepCallback(input.toolStep.id, {
        status: stoppedStatus,
        output: storedOutput,
        completedAt: stoppedAt,
      });
      if (stopped) this.emitRunStep(stopped);
      this.emitRunUpdated(runId);
      return { stopped: true };
    }

    if (outcome.ok) {
      this.recordToolResultMessage({
        threadId,
        runId,
        toolCallId,
        toolName,
        content: outcome.output,
        now: this.nowMs(),
        ...(input.subagent ? { subagent: input.subagent } : {}),
      });
      const updated = this.updateRunStepCallback(input.toolStep.id, {
        status: "completed",
        detail: toolStepDetail(
          toolName,
          params,
          this.tools.get(toolName),
          outcome.rawResult,
        ),
        output: storedOutput,
        error: null,
        completedAt: this.nowMs(),
      });
      if (updated) this.emitRunStep(updated);
      return { stopped: false };
    }

    const payload: Record<string, unknown> = { error: outcome.error };
    if (outcome.output) payload.output = outcome.output;
    this.recordToolResultMessage({
      threadId,
      runId,
      toolCallId,
      toolName,
      content: JSON.stringify(payload),
      now: this.nowMs(),
      ...(input.subagent ? { subagent: input.subagent } : {}),
    });
    const updated = this.updateRunStepCallback(input.toolStep.id, {
      status: "failed",
      detail: toolStepDetail(toolName, params),
      output: storedOutput,
      error: outcome.error,
      completedAt: this.nowMs(),
    });
    if (updated) this.emitRunStep(updated);
    return { stopped: false };
  }
}
