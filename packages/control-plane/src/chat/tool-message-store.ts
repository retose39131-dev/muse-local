import { and, desc, eq } from "drizzle-orm";
import type { ChatMessageDto, PresentedOptionDto } from "@muse/shared";
import type { AgentTool, AgentToolRegistry } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import { messages, threads } from "../db/schema.js";
import type { RealtimeHub } from "../realtime/hub.js";
import { serializePresentedOptions } from "./presentation.js";
import {
  clampStoredOutput,
  toolStepDetail,
  type MessageRow,
  type RunRow,
  type RunStepRow,
  type UpdateRunStepPatch,
} from "./run-model.js";
import type { SubagentRuntime } from "./subagent-executor.js";

export interface ToolMessageStoreOptions {
  db: MuseDatabase;
  clock: () => Date;
  realtime: RealtimeHub;
  tools: Pick<AgentToolRegistry, "get">;
  getRunRow: (runId: string) => RunRow | undefined;
  serializeMessage: (row: MessageRow) => ChatMessageDto;
  updateRunStep: (
    stepId: number,
    patch: UpdateRunStepPatch,
  ) => RunStepRow | null;
  emitRunStep: (step: RunStepRow) => void;
  emitRunUpdated: (runId: string) => void;
}

export interface InsertToolResultMessageInput {
  threadId: string;
  runId: string;
  toolCallId: string;
  toolName: string;
  content: string;
  now: number;
}

export interface RecordToolResultMessageInput
  extends InsertToolResultMessageInput {
  subagent?: SubagentRuntime;
}

export interface PersistPresentedOptionsInput {
  runId: string;
  threadId: string;
  options: PresentedOptionDto[];
}

export type ToolStepOutcome =
  | { ok: true; output: string; rawResult: unknown }
  | { ok: false; error: string; output: string };

export interface FinalizeToolOutcomeInput {
  runId: string;
  threadId: string;
  toolCallId: string;
  toolName: string;
  toolStep: RunStepRow;
  params: Record<string, unknown>;
  outcome: ToolStepOutcome;
  subagent?: SubagentRuntime;
}

function failedToolResultContent(outcome: {
  error: string;
  output: string;
}): string {
  const payload: Record<string, unknown> = { error: outcome.error };
  if (outcome.output) payload.output = outcome.output;
  return JSON.stringify(payload);
}

/** Persistence module for tool result messages, step payloads and presented options. */
export class ToolMessageStore {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly realtime: RealtimeHub;
  private readonly tools: Pick<AgentToolRegistry, "get">;
  private readonly getRunRow: (runId: string) => RunRow | undefined;
  private readonly serializeMessage: (row: MessageRow) => ChatMessageDto;
  private readonly updateRunStep: ToolMessageStoreOptions["updateRunStep"];
  private readonly emitRunStep: (step: RunStepRow) => void;
  private readonly emitRunUpdated: (runId: string) => void;

  constructor(options: ToolMessageStoreOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.realtime = options.realtime;
    this.tools = options.tools;
    this.getRunRow = options.getRunRow;
    this.serializeMessage = options.serializeMessage;
    this.updateRunStep = options.updateRunStep;
    this.emitRunStep = options.emitRunStep;
    this.emitRunUpdated = options.emitRunUpdated;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  insertToolResultMessage(input: InsertToolResultMessageInput): MessageRow {
    const row = this.db
      .insert(messages)
      .values({
        threadId: input.threadId,
        role: "tool",
        content: input.content,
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

  recordToolResultMessage(input: RecordToolResultMessageInput): void {
    if (input.subagent) {
      input.subagent.messages.push({
        role: "tool",
        content: input.content,
        toolCallId: input.toolCallId,
        toolName: input.toolName,
      });
      return;
    }
    this.insertToolResultMessage(input);
  }

  async persistPresentedOptions(
    input: PersistPresentedOptionsInput,
  ): Promise<void> {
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

  finalizeOutcome(input: FinalizeToolOutcomeInput): { stopped: boolean } {
    const { runId, threadId, toolCallId, toolName, params, outcome } = input;
    const currentRun = this.getRunRow(runId);
    const stoppedStatus =
      currentRun?.status === "paused" || currentRun?.status === "cancelled"
        ? currentRun.status
        : null;
    const storedOutput = clampStoredOutput(outcome.output);

    if (stoppedStatus) {
      const stopped = this.updateRunStep(input.toolStep.id, {
        status: stoppedStatus,
        output: storedOutput,
        completedAt: this.nowMs(),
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
      const updated = this.updateRunStep(input.toolStep.id, {
        status: "completed",
        detail: toolStepDetail(
          toolName,
          params,
          this.tools.get(toolName) as AgentTool | undefined,
          outcome.rawResult,
        ),
        output: storedOutput,
        error: null,
        completedAt: this.nowMs(),
      });
      if (updated) this.emitRunStep(updated);
      return { stopped: false };
    }

    this.recordToolResultMessage({
      threadId,
      runId,
      toolCallId,
      toolName,
      content: failedToolResultContent(outcome),
      now: this.nowMs(),
      ...(input.subagent ? { subagent: input.subagent } : {}),
    });
    const updated = this.updateRunStep(input.toolStep.id, {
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
