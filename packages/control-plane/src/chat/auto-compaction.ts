import type {
  LlmConversationMessage,
  LlmGateway,
  LlmToolDescriptor,
} from "../llm/gateway.js";
import { isContextLengthError, type LlmRetryPolicy } from "../llm/retry.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { UsageService } from "../usage/service.js";
import type { ContextCompactor } from "./context-compactor.js";
import { buildCompactionPromptMessages } from "./context-compactor-helpers.js";
import {
  streamModelTurn,
  type ModelStreamTurn,
  type StreamModelTurnInput,
} from "./model-stream.js";
import {
  createAbortError,
  nextWithAbort,
  parseToolCalls,
  type MessageRow,
} from "./run-model.js";

const CHARS_PER_TOKEN = 3.5;
const IMAGE_PART_TOKENS = 1024;
const DEFAULT_SOFT_THRESHOLD_TOKENS = 80_000;
const DEFAULT_KEEP_RECENT_MESSAGES = 6;
const DEFAULT_MIN_MESSAGES_TO_COMPACT = 8;

export interface AutoCompactionSplit {
  olderRows: MessageRow[];
  keptRows: MessageRow[];
  summaryThroughMessageId: number;
}

export interface AutoCompactionCoordinatorOptions {
  contextCompactor: Pick<ContextCompactor, "snapshot" | "saveSummary">;
  clock: () => Date;
  models: ModelSettingsService;
  gateway: LlmGateway;
  usage: UsageService;
  isClosed: () => boolean;
  softThresholdTokens?: number;
  keepRecentMessages?: number;
  minMessagesToCompact?: number;
}

export interface MaybeCompactInput {
  threadId: string;
  runId: string;
  routineId?: string | null;
  conversation: readonly LlmConversationMessage[];
  tools?: readonly LlmToolDescriptor[];
  signal?: AbortSignal;
  force?: boolean;
  keepRecentMessages?: number;
}

export interface MaybeCompactResult {
  compacted: boolean;
  estimatedTokensBefore: number;
  summaryThroughMessageId?: number;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export function estimateMessageTokens(message: LlmConversationMessage): number {
  let chars = 0;
  let imageTokens = 0;

  if (typeof message.content === "string") {
    chars += message.content.length;
  } else {
    for (const part of message.content) {
      if (part.type === "text") {
        chars += part.text.length;
      } else if (part.type === "image") {
        imageTokens += IMAGE_PART_TOKENS;
      }
    }
  }

  if (message.toolCalls && message.toolCalls.length > 0) {
    for (const call of message.toolCalls) {
      chars +=
        call.id.length +
        call.name.length +
        JSON.stringify(call.arguments ?? {}).length;
    }
  }
  if (message.toolName) {
    chars += message.toolName.length;
  }
  if (message.toolCallId) {
    chars += message.toolCallId.length;
  }

  return Math.ceil(chars / CHARS_PER_TOKEN) + imageTokens;
}

export function estimateConversationTokens(
  messages: readonly LlmConversationMessage[],
  tools?: readonly LlmToolDescriptor[],
): number {
  let total = 0;
  for (const message of messages) {
    total += estimateMessageTokens(message);
  }
  if (tools && tools.length > 0) {
    total += Math.ceil(JSON.stringify(tools).length / CHARS_PER_TOKEN);
  }
  return total;
}

/**
 * Selects a safe boundary that compacts older Thread messages into a rolling
 * summary while preserving at least `keepRecentMessages` recent messages.
 *
 * Never slices between an assistant `toolCalls` message and any of its matching
 * `role === "tool"` results (including interleaved Owner steering messages),
 * and never leaves an orphan `role === "tool"` message at the start of
 * `keptRows`.
 */
export function selectAutoCompactionSplit(
  rows: readonly MessageRow[],
  keepRecentMessages = DEFAULT_KEEP_RECENT_MESSAGES,
): AutoCompactionSplit | null {
  const keepCount = Math.max(1, Math.floor(keepRecentMessages));
  if (rows.length < keepCount + 2) {
    return null;
  }

  // Map each tool row index to the nearest preceding assistant row that issued
  // its matching toolCallId.
  const assistantCallIdsByIndex = new Map<number, Set<string>>();
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (row.role !== "assistant" || !row.toolCalls) continue;
    const parsed = parseToolCalls(row.toolCalls);
    if (parsed.length === 0) continue;
    const ids = new Set<string>();
    for (const call of parsed) {
      const trimmed = call.id.trim();
      if (trimmed) ids.add(trimmed);
    }
    if (ids.size > 0) {
      assistantCallIdsByIndex.set(i, ids);
    }
  }

