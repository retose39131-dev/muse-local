import type {
  BackgroundSubagentStatus,
  SandboxProxyAuth,
} from "@muse/shared";
import type { AgentToolRegistry } from "../agent/tools.js";
import type { LlmGateway } from "../llm/gateway.js";
import type { LlmRetryPolicy } from "../llm/retry.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { PromptInjectionDetection } from "../sentinel/prompt-injection.js";
import type { SentinelService } from "../sentinel/service.js";
import type { UsageService } from "../usage/service.js";

export interface BrowserResearchBackgroundRunnerContext {
  workerRunId: string;
  threadId: string;
  signal: AbortSignal;
  proxyAuth?: SandboxProxyAuth;
}

export interface BrowserResearchBackgroundRunnerResult {
  summary: string;
  result?: unknown;
  inputTokens?: number;
  outputTokens?: number;
}

export interface BrowserResearchBackgroundSpawnInput {
  threadId: string;
  parentRunId: string;
  task: string;
  label: string;
  kind: "browse" | "deep_research";
  runner: (
    ctx: BrowserResearchBackgroundRunnerContext,
  ) => Promise<BrowserResearchBackgroundRunnerResult>;
}

export interface BrowserResearchBackgroundSpawnResult {
  id: string;
  status: BackgroundSubagentStatus;
  label: string;
}

export interface BrowserResearchToolsDeps {
  tools: AgentToolRegistry;
  sentinel: SentinelService;
  models: ModelSettingsService;
  gateway: LlmGateway;
  usage: UsageService;
  sandboxClient?: Pick<SandboxClientLike, "readFile" | "readFileRaw">;
  clock?: () => Date;
  llmRetryPolicy?: Partial<LlmRetryPolicy>;
  /** Test-only escape hatch for loopback fixtures; production always enforces SSRF protection. */
  allowPrivateUrls?: boolean;
  spawnBackground?: (
    input: BrowserResearchBackgroundSpawnInput,
  ) => BrowserResearchBackgroundSpawnResult;
}

export interface GovernedToolInvocationResult {
  output: string;
  rawResult: unknown;
  promptInjectionDetected: boolean;
  detection: PromptInjectionDetection | null;
}
