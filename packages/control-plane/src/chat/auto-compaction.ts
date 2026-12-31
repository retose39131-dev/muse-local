import type {
  LlmConversationMessage,
  LlmGateway,
  LlmToolDescriptor,
} from "../llm/gateway.js";
import { isContextLengthError, type LlmRetryPolicy } from "../llm/retry.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { UsageService } from "../usage/service.js";
import type { ContextCompactor } from "./context-compactor.js";
import {
  streamModelTurn,
  type ModelStreamTurn,
  type StreamModelTurnInput,
} from "./model-stream.js";
import { createAbortError } from "./run-model.js";
import { estimateConversationTokens } from "./auto-compaction-tokens.js";
import {
  DEFAULT_KEEP_RECENT_MESSAGES,
  resolveMinMessagesToCompact,
  selectAutoCompactionSplit,
} from "./auto-compaction-window.js";
import { runAutoCompactionSummary } from "./auto-compaction-summary.js";

export {
  estimateConversationTokens,
  estimateMessageTokens,
} from "./auto-compaction-tokens.js";
export {
  selectAutoCompactionSplit,
  type AutoCompactionSplit,
} from "./auto-compaction-window.js";

const DEFAULT_SOFT_THRESHOLD_TOKENS = 80_000;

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

    const outcome = await runAutoCompactionSummary(
      {
        contextCompactor: this.contextCompactor,
        clock: this.clock,
        models: this.models,
        gateway: this.gateway,
        usage: this.usage,
        isClosed: this.isClosed,
      },
      {
        threadId: input.threadId,
        runId: input.runId,
        routineId: input.routineId ?? null,
        snapshot,
        split,
        ...(input.signal ? { signal: input.signal } : {}),
        ...(input.onCompacting ? { onCompacting: input.onCompacting } : {}),
      },
    );

    if (!outcome.compacted) {
      return { compacted: false, estimatedTokensBefore };
    }

    return {
      compacted: true,
      estimatedTokensBefore,
      summaryThroughMessageId: outcome.summaryThroughMessageId,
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
