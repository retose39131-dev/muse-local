import type {
  LlmGateway,
  LlmStreamRequest,
  LlmToolCall,
} from "../llm/gateway.js";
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
}

export interface StreamModelTurnInput {
  gateway: LlmGateway;
  request: LlmStreamRequest;
  signal: AbortSignal;
  onTextDelta?: (update: { content: string; delta: string }) => void;
}

/**
 * Consumes one model stream turn with abort handling and normalizes tool call
 * payloads. Shared by top-level Runs and Sub-agents so streaming semantics stay
 * identical across both execution paths.
 */
export async function streamModelTurn(
  input: StreamModelTurnInput,
): Promise<ModelStreamTurn> {
  const { gateway, request, signal, onTextDelta } = input;
  let content = "";
  let reasoning = "";
  let inputTokens = 0;
  let outputTokens = 0;
  const toolCalls: LlmToolCall[] = [];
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
        reasoning += event.text;
      } else if (event.type === "text-delta") {
        content += event.text;
        onTextDelta?.({ content, delta: event.text });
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
        inputTokens = event.usage.inputTokens;
        outputTokens = event.usage.outputTokens;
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
  return { content, reasoning, toolCalls, inputTokens, outputTokens };
}
