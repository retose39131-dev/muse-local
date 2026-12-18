import { mkdirSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import path from "node:path";
import { HTTPException } from "hono/http-exception";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import {
  ARTIFACT_KINDS,
  APPROVAL_HISTORY_FILTERS,
  APPROVAL_STATUSES,
  approvalDecisionRequestSchema,
  assistantProfileUpdateRequestSchema,
  assistantSoulUpdateRequestSchema,
  customProviderCreateRequestSchema,
  goalCreateRequestSchema,
  goalUpdateRequestSchema,
  customProviderUpdateRequestSchema,
  artifactListQuerySchema,
  budgetRelaxRequestSchema,
  budgetSettingsUpdateRequestSchema,
  browserReleaseRequestSchema,
  browserTakeoverRequestSchema,
  connectorPermissionsUpdateRequestSchema,
  googleCredentialsRequestSchema,
  loginRequestSchema,
  passkeyLoginVerifyRequestSchema,
  passkeyRegisterVerifyRequestSchema,
  passkeyRenameRequestSchema,
  mcpServerCreateRequestSchema,
  mcpServerUpdateRequestSchema,
  mcpToolPolicyUpdateRequestSchema,
  memoryCreateRequestSchema,
  memoryImportRequestSchema,
  memorySettingsUpdateRequestSchema,
  memoryUpdateRequestSchema,
  modelRouteRequestSchema,
  notificationSettingsUpdateRequestSchema,
  POLICY_EFFECTS,
  policyCreateRequestSchema,
  policyReorderRequestSchema,
  policyUpdateRequestSchema,
  passthroughDomainCreateRequestSchema,
  passthroughDomainUpdateRequestSchema,
  providerKeyRequestSchema,
  providerModelRequestSchema,
  pushSubscriptionRequestSchema,
  pushSubscriptionUnsubscribeRequestSchema,
  pushSubscriptionUpdateRequestSchema,
  routineCreateRequestSchema,
  routineUpdateRequestSchema,
  sandboxFileWriteRequestSchema,
  sandboxResetRequestSchema,
  sendMessageRequestSchema,
  SERVICE_NAMES,
  setupRequestSchema,
  systemFileWriteRequestSchema,
  standInTokenCreateRequestSchema,
  SESSION_COOKIE_NAME,
  threadArchiveFilterSchema,
  threadCreateRequestSchema,
  threadUpdateRequestSchema,
  webhookCreateRequestSchema,
  webhookUpdateRequestSchema,
  MAX_ATTACHMENT_BYTES,
  type ApiErrorBody,
  type ActiveRunSummary,
  type ActivitiesResponse,
  type ApprovalHistoryFilter,
  type ApprovalListResponse,
  type ApprovalResponse,
  type ApprovalRevokeResponse,
  type ApprovalStatus,
  type ArtifactDto,
  type AssistantProfileResponse,
  type AssistantSoulResponse,
  type AssistantStatusResponse,
  type ArtifactKind,
  type ArtifactListResponse,
  type ArtifactResponse,
  type AttachmentListResponse,
  type AttachmentResponse,
  type AuditLogListResponse,
  type AuthStatusResponse,
  type BudgetSettingsResponse,
  type BrowserReleaseResponse,
  type BrowserStateResponse,
  type BrowserTakeoverResponse,
  type ConnectorListResponse,
  type ConnectorPermissionsResponse,
  type ConnectorResponse,
  type GoalListResponse,
  type GoalResponse,
  type MainChatStateResponse,
  type McpServerListResponse,
  type McpServerResponse,
  type McpServerTestResponse,
  type McpToolPolicyResponse,
  type MemoryImportResponse,
  type MemoryListResponse,
  type MemoryResponse,
  type MemorySettingsResponse,
  type ModelRouteResponse,
  type ModelSettingsResponse,
  type NotificationLogListResponse,
  type NotificationSettingsResponse,
  type NotificationTestResponse,
  type PasskeyAvailabilityResponse,
  type PasskeyListResponse,
  type PasskeyOptionsResponse,
  type PasskeyResponse,
  type PolicyEffect,
  type PassthroughDomainListResponse,
  type PassthroughDomainResponse,
  type PolicyListResponse,
  type PolicyResponse,
  type ProviderKeyResponse,
  type ProviderModelsFetchResponse,
  type ProviderTestResponse,
  type PushSubscriptionListResponse,
  type PushSubscriptionResponse,
  type RoutineListResponse,
  type RoutineResponse,
  type RoutineRunResponse,
  type RunDetailResponse,
  type SandboxFileContentResponse,
  type SandboxReachability,
  type SandboxResetResponse,
  type SendMessageResponse,
  type SessionResponse,
  type StandInTokenListResponse,
  type StandInTokenResponse,
  type SystemActivityResponse,
  type SystemFileContentResponse,
  type SystemFilesListResponse,
  type SystemOverviewResponse,
  type ThreadListResponse,
  type ThreadResponse,
  type UsageOverviewResponse,
  type UsageRecordListResponse,
  type VapidPublicKeyResponse,
  type WebhookListResponse,
  type WebhookResponse,
  type WebhookTestResponse,
} from "@muse/shared";
import type { z } from "zod";
import {
  AlreadySetupError,
  AuthService,
  DEFAULT_SESSION_TTL_MS,
  type OwnerRecord,
} from "./auth/service.js";
import {
  createPresentOptionsTool,
  createSpawnSubagentTool,
} from "./agent/control-tools.js";
import { AgentToolRegistry, type AgentTool } from "./agent/tools.js";
import { ArtifactService } from "./artifacts/service.js";
import { AssistantService } from "./assistant/service.js";
import { McpConnectorService } from "./connectors/mcp/service.js";
import { createPublishArtifactTool } from "./artifacts/tool.js";
import { BrowserSessionService } from "./browser/service.js";
import { VncWebSocketProxy } from "./browser/vnc-proxy.js";
import { AttachmentService } from "./chat/attachment-service.js";
import { GoalService } from "./goals/service.js";
import { ChatOrchestrator } from "./chat/orchestrator.js";
import { CONTROL_PLANE_VERSION, defaultWebDistDir, type CookieSecurePreference } from "./config.js";
import { GoogleWorkspaceConnectorService } from "./connectors/service.js";
import { createGoogleConnectorTools } from "./connectors/tools.js";
import type { GoogleWorkspaceEndpoints } from "./connectors/google-api.js";
import { openDatabase, type MuseDatabase } from "./db/client.js";
import { AppError } from "./errors.js";
import { HeartbeatService } from "./heartbeat/service.js";
import { serveWebDist } from "./http/static.js";
import { CloudLlmGateway, type LlmGateway } from "./llm/gateway.js";
import { ModelSettingsService } from "./llm/settings.js";
import { MemoryService } from "./memory/service.js";
import { NotificationService } from "./notifications/service.js";
import { RealtimeHub } from "./realtime/hub.js";
import { RoutineService } from "./routines/service.js";
import { createRoutineAgentTools } from "./routines/tools.js";
import {
  SandboxClient,
  SandboxRpcError,
  type SandboxClientLike,
} from "./sandbox/client.js";
import {
  createBrowserAgentTools,
  supportsBrowserTools,
} from "./sandbox/browser-tools.js";
import { createSandboxAgentTools } from "./sandbox/tools.js";
import { InternalCertificateAuthority } from "./sentinel/certificate-authority.js";
import {
  SentinelProxy,
  type SentinelProxyUpstreamTlsOptions,
} from "./sentinel/proxy.js";
import { SentinelService } from "./sentinel/service.js";
import { UsageService } from "./usage/service.js";
import { Vault } from "./vault/vault.js";
import {
  contentTypeForMime,
  detectFileKind,
  readSandboxFileBytes,
} from "./sandbox/files.js";
import { SystemFilesService } from "./system-files/service.js";

type MuseAppEnv = {
  Variables: {
    owner: OwnerRecord;
  };
};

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
  systemFiles: SystemFilesService;
  heartbeat: HeartbeatService;
  close: () => void;
}

type ApiErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 500 | 502 | 503;

function errorBody(
  code: string,
  message: string,
  details?: unknown,
): ApiErrorBody {
  const error: ApiErrorBody["error"] = { code, message };
  if (details !== undefined) error.details = details;
  return { error };
}

