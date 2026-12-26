import type {
  ChatMessageDto,
  ThreadCommandRequest,
  ThreadCommandResponse,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { messages } from "../db/schema.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { UsageService } from "../usage/service.js";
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
      `total_tokens=${status.totalTokens}`,
      `session_tokens=${status.sessionTokens}`,
      `subagent_tokens=${status.subagentTokens}`,
      `context_used=${status.contextUsed}`,
      `context_window=${status.contextWindow}`,
      `context_percent=${status.contextPercent.toFixed(1)}%`,
      `context_available=${status.contextAvailable}`,
      `usage=${usageDisplay ? "on" : "off"}`,
      `cost=unavailable`,
    ].join("\n");
  }

  async execute(
    threadId: string,
    request: ThreadCommandRequest,
  ): Promise<ThreadCommandResponse> {
    this.requireThread(threadId);
    const command = request.command;
    const commandName = command.slice(1);
    const ownerRow = this.insertCommandMessage({
      threadId,
      role: "owner",
      content: command,
      command: commandName,
      now: this.nowMs(),
    });

    let responseContent: string;
    let compactSummary: string | null = null;
    let shouldClear = false;
    if (commandName === "status") {
      responseContent = this.statusContent(
        threadId,
        request.usageDisplay ?? false,
      );
    } else if (commandName === "clear") {
      responseContent = "对话已清除。";
      shouldClear = true;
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
    if (shouldClear) {
      this.compactor.clear(threadId, assistantRow.id, assistantNow);
    } else if (compactSummary !== null) {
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
