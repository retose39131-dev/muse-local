import type { ArtifactDto } from "@muse/shared";
import type { AgentToolRegistry } from "../agent/tools.js";
import type { LlmGateway } from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { SentinelService } from "../sentinel/service.js";
import type { UsageService } from "../usage/service.js";
import type { SpaceDbManager } from "./space-db.js";
import type { SpaceStateStore } from "./space-state-store.js";

export const DEFAULT_SPACE_ACTION_TIMEOUT_MS = 5_000;
export const DEFAULT_SPACE_ACTION_MAX_OUTPUT_BYTES = 512 * 1024;
export const DEFAULT_SPACE_ACTION_MAX_RPC_CALLS = 64;
export const MAX_SPACE_ACTION_EMITTED_EVENTS = 16;
export const MAX_SPACE_ACTION_EVENT_BYTES = 16 * 1024;
export const MAX_SPACE_ACTION_TOTAL_EVENTS_BYTES = 64 * 1024;
export const MAX_SPACE_ACTION_INFERENCE_CALLS = 2;
export const MAX_SPACE_ACTION_INFERENCE_OUTPUT_TOKENS = 1_024;
export const MAX_SPACE_ACTION_INFERENCE_SYSTEM_CHARS = 4_000;
export const MAX_CONCURRENT_ACTIONS_PER_SPACE = 2;
export const MAX_CONCURRENT_ACTIONS_GLOBAL = 8;

/**
 * Explicit allowlist of safe read-only / domain tools a Space action may call
 * via `ctx.tool(name, params)`. Every other tool (including Sandbox, edit,
 * thread write, routine creation, hooks, browser, system files, memory, DB,
 * sidebar, widgets, and Space recursion tools) is denied fail-closed.
 */
export const ALLOWED_SPACE_TOOL_NAMES: ReadonlySet<string> = new Set([
  "list_artifacts",
  "read_artifact",
  "list_goals",
  "list_feed_posts",
  "list_ideas",
  "routine_list",
  "routine_status",
  "todo_read",
  "web_search",
  "web_fetch",
]);

export interface SpaceArtifactContext {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
}

export interface SpaceEmittedEvent {
  event: string;
  payload: unknown;
}

export interface SpaceActionInferenceOptions {
  system?: string;
  maxTokens?: number;
}

export interface RunSpaceActionOptions {
  artifact: Pick<ArtifactDto, "id" | "title" | "fileName" | "mimeType">;
  code: string;
  input: Record<string, unknown>;
  spaceDb: SpaceDbManager;
  spaceStates: SpaceStateStore;
  sentinel?: SentinelService;
  tools?: AgentToolRegistry;
  extraAllowedTools?: readonly string[];
  llmGateway?: LlmGateway;
  models?: ModelSettingsService;
  usage?: UsageService;
  threadId?: string | null;
  runId?: string | null;
  timeoutMs?: number;
  maxOutputBytes?: number;
  maxRpcCalls?: number;
  signal?: AbortSignal;
}

export interface RunSpaceActionResult {
  result: unknown;
  stateMutated: boolean;
  state?: Record<string, unknown>;
  stateUpdatedAt?: string | null;
  emittedEvents: SpaceEmittedEvent[];
}

export class SpaceActionExecutionError extends Error {
  readonly code: string;
  stateMutated?: boolean;
  state?: Record<string, unknown>;
  stateUpdatedAt?: string | null;

  constructor(code: string, message: string) {
    super(message);
    this.name = "SpaceActionExecutionError";
    this.code = code;
  }
}
