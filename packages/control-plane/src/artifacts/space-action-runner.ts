import type { RunTaintSource } from "../sentinel/taint.js";
import { acquireSpaceActionSlot } from "./space-action-concurrency.js";
import {
  DEFAULT_SPACE_ACTION_MAX_OUTPUT_BYTES,
  DEFAULT_SPACE_ACTION_MAX_RPC_CALLS,
  DEFAULT_SPACE_ACTION_TIMEOUT_MS,
  SpaceActionExecutionError,
  type RunSpaceActionOptions,
  type RunSpaceActionResult,
} from "./space-action-contract.js";
import { executeSpaceActionProcess } from "./space-action-process.js";
import type { SpaceRpcInvocationState } from "./space-action-rpc.js";

export {
  ALLOWED_SPACE_TOOL_NAMES,
  DEFAULT_SPACE_ACTION_MAX_OUTPUT_BYTES,
  DEFAULT_SPACE_ACTION_MAX_RPC_CALLS,
  DEFAULT_SPACE_ACTION_TIMEOUT_MS,
  MAX_CONCURRENT_ACTIONS_GLOBAL,
  MAX_CONCURRENT_ACTIONS_PER_SPACE,
  MAX_SPACE_ACTION_EMITTED_EVENTS,
  MAX_SPACE_ACTION_EVENT_BYTES,
  MAX_SPACE_ACTION_INFERENCE_CALLS,
  MAX_SPACE_ACTION_INFERENCE_OUTPUT_TOKENS,
  MAX_SPACE_ACTION_INFERENCE_SYSTEM_CHARS,
  MAX_SPACE_ACTION_TOTAL_EVENTS_BYTES,
  SpaceActionExecutionError,
} from "./space-action-contract.js";
export type {
  RunSpaceActionOptions,
  RunSpaceActionResult,
  SpaceActionInferenceOptions,
  SpaceArtifactContext,
  SpaceEmittedEvent,
} from "./space-action-contract.js";

export async function runSpaceAction(
  options: RunSpaceActionOptions,
): Promise<RunSpaceActionResult> {
  if (options.signal?.aborted) {
    throw new SpaceActionExecutionError(
      "SPACE_ACTION_ABORTED",
      "SPACE_ACTION_ABORTED: Space action was aborted",
    );
  }

  const releaseSlot = await acquireSpaceActionSlot(
    options.artifact.id,
    options.signal,
  );

  try {
    if (options.signal?.aborted) {
      throw new SpaceActionExecutionError(
        "SPACE_ACTION_ABORTED",
        "SPACE_ACTION_ABORTED: Space action was aborted",
      );
    }

    const timeoutMs = Math.max(
      50,
      Math.floor(options.timeoutMs ?? DEFAULT_SPACE_ACTION_TIMEOUT_MS),
    );
    const maxOutputBytes = Math.max(
      1_024,
      Math.floor(options.maxOutputBytes ?? DEFAULT_SPACE_ACTION_MAX_OUTPUT_BYTES),
    );
    const maxRpcCalls = Math.max(
      1,
      Math.floor(options.maxRpcCalls ?? DEFAULT_SPACE_ACTION_MAX_RPC_CALLS),
    );

    const seededTaint = new Set<RunTaintSource>(
      options.sentinel && options.runId
        ? options.sentinel.taint.sources(options.runId)
        : [],
    );
    const invocation: SpaceRpcInvocationState = {
      stateMutated: false,
      emittedEvents: [],
      emittedEventsBytes: 0,
      inferenceCount: 0,
      taintSources: seededTaint,
    };

    return await executeSpaceActionProcess(options, invocation, {
      timeoutMs,
      maxOutputBytes,
      maxRpcCalls,
    });
  } finally {
    releaseSlot();
  }
}
