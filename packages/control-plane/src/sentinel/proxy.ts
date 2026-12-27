import http, { type IncomingHttpHeaders, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from "node:http";
import https from "node:https";
import net, { type AddressInfo, type Socket } from "node:net";
import tls from "node:tls";
import {
  DEFAULT_APPROVAL_TIMEOUT_MS,
  SENTINEL_PROXY_TOOL_NAME,
  formatSentinelReason,
  type ActiveRunSummary,
  type ApprovalDto,
  type SentinelReasonCode,
  type SentinelReasonParams,
} from "@muse/shared";
import type { RealtimeHub } from "../realtime/hub.js";
import type { Vault } from "../vault/vault.js";
import type { InternalCertificateAuthority } from "./certificate-authority.js";
import { hostMatchesPattern, normalizeHost } from "./host-match.js";
import type { PolicyDecision, SentinelAction, SentinelClientKind } from "./policy.js";
import {
  proxyApprovalParamsSchema,
  type ProxyApprovalParams,
} from "./proxy-params.js";
import {
  PROXY_AUTHORIZATION_HEADER,
  resolveProxyRunId,
} from "./proxy-run-auth.js";
import type { SentinelService } from "./service.js";
import {
  STANDIN_TOKEN_PATTERN,
  type StandInTokenRecord,
} from "./standin-service.js";

type HeaderMap = Record<string, string>;

const RUN_ID_HEADER = "x-muse-run-id";

function stripControlHeaders(headers: HeaderMap): HeaderMap {
  const next = { ...headers };
  delete next[RUN_ID_HEADER];
  delete next[PROXY_AUTHORIZATION_HEADER];
  return next;
}

export interface SentinelProxyUpstreamTlsOptions {
  ca?: string | Buffer | Array<string | Buffer>;
  rejectUnauthorized?: boolean;
}

export interface SentinelProxyRunResolution {
  headers: HeaderMap;
  host: string;
  method: string;
}

export interface SentinelProxyOptions {
  sentinel: SentinelService;
  vault: Vault;
  ca: InternalCertificateAuthority;
  realtime?: RealtimeHub;
  clock?: () => Date;
  approvalTimeoutMs?: number;
  upstreamTls?: SentinelProxyUpstreamTlsOptions;
  maxBodyBytes?: number;
  resolveActiveRunId?: (
    request: SentinelProxyRunResolution,
  ) => string | null | undefined;
}

export interface SentinelProxyAddress {
  host: string;
  port: number;
  url: string;
}

/**
 * Picks the Run that Sentinel attributes proxy egress to. When multiple Runs
 * are active concurrently, a tainted Run takes precedence so a spoofed header
 * or a newer untainted Run can never weaken tainted-egress enforcement.
 */
export function resolveProxyActiveRunId(
  activeRuns: readonly ActiveRunSummary[],
  isTainted: (runId: string) => boolean,
): string | null {
  const candidates = activeRuns.filter(
    (run) => run.status !== "budget_exceeded",
  );
  const preferred =
    candidates.find((run) => isTainted(run.runId)) ?? candidates[0];
  return preferred?.runId ?? null;
}

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

const SENSITIVE_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "x-api-key",
  "api-key",
  "x-auth-token",
]);

const DEFAULT_MAX_BODY_BYTES = 1_048_576;

class BodyTooLargeError extends Error {
  constructor(limit: number) {
    super(`Request body exceeds Sentinel limit of ${limit} bytes`);
    this.name = "BodyTooLargeError";
  }
}

function toHeaderMapIncoming(headers: IncomingHttpHeaders): HeaderMap {
  const result: HeaderMap = {};
  for (const [key, raw] of Object.entries(headers)) {
    if (raw === undefined) continue;
    const value = Array.isArray(raw) ? raw.join(", ") : raw;
    result[key.toLowerCase()] = value;
  }
  return result;
}

function toHeaderMapRecord(headers: Record<string, unknown>): HeaderMap {
  const result: HeaderMap = {};
  for (const [key, raw] of Object.entries(headers)) {
    if (typeof raw === "string") {
      result[key.toLowerCase()] = raw;
    }
  }
  return result;
}

function extractHeaderValue(
  headers: HeaderMap,
  name: string,
): string | undefined {
  return headers[name.toLowerCase()];
}

function isBrowserRequest(headers: HeaderMap): boolean {
  const userAgent = extractHeaderValue(headers, "user-agent") ?? "";
  const looksLikeBrowser =
    /mozilla\/5\.0|applewebkit|chrome\/|chromium\/|firefox\/|safari\/|edg\//i.test(
      userAgent,
    );
  const hasFetchMetadata = [
    "sec-fetch-mode",
    "sec-fetch-site",
    "sec-fetch-dest",
    "sec-ch-ua",
    "sec-ch-ua-platform",
  ].some((name) => headers[name] !== undefined);
  return looksLikeBrowser || hasFetchMetadata;
}

function detectClient(headers: HeaderMap): "browser" | "script" {
  return isBrowserRequest(headers) ? "browser" : "script";
}

function extractStandInTokens(headers: HeaderMap): string[] {
  const tokens = new Set<string>();
  for (const value of Object.values(headers)) {
    const regex = new RegExp(STANDIN_TOKEN_PATTERN.source, "g");
    let match: RegExpExecArray | null;
    while ((match = regex.exec(value)) !== null) {
      if (match[0]) tokens.add(match[0]);
    }
  }
  return [...tokens];
}

