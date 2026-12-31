import type { LlmGateway } from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { UsageService } from "../usage/service.js";
import type { ContextCompactor } from "./context-compactor.js";
import {
  buildCompactionPromptMessages,
  type ThreadContextSnapshot,
} from "./context-compactor-helpers.js";
import { streamModelTurn, type ModelStreamTurn } from "./model-stream.js";
import { createAbortError } from "./run-model.js";
import {
  DEFAULT_MAX_EXISTING_SUMMARY_CHARS,
  boundRowsForCompaction,
  truncateForCompaction,
  type AutoCompactionSplit,
} from "./auto-compaction-window.js";

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export interface RunAutoCompactionSummaryDeps {
  contextCompactor: Pick<ContextCompactor, "saveSummary">;
  clock: () => Date;
  models: ModelSettingsService;
  gateway: LlmGateway;
  usage: UsageService;
  isClosed: () => boolean;
}

export interface RunAutoCompactionSummaryInput {
  threadId: string;
  runId: string;
  routineId?: string | null;
  snapshot: ThreadContextSnapshot;
  split: AutoCompactionSplit;
  signal?: AbortSignal;
  onCompacting?: () => void;
}

export type RunAutoCompactionSummaryOutcome =
  | { compacted: false }
  | { compacted: true; summaryThroughMessageId: number };

export async function runAutoCompactionSummary(
  deps: RunAutoCompactionSummaryDeps,
  input: RunAutoCompactionSummaryInput,
): Promise<RunAutoCompactionSummaryOutcome> {
  const boundedSummary = input.snapshot.summary
    ? truncateForCompaction(
        input.snapshot.summary,
        DEFAULT_MAX_EXISTING_SUMMARY_CHARS,
      )
    : null;
  const promptMessages = buildCompactionPromptMessages({
    boundary: input.snapshot.boundary,
    summary: boundedSummary,
    messages: boundRowsForCompaction(input.split.olderRows),
  });
  if (!promptMessages) {
    return { compacted: false };
  }

  let route: ReturnType<ModelSettingsService["resolveRoute"]>;
  try {
    route = deps.models.resolveRoute("reasoning");
  } catch {
    return { compacted: false };
  }

  input.onCompacting?.();

  const signal = input.signal ?? new AbortController().signal;
  let turn: ModelStreamTurn;
  try {
    turn = await streamModelTurn({
      gateway: deps.gateway,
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
    return { compacted: false };
  }

  if (input.signal?.aborted) {
    throw createAbortError();
  }
  if (deps.isClosed()) {
    return { compacted: false };
  }

  if (turn.inputTokens > 0 || turn.outputTokens > 0) {
    deps.usage.record({
      provider: route.provider,
      model: route.model,
      role: route.role,
      threadId: input.threadId,
      runId: input.runId,
      routineId: input.routineId ?? null,
      inputTokens: turn.inputTokens,
      outputTokens: turn.outputTokens,
      createdAt: deps.clock().getTime(),
    });
  }

  const summary = turn.content.trim();
  if (!summary) {
    return { compacted: false };
  }

  deps.contextCompactor.saveSummary(
    input.threadId,
    input.split.summaryThroughMessageId,
    summary,
    deps.clock().getTime(),
  );

  return {
    compacted: true,
    summaryThroughMessageId: input.split.summaryThroughMessageId,
  };
}
