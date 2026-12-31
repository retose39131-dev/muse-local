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
  parseToolCalls,
  type MessageRow,
} from "./run-model.js";
import { CHARS_PER_TOKEN } from "./thread-clear-boundary.js";

const IMAGE_PART_TOKENS = 1024;
const DEFAULT_SOFT_THRESHOLD_TOKENS = 80_000;
const DEFAULT_KEEP_RECENT_MESSAGES = 6;
const DEFAULT_MIN_MESSAGES_TO_COMPACT = 8;
const DEFAULT_MAX_COMPACTION_TOTAL_CHARS = 120_000;
const DEFAULT_MAX_COMPACTION_MESSAGE_CHARS = 12_000;
const DEFAULT_MAX_EXISTING_SUMMARY_CHARS = 16_000;
const COMPACTION_TRUNCATION_MARKER = "\n...[truncated for compaction]";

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
  onCompacting?: () => void;
}

export interface MaybeCompactResult {
  compacted: boolean;
  estimatedTokensBefore: number;
  summaryThroughMessageId?: number;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function truncateForCompaction(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  if (maxChars <= COMPACTION_TRUNCATION_MARKER.length) {
    return COMPACTION_TRUNCATION_MARKER.trimStart().slice(
      0,
      Math.max(0, maxChars),
    );
  }
  const headLen = maxChars - COMPACTION_TRUNCATION_MARKER.length;
  return `${text.slice(0, headLen).trimEnd()}${COMPACTION_TRUNCATION_MARKER}`;
}

function boundToolCallsForCompaction(
  rawToolCalls: string | null,
  maxChars: number,
): string | null {
  if (!rawToolCalls) return null;
  if (rawToolCalls.length <= maxChars) return rawToolCalls;
  const parsed = parseToolCalls(rawToolCalls);
  if (parsed.length === 0) return null;
  const stubbed = parsed.map((call) => ({
    id: call.id,
    name: call.name,
    arguments: { _truncated: "[truncated for compaction]" },
  }));
  const serialized = JSON.stringify(stubbed);
  if (serialized.length <= maxChars) return serialized;
  const kept: typeof stubbed = [];
  for (const call of stubbed) {
    const candidate = JSON.stringify([...kept, call]);
    if (candidate.length > maxChars) break;
    kept.push(call);
  }
  return kept.length > 0 ? JSON.stringify(kept) : null;
}

function boundRowsForCompaction(
  rows: readonly MessageRow[],
  maxTotalChars = DEFAULT_MAX_COMPACTION_TOTAL_CHARS,
  maxMessageChars = DEFAULT_MAX_COMPACTION_MESSAGE_CHARS,
): MessageRow[] {
  const bounded: MessageRow[] = [];
  let remaining = maxTotalChars;
  let truncatedTail = false;

  for (const row of rows) {
    const rowBudget = Math.min(maxMessageChars, remaining);
    if (rowBudget <= COMPACTION_TRUNCATION_MARKER.length) {
      truncatedTail = true;
      break;
    }

    const content = truncateForCompaction(row.content, rowBudget);
    remaining = Math.max(0, remaining - content.length - 24);

    let toolCalls = row.toolCalls;
    if (toolCalls) {
      const toolBudget = Math.min(maxMessageChars, remaining);
      const hadValidToolCalls = parseToolCalls(toolCalls).length > 0;
      toolCalls =
        toolBudget > 40
          ? boundToolCallsForCompaction(toolCalls, toolBudget)
          : null;
      if (toolCalls) {
        remaining = Math.max(0, remaining - toolCalls.length - 24);
      } else if (hadValidToolCalls) {
        truncatedTail = true;
      }
    }

    bounded.push({ ...row, content, toolCalls });
  }

  if (truncatedTail && bounded.length > 0) {
    const last = bounded[bounded.length - 1]!;
    if (!last.content.includes("[truncated for compaction]")) {
      bounded[bounded.length - 1] = {
        ...last,
        content: last.content
          ? `${last.content}${COMPACTION_TRUNCATION_MARKER}`
          : COMPACTION_TRUNCATION_MARKER.trimStart(),
      };
    }
  }

  return bounded;
}

function resolveMinMessagesToCompact(input: {
  force: boolean;
  keepRecent: number;
  hasKeepRecentOverride: boolean;
  configuredMinMessages?: number;
}): number {
  const minimumSplittable = input.keepRecent + 2;
  if (input.force) {
    return minimumSplittable;
  }
  if (input.hasKeepRecentOverride && input.configuredMinMessages === undefined) {
    return minimumSplittable;
  }
  return Math.max(
    input.configuredMinMessages ?? DEFAULT_MIN_MESSAGES_TO_COMPACT,
    minimumSplittable,
  );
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
  private readonly configuredMinMessagesToCompact?: number;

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
    this.configuredMinMessagesToCompact = options.minMessagesToCompact;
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
    const minRequired = resolveMinMessagesToCompact({
      force: Boolean(input.force),
      keepRecent,
      hasKeepRecentOverride: input.keepRecentMessages !== undefined,
      configuredMinMessages: this.configuredMinMessagesToCompact,
    });
    if (snapshot.messages.length < minRequired) {
      return { compacted: false, estimatedTokensBefore };
    }

    const split = selectAutoCompactionSplit(snapshot.messages, keepRecent);
    if (!split) {
      return { compacted: false, estimatedTokensBefore };
    }

    const boundedSummary = snapshot.summary
      ? truncateForCompaction(
          snapshot.summary,
          DEFAULT_MAX_EXISTING_SUMMARY_CHARS,
        )
      : null;
    const promptMessages = buildCompactionPromptMessages({
      boundary: snapshot.boundary,
      summary: boundedSummary,
      messages: boundRowsForCompaction(split.olderRows),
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

    input.onCompacting?.();

    const signal = input.signal ?? new AbortController().signal;
    let turn: ModelStreamTurn;
    try {
      turn = await streamModelTurn({
        gateway: this.gateway,
        request: {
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
        },
        signal,
        retryPolicy: { maxRetries: 0 },
      });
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

    if (turn.inputTokens > 0 || turn.outputTokens > 0) {
      this.usage.record({
        provider: route.provider,
        model: route.model,
        role: route.role,
        threadId: input.threadId,
        runId: input.runId,
        routineId: input.routineId ?? null,
        inputTokens: turn.inputTokens,
        outputTokens: turn.outputTokens,
        createdAt: this.clock().getTime(),
      });
    }

    const summary = turn.content.trim();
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
  onCompacted?: () => void;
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
  let proactiveNotified = false;
  const proactive = await input.autoCompactor.maybeCompact({
    threadId: input.request.threadId,
    runId: input.request.runId,
    routineId: input.request.routineId ?? null,
    conversation: messages,
    tools: input.request.tools,
    signal: input.signal,
    onCompacting: () => {
      proactiveNotified = true;
      input.onCompacting?.();
    },
  });
  if (proactive.compacted) {
    messages = await input.rebuildConversation();
  }
  if (proactiveNotified || proactive.compacted) {
    input.onCompacted?.();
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
    let reactiveNotified = false;
    const reactive = await input.autoCompactor.maybeCompact({
      threadId: input.request.threadId,
      runId: input.request.runId,
      routineId: input.request.routineId ?? null,
      conversation: messages,
      tools: input.request.tools,
      signal: input.signal,
      force: true,
      keepRecentMessages: 2,
      onCompacting: () => {
        reactiveNotified = true;
        input.onCompacting?.();
      },
    });
    if (!reactive.compacted) {
      if (reactiveNotified) {
        input.onCompacted?.();
      }
      throw error;
    }
    const compactedMessages = await input.rebuildConversation();
    input.onCompacted?.();
    return await streamModelTurn({
      gateway: input.gateway,
      request: { ...input.request, messages: compactedMessages },
      signal: input.signal,
      onTextDelta: wrappedOnTextDelta,
      retryPolicy: input.retryPolicy,
    });
  }
}