  const toolOwnerByIndex = new Map<number, number>();
  for (let j = 0; j < rows.length; j += 1) {
    const row = rows[j]!;
    if (row.role !== "tool") continue;
    const callId = row.toolCallId?.trim() ?? "";
    if (!callId) continue;
    for (let i = j - 1; i >= 0; i -= 1) {
      if (assistantCallIdsByIndex.get(i)?.has(callId)) {
        toolOwnerByIndex.set(j, i);
        break;
      }
    }
  }

  let splitIndex = rows.length - keepCount;
  while (splitIndex > 0) {
    let earliestCrossingOwner = splitIndex;
    for (const [toolIdx, ownerIdx] of toolOwnerByIndex.entries()) {
      if (toolIdx >= splitIndex && ownerIdx < earliestCrossingOwner) {
        earliestCrossingOwner = ownerIdx;
      }
    }
    if (earliestCrossingOwner < splitIndex) {
      splitIndex = earliestCrossingOwner;
      continue;
    }
    if (rows[splitIndex]?.role === "tool") {
      splitIndex -= 1;
      continue;
    }
    break;
  }

  if (splitIndex <= 0) {
    return null;
  }

  const olderRows = rows.slice(0, splitIndex);
  const keptRows = rows.slice(splitIndex);
  const summaryThroughMessageId = olderRows[olderRows.length - 1]!.id;
  return {
    olderRows,
    keptRows,
    summaryThroughMessageId,
  };
}

/**
 * Coordinates proactive (threshold-based) and reactive (`force: true`) rolling
 * context compaction for active Runs while preserving recent turns and tool
 * call/result integrity.
 */
export class AutoCompactionCoordinator {
  private readonly contextCompactor: Pick<
    ContextCompactor,
    "snapshot" | "saveSummary"
  >;
  private readonly clock: () => Date;
  private readonly models: ModelSettingsService;
  private readonly gateway: LlmGateway;
  private readonly usage: UsageService;
  private readonly isClosed: () => boolean;
  private readonly softThresholdTokens: number;
  private readonly keepRecentMessages: number;
  private readonly minMessagesToCompact: number;
  private readonly hasExplicitMinMessages: boolean;

  constructor(options: AutoCompactionCoordinatorOptions) {
    this.contextCompactor = options.contextCompactor;
    this.clock = options.clock;
    this.models = options.models;
    this.gateway = options.gateway;
    this.usage = options.usage;
    this.isClosed = options.isClosed;
    this.softThresholdTokens =
      options.softThresholdTokens ?? DEFAULT_SOFT_THRESHOLD_TOKENS;
    this.keepRecentMessages =
      options.keepRecentMessages ?? DEFAULT_KEEP_RECENT_MESSAGES;
    this.minMessagesToCompact =
      options.minMessagesToCompact ?? DEFAULT_MIN_MESSAGES_TO_COMPACT;
    this.hasExplicitMinMessages = options.minMessagesToCompact !== undefined;
  }

