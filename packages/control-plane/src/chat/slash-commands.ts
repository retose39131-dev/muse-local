import { and, eq, inArray } from "drizzle-orm";
import {
  ACTIVITY_RUN_STATUSES,
  type ChatMessageDto,
  type ThreadCommandRequest,
  type ThreadCommandResponse,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { messages, runs } from "../db/schema.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { UsageService } from "../usage/service.js";
import { foregroundThreadRunCondition } from "./activity-projector.js";
import type { ContextCompactor } from "./context-compactor.js";
import { toMessageDto, type MessageRow, type ThreadRow } from "./run-model.js";

export interface SlashCommandEngineOptions {
  db: MuseDatabase;
  clock: () => Date;
  models: ModelSettingsService;
  usage: UsageService;
  realtime: RealtimeHub;
  compactor: ContextCompactor;
  requireThread: (threadId: string) => ThreadRow;
  broadcastThreadUpdated: (threadId: string, now?: number) => void;
}

export class SlashCommandEngine {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly models: ModelSettingsService;
  private readonly usage: UsageService;
  private readonly realtime: RealtimeHub;
  private readonly compactor: ContextCompactor;
  private readonly requireThread: (threadId: string) => ThreadRow;
  private readonly broadcastThreadUpdated: (
    threadId: string,
    now?: number,
  ) => void;

  constructor(options: SlashCommandEngineOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.models = options.models;
    this.usage = options.usage;
    this.realtime = options.realtime;
    this.compactor = options.compactor;
    this.requireThread = options.requireThread;
    this.broadcastThreadUpdated = options.broadcastThreadUpdated;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private insertCommandMessage(input: {
    threadId: string;
    role: "owner" | "assistant";
    content: string;
    command: string;
    now: number;
  }): MessageRow {
    const row = this.db
      .insert(messages)
      .values({
        threadId: input.threadId,
        role: input.role,
        content: input.content,
        status: "complete",
        runId: null,
        toolCallId: null,
        toolName: null,
        toolCalls: null,
        command: input.command,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .returning()
      .get();
    this.realtime.broadcast({
      type: "thread.message.created",
      threadId: input.threadId,
      runId: null,
      message: toMessageDto(row),
    });
    return row;
  }

  private statusContent(threadId: string, usageDisplay: boolean): string {
    const route = this.models.getRoute("reasoning");
    const status = this.usage.getThreadTokenStatus(threadId);
    const model = route.model?.trim() || "unconfigured";
    return [
      `model=${model}`,
      `total_input_tokens=${status.totalInputTokens}`,
      `total_output_tokens=${status.totalOutputTokens}`,
      `total_tokens=${status.totalTokens}`,
      `session_input_tokens=${status.sessionMainInputTokens}`,
      `session_output_tokens=${status.sessionMainOutputTokens}`,
      `session_tokens=${status.sessionTokens}`,
      `session_subagent_input_tokens=${status.subagentInputTokens}`,
      `session_subagent_output_tokens=${status.subagentOutputTokens}`,
      `subagent_tokens=${status.subagentTokens}`,
      `session_aggregate_input_tokens=${status.sessionAggregateInputTokens}`,
      `session_aggregate_output_tokens=${status.sessionAggregateOutputTokens}`,
      `context_used=${status.contextUsed}`,
      `context_window=${status.contextWindow}`,
      `context_percent=${status.contextPercent.toFixed(1)}%`,
      `context_available=${status.contextAvailable}`,
      `usage=${usageDisplay ? "on" : "off"}`,
      `cost=unavailable`,
    ].join("\n");
  }

  private hasBlockingRun(threadId: string): boolean {
    return (
      this.db
        .select({ id: runs.id })
        .from(runs)
        .where(
          and(
            eq(runs.threadId, threadId),
            inArray(runs.status, [...ACTIVITY_RUN_STATUSES]),
            foregroundThreadRunCondition(),
          ),
        )
        .limit(1)
        .get() !== undefined
    );
  }

  private executeClear(threadId: string): ThreadCommandResponse {
    const blocked = this.hasBlockingRun(threadId);
    const ownerRow = this.insertCommandMessage({
      threadId,
      role: "owner",
      content: "/clear",
      command: "clear",
      now: this.nowMs(),
    });
    const assistantNow = this.nowMs();
    const assistantRow = this.insertCommandMessage({
      threadId,
      role: "assistant",
      content: blocked
        ? "当前有任务正在运行，无法清除对话，请先停止当前任务。"
        : "对话已清除。",
      command: "clear",
      now: assistantNow,
    });
    if (!blocked) {
      this.compactor.clear(threadId, assistantRow.id, assistantNow);
    }
    this.broadcastThreadUpdated(threadId, assistantNow);
    const serialized: ChatMessageDto[] = [
      toMessageDto(ownerRow),
      toMessageDto(assistantRow),
    ];
    return {
      messages: serialized,
      cleared: !blocked,
      ...(!blocked ? { clearedAfterMessageId: assistantRow.id } : {}),
    };
  }

  async execute(
    threadId: string,
    request: ThreadCommandRequest,
  ): Promise<ThreadCommandResponse> {
    this.requireThread(threadId);
    const command = request.command;
    const commandName = command.slice(1);
    if (commandName === "clear") {
      return this.executeClear(threadId);
    }

    const ownerRow = this.insertCommandMessage({
      threadId,
      role: "owner",
      content: command,
      command: commandName,
      now: this.nowMs(),
    });

    let responseContent: string;
    let compactSummary: string | null = null;
    if (commandName === "status") {
      responseContent = this.statusContent(
        threadId,
        request.usageDisplay ?? false,
      );
    } else {
      const compacted = await this.compactor.compact(threadId);
      responseContent = compacted.content;
      compactSummary = compacted.summary ?? null;
    }

    const assistantNow = this.nowMs();
    const assistantRow = this.insertCommandMessage({
      threadId,
      role: "assistant",
      content: responseContent,
      command: commandName,
      now: assistantNow,
    });
    if (compactSummary !== null) {
      this.compactor.saveSummary(
        threadId,
        assistantRow.id,
        compactSummary,
        assistantNow,
      );
    }
    this.broadcastThreadUpdated(threadId, assistantNow);
    const serialized: ChatMessageDto[] = [
      toMessageDto(ownerRow),
      toMessageDto(assistantRow),
    ];
    return { messages: serialized };
  }
}