function apiError(
  c: Context,
  status: ApiErrorStatus,
  code: string,
  message: string,
  details?: unknown,
): Response {
  return c.json(errorBody(code, message, details), status);
}

async function readValidatedBody<T>(
  c: Context,
  schema: z.ZodType<T>,
): Promise<
  { ok: true; data: T } | { ok: false; response: Response }
> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return {
      ok: false,
      response: apiError(
        c,
        400,
        "INVALID_JSON",
        "Request body must be valid JSON",
      ),
    };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: apiError(
        c,
        400,
        "VALIDATION_ERROR",
        "Request validation failed",
        {
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

function shouldUseSecureCookie(
  c: Context,
  preference: CookieSecurePreference,
): boolean {
  if (preference !== "auto") return preference;
  const forwarded = c.req
    .header("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwarded === "https") return true;
  try {
    return new URL(c.req.url).protocol === "https:";
  } catch {
    return false;
  }
}

function requestOrigin(c: Context): string {
  let url: URL;
  try {
    url = new URL(c.req.url);
  } catch {
    url = new URL("http://localhost");
  }
  const forwardedProto = c.req
    .header("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  const forwardedHost = c.req
    .header("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const protocol = forwardedProto || url.protocol.replace(/:$/, "");
  const host = forwardedHost || c.req.header("host") || url.host;
  return `${protocol}://${host}`;
}

function googleCallbackUri(c: Context): string {
  return `${requestOrigin(c)}/api/connectors/google/callback`;
}

function passkeyRpId(c: Context): string {
  const origin = requestOrigin(c);
  try {
    return new URL(origin).hostname;
  } catch {
    return "localhost";
  }
}

export function createControlPlane(
  options: CreateControlPlaneOptions,
): ControlPlane {
  mkdirSync(options.dataDir, { recursive: true });
  const dbPath = options.dbPath ?? path.join(options.dataDir, "muse.sqlite3");
  const handle = openDatabase({ dbPath });
  const clock = options.clock ?? (() => new Date());
  const vault = new Vault(handle.db, options.masterKey, { clock });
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
  const notifications = new NotificationService({
    db: handle.db,
    vault,
    clock,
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
  const sentinelProxy = new SentinelProxy({
    sentinel,
    vault,
    ca,
    realtime,
    clock,
    ...(options.approvalTimeoutMs !== undefined
      ? { approvalTimeoutMs: options.approvalTimeoutMs }
      : {}),
    ...(options.sentinelUpstreamTls !== undefined
      ? { upstreamTls: options.sentinelUpstreamTls }
      : {}),
  });
  const artifacts = new ArtifactService({
    db: handle.db,
    sandboxClient,
    realtime,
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
    })) {
      if (!tools.get(tool.name)) tools.register(tool);
    }
  }
  const publishArtifactTool = createPublishArtifactTool(artifacts);
  if (!tools.get(publishArtifactTool.name)) tools.register(publishArtifactTool);
  for (const tool of [createSpawnSubagentTool(), createPresentOptionsTool()]) {
    if (!tools.get(tool.name)) tools.register(tool);
  }
  for (const tool of createGoogleConnectorTools(connectors)) {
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
    approvalTimeoutMs: options.approvalTimeoutMs,
    approvalSweepIntervalMs: options.approvalSweepIntervalMs,
  });
  const routines = new RoutineService({
    db: handle.db,
    clock,
    usage,
    orchestrator: chat,
    realtime,
    notifications,
    ...(options.routineSweepIntervalMs !== undefined
      ? { sweepIntervalMs: options.routineSweepIntervalMs }
      : {}),
  });
  for (const tool of createRoutineAgentTools(routines)) {
    if (!tools.get(tool.name)) tools.register(tool);
  }
  const goals = new GoalService({ db: handle.db, clock });
  const heartbeat = new HeartbeatService({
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

  app.get("/api/health", (c) =>
    c.json(
      {
        status: "ok",
        service: SERVICE_NAMES.controlPlane,
        version,
      },
      200,
    ),
  );

  app.get("/api/auth/status", (c) => {
    const owner = auth.getOwner();
    const token = getCookie(c, SESSION_COOKIE_NAME);
    const session = owner ? auth.validateSession(token) : null;
    const body: AuthStatusResponse = {
      setupRequired: owner === undefined,
      authenticated: session !== null,
    };
    return c.json(body, 200);
  });

  app.post("/api/auth/setup", async (c) => {
    if (!auth.isSetupRequired()) {
      return apiError(
        c,
        409,
        "ALREADY_SETUP",
        "Owner setup has already been completed",
      );
    }
    const parsed = await readValidatedBody(c, setupRequestSchema);
    if (!parsed.ok) return parsed.response;

    try {
      const bundle = auth.setupOwner(parsed.data.password);
      setCookie(c, SESSION_COOKIE_NAME, bundle.token, {
        httpOnly: true,
        sameSite: "Lax",
        secure: shouldUseSecureCookie(c, cookieSecure),
        path: "/",
        maxAge: sessionMaxAgeSeconds,
      });
      const body: SessionResponse = {
        authenticated: true,
        owner: auth.toProfile(bundle.owner),
      };
      return c.json(body, 201);
    } catch (error) {
      if (error instanceof AlreadySetupError) {
        return apiError(
          c,
          409,
          "ALREADY_SETUP",
          "Owner setup has already been completed",
        );
      }
      throw error;
    }
  });

  app.post("/api/auth/login", async (c) => {
    if (auth.isSetupRequired()) {
      return apiError(
        c,
        409,
        "SETUP_REQUIRED",
        "Owner setup must be completed before logging in",
      );
    }
    const parsed = await readValidatedBody(c, loginRequestSchema);
    if (!parsed.ok) return parsed.response;

    const bundle = auth.login(parsed.data.password);
    if (!bundle) {
      return apiError(
        c,
        401,
        "INVALID_CREDENTIALS",
        "Invalid Owner passphrase",
      );
    }
    setCookie(c, SESSION_COOKIE_NAME, bundle.token, {
      httpOnly: true,
      sameSite: "Lax",
      secure: shouldUseSecureCookie(c, cookieSecure),
      path: "/",
      maxAge: sessionMaxAgeSeconds,
    });
    const body: SessionResponse = {
      authenticated: true,
      owner: auth.toProfile(bundle.owner),
    };
    return c.json(body, 200);
  });

  app.get("/api/auth/passkeys/availability", (c) => {
    const body: PasskeyAvailabilityResponse = auth.passkeyAvailability();
    return c.json(body, 200);
  });

  app.post("/api/auth/passkeys/login/options", async (c) => {
    if (auth.isSetupRequired()) {
      return apiError(
        c,
        409,
        "SETUP_REQUIRED",
        "Owner setup must be completed before logging in",
      );
    }
    const rpID = passkeyRpId(c);
    const started = await auth.startPasskeyLogin(rpID);
    const body: PasskeyOptionsResponse = started;
    return c.json(body, 200);
  });

  app.post("/api/auth/passkeys/login/verify", async (c) => {
    if (auth.isSetupRequired()) {
      return apiError(
        c,
        409,
        "SETUP_REQUIRED",
        "Owner setup must be completed before logging in",
      );
    }
    const parsed = await readValidatedBody(
      c,
      passkeyLoginVerifyRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const bundle = await auth.verifyPasskeyLogin({
      flowId: parsed.data.flowId,
      response: parsed.data.response as never,
      origin: requestOrigin(c),
      rpID: passkeyRpId(c),
    });
    setCookie(c, SESSION_COOKIE_NAME, bundle.token, {
      httpOnly: true,
      sameSite: "Lax",
      secure: shouldUseSecureCookie(c, cookieSecure),
      path: "/",
      maxAge: sessionMaxAgeSeconds,
    });
    const body: SessionResponse = {
      authenticated: true,
      owner: auth.toProfile(bundle.owner),
    };
    return c.json(body, 200);
  });

  app.use("/api/*", async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE_NAME);
    const session = auth.validateSession(token);
    if (!session) {
      return apiError(c, 401, "UNAUTHENTICATED", "Authentication required");
    }
    c.set("owner", session.owner);
    await next();
  });

  app.post("/api/auth/logout", (c) => {
    const token = getCookie(c, SESSION_COOKIE_NAME);
    if (token) auth.revokeSession(token);
    deleteCookie(c, SESSION_COOKIE_NAME, {
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
      secure: shouldUseSecureCookie(c, cookieSecure),
    });
    return c.body(null, 204);
  });

  app.get("/api/auth/me", (c) => {
    const owner = c.get("owner");
    const body: SessionResponse = {
      authenticated: true,
      owner: auth.toProfile(owner),
    };
    return c.json(body, 200);
  });

  app.get("/api/auth/passkeys", (c) => {
    const body: PasskeyListResponse = { passkeys: auth.listPasskeys() };
    return c.json(body, 200);
  });

  app.post("/api/auth/passkeys/register/options", async (c) => {
    const started = await auth.startPasskeyRegistration(passkeyRpId(c));
    const body: PasskeyOptionsResponse = started;
    return c.json(body, 200);
  });

  app.post("/api/auth/passkeys/register/verify", async (c) => {
    const parsed = await readValidatedBody(
      c,
      passkeyRegisterVerifyRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const passkey = await auth.verifyPasskeyRegistration({
      flowId: parsed.data.flowId,
      response: parsed.data.response as never,
      origin: requestOrigin(c),
      rpID: passkeyRpId(c),
      ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
    });
    const body: PasskeyResponse = { passkey };
    return c.json(body, 201);
  });

  app.patch("/api/auth/passkeys/:passkeyId", async (c) => {
    const parsed = await readValidatedBody(c, passkeyRenameRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: PasskeyResponse = {
      passkey: auth.renamePasskey(
        c.req.param("passkeyId"),
        parsed.data.name,
      ),
    };
    return c.json(body, 200);
  });

  app.delete("/api/auth/passkeys/:passkeyId", (c) => {
    auth.deletePasskey(c.req.param("passkeyId"));
    return c.body(null, 204);
  });

  app.get("/api/sandbox/health", async (c) => {
    if (!sandboxClient.isConfigured()) {
      return c.json({ status: "not_configured" as const }, 503);
    }
    const outcome = await sandboxClient.health();
    if (!outcome.ok) {
      return c.json(
        { status: "unreachable" as const, detail: outcome.detail },
        503,
      );
    }
    return c.json(
      {
        status: "ok" as const,
        service: outcome.health.service,
        version: outcome.health.version,
        latencyMs: outcome.latencyMs,
      },
      200,
    );
  });

  const mapSandboxError = (
    c: Context<MuseAppEnv>,
    error: unknown,
  ): Response => {
    if (error instanceof SandboxRpcError) {
      const status = ([400, 403, 404, 409, 413, 503] as const).includes(
        error.status as 400 | 403 | 404 | 409 | 413 | 503,
      )
        ? (error.status as 400 | 403 | 404 | 409 | 413 | 503)
        : 503;
      return apiError(c, status, error.code, error.message);
    }
    if (error instanceof AppError) {
      const status = ([400, 403, 404] as const).includes(
        error.status as 400 | 403 | 404,
      )
        ? (error.status as 400 | 403 | 404)
        : 400;
      return apiError(c, status, error.code, error.message);
    }
    return apiError(c, 503, "SANDBOX_ERROR", "Sandbox workspace is unavailable");
  };

  app.get("/api/sandbox/files", async (c) => {
    const dirPath = c.req.query("path")?.trim() || ".";
    if (!sandboxClient.isConfigured()) {
      return apiError(c, 503, "SANDBOX_NOT_CONFIGURED", "Sandbox is not configured");
    }
    try {
      const result = await sandboxClient.listDirectory(dirPath);
      return c.json(result, 200);
    } catch (error) {
      return mapSandboxError(c, error);
    }
  });

  app.get("/api/sandbox/files/content", async (c) => {
    const filePath = c.req.query("path")?.trim() || "";
    if (!filePath) {
      return apiError(c, 400, "VALIDATION_ERROR", "Path is required");
    }
    if (!sandboxClient.isConfigured()) {
      return apiError(c, 503, "SANDBOX_NOT_CONFIGURED", "Sandbox is not configured");
    }
    try {
      const file = await readSandboxFileBytes(sandboxClient, filePath);
      const detected = detectFileKind(file.path, file.bytes);
      const body: SandboxFileContentResponse = {
        path: file.path,
        isBinary: detected.isBinary,
        mimeType: detected.mimeType,
        size: file.size,
        truncated: file.truncated,
        ...(detected.isBinary
          ? {}
          : { content: file.bytes.toString("utf8") }),
      };
      return c.json(body, 200);
    } catch (error) {
      return mapSandboxError(c, error);
    }
  });

  app.get("/api/sandbox/files/raw", async (c) => {
    const filePath = c.req.query("path")?.trim() || "";
    if (!filePath) {
      return apiError(c, 400, "VALIDATION_ERROR", "Path is required");
    }
    if (!sandboxClient.isConfigured()) {
      return apiError(c, 503, "SANDBOX_NOT_CONFIGURED", "Sandbox is not configured");
    }
    try {
      const file = await readSandboxFileBytes(sandboxClient, filePath);
      const detected = detectFileKind(file.path, file.bytes);
      const fileName = file.path.split("/").pop() || "file";
      const headerSafeName = fileName.replace(/[^A-Za-z0-9._-]+/g, "_");
      const download = ["1", "true"].includes(
        (c.req.query("download") ?? "").toLowerCase(),
      );
      return c.body(new Uint8Array(file.bytes), 200, {
        "content-type": contentTypeForMime(detected.mimeType),
        "content-length": String(file.bytes.byteLength),
        "content-disposition": `${download ? "attachment" : "inline"}; filename="${headerSafeName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        "cache-control": "no-store",
      });
    } catch (error) {
      return mapSandboxError(c, error);
    }
  });

  app.put("/api/sandbox/files/content", async (c) => {
    const parsed = await readValidatedBody(c, sandboxFileWriteRequestSchema);
    if (!parsed.ok) return parsed.response;
    if (!sandboxClient.isConfigured()) {
      return apiError(c, 503, "SANDBOX_NOT_CONFIGURED", "Sandbox is not configured");
    }
    try {
      const result = await sandboxClient.writeFile(
        parsed.data.path,
        parsed.data.content,
      );
      return c.json(result, 200);
    } catch (error) {
      return mapSandboxError(c, error);
    }
  });

  app.delete("/api/sandbox/files", async (c) => {
    const filePath = c.req.query("path")?.trim() || "";
    if (!filePath) {
      return apiError(c, 400, "VALIDATION_ERROR", "Path is required");
    }
    if (!sandboxClient.isConfigured()) {
      return apiError(c, 503, "SANDBOX_NOT_CONFIGURED", "Sandbox is not configured");
    }
    if (!sandboxClient.deleteFile) {
      return apiError(
        c,
        503,
        "SANDBOX_DELETE_UNSUPPORTED",
        "Sandbox does not support deleting files",
      );
    }
    try {
      await sandboxClient.deleteFile(filePath);
      return c.body(null, 204);
    } catch (error) {
      return mapSandboxError(c, error);
    }
  });

  app.get("/api/system-files", async (c) => {
    try {
      const body: SystemFilesListResponse = await systemFiles.list();
      return c.json(body, 200);
    } catch (error) {
      if (error instanceof SandboxRpcError) {
        return mapSandboxError(c, error);
      }
      throw error;
    }
  });

  app.get("/api/system-files/content", async (c) => {
    const filePath = c.req.query("path")?.trim() || "";
    if (!filePath) {
      return apiError(c, 400, "VALIDATION_ERROR", "Path is required");
    }
    try {
      const body: SystemFileContentResponse =
        await systemFiles.getContent(filePath);
      return c.json(body, 200);
    } catch (error) {
      if (error instanceof SandboxRpcError) {
        return mapSandboxError(c, error);
      }
      throw error;
    }
  });

  app.put("/api/system-files/content", async (c) => {
    const parsed = await readValidatedBody(c, systemFileWriteRequestSchema);
    if (!parsed.ok) return parsed.response;
    try {
      const body: SystemFileContentResponse = await systemFiles.saveContent(
        parsed.data.path,
        parsed.data.content,
      );
      return c.json(body, 200);
    } catch (error) {
      if (error instanceof SandboxRpcError) {
        return mapSandboxError(c, error);
      }
      throw error;
    }
  });

  app.get("/api/settings/models", (c) => {
    const body: ModelSettingsResponse = models.getSettings();
    return c.json(body, 200);
  });

  app.post("/api/settings/models/providers", async (c) => {
    const parsed = await readValidatedBody(
      c,
      customProviderCreateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const provider = models.createCustomProvider(parsed.data);
    const body: ProviderKeyResponse = { provider };
    return c.json(body, 201);
  });

  app.put("/api/settings/models/providers/:provider", async (c) => {
    const providerId = c.req.param("provider");
    if (models.isCustomProvider(providerId)) {
      const parsed = await readValidatedBody(
        c,
        customProviderUpdateRequestSchema,
      );
      if (!parsed.ok) return parsed.response;
      const provider = models.updateCustomProvider(providerId, parsed.data);
      const body: ProviderKeyResponse = { provider };
      return c.json(body, 200);
    }
    const parsed = await readValidatedBody(c, providerKeyRequestSchema);
    if (!parsed.ok) return parsed.response;
    const provider = models.setProviderKey(providerId, parsed.data.apiKey);
    const body: ProviderKeyResponse = { provider };
    return c.json(body, 200);
  });

  app.delete("/api/settings/models/providers/:provider", (c) => {
    const providerId = c.req.param("provider");
    const provider = models.isCustomProvider(providerId)
      ? models.deleteCustomProvider(providerId)
      : models.deleteProviderKey(providerId);
    const body: ProviderKeyResponse = { provider };
    return c.json(body, 200);
  });

  app.post("/api/settings/models/providers/:provider/test", async (c) => {
    const outcome = await models.testProvider(c.req.param("provider"));
    const body: ProviderTestResponse = outcome;
    return c.json(body, 200);
  });

  app.post(
    "/api/settings/models/providers/:provider/models/fetch",
    async (c) => {
      const outcome = await models.fetchProviderModels(c.req.param("provider"));
      const body: ProviderModelsFetchResponse = outcome;
      return c.json(body, 200);
    },
  );

  app.post("/api/settings/models/providers/:provider/models", async (c) => {
    const parsed = await readValidatedBody(c, providerModelRequestSchema);
    if (!parsed.ok) return parsed.response;
    const provider = models.addProviderModel(
      c.req.param("provider"),
      parsed.data.model,
    );
    const body: ProviderKeyResponse = { provider };
    return c.json(body, 200);
  });

  app.delete("/api/settings/models/providers/:provider/models", async (c) => {
    const parsed = await readValidatedBody(c, providerModelRequestSchema);
    if (!parsed.ok) return parsed.response;
    const provider = models.removeProviderModel(
      c.req.param("provider"),
      parsed.data.model,
    );
    const body: ProviderKeyResponse = { provider };
    return c.json(body, 200);
  });

  const readAssistantStatus = (): AssistantStatusResponse =>
    assistant.getStatusResponse({
      activeRuns: chat.listActiveRunSummaries(),
      pendingApprovals: sentinel.listApprovals({ status: "pending" }).length,
    });

  app.get("/api/settings/assistant", (c) => {
    const body: AssistantProfileResponse = {
      profile: assistant.getProfile(),
    };
    return c.json(body, 200);
  });

  app.put("/api/settings/assistant", async (c) => {
    const parsed = await readValidatedBody(
      c,
      assistantProfileUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: AssistantProfileResponse = {
      profile: assistant.updateProfile(parsed.data),
    };
    return c.json(body, 200);
  });

  app.get("/api/assistant/profile", (c) => {
    const body: AssistantProfileResponse = {
      profile: assistant.getProfile(),
    };
    return c.json(body, 200);
  });

  app.patch("/api/assistant/profile", async (c) => {
    const parsed = await readValidatedBody(
      c,
      assistantProfileUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: AssistantProfileResponse = {
      profile: assistant.updateProfile(parsed.data),
    };
    return c.json(body, 200);
  });

  app.get("/api/assistant/status", (c) => {
    const body = readAssistantStatus();
    return c.json(body, 200);
  });

  app.get("/api/assistant/avatar", (c) => {
    const avatar = assistant.getAvatar();
    if (!avatar) {
      return apiError(c, 404, "AVATAR_NOT_FOUND", "No custom avatar is stored");
    }
    return c.body(new Uint8Array(avatar.bytes), 200, {
      "content-type": avatar.mimeType,
      "content-length": String(avatar.bytes.byteLength),
      "cache-control": "no-store",
    });
  });

  app.get("/api/assistant/soul", (c) => {
    const body: AssistantSoulResponse = assistant.getSoul();
    return c.json(body, 200);
  });

  app.put("/api/assistant/soul", async (c) => {
    const parsed = await readValidatedBody(c, assistantSoulUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: AssistantSoulResponse = assistant.updateSoul(
      parsed.data.soulMarkdown,
    );
    systemFiles.syncSoulFromAssistant();
    return c.json(body, 200);
  });

  app.get("/api/goals", (c) => {
    const body: GoalListResponse = { goals: goals.list() };
    return c.json(body, 200);
  });

  app.post("/api/goals", async (c) => {
    const parsed = await readValidatedBody(c, goalCreateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: GoalResponse = { goal: goals.create(parsed.data) };
    return c.json(body, 201);
  });

  app.patch("/api/goals/:goalId", async (c) => {
    const parsed = await readValidatedBody(c, goalUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: GoalResponse = {
      goal: goals.update(c.req.param("goalId"), parsed.data),
    };
    return c.json(body, 200);
  });

  app.delete("/api/goals/:goalId", (c) => {
    goals.delete(c.req.param("goalId"));
    return c.body(null, 204);
  });

  app.put("/api/settings/models/routes/:role", async (c) => {
    const parsed = await readValidatedBody(c, modelRouteRequestSchema);
    if (!parsed.ok) return parsed.response;
    const route = models.setRoute(
      c.req.param("role"),
      parsed.data.provider,
      parsed.data.model,
    );
    const body: ModelRouteResponse = { route };
    return c.json(body, 200);
  });

  app.get("/api/threads", (c) => {
    const archivedParsed = threadArchiveFilterSchema.safeParse(
      c.req.query("archived") || undefined,
    );
    if (!archivedParsed.success) {
      return apiError(
        c,
        400,
        "VALIDATION_ERROR",
        "archived must be active, archived or all",
      );
    }
    const kindRaw = c.req.query("kind");
    let kind: "main" | "side" | undefined;
    if (kindRaw) {
      if (kindRaw !== "main" && kindRaw !== "side") {
        return apiError(
          c,
          400,
          "VALIDATION_ERROR",
          "kind must be main or side",
        );
      }
      kind = kindRaw;
    }
    const body: ThreadListResponse = {
      threads: chat.listThreads({
        q: c.req.query("q") || undefined,
        archived: archivedParsed.data,
        kind,
      }),
    };
    return c.json(body, 200);
  });

  app.post("/api/threads", async (c) => {
    let raw: unknown = {};
    const text = await c.req.text();
    if (text.trim().length > 0) {
      try {
        raw = JSON.parse(text);
      } catch {
        return apiError(
          c,
          400,
          "INVALID_JSON",
          "Request body must be valid JSON",
        );
      }
    }
    const parsed = threadCreateRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return apiError(c, 400, "VALIDATION_ERROR", "Request validation failed", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }
    const body: ThreadResponse = {
      thread: chat.createSideThread(parsed.data.title),
    };
    return c.json(body, 201);
  });

  app.get("/api/threads/:threadId", (c) => {
    const body: MainChatStateResponse = chat.getThreadState(
      c.req.param("threadId"),
    );
    return c.json(body, 200);
  });

  app.patch("/api/threads/:threadId", async (c) => {
    const parsed = await readValidatedBody(c, threadUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: ThreadResponse = {
      thread: chat.updateThread(c.req.param("threadId"), parsed.data),
    };
    return c.json(body, 200);
  });

  app.delete("/api/threads/:threadId", (c) => {
    chat.deleteThread(c.req.param("threadId"));
    return c.body(null, 204);
  });

  app.get("/api/threads/:threadId/attachments", (c) => {
    const body: AttachmentListResponse = {
      attachments: attachments.listForThread(c.req.param("threadId")),
    };
    return c.json(body, 200);
  });

  app.post("/api/threads/:threadId/attachments", async (c) => {
    const threadId = c.req.param("threadId");
    const contentType = (c.req.header("content-type") ?? "").toLowerCase();
    let upload: { name: string; mimeType: string | null; bytes: Uint8Array };
    if (contentType.includes("multipart/form-data")) {
      let form: FormData;
      try {
        form = await c.req.formData();
      } catch {
        return apiError(
          c,
          400,
          "INVALID_UPLOAD",
          "Attachment upload must be valid multipart form data",
        );
      }
      const entry = form.get("file");
      if (!entry || typeof entry === "string") {
        return apiError(
          c,
          400,
          "INVALID_UPLOAD",
          'Multipart upload must include a "file" field',
        );
      }
      const file = entry as File;
      const buffer = new Uint8Array(await file.arrayBuffer());
      upload = {
        name: file.name,
        mimeType: file.type || null,
        bytes: buffer,
      };
    } else {
      let raw: unknown;
      try {
        raw = await c.req.json();
      } catch {
        return apiError(
          c,
          400,
          "INVALID_JSON",
          "Request body must be valid JSON",
        );
      }
      const record =
        raw && typeof raw === "object" && !Array.isArray(raw)
          ? (raw as Record<string, unknown>)
          : {};
      if (typeof record.name !== "string" || !record.name.trim()) {
        return apiError(
          c,
          400,
          "VALIDATION_ERROR",
          "Attachment name is required",
        );
      }
      const mimeType =
        typeof record.mimeType === "string" ? record.mimeType : null;
      if (typeof record.contentBase64 === "string") {
        upload = {
          name: record.name,
          mimeType,
          bytes: new Uint8Array(Buffer.from(record.contentBase64, "base64")),
        };
      } else if (typeof record.content === "string") {
        upload = {
          name: record.name,
          mimeType,
          bytes: new Uint8Array(Buffer.from(record.content, "utf8")),
        };
      } else {
        return apiError(
          c,
          400,
          "VALIDATION_ERROR",
          "Either content or contentBase64 is required",
        );
      }
    }
    if (upload.bytes.byteLength > MAX_ATTACHMENT_BYTES) {
      return apiError(
        c,
        413,
        "ATTACHMENT_TOO_LARGE",
        `Attachment exceeds the ${MAX_ATTACHMENT_BYTES}-byte limit`,
      );
    }
    const attachment = await attachments.upload(threadId, upload);
    const body: AttachmentResponse = { attachment };
    return c.json(body, 201);
  });

  app.post("/api/threads/:threadId/messages", async (c) => {
    const parsed = await readValidatedBody(c, sendMessageRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: SendMessageResponse = chat.sendOwnerMessage(
      c.req.param("threadId"),
      parsed.data.content,
      parsed.data.attachmentIds ?? [],
    );
    return c.json(body, 201);
  });

  app.get("/api/runs/:runId", (c) => {
    return c.json(chat.getRun(c.req.param("runId")), 200);
  });

  app.get("/api/runs/:runId/detail", async (c) => {
    const body: RunDetailResponse = await chat.getRunDetail(
      c.req.param("runId"),
    );
    return c.json(body, 200);
  });

  app.get("/api/activities", (c) => {
    const limitRaw = c.req.query("limit");
    const limit = limitRaw ? Number(limitRaw) : undefined;
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
      return apiError(
        c,
        400,
        "VALIDATION_ERROR",
        "limit must be a positive integer",
      );
    }
    const body: ActivitiesResponse = chat.listActivities({
      ...(c.req.query("threadId")
        ? { threadId: c.req.query("threadId") }
        : {}),
      ...(limit !== undefined ? { limit } : {}),
    });
    return c.json(body, 200);
  });

  app.post("/api/runs/:runId/pause", (c) => {
    return c.json(chat.pauseRun(c.req.param("runId")), 200);
  });

  app.post("/api/runs/:runId/cancel", (c) => {
    return c.json(chat.cancelRun(c.req.param("runId")), 200);
  });

  app.post("/api/runs/:runId/takeover", (c) => {
    return c.json(chat.enterTakeover(c.req.param("runId")), 200);
  });

  app.post("/api/runs/:runId/release-takeover", (c) => {
    return c.json(chat.releaseTakeover(c.req.param("runId")), 200);
  });

  app.get("/api/artifacts", (c) => {
    const kindRaw = c.req.query("kind")?.trim();
    let kind: ArtifactKind | undefined;
    if (kindRaw) {
      if (!(ARTIFACT_KINDS as readonly string[]).includes(kindRaw)) {
        return apiError(
          c,
          400,
          "VALIDATION_ERROR",
          `Unsupported Artifact kind: ${kindRaw}`,
        );
      }
      kind = kindRaw as ArtifactKind;
    }
    const queryParsed = artifactListQuerySchema.safeParse({
      kind: kindRaw,
      q: c.req.query("q"),
    });
    if (!queryParsed.success) {
      return apiError(
        c,
        400,
        "VALIDATION_ERROR",
        queryParsed.error.issues[0]?.message ?? "Invalid Artifact query",
      );
    }
    const body: ArtifactListResponse = {
      artifacts: artifacts.list({
        ...(kind ? { kind } : {}),
        ...(queryParsed.data.q ? { q: queryParsed.data.q } : {}),
      }),
    };
    return c.json(body, 200);
  });

  app.get("/api/artifacts/:artifactId", (c) => {
    const body: ArtifactResponse = {
      artifact: artifacts.get(c.req.param("artifactId")),
    };
    return c.json(body, 200);
  });

  app.get("/api/artifacts/:artifactId/content", async (c) => {
    const content = await artifacts.readContent(c.req.param("artifactId"));
    const download = ["1", "true"].includes(
      (c.req.query("download") ?? "").toLowerCase(),
    );
    const headerSafeName = content.artifact.fileName.replace(
      /[^A-Za-z0-9._-]+/g,
      "_",
    );
    const disposition = download ? "attachment" : "inline";
    const contentType =
      content.artifact.mimeType.startsWith("text/") ||
      content.artifact.mimeType === "application/json" ||
      content.artifact.mimeType === "image/svg+xml"
        ? `${content.artifact.mimeType}; charset=utf-8`
        : content.artifact.mimeType;
    return c.body(new Uint8Array(content.bytes), 200, {
      "content-type": contentType,
      "content-length": String(content.bytes.byteLength),
      "content-disposition": `${disposition}; filename="${headerSafeName}"; filename*=UTF-8''${encodeURIComponent(content.artifact.fileName)}`,
      "cache-control": "no-store",
    });
  });

  app.delete("/api/artifacts/:artifactId", async (c) => {
    await artifacts.delete(c.req.param("artifactId"));
    return c.body(null, 204);
  });

  app.post("/api/sandbox/reset", async (c) => {
    let raw: unknown = {};
    const text = await c.req.text();
    if (text.trim().length > 0) {
      try {
        raw = JSON.parse(text);
      } catch {
        return apiError(
          c,
          400,
          "INVALID_JSON",
          "Request body must be valid JSON",
        );
      }
    }
    const parsed = sandboxResetRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return apiError(c, 400, "VALIDATION_ERROR", "Request validation failed", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }
    try {
      const result = await sandboxClient.resetWorkspace({
        clearBrowserProfile: parsed.data.clearBrowserProfile,
      });
      const body: SandboxResetResponse = {
        cleared: true,
        browserProfileCleared: result.browserProfileCleared,
        artifactsPreserved: true,
      };
      return c.json(body, 200);
    } catch (error) {
      if (error instanceof SandboxRpcError) {
        const status = ([400, 403, 404, 409, 413, 503] as const).includes(
          error.status as 400 | 403 | 404 | 409 | 413 | 503,
        )
          ? (error.status as 400 | 403 | 404 | 409 | 413 | 503)
          : 503;
        return apiError(c, status, error.code, error.message);
      }
      throw error;
    }
  });

  app.get("/api/system/overview", async (c) => {
    const owner = c.get("owner");
    let sandbox: SandboxReachability;
    if (!sandboxClient.isConfigured()) {
      sandbox = { status: "not_configured" };
    } else {
      const outcome = await sandboxClient.health();
      sandbox = outcome.ok
        ? {
            status: "online",
            version: outcome.health.version,
            latencyMs: outcome.latencyMs,
          }
        : { status: "unreachable", detail: outcome.detail };
    }

    const assistantStatus = readAssistantStatus();
    const body: SystemOverviewResponse = {
      service: SERVICE_NAMES.controlPlane,
      version,
      owner: auth.toProfile(owner),
      vault: { unlocked: true, algorithm: "aes-256-gcm" },
      sandbox,
      assistant: {
        status: assistantStatus.status,
        profile: assistantStatus.profile,
      },
    };
    return c.json(body, 200);
  });


  app.get("/api/system/activity", (c) => {
    const pending = sentinel.listApprovals({ status: "pending" });
    const activeRuns: ActiveRunSummary[] = chat.listActiveRunSummaries();
    const body: SystemActivityResponse = {
      pendingApprovals: pending.length,
      activeRuns,
    };
    return c.json(body, 200);
  });


  app.get("/api/usage/overview", (c) => {
    const body: UsageOverviewResponse = usage.getOverview();
    return c.json(body, 200);
  });

  app.get("/api/usage/budgets", (c) => {
    const body: BudgetSettingsResponse = { budget: usage.getBudgetSettings() };
    return c.json(body, 200);
  });

  app.put("/api/usage/budgets", async (c) => {
    const parsed = await readValidatedBody(c, budgetSettingsUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: BudgetSettingsResponse = {
      budget: usage.updateBudgetSettings(parsed.data),
    };
    return c.json(body, 200);
  });

  app.get("/api/usage/records", (c) => {
    const limitRaw = c.req.query("limit");
    const limit = limitRaw ? Number(limitRaw) : undefined;
    if (
      limit !== undefined &&
      (!Number.isInteger(limit) || limit < 1)
    ) {
      return apiError(
        c,
        400,
        "VALIDATION_ERROR",
        "limit must be a positive integer",
      );
    }
    const body: UsageRecordListResponse = {
      records: usage.listRecords({
        role: c.req.query("role") || undefined,
        threadId: c.req.query("threadId") || undefined,
        runId: c.req.query("runId") || undefined,
        limit,
      }),
    };
    return c.json(body, 200);
  });

  app.post("/api/runs/:runId/budget/relax", async (c) => {
    let raw: unknown = {};
    const text = await c.req.text();
    if (text.trim().length > 0) {
      try {
        raw = JSON.parse(text);
      } catch {
        return apiError(
          c,
          400,
          "INVALID_JSON",
          "Request body must be valid JSON",
        );
      }
    }
    const parsed = budgetRelaxRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return apiError(c, 400, "VALIDATION_ERROR", "Request validation failed", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }
    return c.json(chat.relaxRunBudget(c.req.param("runId"), parsed.data), 200);
  });

  app.get("/api/browser/state", async (c) => {
    const browser = await browserSession.getState();
    const body: BrowserStateResponse = { browser };
    return c.json(body, 200);
  });

  app.post("/api/browser/takeover", async (c) => {
    let raw: unknown = {};
    const text = await c.req.text();
    if (text.trim().length > 0) {
      try {
        raw = JSON.parse(text);
      } catch {
        return apiError(
          c,
          400,
          "INVALID_JSON",
          "Request body must be valid JSON",
        );
      }
    }
    const parsed = browserTakeoverRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return apiError(c, 400, "VALIDATION_ERROR", "Request validation failed", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }
    const body: BrowserTakeoverResponse = await chat.startBrowserTakeover(
      parsed.data,
    );
    return c.json(body, 200);
  });

  app.post("/api/browser/release", async (c) => {
    let raw: unknown = {};
    const text = await c.req.text();
    if (text.trim().length > 0) {
      try {
        raw = JSON.parse(text);
      } catch {
        return apiError(
          c,
          400,
          "INVALID_JSON",
          "Request body must be valid JSON",
        );
      }
    }
    const parsed = browserReleaseRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return apiError(c, 400, "VALIDATION_ERROR", "Request validation failed", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }
    const body: BrowserReleaseResponse = await chat.endBrowserTakeover(
      parsed.data,
    );
    return c.json(body, 200);
  });

  app.get("/api/routines", (c) => {
    const body: RoutineListResponse = { routines: routines.list() };
    return c.json(body, 200);
  });

  app.post("/api/routines", async (c) => {
    const parsed = await readValidatedBody(c, routineCreateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: RoutineResponse = {
      routine: routines.create(parsed.data),
    };
    return c.json(body, 201);
  });

  app.get("/api/routines/:routineId", (c) => {
    const routine = routines.get(c.req.param("routineId"));
    if (!routine) {
      return apiError(
        c,
        404,
        "ROUTINE_NOT_FOUND",
        `Routine ${c.req.param("routineId")} was not found`,
      );
    }
    const body: RoutineResponse = { routine };
    return c.json(body, 200);
  });

  const updateRoutine = async (c: Context): Promise<Response> => {
    const parsed = await readValidatedBody(c, routineUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: RoutineResponse = {
      routine: routines.update(c.req.param("routineId") ?? "", parsed.data),
    };
    return c.json(body, 200);
  };

  app.put("/api/routines/:routineId", updateRoutine);
  app.patch("/api/routines/:routineId", updateRoutine);

  app.delete("/api/routines/:routineId", (c) => {
    routines.delete(c.req.param("routineId"));
    return c.body(null, 204);
  });

  app.post("/api/routines/:routineId/enable", (c) => {
    const body: RoutineResponse = {
      routine: routines.enable(c.req.param("routineId")),
    };
    return c.json(body, 200);
  });

  app.post("/api/routines/:routineId/resume", (c) => {
    const body: RoutineResponse = {
      routine: routines.enable(c.req.param("routineId")),
    };
    return c.json(body, 200);
  });

  app.post("/api/routines/:routineId/pause", (c) => {
    const body: RoutineResponse = {
      routine: routines.pause(c.req.param("routineId"), "owner"),
    };
    return c.json(body, 200);
  });

  const runRoutineNow = (c: Context): Response => {
    const body: RoutineRunResponse = routines.runNow(
      c.req.param("routineId") ?? "",
    );
    return c.json(body, 201);
  };

  app.post("/api/routines/:routineId/run", runRoutineNow);
  app.post("/api/routines/:routineId/run-now", runRoutineNow);
  app.post("/api/routines/:routineId/trigger", runRoutineNow);
  app.post("/api/routines/:routineId/test-run", runRoutineNow);
  app.post("/api/routines/:routineId/test", runRoutineNow);

  app.get("/api/approvals", (c) => {
    const statusRaw = c.req.query("status");
    let status: ApprovalStatus | ApprovalHistoryFilter | undefined;
    if (statusRaw) {
      const allowed = new Set<string>([
        ...APPROVAL_HISTORY_FILTERS,
        ...APPROVAL_STATUSES,
      ]);
      if (!allowed.has(statusRaw)) {
        return apiError(
          c,
          400,
          "VALIDATION_ERROR",
          `Unsupported approval status: ${statusRaw}`,
        );
      }
      status = statusRaw as ApprovalStatus | ApprovalHistoryFilter;
    }
    const body: ApprovalListResponse = {
      approvals: sentinel.listApprovals({
        status,
        threadId: c.req.query("threadId") || undefined,
        runId: c.req.query("runId") || undefined,
      }),
    };
    return c.json(body, 200);
  });

  app.get("/api/approvals/:approvalId", (c) => {
    const approval = sentinel.approvals.get(c.req.param("approvalId"));
    if (!approval) {
      return apiError(c, 404, "APPROVAL_NOT_FOUND", "Approval was not found");
    }
    const body: ApprovalResponse = { approval };
    return c.json(body, 200);
  });

  app.post("/api/approvals/:approvalId/decision", async (c) => {
    const parsed = await readValidatedBody(c, approvalDecisionRequestSchema);
    if (!parsed.ok) return parsed.response;
    const approval = chat.decideApproval(
      c.req.param("approvalId"),
      parsed.data,
    );
    const body: ApprovalResponse = { approval };
    return c.json(body, 200);
  });

  app.post("/api/approvals/:approvalId/revoke", (c) => {
    const body: ApprovalRevokeResponse = chat.revokeApprovalPolicy(
      c.req.param("approvalId"),
    );
    return c.json(body, 200);
  });

  app.get("/api/connectors", (c) => {
    const body: ConnectorListResponse = {
      connectors: [connectors.getStatus(googleCallbackUri(c))],
      permissions: connectors.getPermissions(),
    };
    return c.json(body, 200);
  });

  app.get("/api/connectors/google", (c) => {
    const body: ConnectorResponse = {
      connector: connectors.getStatus(googleCallbackUri(c)),
      permissions: connectors.getPermissions(),
    };
    return c.json(body, 200);
  });

  app.put("/api/connectors/google/credentials", async (c) => {
    const parsed = await readValidatedBody(c, googleCredentialsRequestSchema);
    if (!parsed.ok) return parsed.response;
    const connector = connectors.saveCredentials(
      parsed.data,
      googleCallbackUri(c),
    );
    const body: ConnectorResponse = {
      connector,
      permissions: connectors.getPermissions(),
    };
    return c.json(body, 200);
  });

  app.get("/api/connectors/google/authorize", (c) => {
    return c.redirect(connectors.beginAuthorization(googleCallbackUri(c)), 302);
  });

  app.get("/api/connectors/google/callback", async (c) => {
    const origin = requestOrigin(c);
    try {
      await connectors.completeAuthorization({
        state: c.req.query("state") || undefined,
        code: c.req.query("code") || undefined,
        error: c.req.query("error") || undefined,
        defaultRedirectUri: googleCallbackUri(c),
      });
      return c.redirect(
        new URL("/?view=connectors&google=connected", origin).toString(),
        302,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return c.redirect(
        new URL(
          `/?view=connectors&google=error&message=${encodeURIComponent(message)}`,
          origin,
        ).toString(),
        302,
      );
    }
  });

  app.delete("/api/connectors/google", async (c) => {
    await connectors.disconnect();
    const body: ConnectorResponse = {
      connector: connectors.getStatus(googleCallbackUri(c)),
      permissions: connectors.getPermissions(),
    };
    return c.json(body, 200);
  });

  app.put("/api/connectors/google/permissions", async (c) => {
    const parsed = await readValidatedBody(
      c,
      connectorPermissionsUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: ConnectorPermissionsResponse = {
      permissions: connectors.updatePermissions(parsed.data),
    };
    return c.json(body, 200);
  });

  app.get("/api/sentinel/passthrough", (c) => {
    const body: PassthroughDomainListResponse = {
      passthroughDomains: sentinel.passthrough.list(),
    };
    return c.json(body, 200);
  });

  app.post("/api/sentinel/passthrough", async (c) => {
    const parsed = await readValidatedBody(
      c,
      passthroughDomainCreateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: PassthroughDomainResponse = {
      passthroughDomain: sentinel.passthrough.create(parsed.data),
    };
    return c.json(body, 201);
  });

  app.put("/api/sentinel/passthrough/:passthroughId", async (c) => {
    const parsed = await readValidatedBody(
      c,
      passthroughDomainUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: PassthroughDomainResponse = {
      passthroughDomain: sentinel.passthrough.update(
        c.req.param("passthroughId"),
        parsed.data,
      ),
    };
    return c.json(body, 200);
  });

  app.delete("/api/sentinel/passthrough/:passthroughId", (c) => {
    sentinel.passthrough.delete(c.req.param("passthroughId"));
    return c.body(null, 204);
  });

  app.get("/api/sentinel/standin-tokens", (c) => {
    const body: StandInTokenListResponse = {
      standInTokens: sentinel.standInTokens.list(),
    };
    return c.json(body, 200);
  });

  app.post("/api/sentinel/standin-tokens", async (c) => {
    const parsed = await readValidatedBody(
      c,
      standInTokenCreateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: StandInTokenResponse = {
      standInToken: sentinel.standInTokens.create(parsed.data),
    };
    return c.json(body, 201);
  });

  app.delete("/api/sentinel/standin-tokens/:standInTokenId", (c) => {
    sentinel.standInTokens.delete(c.req.param("standInTokenId"));
    return c.body(null, 204);
  });

  app.get("/api/sentinel/policies", (c) => {
    const body: PolicyListResponse = { policies: sentinel.listPolicies() };
    return c.json(body, 200);
  });

  app.post("/api/sentinel/policies", async (c) => {
    const parsed = await readValidatedBody(c, policyCreateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: PolicyResponse = {
      policy: sentinel.policies.create(parsed.data),
    };
    return c.json(body, 201);
  });

  app.post("/api/sentinel/policies/reorder", async (c) => {
    const parsed = await readValidatedBody(c, policyReorderRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: PolicyListResponse = {
      policies: sentinel.policies.reorder(parsed.data.ids),
    };
    return c.json(body, 200);
  });

  app.put("/api/sentinel/policies/:policyId", async (c) => {
    const parsed = await readValidatedBody(c, policyUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: PolicyResponse = {
      policy: sentinel.policies.update(c.req.param("policyId"), parsed.data),
    };
    return c.json(body, 200);
  });

  app.delete("/api/sentinel/policies/:policyId", (c) => {
    sentinel.policies.delete(c.req.param("policyId"));
    return c.body(null, 204);
  });

  app.get("/api/sentinel/audit", (c) => {
    const parseTime = (raw: string | undefined): number | undefined | "invalid" => {
      if (!raw) return undefined;
      const numeric = Number(raw);
      if (Number.isFinite(numeric) && raw.trim() !== "") return numeric;
      const parsed = Date.parse(raw);
      return Number.isNaN(parsed) ? "invalid" : parsed;
    };
    const from = parseTime(c.req.query("from"));
    const to = parseTime(c.req.query("to"));
    if (from === "invalid" || to === "invalid") {
      return apiError(
        c,
        400,
        "VALIDATION_ERROR",
        "from and to must be valid timestamps",
      );
    }
    const decisionRaw = c.req.query("decision");
    let decision: PolicyEffect | undefined;
    if (decisionRaw) {
      if (!(POLICY_EFFECTS as readonly string[]).includes(decisionRaw)) {
        return apiError(
          c,
          400,
          "VALIDATION_ERROR",
          `Unsupported audit decision: ${decisionRaw}`,
        );
      }
      decision = decisionRaw as PolicyEffect;
    }
    const limitRaw = c.req.query("limit");
    const offsetRaw = c.req.query("offset");
    const limit = limitRaw ? Number(limitRaw) : undefined;
    const offset = offsetRaw ? Number(offsetRaw) : undefined;
    if (
      (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) ||
      (offset !== undefined && (!Number.isInteger(offset) || offset < 0))
    ) {
      return apiError(
        c,
        400,
        "VALIDATION_ERROR",
        "limit and offset must be valid integers",
      );
    }
    const body: AuditLogListResponse = sentinel.listAudit({
      from,
      to,
      runId: c.req.query("runId") || undefined,
      target: c.req.query("target") || undefined,
      decision,
      threadId: c.req.query("threadId") || undefined,
      limit,
      offset,
    });
    return c.json(body, 200);
  });

  app.get("/api/connectors/mcp", (c) => {
    const body: McpServerListResponse = { servers: mcp.listServers() };
    return c.json(body, 200);
  });

  app.post("/api/connectors/mcp", async (c) => {
    const parsed = await readValidatedBody(c, mcpServerCreateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: McpServerResponse = {
      server: await mcp.createServer(parsed.data),
    };
    return c.json(body, 201);
  });

  app.put("/api/connectors/mcp/:serverId", async (c) => {
    const parsed = await readValidatedBody(c, mcpServerUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: McpServerResponse = {
      server: await mcp.updateServer(c.req.param("serverId"), parsed.data),
    };
    return c.json(body, 200);
  });

  app.delete("/api/connectors/mcp/:serverId", async (c) => {
    await mcp.deleteServer(c.req.param("serverId"));
    return c.body(null, 204);
  });

  app.post("/api/connectors/mcp/:serverId/test", async (c) => {
    const body: McpServerTestResponse = await mcp.testServer(
      c.req.param("serverId"),
    );
    return c.json(body, 200);
  });

  app.post("/api/connectors/mcp/:serverId/enable", async (c) => {
    const body: McpServerResponse = {
      server: await mcp.enableServer(c.req.param("serverId")),
    };
    return c.json(body, 200);
  });

  app.post("/api/connectors/mcp/:serverId/disable", async (c) => {
    const body: McpServerResponse = {
      server: await mcp.disableServer(c.req.param("serverId")),
    };
    return c.json(body, 200);
  });

  app.post("/api/connectors/mcp/:serverId/refresh", async (c) => {
    const body: McpServerResponse = {
      server: await mcp.refreshServer(c.req.param("serverId")),
    };
    return c.json(body, 200);
  });

  app.put("/api/connectors/mcp/:serverId/tools/:toolRef/policy", async (c) => {
    const parsed = await readValidatedBody(c, mcpToolPolicyUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: McpToolPolicyResponse = await mcp.setToolPolicy(
      c.req.param("serverId"),
      c.req.param("toolRef"),
      parsed.data.effect,
    );
    return c.json(body, 200);
  });

  app.get("/api/memories", (c) => {
    const body: MemoryListResponse = {
      memories: memory.list({
        category: c.req.query("category") || undefined,
        q: c.req.query("q") || undefined,
      }),
    };
    return c.json(body, 200);
  });

  app.post("/api/memories", async (c) => {
    const parsed = await readValidatedBody(c, memoryCreateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: MemoryResponse = { memory: memory.create(parsed.data) };
    return c.json(body, 201);
  });

  app.get("/api/memories/export", (c) => {
    return c.text(memory.exportMarkdown(), 200, {
      "content-type": "text/markdown; charset=utf-8",
      "content-disposition": 'attachment; filename="muse-memory.md"',
    });
  });

  app.post("/api/memories/import", async (c) => {
    const contentType = c.req.header("content-type") ?? "";
    let payload: { markdown: string; replace?: boolean };
    if (contentType.includes("application/json")) {
      const parsed = await readValidatedBody(c, memoryImportRequestSchema);
      if (!parsed.ok) return parsed.response;
      payload = parsed.data;
    } else {
      const raw = await c.req.text();
      if (!raw.trim()) {
        return apiError(
          c,
          400,
          "VALIDATION_ERROR",
          "Markdown content is required",
        );
      }
      payload = { markdown: raw };
    }
    const body: MemoryImportResponse = memory.importMarkdown(payload.markdown, {
      replace: payload.replace,
    });
    return c.json(body, 200);
  });

  app.put("/api/memories/:memoryId", async (c) => {
    const id = Number(c.req.param("memoryId"));
    if (!Number.isInteger(id) || id < 1) {
      return apiError(c, 400, "VALIDATION_ERROR", "Invalid Memory id");
    }
    const parsed = await readValidatedBody(c, memoryUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: MemoryResponse = { memory: memory.update(id, parsed.data) };
    return c.json(body, 200);
  });

  app.delete("/api/memories/:memoryId", (c) => {
    const id = Number(c.req.param("memoryId"));
    if (!Number.isInteger(id) || id < 1) {
      return apiError(c, 400, "VALIDATION_ERROR", "Invalid Memory id");
    }
    memory.delete(id);
    return c.body(null, 204);
  });

  app.get("/api/settings/memory", (c) => {
    const body: MemorySettingsResponse = memory.getSettings();
    return c.json(body, 200);
  });

  app.put("/api/settings/memory", async (c) => {
    const parsed = await readValidatedBody(
      c,
      memorySettingsUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: MemorySettingsResponse = memory.updateSettings(parsed.data);
    return c.json(body, 200);
  });

  const getNotificationSettings = (c: Context<MuseAppEnv>) => {
    const body: NotificationSettingsResponse =
      notifications.getSettingsResponse();
    return c.json(body, 200);
  };

  const updateNotificationSettings = async (c: Context<MuseAppEnv>) => {
    const parsed = await readValidatedBody(
      c,
      notificationSettingsUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body = notifications.updateSettings(parsed.data);
    return c.json(body, 200);
  };

  app.get("/api/notifications/settings", getNotificationSettings);
  app.put("/api/notifications/settings", updateNotificationSettings);
  app.get("/api/settings/notifications", getNotificationSettings);
  app.put("/api/settings/notifications", updateNotificationSettings);

  app.get("/api/notifications/vapid-public-key", (c) => {
    const body: VapidPublicKeyResponse = notifications.getVapidResponse();
    return c.json(body, 200);
  });

  app.get("/api/notifications/subscriptions", (c) => {
    const body: PushSubscriptionListResponse = {
      subscriptions: notifications.listSubscriptions(),
    };
    return c.json(body, 200);
  });

  app.post("/api/notifications/subscriptions", async (c) => {
    const parsed = await readValidatedBody(c, pushSubscriptionRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: PushSubscriptionResponse = {
      subscription: notifications.subscribe(parsed.data),
    };
    return c.json(body, 201);
  });

  app.post("/api/notifications/subscriptions/unsubscribe", async (c) => {
    const parsed = await readValidatedBody(
      c,
      pushSubscriptionUnsubscribeRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    notifications.unsubscribe(parsed.data);
    return c.body(null, 204);
  });

  app.patch("/api/notifications/subscriptions/:subscriptionId", async (c) => {
    const parsed = await readValidatedBody(
      c,
      pushSubscriptionUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: PushSubscriptionResponse = {
      subscription: notifications.updateSubscription(
        c.req.param("subscriptionId"),
        parsed.data,
      ),
    };
    return c.json(body, 200);
  });

  app.delete("/api/notifications/subscriptions/:subscriptionId", (c) => {
    notifications.deleteSubscription(c.req.param("subscriptionId"));
    return c.body(null, 204);
  });

  app.post("/api/notifications/test-push", async (c) => {
    const text = await c.req.text();
    let subscriptionId: string | undefined;
    if (text.trim().length > 0) {
      try {
        const raw: unknown = JSON.parse(text);
        if (raw && typeof raw === "object" && !Array.isArray(raw)) {
          const value = (raw as Record<string, unknown>).subscriptionId;
          if (typeof value === "string" && value.trim()) {
            subscriptionId = value.trim();
          }
        }
      } catch {
        return apiError(
          c,
          400,
          "INVALID_JSON",
          "Request body must be valid JSON",
        );
      }
    }
    const body: NotificationTestResponse =
      await notifications.sendTestPush(subscriptionId);
    return c.json(body, 200);
  });

  app.post("/api/notifications/test", async (c) => {
    const body: NotificationTestResponse = await notifications.dispatch({
      event: "test",
      title: "Muse Local test notification",
      body: "Your notification channels are connected.",
      deepLink: "/threads/main",
      threadId: "main",
    });
    return c.json(body, 200);
  });

  app.get("/api/notifications/logs", (c) => {
    const limitRaw = c.req.query("limit");
    const limit = limitRaw ? Number(limitRaw) : undefined;
    if (
      limit !== undefined &&
      (!Number.isInteger(limit) || limit < 1)
    ) {
      return apiError(
        c,
        400,
        "VALIDATION_ERROR",
        "limit must be a positive integer",
      );
    }
    const body: NotificationLogListResponse = notifications.listLogs({
      channel: c.req.query("channel") || undefined,
      event: c.req.query("event") || undefined,
      status: c.req.query("status") || undefined,
      limit,
    });
    return c.json(body, 200);
  });

  const registerWebhookRoutes = (prefix: string): void => {
    app.get(prefix, (c) => {
      const body: WebhookListResponse = {
        webhooks: notifications.listWebhooks(),
      };
      return c.json(body, 200);
    });

    app.post(prefix, async (c) => {
      const parsed = await readValidatedBody(c, webhookCreateRequestSchema);
      if (!parsed.ok) return parsed.response;
      const body: WebhookResponse = {
        webhook: notifications.createWebhook(parsed.data),
      };
      return c.json(body, 201);
    });

    app.put(`${prefix}/:webhookId`, async (c) => {
      const parsed = await readValidatedBody(c, webhookUpdateRequestSchema);
      if (!parsed.ok) return parsed.response;
      const body: WebhookResponse = {
        webhook: notifications.updateWebhook(
          c.req.param("webhookId"),
          parsed.data,
        ),
      };
      return c.json(body, 200);
    });

    app.delete(`${prefix}/:webhookId`, (c) => {
      notifications.deleteWebhook(c.req.param("webhookId"));
      return c.body(null, 204);
    });

    app.post(`${prefix}/:webhookId/test`, async (c) => {
      const body: WebhookTestResponse = await notifications.sendTestWebhook(
        c.req.param("webhookId"),
      );
      return c.json(body, 200);
    });
  };

  registerWebhookRoutes("/api/notifications/webhooks");
  registerWebhookRoutes("/api/webhooks");

  app.all("/api/*", (c) =>
    apiError(c, 404, "NOT_FOUND", "API route not found"),
  );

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
    systemFiles,
    heartbeat,
    close: () => {
      heartbeat.close();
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
