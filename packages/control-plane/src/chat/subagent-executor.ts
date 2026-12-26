import { and, eq, sql } from "drizzle-orm";
import type {
  RunStepStatus,
  SubagentDto,
  SubagentStatus,
} from "@muse/shared";
import {
  PRESENT_OPTIONS_TOOL_NAME,
  SPAWN_SUBAGENT_TOOL_NAME,
} from "../agent/control-tools.js";
import { AgentToolRegistry, ToolExecutionError } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import { runSubagents, runs } from "../db/schema.js";
import type {
  LlmConversationMessage,
  LlmGateway,
  LlmToolCall,
} from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type {
  BudgetExceededKind,
  UsageService,
} from "../usage/service.js";
import {
  deriveModelStatusPhrase,
  deriveSubagentStatusPhrase,
  summarizeRunText,
} from "./presentation.js";
import {
  buildModelStepDetail,
  createAbortError,
  nextWithAbort,
  normalizeArguments,
  toSubagentDto,
  type InsertRunStepInput,
  type RunRow,
  type RunStepRow,
  type SubagentRow,
  type UpdateRunStepPatch,
} from "./run-model.js";

export interface SubagentRuntime {
  index: number;
  label: string;
  messages: LlmConversationMessage[];
  allowedTools: Set<string>;
}

export interface SubagentExecutionResult {
  subagentIndex: number;
  number: string;
  label: string;
  status: SubagentStatus;
  summary: string | null;
  inputTokens: number;
  outputTokens: number;
}

export interface SubagentExecutorHost {
  isClosed(): boolean;
  getRunRow(runId: string): RunRow | undefined;
  waitForRunResume(runId: string, signal: AbortSignal): Promise<void>;
  updateRunStatusPhrase(runId: string, phrase: string): void;
  emitRunUpdated(runId: string): void;
  peekNextStepIndex(runId: string): number;
  insertRunStep(input: InsertRunStepInput): RunStepRow;
  updateRunStep(stepId: number, patch: UpdateRunStepPatch): RunStepRow | null;
  emitRunStep(step: RunStepRow): void;
  markRunBudgetExceeded(
    runId: string,
    message: string,
    budgetKind: BudgetExceededKind | null,
  ): void;
  handleToolCalls(input: {
    runId: string;
    threadId: string;
    toolCalls: LlmToolCall[];
    nextStepIndex: number;
    controller: AbortController;
    subagent: SubagentRuntime;
  }): Promise<{ nextStepIndex: number }>;
}

export interface SubagentExecutorOptions {
  db: MuseDatabase;
  clock: () => Date;
  models: ModelSettingsService;
  gateway: LlmGateway;
  usage: UsageService;
  tools: AgentToolRegistry;
  realtime: RealtimeHub;
  host: SubagentExecutorHost;
}

export class SubagentExecutor {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly models: ModelSettingsService;
  private readonly gateway: LlmGateway;
  private readonly usage: UsageService;
  private readonly tools: AgentToolRegistry;
  private readonly realtime: RealtimeHub;
  private readonly host: SubagentExecutorHost;

