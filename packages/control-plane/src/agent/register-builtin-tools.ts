import type Database from "better-sqlite3";
import type { ArtifactService } from "../artifacts/service.js";
import { createArtifactLibraryTools } from "../artifacts/builtin-tools.js";
import { createSidebarAgentTools } from "../artifacts/sidebar-tools.js";
import type { SpaceRuntimeService } from "../artifacts/space-runtime.js";
import { createSpaceRuntimeTools } from "../artifacts/space-runtime-tools.js";
import { createPublishArtifactTool } from "../artifacts/tool.js";
import type { ChatWidgetService } from "../widgets/service.js";
import { createWidgetAgentTools } from "../widgets/tools.js";
import { createBrowserResearchTools } from "../browser/research-tools.js";
import type { BrowserSessionService } from "../browser/service.js";
import type { BackgroundSubagentService } from "../chat/background-subagent-service.js";
import { createBackgroundSubagentTools } from "../chat/background-subagent-tools.js";
import type { ChatOrchestrator } from "../chat/orchestrator.js";
import { createThreadAgentTools } from "../chat/thread-tools.js";
import type { GoogleWorkspaceConnectorService } from "../connectors/service.js";
import { createGoogleConnectorTools } from "../connectors/tools.js";
import type { McpConnectorService } from "../connectors/mcp/service.js";
import type { ApiAccessService } from "../credentials/api-access-service.js";
import { createApiAccessAgentTools } from "../credentials/api-access-tools.js";
import type { WebsiteCredentialService } from "../credentials/service.js";
import type { ForgetService } from "../data-controls/forget-service.js";
import { createForgetAgentTools } from "../data-controls/forget-tools.js";
import type { MuseDatabase } from "../db/client.js";
import type { EventHookService } from "../event-hooks/service.js";
import { createEventHookAgentTools } from "../event-hooks/tools.js";
import type { FeedRegenerateService } from "../feed/feed-regenerate-service.js";
import type { FeedService } from "../feed/service.js";
import { createFeedAgentTools } from "../feed/tools.js";
import type { GoalSubgoalsService } from "../goals/goal-subgoals-service.js";
import type { GoalService } from "../goals/service.js";
import { createGoalAgentTools } from "../goals/tools.js";
import type { IdeasService } from "../ideas/service.js";
import { createIdeaAgentTools } from "../ideas/tools.js";
import type { SelfImprovementService } from "../self-improvement/service.js";
import { createSelfImprovementTools } from "../self-improvement/tools.js";
import type { LlmGateway } from "../llm/gateway.js";
import type { LlmRetryPolicy } from "../llm/retry.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { MemoryService } from "../memory/service.js";
import type { UsageService } from "../usage/service.js";
import { createMemoryAgentTools } from "../memory/tools.js";
import type { RoutineService } from "../routines/service.js";
import { createRoutineAgentTools } from "../routines/tools.js";
import {
  createBrowserAgentTools,
  supportsBrowserTools,
} from "../sandbox/browser-tools.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import { createSandboxAgentTools } from "../sandbox/tools.js";
import type { SentinelService } from "../sentinel/service.js";
import type { SkillsService } from "../skills/service.js";
import { createSkillsAndDiscoveryTools } from "../skills/tools.js";
import type { SystemFilesService } from "../system-files/service.js";
import { createSystemFileAgentTools } from "../system-files/tools.js";
import type { SearchSettingsService } from "../web/search-settings.js";
import { createWebAgentTools } from "../web/tools.js";
import { createBuiltinControlTools } from "./control-tools.js";
import { createMuseDbTool } from "./muse-db-tool.js";
import {
  createToolNamespaceTools,
  type ToolNamespaceCatalog,
} from "./tool-namespaces.js";
import type { AgentTool, AgentToolRegistry } from "./tools.js";
import type { TodoStore } from "./todo-store.js";
import { createTodoAgentTools } from "./todo-tools.js";

function registerMissing(
  registry: AgentToolRegistry,
  list: readonly AgentTool[],
): void {
  for (const tool of list) {
    if (!registry.get(tool.name)) registry.register(tool);
  }
}

