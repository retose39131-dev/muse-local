import {
  ToolExecutionError,
  type AgentToolContext,
  type AgentToolRegistry,
} from "../agent/tools.js";
import { streamModelTurn } from "../chat/model-stream.js";
import { createAbortError } from "../chat/run-model.js";
import type { LlmConversationMessage } from "../llm/gateway.js";
import type { BrowserResearchToolsDeps } from "./browser-research-types.js";

export async function runMeteredModelTurn(input: {
  deps: BrowserResearchToolsDeps;
  context: AgentToolContext;
  messages: LlmConversationMessage[];
  tools: ReturnType<AgentToolRegistry["descriptors"]>;
  now: () => Date;
}) {
  const { deps, context, messages, tools, now } = input;
  if (context.signal.aborted) {
    throw createAbortError();
  }
  const budget = deps.usage.evaluateRunBudget(context.runId, now());
  if (budget.exceeded) {
    throw new ToolExecutionError(budget.message ?? "Run budget limit reached");
  }
  const route = deps.models.resolveRoute("reasoning");
  const turn = await streamModelTurn({
    gateway: deps.gateway,
    request: {
      role: route.role,
      provider: route.provider,
      model: route.model,
      threadId: context.threadId,
      runId: context.runId,
      step: deps.usage.countModelSteps(context.runId),
      messages,
      tools,
      signal: context.signal,
    },
    signal: context.signal,
    ...(deps.llmRetryPolicy ? { retryPolicy: deps.llmRetryPolicy } : {}),
  });
  deps.usage.record({
    provider: route.provider,
    model: route.model,
    role: route.role,
    threadId: context.threadId,
    runId: context.runId,
    routineId: null,
    inputTokens: turn.inputTokens,
    outputTokens: turn.outputTokens,
    createdAt: now().getTime(),
  });
  return turn;
}