  constructor(options: SubagentExecutorOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.models = options.models;
    this.gateway = options.gateway;
    this.usage = options.usage;
    this.tools = options.tools;
    this.realtime = options.realtime;
    this.host = options.host;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  toDto(row: SubagentRow): SubagentDto {
    return toSubagentDto(row);
  }

  private emitSubagent(runId: string, row: SubagentRow): void {
    const run = this.host.getRunRow(runId);
    if (!run) return;
    this.realtime.broadcast({
      type: "run.subagent",
      threadId: run.threadId,
      runId,
      subagent: toSubagentDto(row),
    });
  }

  setStatusPhrase(
    runId: string,
    subagentIndex: number,
    phrase: string,
  ): void {
    const trimmed = phrase.trim();
    if (!trimmed) return;
    const row = this.db
      .select()
      .from(runSubagents)
      .where(
        and(
          eq(runSubagents.runId, runId),
          eq(runSubagents.subagentIndex, subagentIndex),
        ),
      )
      .get();
    if (!row) return;
    if (row.status !== "running") return;
    if (row.statusPhrase !== trimmed) {
      this.db
        .update(runSubagents)
        .set({ statusPhrase: trimmed })
        .where(eq(runSubagents.id, row.id))
        .run();
      const fresh = this.db
        .select()
        .from(runSubagents)
        .where(eq(runSubagents.id, row.id))
        .get();
      if (fresh) this.emitSubagent(runId, fresh);
    }
    this.host.updateRunStatusPhrase(runId, trimmed);
  }

  private nextSubagentIndex(runId: string): number {
    const row = this.db
      .select({
        max: sql<number>`coalesce(max(${runSubagents.subagentIndex}), 0)`,
      })
      .from(runSubagents)
      .where(eq(runSubagents.runId, runId))
      .get();
    return Number(row?.max ?? 0) + 1;
  }

  private subagentAllowedToolNames(): Set<string> {
    const allowed = new Set<string>();
    const allowedPrefixes = [
      "sandbox_",
      "browser_",
      "gmail_",
      "calendar_",
      "mcp_",
      "mcporter_",
    ];
    const readOnlyOrFocused = new Set<string>([
      "web_search",
      "web_fetch",
      "list_artifacts",
      "read_artifact",
      "delete_artifact",
      "publish_artifact",
      "create_space",
      "create_document",
      "memory_search",
      "list_system_files",
      "read_system_file",
      "list_threads",
      "list_goals",
      "list_feed_posts",
      "list_ideas",
    ]);
    const denied = new Set<string>([
      SPAWN_SUBAGENT_TOOL_NAME,
      PRESENT_OPTIONS_TOOL_NAME,
    ]);
    for (const tool of this.tools.list()) {
      if (denied.has(tool.name)) continue;
      if (allowedPrefixes.some((prefix) => tool.name.startsWith(prefix))) {
        allowed.add(tool.name);
        continue;
      }
      if (readOnlyOrFocused.has(tool.name)) {
        allowed.add(tool.name);
        continue;
      }
      // Focused custom execution tools are scoped by their Sentinel action
      // target/access so top-level control-plane mutations stay out.
      try {
        const action = tool.buildAction({});
        if (action.kind === "tool") {
          if (
            action.target === "sandbox" ||
            action.target === "browser" ||
            action.target === "artifact" ||
            action.target === "gmail" ||
            action.target === "calendar"
          ) {
            allowed.add(tool.name);
          }
        } else if (action.kind === "http" && action.access === "read") {
          allowed.add(tool.name);
        }
      } catch {
        // Tools that need structured params to describe their action stay
        // unavailable unless explicitly allow-listed above.
      }
    }
    return allowed;
  }

  async runConcurrentToolBatch(input: {
    runId: string;
    threadId: string;
    toolCalls: LlmToolCall[];
    controller: AbortController;
    handleSingle: (call: LlmToolCall) => Promise<void>;
  }): Promise<{ nextStepIndex: number }> {
    const calls = input.toolCalls;
    const runOne = async (call: LlmToolCall): Promise<void> => {
      try {
        await input.handleSingle(call);
      } catch {
        // Each tool call records its own failure step and result message.
      }
    };
    const runIsRunning = (): boolean => {
      const row = this.host.getRunRow(input.runId);
      return Boolean(row && row.status === "running");
    };
    let index = 0;
    while (index < calls.length) {
      if (this.host.isClosed() || input.controller.signal.aborted) break;
      const call = calls[index]!;
      if (call.name !== SPAWN_SUBAGENT_TOOL_NAME) {
        await runOne(call);
        index += 1;
        if (!runIsRunning()) break;
        continue;
      }
      const group: LlmToolCall[] = [];
      while (
        index < calls.length &&
        calls[index]!.name === SPAWN_SUBAGENT_TOOL_NAME
      ) {
        group.push(calls[index]!);
        index += 1;
      }
      if (group.length === 1) {
        await runOne(group[0]!);
        if (!runIsRunning()) break;
        continue;
      }
      const queue = [...group];
      let cursor = 0;
      const concurrency = Math.min(3, queue.length);
      const workers = Array.from({ length: concurrency }, async () => {
        while (true) {
          if (this.host.isClosed() || input.controller.signal.aborted) return;
          const next = cursor++;
          if (next >= queue.length) return;
          await runOne(queue[next]!);
        }
      });
      await Promise.allSettled(workers);
      if (!runIsRunning()) break;
    }
    return { nextStepIndex: this.host.peekNextStepIndex(input.runId) };
  }

  async execute(input: {
    runId: string;
    threadId: string;
    controller: AbortController;
    task: string;
    label?: string;
  }): Promise<SubagentExecutionResult> {
    const run = this.host.getRunRow(input.runId);
    const routineId = run?.routineId ?? null;
    const index = this.nextSubagentIndex(input.runId);
    const number = String(index).padStart(2, "0");
    const label = input.label?.trim() || `子智能体 ${number}`;
    const startedAt = this.nowMs();
    const startPhrase = deriveSubagentStatusPhrase(label, input.task);
    let subagentRow = this.db
      .insert(runSubagents)
      .values({
        runId: input.runId,
        subagentIndex: index,
        label,
        task: input.task,
        status: "running",
        statusPhrase: startPhrase,
        summary: null,
        inputTokens: 0,
        outputTokens: 0,
        startedAt,
        completedAt: null,
      })
      .returning()
      .get();
    this.emitSubagent(input.runId, subagentRow);
    this.host.updateRunStatusPhrase(input.runId, startPhrase);

    const allowedTools = this.subagentAllowedToolNames();
    const descriptorList = this.tools
      .descriptors()
      .filter((descriptor) => allowedTools.has(descriptor.name));
    const localMessages: LlmConversationMessage[] = [
      {
        role: "system",
        content:
          "You are a focused Sub-agent inside a larger Run. Complete the assigned task using the available workspace, shell, browser and connector tools. Follow Sentinel policies and ask for approval when required. Return a concise summary of your findings and actions.",
      },
      { role: "user", content: input.task },
    ];
    const subagentRuntime: SubagentRuntime = {
      index,
      label,
      messages: localMessages,
      allowedTools,
    };

    let nextStepIndex = this.host.peekNextStepIndex(input.runId);
    let status: SubagentStatus = "running";
    let summary: string | null = null;
    let errorMessage: string | null = null;
    let budgetExceeded = false;
    let totalInputTokens = 0;
    let totalOutputTokens = 0;

    while (true) {
      if (this.host.isClosed()) {
        status = "cancelled";
        errorMessage = "Control Plane is shutting down";
        break;
      }
      if (input.controller.signal.aborted) {
        status = "cancelled";
        errorMessage = "Sub-agent aborted";
        break;
      }
      let currentRun = this.host.getRunRow(input.runId);
      if (!currentRun) {
        status = "cancelled";
        errorMessage = "Run was not found";
        break;
      }
      if (currentRun.status === "waiting_takeover") {
        try {
          await this.host.waitForRunResume(input.runId, input.controller.signal);
        } catch {
          status = "cancelled";
          errorMessage = "Sub-agent aborted";
          break;
        }
        currentRun = this.host.getRunRow(input.runId);
      }
      if (!currentRun || currentRun.status !== "running") {
        status = currentRun?.status === "failed" ? "failed" : "cancelled";
        errorMessage = `Run is ${currentRun?.status ?? "missing"}`;
        break;
      }

      const budget = this.usage.evaluateRunBudget(input.runId, this.clock());
      if (budget.exceeded) {
        const message = budget.message ?? "Run budget limit reached";
        this.host.markRunBudgetExceeded(input.runId, message, budget.kind);
        status = "failed";
        summary = message;
        errorMessage = message;
        budgetExceeded = true;
        break;
      }

      let route: ReturnType<ModelSettingsService["resolveRoute"]>;
      try {
        route = this.models.resolveRoute("reasoning");
      } catch (error) {
        status = "failed";
        errorMessage = error instanceof Error ? error.message : String(error);
        summary = errorMessage;
        break;
      }

      nextStepIndex = Math.max(
        nextStepIndex,
        this.host.peekNextStepIndex(input.runId),
      );
      const stepStartedAt = this.nowMs();
      const stepRow = this.host.insertRunStep({
        runId: input.runId,
        kind: "model",
        status: "running",
        provider: route.provider,
        model: route.model,
        detail: null,
        subagentIndex: index,
        subagentLabel: label,
        startedAt: stepStartedAt,
      });
      this.host.emitRunStep(stepRow);
      this.setStatusPhrase(
        input.runId,
        index,
        `${label}：${deriveModelStatusPhrase()}`,
      );

      let content = "";
      let reasoning = "";
      let stepInputTokens = 0;
      let stepOutputTokens = 0;
      const toolCalls: LlmToolCall[] = [];
      let stepFailedMessage: string | null = null;
      try {
        const iterator = this.gateway
          .stream({
            role: route.role,
            provider: route.provider,
            model: route.model,
            threadId: input.threadId,
            runId: input.runId,
            routineId,
            step: this.usage.countModelSteps(input.runId),
            messages: [...localMessages],
            tools: descriptorList,
            signal: input.controller.signal,
          })
          [Symbol.asyncIterator]();
        let streamFinished = false;
        try {
          while (true) {
            const result = await nextWithAbort(
              iterator,
              input.controller.signal,
            );
            if (result.done) {
              streamFinished = true;
              break;
            }
            const event = result.value;
            if (input.controller.signal.aborted) {
              throw createAbortError();
            }
            if (event.type === "reasoning-delta") {
              reasoning += event.text;
            } else if (event.type === "text-delta") {
              content += event.text;
            } else if (event.type === "tool-call") {
              if ("toolCall" in event) {
                toolCalls.push({
                  id: event.toolCall.id,
                  name: event.toolCall.name,
                  arguments: normalizeArguments(event.toolCall.arguments),
                });
              } else {
                toolCalls.push({
                  id: event.toolCallId,
                  name: event.toolName,
                  arguments: normalizeArguments(event.input),
                });
              }
            } else if (event.type === "done") {
              stepInputTokens = event.usage.inputTokens;
              stepOutputTokens = event.usage.outputTokens;
            }
          }
        } finally {
          if (!streamFinished) {
            try {
              const closing = iterator.return?.();
              if (closing && typeof closing.catch === "function") {
                void closing.catch(() => undefined);
              }
            } catch {
              // Ignore iterator cleanup failures after an abort.
            }
          }
        }
        if (input.controller.signal.aborted) {
          throw createAbortError();
        }
      } catch (error) {
        if (this.host.isClosed()) {
          status = "cancelled";
          errorMessage = "Control Plane is shutting down";
          break;
        }
        const freshRun = this.host.getRunRow(input.runId);
        const abortLike =
          input.controller.signal.aborted ||
          (error instanceof Error && error.name === "AbortError");
        if (
          abortLike ||
          freshRun?.status === "paused" ||
          freshRun?.status === "cancelled"
        ) {
          const stoppedStatus: RunStepStatus =
            freshRun?.status === "paused" ? "paused" : "cancelled";
          const stopped = this.host.updateRunStep(stepRow.id, {
            status: stoppedStatus,
            completedAt: this.nowMs(),
          });
          if (stopped) this.host.emitRunStep(stopped);
          status = "cancelled";
          errorMessage = "Sub-agent aborted";
          break;
        }
        stepFailedMessage =
          error instanceof Error ? error.message : String(error);
        const failed = this.host.updateRunStep(stepRow.id, {
          status: "failed",
          error: stepFailedMessage,
          completedAt: this.nowMs(),
        });
        if (failed) this.host.emitRunStep(failed);
        status = "failed";
        errorMessage = stepFailedMessage;
        summary = stepFailedMessage;
        break;
      }

      const completedAt = this.nowMs();
      const freshRun = this.host.getRunRow(input.runId);
      const cumulativeInput = (freshRun?.inputTokens ?? 0) + stepInputTokens;
      const cumulativeOutput = (freshRun?.outputTokens ?? 0) + stepOutputTokens;
      this.usage.record({
        provider: route.provider,
        model: route.model,
        role: route.role,
        threadId: input.threadId,
        runId: input.runId,
        routineId,
        inputTokens: stepInputTokens,
        outputTokens: stepOutputTokens,
        createdAt: completedAt,
      });
      const completedStep = this.host.updateRunStep(stepRow.id, {
        status: "completed",
        detail: buildModelStepDetail(reasoning, content, toolCalls),
        inputTokens: stepInputTokens,
        outputTokens: stepOutputTokens,
        completedAt,
      });
      if (completedStep) this.host.emitRunStep(completedStep);
      if (freshRun) {
        this.db
          .update(runs)
          .set({
            inputTokens: cumulativeInput,
            outputTokens: cumulativeOutput,
          })
          .where(eq(runs.id, input.runId))
          .run();
      }
      totalInputTokens += stepInputTokens;
      totalOutputTokens += stepOutputTokens;
      this.db
        .update(runSubagents)
        .set({
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
        })
        .where(eq(runSubagents.id, subagentRow.id))
        .run();
      subagentRow =
        this.db
          .select()
          .from(runSubagents)
          .where(eq(runSubagents.id, subagentRow.id))
          .get() ?? subagentRow;
      this.emitSubagent(input.runId, subagentRow);
      this.host.emitRunUpdated(input.runId);

      const assistantTurn: LlmConversationMessage = {
        role: "assistant",
        content,
      };
      if (toolCalls.length > 0) assistantTurn.toolCalls = toolCalls;
      localMessages.push(assistantTurn);

      if (toolCalls.length > 0) {
        const outcome = await this.host.handleToolCalls({
          runId: input.runId,
          threadId: input.threadId,
          toolCalls,
          nextStepIndex,
          controller: input.controller,
          subagent: subagentRuntime,
        });
        nextStepIndex = Math.max(
          outcome.nextStepIndex,
          this.host.peekNextStepIndex(input.runId),
        );
        continue;
      }

      summary =
        summarizeRunText(content, 2_000).trim().length > 0
          ? summarizeRunText(content, 2_000)
          : null;
      status = "completed";
      break;
    }

    const completedAt = this.nowMs();
    const finalPhrase =
      status === "completed"
        ? `${label}：已完成`
        : status === "failed"
          ? `${label}：执行失败`
          : `${label}：已取消`;
    this.db
      .update(runSubagents)
      .set({
        status,
        statusPhrase: finalPhrase,
        summary,
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
        completedAt,
      })
      .where(eq(runSubagents.id, subagentRow.id))
      .run();
    subagentRow =
      this.db
        .select()
        .from(runSubagents)
        .where(eq(runSubagents.id, subagentRow.id))
        .get() ?? subagentRow;
    this.emitSubagent(input.runId, subagentRow);

    const result: SubagentExecutionResult = {
      subagentIndex: index,
      number,
      label,
      status,
      summary,
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
    };
    if (status !== "completed") {
      if (input.controller.signal.aborted) {
        throw createAbortError();
      }
      throw new ToolExecutionError(
        errorMessage ?? `Sub-agent ${number} ${status}`,
        JSON.stringify(result),
      );
    }
    if (budgetExceeded) {
      throw new ToolExecutionError(
        errorMessage ?? "Run budget limit reached",
        JSON.stringify(result),
      );
    }
    return result;
  }
}
