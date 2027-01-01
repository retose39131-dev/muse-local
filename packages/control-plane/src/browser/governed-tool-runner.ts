import type { AgentToolContext } from "../agent/tools.js";
import type { BrowserResearchBackgroundRunnerContext } from "./browser-research-types.js";

export {
  InjectedToolError,
  SentinelBlockedError,
  assertAllowedBrowseUrl,
  assertAllowedUrlSyntax,
  isAbortLike,
  parseHttpUrl,
  parseJsonObjectFromOutput,
  parseToolParams,
} from "./browser-tool-guards.js";
export { invokeSentinelGovernedTool } from "./browser-governed-tool.js";
export { runMeteredModelTurn } from "./browser-metered-turn.js";
export type {
  BrowserResearchBackgroundRunnerContext,
  BrowserResearchBackgroundRunnerResult,
  BrowserResearchBackgroundSpawnInput,
  BrowserResearchBackgroundSpawnResult,
  BrowserResearchToolsDeps,
  GovernedToolInvocationResult,
} from "./browser-research-types.js";

/**
 * Builds an isolated tool execution context for a background worker Run.
 * Uses only the worker's own `proxyAuth` and NEVER falls back to the parent
 * Run's credentials, which are revoked as soon as the parent Run finishes.
 */
export function buildWorkerToolContext(
  workerCtx: BrowserResearchBackgroundRunnerContext,
  parentContext: AgentToolContext,
): AgentToolContext {
  return {
    runId: workerCtx.workerRunId,
    threadId: workerCtx.threadId,
    toolCallId: parentContext.toolCallId,
    signal: workerCtx.signal,
    ...(workerCtx.proxyAuth ? { proxyAuth: workerCtx.proxyAuth } : {}),
  };
}
