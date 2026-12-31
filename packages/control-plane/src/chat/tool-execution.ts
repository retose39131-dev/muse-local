import {
  formatSentinelReason,
  type ChatMessageDto,
  type PresentedOptionDto,
  type SandboxProxyAuth,
} from "@muse/shared";
import { ToolExecutionError, type AgentToolRegistry } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { AuditService } from "../sentinel/audit-service.js";
import { detectPromptInjection, isUntrustedOutputTool, wrapUntrustedToolOutput, type PromptInjectionDetection } from "../sentinel/prompt-injection.js";
import { classifyTaintSource, type RunTaintService } from "../sentinel/taint.js";
import { serializeToolResult, type MessageRow, type RunRow, type RunStepRow, type UpdateRunStepPatch } from "./run-model.js";
import type { SubagentExecutionResult, SubagentRuntime } from "./subagent-executor.js";
import { ToolMessageStore } from "./tool-message-store.js";

export type ToolExecutionOutcome =
  | { ok: true; output: string; rawResult: unknown }
  | { ok: false; error: string; output: string };

interface ToolExecutionContext {
  runId: string;
  threadId: string;
  toolCallId: string;
  toolName: string;
  params: Record<string, unknown>;
}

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
  markNothingToDo?: (input: { runId: string; reason?: string }) => void;
  reactToOwnerMessage?: (input: {
    runId: string;
    threadId: string;
    emoji: string;
    messageId?: number;
  }) => Promise<unknown> | unknown;
  updateRunStep: (stepId: number, patch: UpdateRunStepPatch) => RunStepRow | null;
  emitRunStep: (step: RunStepRow) => void;
  emitRunUpdated: (runId: string) => void;
}

export class ToolExecutionService {
  private readonly clock: () => Date;
  private readonly tools: AgentToolRegistry;
  private readonly taint?: RunTaintService;
  private readonly audit?: AuditService;
  private readonly resolveProxyAuth?: ToolExecutionServiceOptions["resolveProxyAuth"];
  private readonly executeSubagentCallback: ToolExecutionServiceOptions["executeSubagent"];
  private readonly markNothingToDoCallback?: ToolExecutionServiceOptions["markNothingToDo"];
  private readonly reactToOwnerMessageCallback?: ToolExecutionServiceOptions["reactToOwnerMessage"];
  private readonly messages: ToolMessageStore;

  constructor(options: ToolExecutionServiceOptions) {
    this.clock = options.clock;
    this.tools = options.tools;
    this.taint = options.taint;
    this.audit = options.audit;
    this.resolveProxyAuth = options.resolveProxyAuth;
    this.executeSubagentCallback = options.executeSubagent;
    this.markNothingToDoCallback = options.markNothingToDo;
    this.reactToOwnerMessageCallback = options.reactToOwnerMessage;
    this.messages = new ToolMessageStore({
      db: options.db, clock: options.clock, realtime: options.realtime,
      tools: options.tools, getRunRow: options.getRunRow,
      serializeMessage: options.serializeMessage, updateRunStep: options.updateRunStep,
      emitRunStep: options.emitRunStep, emitRunUpdated: options.emitRunUpdated,
    });
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private recordPromptInjection(
    input: ToolExecutionContext,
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
          effect: "ask", source: "security", policyId: null, policyName: null,
          reason: formatSentinelReason("prompt_injection_detected", reasonParams),
          reasonCode: "prompt_injection_detected", reasonParams,
        },
        {
          threadId: input.threadId, runId: input.runId, toolCallId: input.toolCallId,
          toolName: input.toolName, approvalId: null, createdAt: this.nowMs(),
        },
      );
    } catch {
      // Audit logging must never break a completed tool result.
    }
  }

  private guardUntrustedContent(
    input: ToolExecutionContext,
    content: string,
    preScannedDetection?: PromptInjectionDetection | null,
    preFenced = false,
  ): { content: string; detection: PromptInjectionDetection | null } {
    if (preScannedDetection) {
      if (!preScannedDetection.detected) return { content, detection: null };
      this.recordPromptInjection(input, preScannedDetection);
      return {
        content: preFenced
          ? content
          : wrapUntrustedToolOutput({ toolName: input.toolName, content, detection: preScannedDetection }),
        detection: preScannedDetection,
      };
    }
    if (!isUntrustedOutputTool(input.toolName)) {
      return { content, detection: null };
    }
    const detection = detectPromptInjection(content);
    if (!detection.detected) return { content, detection: null };
    this.recordPromptInjection(input, detection);
    return {
      content: wrapUntrustedToolOutput({ toolName: input.toolName, content, detection }),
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
    injectionDetection?: PromptInjectionDetection | null;
    preFenced?: boolean;
  }): MessageRow {
    const guardedContent = input.skipInjectionScan
      ? input.content
      : this.guardUntrustedContent(
          { runId: input.runId, threadId: input.threadId, toolCallId: input.toolCallId, toolName: input.toolName, params: {} },
          input.content,
          input.injectionDetection,
          input.preFenced === true,
        ).content;
    return this.messages.insertToolResultMessage({
      threadId: input.threadId, runId: input.runId, toolCallId: input.toolCallId,
      toolName: input.toolName, content: guardedContent, now: input.now,
    });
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
    this.messages.recordToolResultMessage(input);
  }

  async executeSafely(
    input: ToolExecutionContext & { controller: AbortController; subagent?: SubagentRuntime },
  ): Promise<ToolExecutionOutcome> {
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
      const onNothingToDo = this.markNothingToDoCallback;
      const onReact = this.reactToOwnerMessageCallback;
      const result = await tool.execute(input.params, {
        runId: input.runId,
        threadId: input.threadId,
        toolCallId: input.toolCallId,
        signal: input.controller.signal,
        ...(proxyAuth ? { proxyAuth } : {}),
        ...(input.subagent
          ? {}
          : {
              runSubagent: async (spawnInput: { task: string; label?: string }) =>
                this.executeSubagentCallback({
                  runId: input.runId, threadId: input.threadId,
                  controller: input.controller, task: spawnInput.task,
                  ...(spawnInput.label !== undefined ? { label: spawnInput.label } : {}),
                }),
              presentOptions: async (options: PresentedOptionDto[]) =>
                this.messages.persistPresentedOptions({
                  runId: input.runId, threadId: input.threadId, options,
                }),
              ...(onNothingToDo
                ? {
                    markNothingToDo: (reason?: string) =>
                      onNothingToDo({
                        runId: input.runId, ...(reason !== undefined ? { reason } : {}),
                      }),
                  }
                : {}),
              ...(onReact
                ? {
                    reactToOwnerMessage: (emoji: string, messageId?: number) =>
                      onReact({
                        runId: input.runId, threadId: input.threadId, emoji,
                        ...(messageId !== undefined ? { messageId } : {}),
                      }),
                  }
                : {}),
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
      return { ok: true, output, rawResult: result };
    } catch (error) {
      if (input.controller.signal.aborted) {
        return { ok: false, error: "Tool execution aborted", output: "" };
      }
      const rawOutput =
        error instanceof ToolExecutionError
          ? error.output
          : error && typeof error === "object" && "output" in error && typeof (error as { output?: unknown }).output === "string"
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
            error: wrapUntrustedToolOutput({ toolName: input.toolName, content: rawError, detection }),
            output: rawOutput
              ? wrapUntrustedToolOutput({ toolName: input.toolName, content: rawOutput, detection })
              : "",
          };
        }
      }
      return { ok: false, error: rawError, output: rawOutput };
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
    return this.messages.finalizeOutcome(input);
  }
}
