import type {
  BackgroundSubagentStatus,
  SandboxProxyAuth,
} from "@muse/shared";
import type { AgentToolRegistry } from "../agent/tools.js";
import type { LlmGateway } from "../llm/gateway.js";
import type { LlmRetryPolicy } from "../llm/retry.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { SentinelService } from "../sentinel/service.js";
import type { UsageService } from "../usage/service.js";
import type { RunStepLedger } from "./run-step-ledger.js";
import type {
  BackgroundSubagentRow,
  BackgroundSubagentStore,
} from "./background-subagent-store.js";

export interface BackgroundSubagentLoopDeps {
  clock: () => Date;
  models: ModelSettingsService;
  gateway: LlmGateway;
  usage: UsageService;
  tools: AgentToolRegistry;
  sentinel: SentinelService;
  runSteps: Pick<RunStepLedger, "insert" | "update" | "emit">;
  store: Pick<BackgroundSubagentStore, "updateStatusPhrase" | "updateTokens">;
  maxStepsPerSubagent: number;
  llmRetryPolicy?: Partial<LlmRetryPolicy>;
  isClosed: () => boolean;
}

export interface BackgroundSubagentLoopInput {
  row: BackgroundSubagentRow;
  workerRunId: string;
  controller: AbortController;
  proxyAuth: SandboxProxyAuth;
  isTimedOut: () => boolean;
  timeoutErrorMessage: string;
}

export interface BackgroundSubagentLoopOutcome {
  status: BackgroundSubagentStatus;
  summary: string | null;
  error: string | null;
  inputTokens: number;
  outputTokens: number;
}
