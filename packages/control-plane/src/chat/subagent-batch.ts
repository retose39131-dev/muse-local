import { SPAWN_SUBAGENT_TOOL_NAME } from "../agent/control-tools.js";
import type { LlmToolCall } from "../llm/gateway.js";

const MAX_CONCURRENT_SUBAGENT_SPAWNS = 3;

export interface ConcurrentSubagentBatchInput {
  toolCalls: LlmToolCall[];
  controller: AbortController;
  handleSingle: (call: LlmToolCall) => Promise<void>;
  isClosed: () => boolean;
  isRunRunning: () => boolean;
}

/**
 * Executes one model turn's tool calls sequentially, except consecutive
 * `spawn_subagent` calls which fan out with bounded parallelism.
 */
export async function runConcurrentSubagentBatch(
  input: ConcurrentSubagentBatchInput,
): Promise<void> {
  const calls = input.toolCalls;
  const runOne = async (call: LlmToolCall): Promise<void> => {
    try {
      await input.handleSingle(call);
    } catch {
      // Each tool call records its own failure step and result message.
    }
  };
  let index = 0;
  while (index < calls.length) {
    if (input.isClosed() || input.controller.signal.aborted) break;
    const call = calls[index]!;
    if (call.name !== SPAWN_SUBAGENT_TOOL_NAME) {
      await runOne(call);
      index += 1;
      if (!input.isRunRunning()) break;
      continue;
    }
    const group: LlmToolCall[] = [];
    while (
      index < calls.length &&
      calls[index]!.name === SPAWN_SUBAGENT_TOOL_NAME
    ) {
      group.push(calls[index]!);
      index += 1;
    }
    if (group.length === 1) {
      await runOne(group[0]!);
      if (!input.isRunRunning()) break;
      continue;
    }
    const queue = [...group];
    let cursor = 0;
    const concurrency = Math.min(MAX_CONCURRENT_SUBAGENT_SPAWNS, queue.length);
    const workers = Array.from({ length: concurrency }, async () => {
      while (true) {
        if (input.isClosed() || input.controller.signal.aborted) return;
        const next = cursor++;
        if (next >= queue.length) return;
        await runOne(queue[next]!);
      }
    });
    await Promise.allSettled(workers);
    if (!input.isRunRunning()) break;
  }
}
