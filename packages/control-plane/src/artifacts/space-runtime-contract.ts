import type {
  ArtifactDto,
  SpaceActionCaller,
  SpaceActionSourceDto,
  SpaceDefinitionDto,
  SpaceIconId,
} from "@muse/shared";
import type { AgentToolRegistry } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import type { LlmGateway } from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { SentinelService } from "../sentinel/service.js";
import type { UsageService } from "../usage/service.js";
import type { ArtifactService } from "./service.js";
import type { SpaceDbManager } from "./space-db.js";
import type { SpaceStateStore } from "./space-state-store.js";

export interface SpaceRuntimeServiceOptions {
  db: MuseDatabase;
  artifacts: ArtifactService;
  sandbox: SandboxClientLike;
  spaceStates: SpaceStateStore;
  spaceDb?: SpaceDbManager;
  dataDir?: string;
  realtime?: RealtimeHub;
  sentinel?: SentinelService;
  tools?: AgentToolRegistry;
  llmGateway?: LlmGateway;
  models?: ModelSettingsService;
  usage?: UsageService;
  clock?: () => Date;
  actionTimeoutMs?: number;
}

export interface CreateFullstackSpaceInput {
  title: string;
  html: string;
  actions: readonly SpaceActionSourceDto[];
  schemaSql?: string;
  initialState?: Record<string, unknown>;
  fileName?: string;
  icon?: SpaceIconId;
  pinned?: boolean;
  threadId: string;
  runId: string;
  signal?: AbortSignal;
}

export interface CreateFullstackSpaceResult {
  artifact: ArtifactDto;
  definition: SpaceDefinitionDto;
}

export interface InvokeSpaceActionInput {
  artifactId: string;
  action: string;
  input?: Record<string, unknown>;
  caller: SpaceActionCaller;
  runId?: string | null;
  threadId?: string | null;
  signal?: AbortSignal;
}

export interface SpaceRuntimeContext {
  db: MuseDatabase;
  artifacts: ArtifactService;
  sandbox: SandboxClientLike;
  spaceStates: SpaceStateStore;
  spaceDb: SpaceDbManager;
  realtime?: RealtimeHub;
  sentinel?: SentinelService;
  tools?: AgentToolRegistry;
  llmGateway?: LlmGateway;
  models?: ModelSettingsService;
  usage?: UsageService;
  clock: () => Date;
  actionTimeoutMs?: number;
}