export function registerCoreSandboxAndConnectorTools(input: {
  tools: AgentToolRegistry;
  sandboxClient: SandboxClientLike;
  browserSession: BrowserSessionService;
  credentials: WebsiteCredentialService;
  artifacts: ArtifactService;
  connectors: GoogleWorkspaceConnectorService;
  sentinel: SentinelService;
}): void {
  registerMissing(input.tools, createSandboxAgentTools(input.sandboxClient));
  if (supportsBrowserTools(input.sandboxClient)) {
    registerMissing(
      input.tools,
      createBrowserAgentTools(input.sandboxClient, {
        browserSession: input.browserSession,
        credentials: input.credentials,
      }),
    );
  }
  registerMissing(input.tools, [
    createPublishArtifactTool(input.artifacts),
    ...createBuiltinControlTools(),
    ...createGoogleConnectorTools(input.connectors, {
      sentinel: input.sentinel,
    }),
  ]);
}

export function registerDomainAndDiscoveryTools(input: {
  tools: AgentToolRegistry;
  db: MuseDatabase;
  sqlite: Database.Database;
  chat: ChatOrchestrator;
  memory: MemoryService;
  goals: GoalService;
  goalSubgoals?: GoalSubgoalsService;
  feed: FeedService;
  feedRegenerate?: FeedRegenerateService;
  ideas: IdeasService;
  systemFiles: SystemFilesService;
  artifacts: ArtifactService;
  spaceRuntime: SpaceRuntimeService;
  widgets: ChatWidgetService;
  sandboxClient: SandboxClientLike;
  searchSettings: SearchSettingsService;
  sentinel: SentinelService;
  routines: RoutineService;
  eventHooks: EventHookService;
  todoStore: TodoStore;
  toolNamespaces: ToolNamespaceCatalog;
  skills: SkillsService;
  connectors: GoogleWorkspaceConnectorService;
  mcp: McpConnectorService;
  backgroundSubagents: BackgroundSubagentService;
  apiAccess?: ApiAccessService;
  forget?: ForgetService;
  selfImprovement?: SelfImprovementService;
  models: ModelSettingsService;
  gateway: LlmGateway;
  usage: UsageService;
  llmRetryPolicy?: Partial<LlmRetryPolicy>;
  clock?: () => Date;
}): void {
  registerMissing(input.tools, [
    ...createThreadAgentTools(input.chat),
    ...createMemoryAgentTools(input.memory),
    ...createGoalAgentTools(input.goals, input.goalSubgoals),
    ...createFeedAgentTools(input.feed, input.feedRegenerate),
    ...createIdeaAgentTools(input.ideas),
    ...(input.apiAccess ? createApiAccessAgentTools(input.apiAccess) : []),
    ...(input.forget ? createForgetAgentTools(input.forget) : []),
    ...(input.selfImprovement ? createSelfImprovementTools(input.selfImprovement) : []),
    ...createSystemFileAgentTools(input.systemFiles),
    ...createArtifactLibraryTools(input.artifacts, input.sandboxClient),
    ...createSpaceRuntimeTools(input.spaceRuntime),
    ...createSidebarAgentTools(input.artifacts),
    ...createWidgetAgentTools(input.widgets),
    ...createBackgroundSubagentTools(input.backgroundSubagents),
    ...createBrowserResearchTools({
      tools: input.tools,
      sentinel: input.sentinel,
      models: input.models,
      gateway: input.gateway,
      usage: input.usage,
      sandboxClient: input.sandboxClient,
      llmRetryPolicy: input.llmRetryPolicy,
      clock: input.clock,
      spawnBackground: (spawnInput) =>
        input.backgroundSubagents.spawn({
          threadId: spawnInput.threadId,
          parentRunId: spawnInput.parentRunId,
          task: spawnInput.task,
          label: spawnInput.label,
          kind: spawnInput.kind,
          handoffMode: "followup_run",
          customRunner: (ctx) =>
            spawnInput.runner({
              workerRunId: ctx.workerRunId,
              threadId: ctx.threadId,
              signal: ctx.signal,
              proxyAuth: ctx.proxyAuth,
            }),
        }),
    }),
    ...createWebAgentTools({
      searchSettings: input.searchSettings,
      sentinel: input.sentinel,
    }),
    ...createRoutineAgentTools(input.routines, input.db),
    ...createEventHookAgentTools(input.eventHooks),
    ...createTodoAgentTools(input.todoStore),
    createMuseDbTool(input.sqlite),
    ...createToolNamespaceTools(input.toolNamespaces),
    ...createSkillsAndDiscoveryTools({
      skills: input.skills,
      connectors: input.connectors,
      mcp: input.mcp,
      sandboxClient: input.sandboxClient,
    }),
  ]);
}