  async maybeCompact(input: MaybeCompactInput): Promise<MaybeCompactResult> {
    const estimatedTokensBefore = estimateConversationTokens(
      input.conversation,
      input.tools,
    );
    if (input.signal?.aborted) {
      throw createAbortError();
    }
    if (this.isClosed()) {
      return { compacted: false, estimatedTokensBefore };
    }
    if (!input.force && estimatedTokensBefore < this.softThresholdTokens) {
      return { compacted: false, estimatedTokensBefore };
    }

    const keepRecent = input.keepRecentMessages ?? this.keepRecentMessages;
    const snapshot = this.contextCompactor.snapshot(input.threadId);
    const minRequired =
      input.force ||
      (input.keepRecentMessages !== undefined && !this.hasExplicitMinMessages)
        ? keepRecent + 2
        : Math.max(this.minMessagesToCompact, keepRecent + 2);
    if (snapshot.messages.length < minRequired) {
      return { compacted: false, estimatedTokensBefore };
    }

    const split = selectAutoCompactionSplit(snapshot.messages, keepRecent);
    if (!split) {
      return { compacted: false, estimatedTokensBefore };
    }

    const promptMessages = buildCompactionPromptMessages({
      boundary: snapshot.boundary,
      summary: snapshot.summary,
      messages: split.olderRows,
    });
    if (!promptMessages) {
      return { compacted: false, estimatedTokensBefore };
    }

    let route: ReturnType<ModelSettingsService["resolveRoute"]>;
    try {
      route = this.models.resolveRoute("reasoning");
    } catch {
      return { compacted: false, estimatedTokensBefore };
    }

    let raw = "";
    try {
      const iterator = this.gateway
        .stream({
          role: route.role,
          provider: route.provider,
          model: route.model,
          threadId: input.threadId,
          runId: input.runId,
          routineId: input.routineId ?? null,
          step: 0,
          purpose: "context_compaction",
          messages: promptMessages,
          ...(input.signal ? { signal: input.signal } : {}),
        })
        [Symbol.asyncIterator]();
      let streamFinished = false;
      try {
        while (true) {
          const step = input.signal
            ? await nextWithAbort(iterator, input.signal)
            : await iterator.next();
          if (step.done) {
            streamFinished = true;
            break;
          }
          if (input.signal?.aborted) {
            throw createAbortError();
          }
          if (this.isClosed()) {
            return { compacted: false, estimatedTokensBefore };
          }
          const event = step.value;
          if (event.type === "text-delta") {
            raw += event.text;
          } else if (event.type === "done") {
            if (event.usage.inputTokens > 0 || event.usage.outputTokens > 0) {
              this.usage.record({
                provider: route.provider,
                model: route.model,
                role: route.role,
                threadId: input.threadId,
                runId: input.runId,
                routineId: input.routineId ?? null,
                inputTokens: event.usage.inputTokens,
                outputTokens: event.usage.outputTokens,
                createdAt: this.clock().getTime(),
              });
            }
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
            // Ignore iterator cleanup failures after abort or close.
          }
        }
      }
    } catch (error) {
      if (input.signal?.aborted || isAbortError(error)) {
        throw isAbortError(error) ? error : createAbortError();
      }
      return { compacted: false, estimatedTokensBefore };
    }

    if (input.signal?.aborted) {
      throw createAbortError();
    }
    if (this.isClosed()) {
      return { compacted: false, estimatedTokensBefore };
    }

    const summary = raw.trim();
    if (!summary) {
      return { compacted: false, estimatedTokensBefore };
    }

    this.contextCompactor.saveSummary(
      input.threadId,
      split.summaryThroughMessageId,
      summary,
      this.clock().getTime(),
    );

    return {
      compacted: true,
      estimatedTokensBefore,
      summaryThroughMessageId: split.summaryThroughMessageId,
    };
  }
}

export interface StreamTurnWithAutoCompactionInput {
  autoCompactor: AutoCompactionCoordinator;
  gateway: LlmGateway;
  request: StreamModelTurnInput["request"];
  signal: AbortSignal;
  rebuildConversation: () => Promise<LlmConversationMessage[]>;
  onCompacting?: () => void;
  onTextDelta?: StreamModelTurnInput["onTextDelta"];
  retryPolicy?: Partial<LlmRetryPolicy>;
}

/**
 * Wraps `streamModelTurn` with proactive pre-turn auto-compaction and one-shot
 * reactive recovery on provider context-length overflow (only before any text
 * delta is emitted).
 */
export async function streamModelTurnWithAutoCompaction(
  input: StreamTurnWithAutoCompactionInput,
): Promise<ModelStreamTurn> {
  let messages = input.request.messages;
  const proactive = await input.autoCompactor.maybeCompact({
    threadId: input.request.threadId,
    runId: input.request.runId,
    routineId: input.request.routineId ?? null,
    conversation: messages,
    tools: input.request.tools,
    signal: input.signal,
  });
  if (proactive.compacted) {
    input.onCompacting?.();
    messages = await input.rebuildConversation();
  }

  let emittedAnyDelta = false;
  const wrappedOnTextDelta: StreamModelTurnInput["onTextDelta"] = input.onTextDelta
    ? (update) => {
        emittedAnyDelta = true;
        input.onTextDelta!(update);
      }
    : undefined;

  try {
    return await streamModelTurn({
      gateway: input.gateway,
      request: { ...input.request, messages },
      signal: input.signal,
      onTextDelta: wrappedOnTextDelta,
      retryPolicy: input.retryPolicy,
    });
  } catch (error) {
    if (
      emittedAnyDelta ||
      input.signal.aborted ||
      !isContextLengthError(error)
    ) {
      throw error;
    }
    input.onCompacting?.();
    const reactive = await input.autoCompactor.maybeCompact({
      threadId: input.request.threadId,
      runId: input.request.runId,
      routineId: input.request.routineId ?? null,
      conversation: messages,
      tools: input.request.tools,
      signal: input.signal,
      force: true,
      keepRecentMessages: 2,
    });
    if (!reactive.compacted) {
      throw error;
    }
    const compactedMessages = await input.rebuildConversation();
    return await streamModelTurn({
      gateway: input.gateway,
      request: { ...input.request, messages: compactedMessages },
      signal: input.signal,
      onTextDelta: wrappedOnTextDelta,
      retryPolicy: input.retryPolicy,
    });
  }
}
