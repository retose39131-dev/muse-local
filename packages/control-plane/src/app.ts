import { mkdirSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import path from "node:path";
import { HTTPException } from "hono/http-exception";
import { Hono } from "hono";
import { SERVICE_NAMES } from "@muse/shared";
import {
  createPresentOptionsTool,
  createSpawnSubagentTool,
} from "./agent/control-tools.js";
import { AgentToolRegistry, type AgentTool } from "./agent/tools.js";
import { AuthService, DEFAULT_SESSION_TTL_MS } from "./auth/service.js";
import { ArtifactService } from "./artifacts/service.js";
import { SpaceStateStore } from "./artifacts/space-state-store.js";
import { AssistantService } from "./assistant/service.js";
import { BrowserSessionService } from "./browser/service.js";
import { VncWebSocketProxy } from "./browser/vnc-proxy.js";
import { AttachmentService } from "./chat/attachment-service.js";
import { ChatOrchestrator } from "./chat/orchestrator.js";
import { CONTROL_PLANE_VERSION, defaultWebDistDir, type CookieSecurePreference } from "./config.js";
import { GoogleWorkspaceConnectorService } from "./connectors/service.js";
import { WebsiteCredentialService } from "./credentials/service.js";
import { createGoogleConnectorTools } from "./connectors/tools.js";
import type { GoogleWorkspaceEndpoints } from "./connectors/google-api.js";
import { DataControlsService } from "./data-controls/service.js";
import { openDatabase, type MuseDatabase } from "./db/client.js";
import { AppError } from "./errors.js";
import { EventHookService } from "./event-hooks/service.js";
import { createEventHookAgentTools } from "./event-hooks/tools.js";
import { FeedService } from "./feed/service.js";
import { createFeedAgentTools } from "./feed/tools.js";
import { GoalService } from "./goals/service.js";
import { createGoalAgentTools } from "./goals/tools.js";
import { HeartbeatService } from "./heartbeat/service.js";
import { createArtifactLibraryTools } from "./artifacts/builtin-tools.js";
import { createPublishArtifactTool } from "./artifacts/tool.js";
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
import { registerWorkspaceRoutes } from "./http/routes/workspace-routes.js";
import { IdeasService } from "./ideas/service.js";
import { createIdeaAgentTools } from "./ideas/tools.js";
import { CloudLlmGateway, type LlmGateway } from "./llm/gateway.js";
import { ModelSettingsService } from "./llm/settings.js";
import { McpConnectorService } from "./connectors/mcp/service.js";
import { createMemoryAgentTools } from "./memory/tools.js";
import { MemoryService } from "./memory/service.js";
import { NotificationService } from "./notifications/service.js";
import { RealtimeHub } from "./realtime/hub.js";
import { RoutineService } from "./routines/service.js";
import { createRoutineAgentTools } from "./routines/tools.js";
import { SandboxClient, type SandboxClientLike } from "./sandbox/client.js";
import {
  createBrowserAgentTools,
  supportsBrowserTools,
} from "./sandbox/browser-tools.js";
import { createSandboxAgentTools } from "./sandbox/tools.js";
import { InternalCertificateAuthority } from "./sentinel/certificate-authority.js";
import {
  SentinelProxy,
  resolveProxyActiveRunId,
  type SentinelProxyUpstreamTlsOptions,
} from "./sentinel/proxy.js";
import { SentinelService } from "./sentinel/service.js";
import { OwnerSettingsService } from "./settings/owner-settings.js";
import { SystemFilesService } from "./system-files/service.js";
import { createSystemFileAgentTools } from "./system-files/tools.js";
import { createThreadAgentTools } from "./chat/thread-tools.js";
import { UsageService } from "./usage/service.js";
import { Vault } from "./vault/vault.js";
import { createWebAgentTools } from "./web/tools.js";
import { SearchSettingsService } from "./web/search-settings.js";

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
  attachments: AttachmentService;
  artifacts: ArtifactService;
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
  const vncProxy = new VncWebSocketProxy({
    auth,
    resolveUpstream: () => browserSession.vncUpstreamUrl(),
  });
  const spaceStates = new SpaceStateStore(options.dataDir);
  const artifacts = new ArtifactService({
    db: handle.db, sandboxClient, realtime, clock, dataDir: options.dataDir,
    onDeleted: (id) => spaceStates.remove(id),
  });
  const feed = new FeedService({ db: handle.db, realtime, clock });
  const searchSettings = new SearchSettingsService({
    db: handle.db,
    vault,
    clock,
  });
  const tools =
    options.tools instanceof AgentToolRegistry
      ? options.tools
      : new AgentToolRegistry(options.tools ?? []);
  for (const tool of createSandboxAgentTools(sandboxClient)) {
    if (!tools.get(tool.name)) tools.register(tool);
  }
  if (supportsBrowserTools(sandboxClient)) {
    for (const tool of createBrowserAgentTools(sandboxClient, {
      browserSession,
      credentials,
    })) {
      if (!tools.get(tool.name)) tools.register(tool);
    }
  }
  const publishArtifactTool = createPublishArtifactTool(artifacts);
  if (!tools.get(publishArtifactTool.name)) tools.register(publishArtifactTool);
  for (const tool of [createSpawnSubagentTool(), createPresentOptionsTool()]) {
    if (!tools.get(tool.name)) tools.register(tool);
  }
  for (const tool of createGoogleConnectorTools(connectors, { sentinel })) {
    if (!tools.get(tool.name)) tools.register(tool);
  }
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
  const attachments = new AttachmentService({
    db: handle.db,
    sandboxClient,
    clock,
  });
  const assistant = new AssistantService({
    db: handle.db,
    dataDir: options.dataDir,
    clock,
    startWarming: true,
  });
  assistant.markReady();
  const systemFiles = new SystemFilesService({
    db: handle.db,
    clock,
    sandboxClient,
    assistant,
    memory,
    realtime,
  });
  const chat = new ChatOrchestrator({
    db: handle.db,
    clock,
    models,
    gateway: llmGateway,
    realtime,
    sentinel,
    usage,
    memory,
    tools,
    attachments,
    browserSession,
    notifications,
    artifacts,
    soulProvider: () => assistant.getSoulMarkdown(),
    systemFilesProvider: () => systemFiles.getPromptFiles(),
    ownerTimezoneProvider: () => ownerSettings.getTimezone(),
    feedGuidanceProvider: () => feed.getSettings().guidance,
    approvalTimeoutMs: options.approvalTimeoutMs,
    approvalSweepIntervalMs: options.approvalSweepIntervalMs,
  });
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
    getOwnerTimezone: () => ownerSettings.getTimezone(),
    ...(options.eventHookFetchImpl !== undefined ? { fetchImpl: options.eventHookFetchImpl } : {}),
    ...(options.approvalTimeoutMs !== undefined ? { approvalTimeoutMs: options.approvalTimeoutMs } : {}),
    ...(options.eventHookSweepIntervalMs !== undefined ? { sweepIntervalMs: options.eventHookSweepIntervalMs } : {}),
  });
  const goals = new GoalService({ db: handle.db, realtime, clock, routines });
  chat.registerRunTerminalListener((event) => {
    sentinel.revokeRunProxyToken(event.runId);
    goals.handleRoutineTerminal({ routineId: event.routineId, status: event.status });
  });
  const ideas = new IdeasService({ db: handle.db, realtime, clock, models, gateway: llmGateway, usage, memory, goals });
  for (const tool of [
    ...createThreadAgentTools(chat), ...createMemoryAgentTools(memory),
    ...createGoalAgentTools(goals), ...createFeedAgentTools(feed),
    ...createIdeaAgentTools(ideas), ...createSystemFileAgentTools(systemFiles),
    ...createArtifactLibraryTools(artifacts, sandboxClient),
    ...createWebAgentTools({ searchSettings, sentinel }),
    ...createRoutineAgentTools(routines), ...createEventHookAgentTools(eventHooks),
  ]) {
    if (!tools.get(tool.name)) tools.register(tool);
  }
  const heartbeat = new HeartbeatService({
    db: handle.db,
    clock,
    systemFiles,
    orchestrator: chat,
    ...(options.heartbeatIntervalMs !== undefined
      ? { intervalMs: options.heartbeatIntervalMs }
      : {}),
    ...(options.heartbeatSweepIntervalMs !== undefined
      ? { sweepIntervalMs: options.heartbeatSweepIntervalMs }
      : {}),
  });
  const version = options.version ?? CONTROL_PLANE_VERSION;
  const dataControls = new DataControlsService({
    db: handle.db,
    clock,
    serviceName: SERVICE_NAMES.controlPlane,
    version,
    chat,
    memory,
    goals,
    routines,
    eventHooks,
    artifacts,
    assistant,
    models,
    ownerSettings,
    notifications,
    searchSettings,
    sentinel,
    sandboxClient,
    realtime,
  });
  const cookieSecure = options.cookieSecure ?? "auto";
  const webDistDir = options.webDistDir ?? defaultWebDistDir();
  const sessionMaxAgeSeconds = Math.max(
    1,
    Math.floor((options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS) / 1000),
  );

  const app = new Hono<MuseAppEnv>();

  app.use("*", async (c, next) => {
    await next();
    c.header("x-content-type-options", "nosniff");
    c.header("x-frame-options", "DENY");
    c.header("referrer-policy", "no-referrer");
    c.header("permissions-policy", "camera=(), microphone=(), geolocation=()");
  });

  registerPublicAuthRoutes(app, {
    version,
    auth,
    cookieSecure,
    sessionMaxAgeSeconds,
  });
  registerAuthGuard(app, auth);
  registerAuthenticatedAuthRoutes(app, { auth, cookieSecure });
  registerSandboxRoutes(app, {
    sandboxClient,
    systemFiles,
    browserSession,
    chat,
  });
  registerChatRoutes(app, {
    chat,
    attachments,
    sqlite: handle.sqlite,
  });
  registerWorkspaceRoutes(app, { goals, feed, ideas, artifacts, memory, routines, spaceStates });
  registerEventHookRoutes(app, { eventHooks });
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
    app,
    db: handle.db,
    sqlite: handle.sqlite,
    vault,
    auth,
    models,
    usage,
    realtime,
    chat,
    routines,
    eventHooks,
    memory,
    llmGateway,
    sandboxClient,
    sentinel,
    connectors,
    notifications,
    ca,
    sentinelProxy,
    browserSession,
    vncProxy,
    tools,
    attachments,
    artifacts,
    mcp,
    assistant,
    goals,
    ideas,
    systemFiles,
    heartbeat,
    feed,
    searchSettings,
    ownerSettings,
    dataControls,
    close: () => {
      heartbeat.close();
      eventHooks.close();
      routines.close();
      chat.close();
      memory.close();
      void sentinelProxy.close();
      vncProxy.close();
      void mcp.close();
      realtime.close();
      handle.close();
    },
  };
}
