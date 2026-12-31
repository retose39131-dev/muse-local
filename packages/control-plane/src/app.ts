import { mkdirSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import path from "node:path";
import { HTTPException } from "hono/http-exception";
import { Hono } from "hono";
import { SERVICE_NAMES } from "@muse/shared";
import {
  registerCoreSandboxAndConnectorTools,
  registerDomainAndDiscoveryTools,
} from "./agent/register-builtin-tools.js";
import { ToolNamespaceCatalog } from "./agent/tool-namespaces.js";
import { TodoStore } from "./agent/todo-store.js";
import { AgentToolRegistry, type AgentTool } from "./agent/tools.js";
import { AuthService, DEFAULT_SESSION_TTL_MS } from "./auth/service.js";
import { ArtifactService } from "./artifacts/service.js";
import { SpaceRuntimeService } from "./artifacts/space-runtime.js";
import { SpaceStateStore } from "./artifacts/space-state-store.js";
import { AssistantService } from "./assistant/service.js";
import { BrowserSessionService } from "./browser/service.js";
import { VncWebSocketProxy } from "./browser/vnc-proxy.js";
import { AttachmentService } from "./chat/attachment-service.js";
import { BackgroundSubagentService } from "./chat/background-subagent-service.js";
import { ChatOrchestrator } from "./chat/orchestrator.js";
import { CONTROL_PLANE_VERSION, defaultWebDistDir, type CookieSecurePreference } from "./config.js";
import { GoogleWorkspaceConnectorService } from "./connectors/service.js";
import { WebsiteCredentialService } from "./credentials/service.js";
import type { GoogleWorkspaceEndpoints } from "./connectors/google-api.js";
import { DataControlsService } from "./data-controls/service.js";
import { openDatabase, type MuseDatabase } from "./db/client.js";
import { AppError } from "./errors.js";
import { EventHookService } from "./event-hooks/service.js";
import { FeedService } from "./feed/service.js";
import { GoalService } from "./goals/service.js";
import { HeartbeatService } from "./heartbeat/service.js";
import { serveWebDist } from "./http/static.js";
import { apiError, type ApiErrorStatus, type MuseAppEnv } from "./http/context.js";
import {
  registerAuthenticatedAuthRoutes,
  registerAuthGuard,
  registerPublicAuthRoutes,
} from "./http/routes/auth-routes.js";
import { registerChatRoutes } from "./http/routes/chat-routes.js";
import { registerConnectorRoutes } from "./http/routes/connectors-routes.js";
import { registerEventHookRoutes } from "./http/routes/event-hooks-routes.js";
import { registerSandboxRoutes } from "./http/routes/sandbox-routes.js";
import { registerSentinelRoutes } from "./http/routes/sentinel-routes.js";
import { registerSettingsRoutes } from "./http/routes/settings-routes.js";
import { registerSubagentRoutes } from "./http/routes/subagent-routes.js";
import { registerWidgetRoutes } from "./http/routes/widget-routes.js";
import { registerWorkspaceRoutes } from "./http/routes/workspace-routes.js";
import { IdeasService } from "./ideas/service.js";
import { CloudLlmGateway, type LlmGateway } from "./llm/gateway.js";
import type { LlmRetryPolicy } from "./llm/retry.js";
import { ModelSettingsService } from "./llm/settings.js";
import { McpConnectorService } from "./connectors/mcp/service.js";
import { MemoryService } from "./memory/service.js";
import { NotificationService } from "./notifications/service.js";
import { RealtimeHub } from "./realtime/hub.js";
import { RoutineService } from "./routines/service.js";
import { SandboxClient, type SandboxClientLike } from "./sandbox/client.js";
import { InternalCertificateAuthority } from "./sentinel/certificate-authority.js";
import {
  SentinelProxy,
  resolveProxyActiveRunId,
  type SentinelProxyUpstreamTlsOptions,
} from "./sentinel/proxy.js";
import { SentinelService } from "./sentinel/service.js";
import { OwnerSettingsService } from "./settings/owner-settings.js";
import { SkillsService } from "./skills/service.js";
import { createPromptCatalogProviders } from "./skills/prompt-catalog.js";
import { SystemFilesService } from "./system-files/service.js";
import { UsageService } from "./usage/service.js";
import { Vault } from "./vault/vault.js";
import { SearchSettingsService } from "./web/search-settings.js";
import { ChatWidgetService } from "./widgets/service.js";
import { createMilestone4Services, registerMilestone4Routes, type Milestone4Services } from "./register-m4-services.js";

const websocketAttachers = new WeakMap<
  Hono<MuseAppEnv>,
  (server: HttpServer) => void
>();

export function attachControlPlaneWebSocket(
  app: Hono<MuseAppEnv>,
  server: HttpServer,
): void {
  websocketAttachers.get(app)?.(server);
}

export interface CreateControlPlaneOptions {
  dataDir: string;
  dbPath?: string;
  masterKey: Buffer;
  webDistDir?: string;
  sandboxUrl?: string | null;
  sandboxUrlFile?: string | null;
  sandboxTimeoutMs?: number;
  sandboxClient?: SandboxClientLike;
  sessionTtlMs?: number;
  cookieSecure?: CookieSecurePreference;
  clock?: () => Date;
  version?: string;
  llmGateway?: LlmGateway;
  tools?: readonly AgentTool[] | AgentToolRegistry;
  toolNamespaces?: ToolNamespaceCatalog;
  deferredToolLoading?: boolean;
  autoCompactThresholdTokens?: number;
  llmRetryPolicy?: Partial<LlmRetryPolicy>;
  maxRunSteps?: number;
  approvalTimeoutMs?: number;
  approvalSweepIntervalMs?: number;
  caDir?: string;
  sentinelUpstreamTls?: SentinelProxyUpstreamTlsOptions;
  googleWorkspaceEndpoints?: Partial<GoogleWorkspaceEndpoints>;
  sandboxVncUrl?: string | null;
  sandboxVncPort?: number;
  notificationFetchTimeoutMs?: number;
  routineSweepIntervalMs?: number;
  eventHookSweepIntervalMs?: number;
  eventHookFetchImpl?: typeof fetch;
  heartbeatIntervalMs?: number;
  heartbeatSweepIntervalMs?: number;
  selfImprovementSweepIntervalMs?: number;
  mcpRestartDelayMs?: number;
  mcpMaxRestarts?: number;
  mcpRequestTimeoutMs?: number;
}

export interface ControlPlane {
  app: Hono<MuseAppEnv>;
  db: MuseDatabase;
  sqlite: ReturnType<typeof openDatabase>["sqlite"];
  vault: Vault;
  auth: AuthService;
  models: ModelSettingsService;
  usage: UsageService;
  realtime: RealtimeHub;
  chat: ChatOrchestrator;
  backgroundSubagents: BackgroundSubagentService;
  routines: RoutineService;
  eventHooks: EventHookService;
  memory: MemoryService;
  llmGateway: LlmGateway;
  sandboxClient: SandboxClientLike;
  sentinel: SentinelService;
  connectors: GoogleWorkspaceConnectorService;
  notifications: NotificationService;
  ca: InternalCertificateAuthority;
  sentinelProxy: SentinelProxy;
  browserSession: BrowserSessionService;
  vncProxy: VncWebSocketProxy;
  tools: AgentToolRegistry;
  toolNamespaces: ToolNamespaceCatalog;
  todoStore: TodoStore;
  skills: SkillsService;
  attachments: AttachmentService;
  artifacts: ArtifactService;
  spaceRuntime: SpaceRuntimeService;
  widgets: ChatWidgetService;
  mcp: McpConnectorService;
  assistant: AssistantService;
  goals: GoalService;
  ideas: IdeasService;
  systemFiles: SystemFilesService;
  heartbeat: HeartbeatService;
  feed: FeedService;
  searchSettings: SearchSettingsService;
  ownerSettings: OwnerSettingsService;
  dataControls: DataControlsService;
  apiAccess: Milestone4Services["apiAccess"]; forget: Milestone4Services["forget"]; goalSubgoals: Milestone4Services["goalSubgoals"]; feedRegenerate: Milestone4Services["feedRegenerate"]; selfImprovement: Milestone4Services["selfImprovement"];
  close: () => void;
}

export function createControlPlane(
  options: CreateControlPlaneOptions,
): ControlPlane {
  mkdirSync(options.dataDir, { recursive: true });
  const dbPath = options.dbPath ?? path.join(options.dataDir, "muse.sqlite3");
  const handle = openDatabase({ dbPath });
  const clock = options.clock ?? (() => new Date());
  const vault = new Vault(handle.db, options.masterKey, { clock });
  const credentials = new WebsiteCredentialService({
    db: handle.db,
    vault,
    clock,
  });
  const auth = new AuthService(handle.db, {
    clock,
    sessionTtlMs: options.sessionTtlMs,
  });
  const models = new ModelSettingsService(handle.db, vault, { clock });
  const usage = new UsageService({
    db: handle.db,
    clock,
    defaultMaxSteps: options.maxRunSteps,
  });
  const realtime = new RealtimeHub(auth);
  const llmGateway: LlmGateway =
    options.llmGateway ?? new CloudLlmGateway({ models });
  const sandboxClient: SandboxClientLike =
    options.sandboxClient ??
    new SandboxClient({
      url: options.sandboxUrl ?? null,
      urlFile: options.sandboxUrlFile ?? null,
      timeoutMs: options.sandboxTimeoutMs,
    });
  const connectors = new GoogleWorkspaceConnectorService({
    db: handle.db,
    vault,
    clock,
    ...(options.googleWorkspaceEndpoints !== undefined
      ? { endpoints: options.googleWorkspaceEndpoints }
      : {}),
  });
  const sentinel = new SentinelService(handle.db, {
    clock,
    connectorDefaultEffect: (connector, access) =>
      connectors.getAccessEffect(connector, access),
  });
  const ownerSettings = new OwnerSettingsService({ db: handle.db, clock });
  const notifications = new NotificationService({
    db: handle.db,
    vault,
    clock,
    getOwnerTimezone: () => ownerSettings.getTimezone(),
    ...(options.notificationFetchTimeoutMs !== undefined
      ? { fetchTimeoutMs: options.notificationFetchTimeoutMs }
      : {}),
  });
  sentinel.approvals.onCreated((approval) => {
    notifications.track(notifications.notifyApprovalCreated(approval));
  });
  const memory = new MemoryService({
    db: handle.db,
    sqlite: handle.sqlite,
    models,
    gateway: llmGateway,
    usage,
    realtime,
    clock,
  });
  const caDir = options.caDir ?? path.join(options.dataDir, "sentinel-ca");
  const ca = InternalCertificateAuthority.loadOrCreate(caDir);
  const browserSession = new BrowserSessionService({
    db: handle.db,
    sandbox: sandboxClient,
    realtime,
    ...(options.sandboxVncUrl !== undefined
      ? { sandboxVncUrl: options.sandboxVncUrl }
      : {}),
    ...(options.sandboxVncPort !== undefined
      ? { vncPort: options.sandboxVncPort }
      : {}),
    clock,
  });
  const vncProxy = new VncWebSocketProxy({ auth, resolveUpstream: () => browserSession.vncUpstreamUrl() });
  const spaceStates = new SpaceStateStore(options.dataDir);
  let spaceRuntimeRef: SpaceRuntimeService | null = null; let backgroundSubagentsRef: BackgroundSubagentService | null = null;
  const artifacts = new ArtifactService({
    db: handle.db, sandboxClient, realtime, clock, dataDir: options.dataDir,
    onDeleted: async (id) => {
      await spaceStates.remove(id);
      await spaceRuntimeRef?.deleteSpaceData(id);
    },
    onDecorate: (dto) => spaceRuntimeRef?.decorateArtifact(dto) ?? dto,
    onDecorateMany: (dtos) => spaceRuntimeRef?.decorateArtifacts(dtos) ?? [...dtos],
  });
  const widgets = new ChatWidgetService({ db: handle.db, realtime, clock });
  const feed = new FeedService({ db: handle.db, realtime, clock });
  const searchSettings = new SearchSettingsService({ db: handle.db, vault, clock });
  const tools =
    options.tools instanceof AgentToolRegistry
      ? options.tools
      : new AgentToolRegistry(options.tools ?? []);
  const toolNamespaces = options.toolNamespaces ?? new ToolNamespaceCatalog(tools);
  const todoStore = new TodoStore({ sqlite: handle.sqlite, clock });
  const skills = new SkillsService({ sandboxClient });
  registerCoreSandboxAndConnectorTools({
    tools, sandboxClient, browserSession, credentials, artifacts, connectors, sentinel,
  });
  const mcp = new McpConnectorService({
    db: handle.db,
    vault,
    sentinel,
    tools,
    clock,
    ...(options.mcpRestartDelayMs !== undefined
      ? { restartDelayMs: options.mcpRestartDelayMs }
      : {}),
    ...(options.mcpMaxRestarts !== undefined
      ? { maxRestarts: options.mcpMaxRestarts }
      : {}),
    ...(options.mcpRequestTimeoutMs !== undefined
      ? { requestTimeoutMs: options.mcpRequestTimeoutMs }
      : {}),
  });
  const attachments = new AttachmentService({ db: handle.db, sandboxClient, clock });
  const assistant = new AssistantService({ db: handle.db, dataDir: options.dataDir, clock, startWarming: true });
  assistant.markReady();
  const systemFiles = new SystemFilesService({ db: handle.db, clock, sandboxClient, assistant, memory, realtime });
  memory.setOnChanged(() => systemFiles.syncMemoryMarkdown()); systemFiles.syncMemoryMarkdown();
  const readSandboxFileBytes = async (workspacePath: string, signal?: AbortSignal): Promise<Uint8Array> => {
    if (typeof sandboxClient.readFileRaw === "function") {
      return Buffer.from((await sandboxClient.readFileRaw(workspacePath, { signal })).contentBase64, "base64");
    }
    return Buffer.from((await sandboxClient.readFile(workspacePath, { signal })).content, "utf8");
  };
  const chat = new ChatOrchestrator({
    db: handle.db, clock, models, gateway: llmGateway, realtime, sentinel, usage,
    memory, tools, toolNamespaces, deferredToolLoading: options.deferredToolLoading,
    attachments, browserSession, notifications, artifacts, widgets, readSandboxFileBytes,
    autoCompactThresholdTokens: options.autoCompactThresholdTokens, llmRetryPolicy: options.llmRetryPolicy,
    onCancelBackgroundByWorkerRunId: (id) => backgroundSubagentsRef?.cancelByWorkerRunId(id) ?? false, onCancelBackgroundForThread: (tid) => { backgroundSubagentsRef?.cancelForThread(tid); },
    soulProvider: () => assistant.getSoulMarkdown(),
    systemFilesProvider: () => systemFiles.getPromptFiles(),
    ownerTimezoneProvider: () => ownerSettings.getTimezone(), feedGuidanceProvider: () => feed.getSettings().guidance,
    ...createPromptCatalogProviders({ skills, connectors, mcp }),
    approvalTimeoutMs: options.approvalTimeoutMs, approvalSweepIntervalMs: options.approvalSweepIntervalMs,
  });
  const backgroundSubagents = new BackgroundSubagentService({
    db: handle.db, clock, models, gateway: llmGateway, usage, tools, sentinel, realtime, llmRetryPolicy: options.llmRetryPolicy,
    onHandoffFollowupRun: ({ threadId, subagent, prompt, taintSources }) => ({
      runId: chat.startSubagentHandoffRun({ subagentLabel: subagent.label, threadId, content: prompt, initialTaintSources: taintSources }).id,
    }),
    onHandoffNotify: ({ threadId, content }) => { chat.appendMessageToThread({ threadId, role: "assistant", content }); },
  });
  backgroundSubagentsRef = backgroundSubagents; backgroundSubagents.recoverOrphans();
  const sentinelProxy = new SentinelProxy({
    sentinel, vault, ca, realtime, clock,
    resolveActiveRunId: () =>
      resolveProxyActiveRunId(chat.listActiveRunSummaries(), (runId) => sentinel.isRunTainted(runId)),
    ...(options.approvalTimeoutMs !== undefined
      ? { approvalTimeoutMs: options.approvalTimeoutMs }
      : {}),
    ...(options.sentinelUpstreamTls !== undefined
      ? { upstreamTls: options.sentinelUpstreamTls }
      : {}),
  });
  const routines = new RoutineService({
    db: handle.db, clock, usage, orchestrator: chat, realtime, notifications,
    getOwnerTimezone: () => ownerSettings.getTimezone(),
    ...(options.routineSweepIntervalMs !== undefined ? { sweepIntervalMs: options.routineSweepIntervalMs } : {}),
  });
  const eventHooks = new EventHookService({
    db: handle.db, vault, clock, orchestrator: chat, sentinel, realtime, notifications,
    sandboxClient,
    getOwnerTimezone: () => ownerSettings.getTimezone(),
    ...(options.eventHookFetchImpl !== undefined ? { fetchImpl: options.eventHookFetchImpl } : {}),
    ...(options.approvalTimeoutMs !== undefined ? { approvalTimeoutMs: options.approvalTimeoutMs } : {}),
    ...(options.eventHookSweepIntervalMs !== undefined ? { sweepIntervalMs: options.eventHookSweepIntervalMs } : {}),
  });
  const goals = new GoalService({ db: handle.db, realtime, clock, routines });
  chat.registerRunTerminalListener((event) => {
    sentinel.revokeRunProxyToken(event.runId);
    toolNamespaces.clearRun(event.runId);
    goals.handleRoutineTerminal({ routineId: event.routineId, status: event.status, runId: event.runId });
  });
  const ideas = new IdeasService({ db: handle.db, realtime, clock, models, gateway: llmGateway, usage, memory, goals });
  const spaceRuntime = new SpaceRuntimeService({
    db: handle.db, artifacts, sandbox: sandboxClient, spaceStates,
    dataDir: options.dataDir, realtime, sentinel, tools, llmGateway, models, usage, clock,
  });
  spaceRuntimeRef = spaceRuntime;
  const m4 = createMilestone4Services({
    db: handle.db, vault, sentinel, realtime, clock, memory, goals, feed, ideas, routines, eventHooks,
    artifacts, systemFiles, chat, sandboxClient, skills, models, gateway: llmGateway, usage,
    selfImprovementSweepIntervalMs: options.selfImprovementSweepIntervalMs,
  });
  registerDomainAndDiscoveryTools({
    tools, db: handle.db, sqlite: handle.sqlite, chat, memory, goals, goalSubgoals: m4.goalSubgoals,
    feed, feedRegenerate: m4.feedRegenerate, ideas, systemFiles, artifacts, spaceRuntime, widgets,
    sandboxClient, searchSettings, sentinel, routines, eventHooks, todoStore, toolNamespaces, skills,
    connectors, mcp, backgroundSubagents, apiAccess: m4.apiAccess, forget: m4.forget,
    selfImprovement: m4.selfImprovement, models, gateway: llmGateway, usage, llmRetryPolicy: options.llmRetryPolicy, clock,
  });
  const heartbeat = new HeartbeatService({
    db: handle.db, clock, systemFiles, orchestrator: chat,
    ...(options.heartbeatIntervalMs !== undefined ? { intervalMs: options.heartbeatIntervalMs } : {}),
    ...(options.heartbeatSweepIntervalMs !== undefined ? { sweepIntervalMs: options.heartbeatSweepIntervalMs } : {}),
  });
  const version = options.version ?? CONTROL_PLANE_VERSION;
  const dataControls = new DataControlsService({
    db: handle.db, clock, serviceName: SERVICE_NAMES.controlPlane, version, chat, memory,
    goals, routines, eventHooks, artifacts, assistant, models, ownerSettings, notifications,
    searchSettings, sentinel, sandboxClient, realtime,
    onBeforeReset: async () => { await memory.abortPendingExtractions(); backgroundSubagents.cancelAll(); m4.beforeReset(); }, onResetCleanup: async () => { m4.resetData(); systemFiles.syncMemoryMarkdown(); await systemFiles.flushMemorySync(); await spaceRuntime.resetAllSpaceData(); },
  });
  const cookieSecure = options.cookieSecure ?? "auto";
  const webDistDir = options.webDistDir ?? defaultWebDistDir();
  const sessionMaxAgeSeconds = Math.max(1, Math.floor((options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS) / 1000));

  const app = new Hono<MuseAppEnv>();

  app.use("*", async (c, next) => {
    await next();
    c.header("x-content-type-options", "nosniff");
    c.header("x-frame-options", "DENY");
    c.header("referrer-policy", "no-referrer");
    c.header("permissions-policy", "camera=(), microphone=(), geolocation=()");
  });

  registerPublicAuthRoutes(app, { version, auth, cookieSecure, sessionMaxAgeSeconds });
  registerAuthGuard(app, auth);
  registerAuthenticatedAuthRoutes(app, { auth, cookieSecure });
  registerSandboxRoutes(app, { sandboxClient, systemFiles, browserSession, chat });
  registerChatRoutes(app, { chat, attachments, sqlite: handle.sqlite });
  registerWorkspaceRoutes(app, { goals, feed, ideas, artifacts, memory, routines, spaceStates, spaceRuntime, realtime });
  registerWidgetRoutes(app, { widgets });
  registerSubagentRoutes(app, { backgroundSubagents });
  registerEventHookRoutes(app, { eventHooks });
  registerMilestone4Routes(app, m4);
  registerSentinelRoutes(app, { sentinel, chat, credentials });
  registerConnectorRoutes(app, { connectors, mcp, clock });
  registerSettingsRoutes(app, {
    version, models, assistant, systemFiles, searchSettings, ownerSettings,
    routines, eventHooks, heartbeat, auth, chat, sentinel, dataControls,
    usage, notifications, sandboxClient,
  });

  app.all("/api/*", (c) => {
    c.header("Cache-Control", "no-store");
    return apiError(c, 404, "NOT_FOUND", "API route not found");
  });

  app.notFound(async (c) => {
    if (c.req.method === "GET" || c.req.method === "HEAD") {
      return serveWebDist(c, webDistDir);
    }
    return apiError(c, 404, "NOT_FOUND", "Route not found");
  });

  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return error.getResponse();
    }
    if (error instanceof AppError) {
      const status = ([400, 401, 403, 404, 409, 413, 500, 502, 503] as const).includes(
        error.status as ApiErrorStatus,
      )
        ? (error.status as ApiErrorStatus)
        : 400;
      return apiError(c, status, error.code, error.message, error.details);
    }
    console.error("[muse-control] unhandled request error", error);
    return apiError(c, 500, "INTERNAL_ERROR", "Internal server error");
  });

  websocketAttachers.set(app, (server) => {
    realtime.attach(server);
    vncProxy.attach(server);
  });

  return {
    app, db: handle.db, sqlite: handle.sqlite, vault, auth, models, usage,
    realtime, chat, backgroundSubagents, routines, eventHooks, memory, llmGateway, sandboxClient,
    sentinel, connectors, notifications, ca, sentinelProxy, browserSession,
    vncProxy, tools, toolNamespaces, todoStore, skills, attachments, artifacts,
    spaceRuntime, widgets, mcp, assistant, goals, ideas, systemFiles, heartbeat,
    feed, searchSettings, ownerSettings, dataControls,
    apiAccess: m4.apiAccess, forget: m4.forget, goalSubgoals: m4.goalSubgoals, feedRegenerate: m4.feedRegenerate, selfImprovement: m4.selfImprovement,
    close: () => {
      m4.close(); heartbeat.close(); eventHooks.close(); routines.close(); backgroundSubagents.close(); chat.close();
      memory.close(); spaceRuntime.close(); void sentinelProxy.close();
      vncProxy.close(); void mcp.close(); realtime.close(); handle.close();
    },
  };
}
