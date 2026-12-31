import { randomUUID } from "node:crypto";
import type { LlmConversationMessage, LlmGateway } from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { UsageService } from "../usage/service.js";
import {
  MAX_SPACE_ACTION_INFERENCE_OUTPUT_TOKENS,
  MAX_SPACE_ACTION_INFERENCE_SYSTEM_CHARS,
  SpaceActionExecutionError,
  type SpaceActionInferenceOptions,
} from "./space-action-contract.js";

const MAX_INFERENCE_PROMPT_CHARS = 32_768;

export async function runSpaceInference(input: {
  prompt: string;
  opts?: SpaceActionInferenceOptions;
  llmGateway?: LlmGateway;
  models?: ModelSettingsService;
  usage?: UsageService;
  threadId: string | null;
  runId: string | null;
  signal: AbortSignal;
}): Promise<string> {
  if (!input.llmGateway) {
    throw new SpaceActionExecutionError(
      "SPACE_INFERENCE_UNAVAILABLE",
      "SPACE_INFERENCE_UNAVAILABLE: LLM gateway is not configured for Space actions",
    );
  }
  const prompt = input.prompt.trim();
  if (!prompt || prompt.length > MAX_INFERENCE_PROMPT_CHARS) {
    throw new SpaceActionExecutionError(
      "INVALID_INFERENCE_PROMPT",
      `INVALID_INFERENCE_PROMPT: prompt must be between 1 and ${MAX_INFERENCE_PROMPT_CHARS} characters`,
    );
  }

  if (input.usage) {
    if (input.runId) {
      const verdict = input.usage.evaluateRunBudget(input.runId);
      if (verdict.exceeded) {
        throw new SpaceActionExecutionError(
          "SPACE_INFERENCE_BUDGET_EXCEEDED",
          `SPACE_INFERENCE_BUDGET_EXCEEDED: ${verdict.message ?? verdict.kind ?? "budget limit exceeded"}`,
        );
      }
    } else if (input.usage.isOverGlobalBudget()) {
      throw new SpaceActionExecutionError(
        "SPACE_INFERENCE_BUDGET_EXCEEDED",
        "SPACE_INFERENCE_BUDGET_EXCEEDED: Global inference budget exceeded",
      );
    }
  }

  const maxTokens = Math.max(
    1,
    Math.min(
      MAX_SPACE_ACTION_INFERENCE_OUTPUT_TOKENS,
      Math.floor(input.opts?.maxTokens ?? MAX_SPACE_ACTION_INFERENCE_OUTPUT_TOKENS),
    ),
  );
  const maxChars = maxTokens * 4;

  let provider = "space-stub";
  let model = "space-stub";
  if (input.models) {
    const route = input.models.resolveRoute("reasoning");
    provider = route.provider;
    model = route.model;
  }

  const messages: LlmConversationMessage[] = [];
  let systemChars = 0;
  if (typeof input.opts?.system === "string" && input.opts.system.trim()) {
    const cappedSystem = input.opts.system
      .trim()
      .slice(0, MAX_SPACE_ACTION_INFERENCE_SYSTEM_CHARS);
    systemChars = cappedSystem.length;
    messages.push({ role: "system", content: cappedSystem });
  }
  messages.push({ role: "user", content: prompt });

  const streamAbort = new AbortController();
  const onParentAbort = () => streamAbort.abort();
  if (input.signal.aborted) {
    streamAbort.abort();
  } else {
    input.signal.addEventListener("abort", onParentAbort, { once: true });
  }

  let output = "";
  let recordedInputTokens = Math.max(1, Math.ceil((prompt.length + systemChars) / 4));
  let recordedOutputTokens = 0;
  let sawUsage = false;

  try {
    for await (const event of input.llmGateway.stream({
      role: "reasoning",
      provider,
      model,
      threadId: input.threadId ?? "main",
      runId: input.runId ?? `space_inf_${randomUUID()}`,
      step: 0,
      messages,
      signal: streamAbort.signal,
    })) {
      if (event.type === "text-delta") {
        output += event.text;
        if (output.length >= maxChars) {
          output = output.slice(0, maxChars);
          streamAbort.abort();
          break;
        }
      } else if (event.type === "done" && event.usage) {
        recordedInputTokens = event.usage.inputTokens;
        recordedOutputTokens = event.usage.outputTokens;
        sawUsage = true;
      }
    }
  } finally {
    input.signal.removeEventListener("abort", onParentAbort);
    if (input.usage) {
      input.usage.record({
        provider,
        model,
        role: "reasoning",
        threadId: input.threadId,
        runId: input.runId,
        inputTokens: recordedInputTokens,
        outputTokens: sawUsage
          ? recordedOutputTokens
          : Math.max(0, Math.ceil(output.length / 4)),
      });
    }
  }
  return output;
}
