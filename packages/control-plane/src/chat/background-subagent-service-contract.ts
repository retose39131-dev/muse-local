import type {
  BackgroundSubagentHandoffMode,
  BackgroundSubagentKind,
  SandboxProxyAuth,
} from "@muse/shared";
import type { AgentToolRegistry } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import type { LlmGateway } from "../llm/gateway.js";
import type { LlmRetryPolicy } from "../llm/retry.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SentinelService } from "../sentinel/service.js";
import type { UsageService } from "../usage/service.js";
import type {
  BackgroundSubagentHandoffFollowupInput,
  BackgroundSubagentHandoffNotifyInput,
} from "./background-subagent-handoff.js";

export interface BackgroundSubagentRunnerContext {
  id: string;
  threadId: string;
  parentRunId: string | null;
  workerRunId: string;
  label: string;
  task: string;
  kind: BackgroundSubagentKind;
  signal: AbortSignal;
  proxyAuth: SandboxProxyAuth;
  updateStatusPhrase: (phrase: string) => void;
}

export interface BackgroundSubagentRunnerResult {
  summary: string;
  result?: unknown;
  inputTokens?: number;
  outputTokens?: number;
}

export type BackgroundSubagentRunner = (
  ctx: BackgroundSubagentRunnerContext,
) => Promise<BackgroundSubagentRunnerResult>;

export interface BackgroundSubagentServiceOptions {
  db: MuseDatabase;
  clock?: () => Date;
  models: ModelSettingsService;
  gateway: LlmGateway;
  usage: UsageService;
  tools: AgentToolRegistry;
  sentinel: SentinelService;
  realtime: Pick<RealtimeHub, "broadcast">;
  maxConcurrent?: number;
  maxStepsPerSubagent?: number;
  maxQueuedTotal?: number;
  maxQueuedPerThread?: number;
  defaultTimeoutMs?: number;
  llmRetryPolicy?: Partial<LlmRetryPolicy>;
  onHandoffFollowupRun?: (
    input: BackgroundSubagentHandoffFollowupInput,
  ) => Promise<{ runId: string } | null> | { runId: string } | null;
  onHandoffNotify?: (
    input: BackgroundSubagentHandoffNotifyInput,
  ) => Promise<void> | void;
}

export interface SpawnBackgroundSubagentInput {
  threadId: string;
  parentRunId?: string | null;
  task: string;
  label?: string;
  kind?: BackgroundSubagentKind;
  handoffMode?: BackgroundSubagentHandoffMode;
  timeoutMs?: number;
  customRunner?: BackgroundSubagentRunner;
}

export interface QueuedSubagentJob {
  id: string;
  threadId: string;
  timeoutMs: number;
  customRunner?: BackgroundSubagentRunner;
}

export interface ActiveSubagentRuntime {
  threadId: string;
  controller: AbortController;
  workerRunId: string;
}