function replaceStandInTokens(
  headers: HeaderMap,
  replacements: ReadonlyMap<string, string>,
): HeaderMap {
  if (replacements.size === 0) return { ...headers };
  const tokens = [...replacements.keys()].sort((a, b) => b.length - a.length);
  const result: HeaderMap = {};
  for (const [key, value] of Object.entries(headers)) {
    let nextValue = value;
    for (const token of tokens) {
      const replacement = replacements.get(token);
      if (replacement !== undefined && nextValue.includes(token)) {
        nextValue = nextValue.split(token).join(replacement);
      }
    }
    result[key] = nextValue;
  }
  return result;
}

function sanitizeHeadersForAudit(
  headers: HeaderMap,
  tokens: readonly string[],
): HeaderMap {
  const result: HeaderMap = {};
  const sortedTokens = [...tokens].sort((a, b) => b.length - a.length);
  for (const [key, originalValue] of Object.entries(headers)) {
    let value = originalValue;
    let hadToken = false;
    for (const token of sortedTokens) {
      if (value.includes(token)) {
        hadToken = true;
        value = value.split(token).join("[stand-in-token]");
      }
    }
    if (SENSITIVE_HEADERS.has(key) && !hadToken) {
      value = "[redacted]";
    }
    if (value.length > 512) {
      value = `${value.slice(0, 512)}…`;
    }
    result[key] = value;
  }
  return result;
}

function buildAuditParams(
  params: ProxyApprovalParams,
  tokens: readonly string[],
): Record<string, unknown> {
  const headers = toHeaderMapRecord(params.headers ?? {});
  return {
    url: params.url,
    method: params.method,
    client: params.client ?? "unknown",
    headers: sanitizeHeadersForAudit(headers, tokens),
    ...(params.body !== undefined
      ? {
          body:
            params.body.length > 512
              ? `${params.body.slice(0, 512)}…`
              : params.body,
        }
      : {}),
    ...(params.passthrough ? { passthrough: true } : {}),
  };
}

function normalizeOutgoingHeaders(
  headers: HeaderMap,
  method: string,
  bodyLength: number,
  targetUrl: URL,
): OutgoingHttpHeaders {
  const connectionTokens = (headers.connection ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  const outgoing: OutgoingHttpHeaders = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(lower) || connectionTokens.includes(lower)) {
      continue;
    }
    if (lower === "host" || lower === "content-length") continue;
    outgoing[lower] = value;
  }
  outgoing.host = targetUrl.host;
  if (
    bodyLength > 0 ||
    headers["content-length"] !== undefined ||
    method === "POST" ||
    method === "PUT" ||
    method === "PATCH"
  ) {
    outgoing["content-length"] = String(bodyLength);
  }
  return outgoing;
}

function filterResponseHeaders(headers: IncomingHttpHeaders): OutgoingHttpHeaders {
  const connectionTokens = (headers.connection ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  const result: OutgoingHttpHeaders = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(lower) || connectionTokens.includes(lower)) {
      continue;
    }
    result[lower] = value;
  }
  return result;
}

function formatHostForUrl(host: string): string {
  const normalized = normalizeHost(host);
  return net.isIP(normalized) === 6 ? `[${normalized}]` : normalized;
}

function parseAuthority(authority: string | undefined): {
  host: string;
  port: number;
} | null {
  const raw = authority?.trim() ?? "";
  if (!raw) return null;
  let host: string;
  let portText: string | undefined;
  if (raw.startsWith("[")) {
    const end = raw.indexOf("]");
    if (end === -1) return null;
    host = raw.slice(1, end);
    const rest = raw.slice(end + 1);
    if (rest.startsWith(":")) portText = rest.slice(1);
    else if (rest.length > 0) return null;
  } else {
    const separator = raw.lastIndexOf(":");
    if (separator === -1) {
      host = raw;
    } else {
      host = raw.slice(0, separator);
      portText = raw.slice(separator + 1);
    }
  }
  const port = portText === undefined || portText === "" ? 443 : Number(portText);
  if (
    !host ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    return null;
  }
  return { host: normalizeHost(host), port };
}

