import type {
  LlmGateway,
  LlmStreamRequest,
  LlmToolCall,
} from "../llm/gateway.js";
import {
  DEFAULT_LLM_RETRY_POLICY,
  classifyRetryableLlmError,
  computeRetryDelayMs,
  sleepWithAbort,
  type LlmRetryPolicy,
} from "../llm/retry.js";
import {
  createAbortError,
  nextWithAbort,
  normalizeArguments,
} from "./run-model.js";

export interface ModelStreamTurn {
  content: string;
  reasoning: string;
  toolCalls: LlmToolCall[];
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  cacheWriteTokens?: number;
  retriesUsed?: number;
}

export interface StreamModelTurnInput {
  gateway: LlmGateway;
  request: LlmStreamRequest;
  signal: AbortSignal;
  onTextDelta?: (update: { content: string; delta: string }) => void;
  retryPolicy?: Partial<LlmRetryPolicy>;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  onRetry?: (info: { attempt: number; delayMs: number; reason: string }) => void;
}

/**
 * Consumes one model stream turn with abort handling, safe pre-output transient
 * retries, and normalized tool call payloads. Shared by top-level Runs and
 * Sub-agents so streaming semantics stay identical across both execution paths.
 */
export async function streamModelTurn(
  input: StreamModelTurnInput,
): Promise<ModelStreamTurn> {
  const { gateway, request, signal, onTextDelta, onRetry } = input;
  const policy: LlmRetryPolicy = {
    ...DEFAULT_LLM_RETRY_POLICY,
    ...input.retryPolicy,
  };
  const sleep = input.sleep ?? sleepWithAbort;

  for (let attempt = 0; ; attempt += 1) {
    if (signal.aborted) {
      throw createAbortError();
    }

    let content = "";
    let reasoning = "";
    let inputTokens = 0;
    let outputTokens = 0;
    let cachedInputTokens = 0;
    let cacheWriteTokens = 0;
    let emittedAnyOutput = false;
    const toolCalls: LlmToolCall[] = [];

    try {
      const iterator = gateway
        .stream({ ...request, signal })
        [Symbol.asyncIterator]();
      let streamFinished = false;
      try {
        while (true) {
          const result = await nextWithAbort(iterator, signal);
          if (result.done) {
            streamFinished = true;
            break;
          }
          const event = result.value;
          if (signal.aborted) {
            throw createAbortError();
          }
          if (event.type === "reasoning-delta") {
            emittedAnyOutput = true;
            reasoning += event.text;
          } else if (event.type === "text-delta") {
            emittedAnyOutput = true;
            content += event.text;
            onTextDelta?.({ content, delta: event.text });
          } else if (event.type === "tool-call") {
            emittedAnyOutput = true;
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
            inputTokens = event.usage.inputTokens;
            outputTokens = event.usage.outputTokens;
            cachedInputTokens = event.usage.cachedInputTokens ?? 0;
            cacheWriteTokens = event.usage.cacheWriteTokens ?? 0;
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
      if (signal.aborted) {
        throw createAbortError();
      }
      return {
        content,
        reasoning,
        toolCalls,
        inputTokens,
        outputTokens,
        ...(cachedInputTokens > 0 ? { cachedInputTokens } : {}),
        ...(cacheWriteTokens > 0 ? { cacheWriteTokens } : {}),
        retriesUsed: attempt,
      };
    } catch (error) {
      if (
        emittedAnyOutput ||
        signal.aborted ||
        attempt >= Math.max(0, policy.maxRetries)
      ) {
        throw error;
      }
      const classification = classifyRetryableLlmError(error, {
        maxRetryAfterMs: policy.maxRetryAfterMs,
      });
      if (!classification.retryable) {
        throw error;
      }
      const delayMs = computeRetryDelayMs(
        attempt,
        policy,
        classification.retryAfterMs,
      );
      onRetry?.({
        attempt: attempt + 1,
        delayMs,
        reason: classification.reason,
      });
      await sleep(delayMs, signal);
    }
  }
}