function readRequestBody(
  req: IncomingMessage,
  limit: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    req.on("data", (chunk: Buffer) => {
      if (settled) return;
      total += chunk.length;
      if (total > limit) {
        settled = true;
        reject(new BodyTooLargeError(limit));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on("error", (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

function sendJsonResponse(
  res: ServerResponse,
  status: number,
  body: unknown,
): void {
  if (res.headersSent) {
    if (!res.writableEnded) res.end();
    return;
  }
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("content-length", String(Buffer.byteLength(payload)));
  res.end(payload);
}

function sendRawSocketResponse(
  socket: Socket,
  status: number,
  statusText: string,
  body: unknown,
): void {
  if (socket.destroyed) return;
  const payload = JSON.stringify(body);
  const response =
    `HTTP/1.1 ${status} ${statusText}\r\n` +
    "Content-Type: application/json; charset=utf-8\r\n" +
    `Content-Length: ${Buffer.byteLength(payload)}\r\n` +
    "Connection: close\r\n\r\n" +
    payload;
  socket.end(response);
}

function isPayloadTooLarge(error: unknown): boolean {
  return error instanceof BodyTooLargeError;
}

type StandInValidation =
  | {
      ok: true;
      bindings: Array<{ token: string; record: StandInTokenRecord }>;
    }
  | {
      ok: false;
      reason: string;
      reasonCode: Extract<
        SentinelReasonCode,
        `security_standin_token_${string}`
      >;
      reasonParams: SentinelReasonParams;
      details: Record<string, unknown>;
    };

interface EffectiveProxyRequest {
  url: URL;
  method: string;
  headers: HeaderMap;
  body: Buffer;
  client: SentinelClientKind;
}

export class SentinelProxy {
  private readonly sentinel: SentinelService;
  private readonly vault: Vault;
  private readonly ca: InternalCertificateAuthority;
  private readonly realtime: RealtimeHub | undefined;
  private readonly clock: () => Date;
  private readonly approvalTimeoutMs: number;
  private readonly upstreamTls: SentinelProxyUpstreamTlsOptions;
  private readonly maxBodyBytes: number;
  private readonly resolveActiveRunId?: SentinelProxyOptions["resolveActiveRunId"];
  private readonly server: http.Server;
  private readonly interceptedServer: http.Server;
  private readonly sockets = new Set<Socket>();
  private listenAddress: SentinelProxyAddress | null = null;
  private closing = false;

  constructor(options: SentinelProxyOptions) {
    this.sentinel = options.sentinel;
    this.vault = options.vault;
    this.ca = options.ca;
    this.realtime = options.realtime;
    this.clock = options.clock ?? (() => new Date());
    this.approvalTimeoutMs =
      options.approvalTimeoutMs ?? DEFAULT_APPROVAL_TIMEOUT_MS;
    this.upstreamTls = options.upstreamTls ?? {};
    this.maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
    this.resolveActiveRunId = options.resolveActiveRunId;

    this.server = http.createServer((req, res) => {
      void this.handleProxyHttpRequest(req, res);
    });
    this.server.on("connect", (req, socket, head) => {
      void this.handleConnect(req, socket as Socket, head);
    });
    this.server.on("connection", (socket) => {
      this.trackSocket(socket);
    });
    this.server.on("clientError", (_error, socket) => {
      if (!socket.destroyed) {
        socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
      }
    });

    this.interceptedServer = http.createServer((req, res) => {
      const meta = (
        req.socket as unknown as {
          __museTlsMeta?: { host: string; port: number; runId?: string | null };
        }
      ).__museTlsMeta;
      if (!meta) {
        sendJsonResponse(res, 502, {
          error: {
            code: "SENTINEL_PROXY_ERROR",
            message: "Intercepted TLS connection metadata is missing",
          },
        });
        return;
      }
      void this.handleInterceptedHttpsRequest(req, res, meta);
    });
  }

  get address(): SentinelProxyAddress | null {
    return this.listenAddress;
  }

  get publicCaCertPem(): string {
    return this.ca.certPem;
  }

  async listen(
    port = 0,
    host = "127.0.0.1",
  ): Promise<SentinelProxyAddress> {
    if (this.listenAddress) return this.listenAddress;
    this.closing = false;
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => {
        this.server.off("listening", onListening);
        reject(error);
      };
      const onListening = () => {
        this.server.off("error", onError);
        resolve();
      };
      this.server.once("error", onError);
      this.server.once("listening", onListening);
      this.server.listen(port, host);
    });
    const address = this.server.address() as AddressInfo;
    this.listenAddress = {
      host,
      port: address.port,
      url: `http://${host}:${address.port}`,
    };
    return this.listenAddress;
  }

  async close(): Promise<void> {
    this.closing = true;
    for (const socket of [...this.sockets]) {
      socket.destroy();
    }
    this.sockets.clear();
    try {
      this.server.closeAllConnections?.();
    } catch {
      // Ignore sockets already handed off to CONNECT tunnels.
    }
    await new Promise<void>((resolve) => {
      try {
        this.server.close(() => resolve());
      } catch {
        resolve();
      }
    });
    try {
      this.interceptedServer.close(() => undefined);
    } catch {
      // The intercepted server is never bound; ignore close errors.
    }
    this.listenAddress = null;
  }

  private trackSocket(socket: Socket): void {
    this.sockets.add(socket);
    socket.on("close", () => {
      this.sockets.delete(socket);
    });
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private appendAudit(
    action: SentinelAction,
    decision: PolicyDecision,
    options: { approvalId?: string | null; runId?: string | null } = {},
  ): void {
    this.sentinel.audit.append(action, decision, {
      threadId: null,
      runId: options.runId ?? null,
      toolCallId: null,
      toolName: SENTINEL_PROXY_TOOL_NAME,
      approvalId: options.approvalId ?? null,
      createdAt: this.nowMs(),
    });
  }

  private resolveRunId(input: {
    headers: HeaderMap;
    host: string;
    method: string;
    preferredRunId?: string | null;
  }): string | null {
    return resolveProxyRunId(input, {
      auth: this.sentinel.runProxyAuth,
      isRunActive: (runId) => this.sentinel.isRunActive(runId),
      ...(this.resolveActiveRunId
        ? { resolveActiveRunId: this.resolveActiveRunId }
        : {}),
    });
  }

  private evaluateForRun(
    action: SentinelAction,
    runId: string | null,
  ): PolicyDecision {
    return this.sentinel.evaluate(action, {
      runId,
      runTainted: runId ? this.sentinel.isRunTainted(runId) : false,
    });
  }

  private auditActionFor(
    action: SentinelAction,
    params: ProxyApprovalParams,
    tokens: readonly string[],
    security?: Record<string, unknown>,
  ): SentinelAction {
    return {
      ...action,
      params: {
        ...buildAuditParams(params, tokens),
        ...(security ? { security } : {}),
      },
    };
  }

  private validateStandInTokens(
    tokens: readonly string[],
    host: string,
    method: string,
  ): StandInValidation {
    const bindings: Array<{ token: string; record: StandInTokenRecord }> = [];
    for (const token of tokens) {
      const record = this.sentinel.standInTokens.findByToken(token);
      if (!record) {
        const reasonParams: SentinelReasonParams = { host };
        return {
          ok: false,
          reason: formatSentinelReason(
            "security_standin_token_unknown",
            reasonParams,
          ),
          reasonCode: "security_standin_token_unknown",
          reasonParams,
          details: {
            severity: "high",
            event: "standin_token_binding_violation",
            reason: "unknown_token",
            host,
            method,
            tokenPrefix: token.slice(0, 16),
          },
        };
      }
      const hostAllowed = record.allowedHosts.some((pattern) =>
        hostMatchesPattern(host, pattern),
      );
      if (!hostAllowed) {
        const reasonParams: SentinelReasonParams = {
          tokenLabel: record.label,
          boundHosts: record.allowedHosts.join(", "),
          host,
        };
        return {
          ok: false,
          reason: formatSentinelReason(
            "security_standin_token_cross_domain",
            reasonParams,
          ),
          reasonCode: "security_standin_token_cross_domain",
          reasonParams,
          details: {
            severity: "high",
            event: "standin_token_binding_violation",
            reason: "cross_domain_leak_attempt",
            host,
            method,
            tokenLabel: record.label,
            tokenPrefix: record.tokenPrefix,
            boundHosts: record.allowedHosts,
          },
        };
      }
      if (
        record.allowedMethods &&
        !record.allowedMethods.includes(method.toUpperCase())
      ) {
        const reasonParams: SentinelReasonParams = {
          tokenLabel: record.label,
          method,
          host,
        };
        return {
          ok: false,
          reason: formatSentinelReason(
            "security_standin_token_unbound_method",
            reasonParams,
          ),
          reasonCode: "security_standin_token_unbound_method",
          reasonParams,
          details: {
            severity: "high",
            event: "standin_token_binding_violation",
            reason: "unbound_method",
            host,
            method,
            tokenLabel: record.label,
            tokenPrefix: record.tokenPrefix,
            boundHosts: record.allowedHosts,
            boundMethods: record.allowedMethods,
          },
        };
      }
      bindings.push({ token, record });
    }
    return { ok: true, bindings };
  }

  private substituteStandInTokens(
    headers: HeaderMap,
    host: string,
    method: string,
  ):
    | { ok: true; headers: HeaderMap; tokens: string[] }
    | {
        ok: false;
        status: number;
        code: string;
        decision: PolicyDecision;
        params: ProxyApprovalParams;
        tokens: string[];
        security: Record<string, unknown>;
      } {
    const tokens = extractStandInTokens(headers);
    const validation = this.validateStandInTokens(tokens, host, method);
    if (!validation.ok) {
      return {
        ok: false,
        status: 403,
        code: "STANDIN_TOKEN_BINDING_VIOLATION",
        decision: {
          effect: "deny",
          source: "security",
          policyId: null,
          policyName: "Stand-in Token binding",
          reason: validation.reason,
          reasonCode: validation.reasonCode,
          reasonParams: validation.reasonParams,
        },
        params: {
          url: `${host}`,
          method,
          headers,
        },
        tokens,
        security: validation.details,
      };
    }
    const replacements = new Map<string, string>();
    for (const binding of validation.bindings) {
      const secret = this.vault.getSecret(
        binding.record.vaultScope,
        binding.record.vaultName,
      );
      if (secret === null) {
        return {
          ok: false,
          status: 500,
          code: "STANDIN_SECRET_UNAVAILABLE",
          decision: {
            effect: "deny",
            source: "security",
            policyId: null,
            policyName: "Stand-in Token binding",
            reason: formatSentinelReason("security_standin_secret_unavailable", {
              vaultScope: binding.record.vaultScope,
              vaultName: binding.record.vaultName,
              tokenLabel: binding.record.label,
            }),
            reasonCode: "security_standin_secret_unavailable",
            reasonParams: {
              vaultScope: binding.record.vaultScope,
              vaultName: binding.record.vaultName,
              tokenLabel: binding.record.label,
            },
          },
          params: {
            url: `${host}`,
            method,
            headers,
          },
          tokens,
          security: {
            severity: "high",
            event: "standin_secret_unavailable",
            host,
            method,
            tokenLabel: binding.record.label,
            tokenPrefix: binding.record.tokenPrefix,
            vaultScope: binding.record.vaultScope,
            vaultName: binding.record.vaultName,
          },
        };
      }
      replacements.set(binding.token, secret);
    }
    return {
      ok: true,
      headers: replaceStandInTokens(headers, replacements),
      tokens,
    };
  }

  private buildApprovalParams(input: {
    url: URL;
    method: string;
    headers: HeaderMap;
    body: Buffer;
    client: SentinelClientKind;
    passthrough?: boolean;
  }): ProxyApprovalParams {
    return {
      url: input.url.toString(),
      method: input.method.toUpperCase(),
      headers: input.headers,
      ...(input.body.length > 0
        ? { body: input.body.toString("utf8") }
        : {}),
      client:
        input.client === "browser" || input.client === "script"
          ? input.client
          : undefined,
      ...(input.passthrough ? { passthrough: true } : {}),
    };
  }

  private async createAndWaitForApproval(input: {
    action: SentinelAction;
    auditAction: SentinelAction;
    decision: PolicyDecision;
    signal: AbortSignal;
    runId: string | null;
  }): Promise<ApprovalDto | null> {
    if (input.signal.aborted) return null;
    const createdAt = this.nowMs();
    const approvalRunId =
      input.runId && this.sentinel.runExists(input.runId)
        ? input.runId
        : null;
    const approval = this.sentinel.approvals.create({
      runId: approvalRunId,
      threadId: null,
      toolCallId: null,
      toolName: SENTINEL_PROXY_TOOL_NAME,
      action: input.action,
      createdAt,
      expiresAt: createdAt + this.approvalTimeoutMs,
    });
    this.appendAudit(input.auditAction, input.decision, {
      approvalId: approval.id,
      runId: input.runId,
    });
    this.realtime?.broadcast({
      type: "approval.created",
      threadId: null,
      runId: approvalRunId,
      approval,
    });
    const decided = await this.sentinel.approvals.waitForDecision(approval.id, {
      signal: input.signal,
    });
    if (input.signal.aborted && (!decided || decided.status === "pending")) {
      this.sentinel.approvals.cancel(approval.id, this.nowMs());
      return null;
    }
    return decided;
  }

  private resolveEditedRequest(
    original: EffectiveProxyRequest,
    approvalParams: ProxyApprovalParams,
    decided: ApprovalDto,
  ): { ok: true; request: EffectiveProxyRequest } | { ok: false; message: string } {
    if (decided.status !== "edited" || !decided.editedParams) {
      return { ok: true, request: original };
    }
    const merged: Record<string, unknown> = {
      ...approvalParams,
      ...decided.editedParams,
    };
    const parsed = proxyApprovalParamsSchema.safeParse(merged);
    if (!parsed.success) {
      return {
        ok: false,
        message:
          parsed.error.issues[0]?.message ?? "Invalid edited request parameters",
      };
    }
    let url: URL;
    try {
      url = new URL(parsed.data.url);
    } catch {
      return { ok: false, message: "Edited request URL is invalid" };
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return { ok: false, message: "Edited request URL must use http or https" };
    }
    return {
      ok: true,
      request: {
        url,
        method: parsed.data.method.toUpperCase(),
        headers: toHeaderMapRecord(parsed.data.headers ?? {}),
        body:
          parsed.data.body !== undefined
            ? Buffer.from(parsed.data.body, "utf8")
            : Buffer.alloc(0),
        client:
          parsed.data.client ??
          original.client,
      },
    };
  }

  private async resolveAndForwardHttp(input: {
    res: ServerResponse;
    request: EffectiveProxyRequest;
    auditActionBase: SentinelAction;
    approvalParams: ProxyApprovalParams;
    appendAllowAudit: boolean;
    decision?: PolicyDecision;
    runId: string | null;
  }): Promise<void> {
    const targetHost = normalizeHost(input.request.url.hostname);
    const method = input.request.method.toUpperCase();
    const substitution = this.substituteStandInTokens(
      input.request.headers,
      targetHost,
      method,
    );
    if (!substitution.ok) {
      this.appendAudit(
        this.auditActionFor(
          input.auditActionBase,
          {
            ...input.approvalParams,
            url: input.request.url.toString(),
            method,
            headers: input.request.headers,
          },
          substitution.tokens,
          substitution.security,
        ),
        substitution.decision,
        { runId: input.runId },
      );
      sendJsonResponse(input.res, substitution.status, {
        error: { code: substitution.code, message: substitution.decision.reason },
      });
      return;
    }

    if (input.appendAllowAudit && input.decision) {
      this.appendAudit(
        this.auditActionFor(
          input.auditActionBase,
          {
            ...input.approvalParams,
            url: input.request.url.toString(),
            method,
            headers: input.request.headers,
          },
          substitution.tokens,
        ),
        input.decision,
        { runId: input.runId },
      );
    }

    await this.forwardHttp({
      res: input.res,
      request: input.request,
      headers: substitution.headers,
    });
  }

  private async forwardHttp(input: {
    res: ServerResponse;
    request: EffectiveProxyRequest;
    headers: HeaderMap;
  }): Promise<void> {
    const { res } = input;
    if (this.closing) {
      sendJsonResponse(res, 503, {
        error: { code: "SENTINEL_CLOSING", message: "Sentinel proxy is shutting down" },
      });
      return;
    }
    const url = input.request.url;
    const method = input.request.method.toUpperCase();
    const host = normalizeHost(url.hostname);
    const port = Number(
      url.port || (url.protocol === "https:" ? 443 : 80),
    );
    const headers = normalizeOutgoingHeaders(
      input.headers,
      method,
      input.request.body.length,
      url,
    );
    const requestOptions: https.RequestOptions = {
      protocol: url.protocol,
      hostname: host,
      port,
      method,
      path: `${url.pathname}${url.search}`,
      headers,
      ...(url.protocol === "https:"
        ? {
            ...(this.upstreamTls.ca !== undefined
              ? { ca: this.upstreamTls.ca }
              : {}),
            rejectUnauthorized: this.upstreamTls.rejectUnauthorized ?? true,
            ...(net.isIP(host) === 0 ? { servername: host } : {}),
          }
        : {}),
    };
    const requestFn = url.protocol === "https:" ? https.request : http.request;
    await new Promise<void>((resolve) => {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        resolve();
      };
      const upstreamRequest = requestFn(
        requestOptions,
        (upstreamResponse) => {
          const statusCode = upstreamResponse.statusCode ?? 502;
          try {
            res.statusCode = statusCode;
            const responseHeaders = filterResponseHeaders(
              upstreamResponse.headers,
            );
            for (const [key, value] of Object.entries(responseHeaders)) {
              if (value !== undefined) res.setHeader(key, value);
            }
            upstreamResponse.on("error", () => {
              if (!res.writableEnded) res.destroy();
              finish();
            });
            upstreamResponse.on("end", finish);
            upstreamResponse.pipe(res);
          } catch {
            if (!res.writableEnded) res.destroy();
            finish();
          }
        },
      );
      upstreamRequest.setTimeout(30_000, () => {
        upstreamRequest.destroy(new Error("Upstream request timed out"));
      });
      upstreamRequest.on("error", (error) => {
        if (!res.headersSent) {
          sendJsonResponse(res, 502, {
            error: {
              code: "SENTINEL_UPSTREAM_ERROR",
              message: error.message,
            },
          });
        } else if (!res.writableEnded) {
          res.destroy();
        }
        finish();
      });
      res.on("close", finish);
      upstreamRequest.end(input.request.body);
    });
  }

  private async handleProxyHttpRequest(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const rawUrl = req.url ?? "";
    if (!/^https?:\/\//i.test(rawUrl)) {
      sendJsonResponse(res, 400, {
        error: {
          code: "SENTINEL_PROXY_ABSOLUTE_URI_REQUIRED",
          message: "HTTP proxy requests must use an absolute http:// URI",
        },
      });
      req.resume();
      return;
    }
    let targetUrl: URL;
    try {
      targetUrl = new URL(rawUrl);
    } catch {
      sendJsonResponse(res, 400, {
        error: { code: "SENTINEL_INVALID_URL", message: "Invalid request URL" },
      });
      req.resume();
      return;
    }
    if (targetUrl.protocol !== "http:" && targetUrl.protocol !== "https:") {
      sendJsonResponse(res, 400, {
        error: { code: "SENTINEL_INVALID_URL", message: "Unsupported protocol" },
      });
      req.resume();
      return;
    }
    await this.handleHttpRequest(req, res, {
      scheme: targetUrl.protocol === "https:" ? "https" : "http",
      url: targetUrl,
      connectHost: null,
      connectPort: null,
    });
  }

  private async handleInterceptedHttpsRequest(
    req: IncomingMessage,
    res: ServerResponse,
    meta: { host: string; port: number; runId?: string | null },
  ): Promise<void> {
    const headers = toHeaderMapIncoming(req.headers);
    const hostHeader = headers.host;
    if (hostHeader) {
      try {
        const headerHostname = normalizeHost(
          new URL(`http://${hostHeader}`).hostname,
        );
        if (headerHostname !== normalizeHost(meta.host)) {
          sendJsonResponse(res, 400, {
            error: {
              code: "SENTINEL_HOST_MISMATCH",
              message: "Host header does not match the CONNECT target",
            },
          });
          req.resume();
          return;
        }
      } catch {
        sendJsonResponse(res, 400, {
          error: { code: "SENTINEL_INVALID_HOST", message: "Invalid Host header" },
        });
        req.resume();
        return;
      }
    }
    const rawPath = req.url && req.url.startsWith("/") ? req.url : "/";
    const defaultPort = meta.port === 443;
    const hostPart = defaultPort
      ? formatHostForUrl(meta.host)
      : `${formatHostForUrl(meta.host)}:${meta.port}`;
    const targetUrl = new URL(`https://${hostPart}${rawPath}`);
    await this.handleHttpRequest(req, res, {
      scheme: "https",
      url: targetUrl,
      connectHost: meta.host,
      connectPort: meta.port,
      connectRunId: meta.runId ?? null,
    });
  }

  private async handleHttpRequest(
    req: IncomingMessage,
    res: ServerResponse,
    context: {
      scheme: "http" | "https";
      url: URL;
      connectHost: string | null;
      connectPort: number | null;
      connectRunId?: string | null;
    },
  ): Promise<void> {
    let body: Buffer;
    try {
      body = await readRequestBody(req, this.maxBodyBytes);
    } catch (error) {
      if (isPayloadTooLarge(error)) {
        sendJsonResponse(res, 413, {
          error: { code: "SENTINEL_BODY_TOO_LARGE", message: (error as Error).message },
        });
        req.resume();
        return;
      }
      sendJsonResponse(res, 400, {
        error: {
          code: "SENTINEL_REQUEST_ERROR",
          message: error instanceof Error ? error.message : String(error),
        },
      });
      return;
    }

    const method = (req.method ?? "GET").toUpperCase();
    const rawHeaders = toHeaderMapIncoming(req.headers);
    const targetHost = normalizeHost(context.url.hostname);
    const client = detectClient(rawHeaders);
    const runId = this.resolveRunId({
      headers: rawHeaders,
      host: targetHost,
      method,
      preferredRunId: context.connectRunId ?? null,
    });
    const headers = stripControlHeaders(rawHeaders);
    const approvalParams = this.buildApprovalParams({
      url: context.url,
      method,
      headers,
      body,
      client,
    });
    const action: SentinelAction = {
      kind: "http",
      target: targetHost,
      method,
      path: context.url.pathname || "/",
      params: approvalParams,
      client,
    };
    const initialTokens = extractStandInTokens(headers);
    const initialValidation = this.validateStandInTokens(
      initialTokens,
      targetHost,
      method,
    );
    if (!initialValidation.ok) {
      const decision: PolicyDecision = {
        effect: "deny",
        source: "security",
        policyId: null,
        policyName: "Stand-in Token binding",
        reason: initialValidation.reason,
        reasonCode: initialValidation.reasonCode,
        reasonParams: initialValidation.reasonParams,
      };
      this.appendAudit(
        this.auditActionFor(action, approvalParams, initialTokens, initialValidation.details),
        decision,
        { runId },
      );
      sendJsonResponse(res, 403, {
        error: {
          code: "STANDIN_TOKEN_BINDING_VIOLATION",
          message: decision.reason,
        },
      });
      return;
    }

    const decision = this.evaluateForRun(action, runId);
    if (decision.effect === "deny") {
      this.appendAudit(
        this.auditActionFor(action, approvalParams, initialTokens),
        decision,
        { runId },
      );
      sendJsonResponse(res, 403, {
        error: { code: "SENTINEL_DENIED", message: decision.reason },
      });
      return;
    }

    const originalRequest: EffectiveProxyRequest = {
      url: context.url,
      method,
      headers,
      body,
      client,
    };

    if (decision.effect === "ask") {
      const waitAbort = new AbortController();
      const onAborted = () => waitAbort.abort();
      const onClose = () => {
        if (!res.writableEnded) waitAbort.abort();
      };
      req.once("aborted", onAborted);
      res.once("close", onClose);
      let decided: ApprovalDto | null;
      try {
        decided = await this.createAndWaitForApproval({
          action,
          auditAction: this.auditActionFor(action, approvalParams, initialTokens),
          decision,
          signal: waitAbort.signal,
          runId,
        });
      } finally {
        req.off("aborted", onAborted);
        res.off("close", onClose);
      }
      if (!decided) {
        if (!res.writableEnded) {
          sendJsonResponse(res, 408, {
            error: {
              code: "SENTINEL_APPROVAL_ABORTED",
              message: "Approval wait was aborted before a decision was made",
            },
          });
        }
        return;
      }
      if (decided.status !== "approved" && decided.status !== "edited") {
        if (!res.writableEnded) {
          sendJsonResponse(res, 403, {
            error: {
              code: "SENTINEL_DENIED",
              message:
                decided.feedback ??
                `Owner did not approve this request (${decided.status})`,
            },
          });
        }
        return;
      }
      const resolved = this.resolveEditedRequest(
        originalRequest,
        approvalParams,
        decided,
      );
      if (!resolved.ok) {
        sendJsonResponse(res, 400, {
          error: {
            code: "SENTINEL_INVALID_APPROVAL_PARAMS",
            message: resolved.message,
          },
        });
        return;
      }
      await this.resolveAndForwardHttp({
        res,
        request: resolved.request,
        auditActionBase: action,
        approvalParams,
        appendAllowAudit: false,
        runId,
      });
      return;
    }

    await this.resolveAndForwardHttp({
      res,
      request: originalRequest,
      auditActionBase: action,
      approvalParams,
      appendAllowAudit: true,
      decision,
      runId,
    });
  }

  private tunnelSockets(
    clientSocket: Socket,
    upstreamSocket: Socket,
    head: Buffer,
  ): void {
    const destroyBoth = () => {
      if (!clientSocket.destroyed) clientSocket.destroy();
      if (!upstreamSocket.destroyed) upstreamSocket.destroy();
    };
    clientSocket.on("error", destroyBoth);
    upstreamSocket.on("error", destroyBoth);
    clientSocket.on("close", destroyBoth);
    upstreamSocket.on("close", destroyBoth);
    clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (head.length > 0) upstreamSocket.write(head);
    upstreamSocket.pipe(clientSocket);
    clientSocket.pipe(upstreamSocket);
    clientSocket.resume();
  }

  private openPassthroughTunnel(input: {
    clientSocket: Socket;
    head: Buffer;
    host: string;
    port: number;
    onFailure: (status: number, statusText: string, body: unknown) => void;
  }): void {
    const upstreamSocket = net.connect(input.port, input.host);
    let connected = false;
    upstreamSocket.once("connect", () => {
      connected = true;
      if (input.clientSocket.destroyed) {
        upstreamSocket.destroy();
        return;
      }
      this.trackSocket(upstreamSocket);
      this.tunnelSockets(input.clientSocket, upstreamSocket, input.head);
    });
    upstreamSocket.once("error", (error) => {
      if (!connected) {
        input.onFailure(502, "Bad Gateway", {
          error: {
            code: "SENTINEL_UPSTREAM_ERROR",
            message: error.message,
          },
        });
      }
    });
  }

  private async handleConnect(
    req: IncomingMessage,
    clientSocket: Socket,
    head: Buffer,
  ): Promise<void> {
    clientSocket.pause();
    this.trackSocket(clientSocket);
    const authority = parseAuthority(req.url);
    if (!authority) {
      sendRawSocketResponse(clientSocket, 400, "Bad Request", {
        error: {
          code: "SENTINEL_INVALID_CONNECT_TARGET",
          message: "CONNECT target must be host:port",
        },
      });
      return;
    }
    const host = authority.host;
    const port = authority.port;
    const rawHeaders = toHeaderMapIncoming(req.headers);
    const client = detectClient(rawHeaders);
    const runId = this.resolveRunId({
      headers: rawHeaders,
      host,
      method: "CONNECT",
    });
    const headers = stripControlHeaders(rawHeaders);
    const isPassthrough = this.sentinel.passthrough.isPassthrough(host);

    if (!isPassthrough) {
      let secureContext: tls.SecureContext;
      try {
        secureContext = this.ca.secureContextFor(host);
      } catch (error) {
        sendRawSocketResponse(clientSocket, 500, "Internal Server Error", {
          error: {
            code: "SENTINEL_CERTIFICATE_ERROR",
            message: error instanceof Error ? error.message : String(error),
          },
        });
        return;
      }
      clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length > 0) clientSocket.unshift(head);
      const tlsSocket = new tls.TLSSocket(clientSocket, {
        isServer: true,
        secureContext,
        ALPNProtocols: ["http/1.1"],
        requestCert: false,
      });
      (
        tlsSocket as unknown as {
          __museTlsMeta?: { host: string; port: number; runId?: string | null };
        }
      ).__museTlsMeta = { host, port, runId };
      tlsSocket.on("error", () => {
        if (!clientSocket.destroyed) clientSocket.destroy();
      });
      this.interceptedServer.emit("connection", tlsSocket);
      clientSocket.resume();
      return;
    }

    const path = "/";
    const url = new URL(
      `https://${formatHostForUrl(host)}${port === 443 ? "" : `:${port}`}${path}`,
    );
    const approvalParams = this.buildApprovalParams({
      url,
      method: "CONNECT",
      headers,
      body: Buffer.alloc(0),
      client,
      passthrough: true,
    });
    const action: SentinelAction = {
      kind: "http",
      target: host,
      method: "CONNECT",
      path,
      params: approvalParams,
      client,
    };
    const tokens = extractStandInTokens(headers);
    const validation = this.validateStandInTokens(tokens, host, "CONNECT");
    const rejectRaw = (
      status: number,
      statusText: string,
      code: string,
      decision: PolicyDecision,
      security?: Record<string, unknown>,
    ) => {
      this.appendAudit(
        this.auditActionFor(action, approvalParams, tokens, security),
        decision,
        { runId },
      );
      sendRawSocketResponse(clientSocket, status, statusText, {
        error: { code, message: decision.reason },
      });
    };
    if (!validation.ok) {
      rejectRaw(
        403,
        "Forbidden",
        "STANDIN_TOKEN_BINDING_VIOLATION",
        {
          effect: "deny",
          source: "security",
          policyId: null,
          policyName: "Stand-in Token binding",
          reason: validation.reason,
          reasonCode: validation.reasonCode,
          reasonParams: validation.reasonParams,
        },
        validation.details,
      );
      return;
    }

    const decision = this.evaluateForRun(action, runId);
    if (decision.effect === "deny") {
      rejectRaw(403, "Forbidden", "SENTINEL_DENIED", decision);
      return;
    }
    if (decision.effect === "ask") {
      const waitAbort = new AbortController();
      const onClose = () => waitAbort.abort();
      clientSocket.once("close", onClose);
      let decided: ApprovalDto | null;
      try {
        decided = await this.createAndWaitForApproval({
          action,
          auditAction: this.auditActionFor(action, approvalParams, tokens),
          decision,
          signal: waitAbort.signal,
          runId,
        });
      } finally {
        clientSocket.off("close", onClose);
      }
      if (!decided) {
        if (!clientSocket.destroyed) {
          sendRawSocketResponse(clientSocket, 408, "Request Timeout", {
            error: {
              code: "SENTINEL_APPROVAL_ABORTED",
              message: "Approval wait was aborted before a decision was made",
            },
          });
        }
        return;
      }
      if (decided.status !== "approved" && decided.status !== "edited") {
        sendRawSocketResponse(clientSocket, 403, "Forbidden", {
          error: {
            code: "SENTINEL_DENIED",
            message:
              decided.feedback ??
              `Owner did not approve this connection (${decided.status})`,
          },
        });
        return;
      }
    } else {
      this.appendAudit(
        this.auditActionFor(action, approvalParams, tokens),
        decision,
        { runId },
      );
    }

    this.openPassthroughTunnel({
      clientSocket,
      head,
      host,
      port,
      onFailure: (status, statusText, body) => {
        sendRawSocketResponse(clientSocket, status, statusText, body);
      },
    });
  }
}
