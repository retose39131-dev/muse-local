import http, { type IncomingMessage, type ServerResponse } from "node:http";
import net, { type AddressInfo, type Socket } from "node:net";
import tls from "node:tls";
import {
  DEFAULT_APPROVAL_TIMEOUT_MS,
  type ActiveRunSummary,
  type ApprovalDto,
} from "@muse/shared";
import type { RealtimeHub } from "../realtime/hub.js";
import type { Vault } from "../vault/vault.js";
import type { InternalCertificateAuthority } from "./certificate-authority.js";
import { normalizeHost } from "./host-match.js";
import {
  type PolicyDecision,
  type SentinelAction,
  type SentinelClientKind,
} from "./policy.js";
import {
  buildProxyApprovalParams,
  ProxyApprovalGate,
  resolveEditedProxyRequest,
} from "./proxy-approval.js";
import type {
  EffectiveProxyRequest,
  SentinelProxyUpstreamTlsOptions,
} from "./proxy-forwarder.js";
import {
  DEFAULT_MAX_BODY_BYTES,
  detectClient,
  formatHostForUrl,
  isPayloadTooLarge,
  parseAuthority,
  readRequestBody,
  sendJsonResponse,
  sendRawSocketResponse,
  stripControlHeaders,
  toHeaderMapIncoming,
  type HeaderMap,
} from "./proxy-headers.js";
import { ProxyHttpPipeline } from "./proxy-pipeline.js";
import { resolveProxyRunId } from "./proxy-run-auth.js";
import {
  extractStandInTokens,
  standInBindingDenialDecision,
  validateStandInTokens,
} from "./proxy-standin.js";
import { openPassthroughTunnel } from "./proxy-tunnel.js";
import type { SentinelService } from "./service.js";

export type { SentinelProxyUpstreamTlsOptions } from "./proxy-forwarder.js";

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

export class SentinelProxy {
  private readonly sentinel: SentinelService;
  private readonly ca: InternalCertificateAuthority;
  private readonly maxBodyBytes: number;
  private readonly resolveActiveRunId?: SentinelProxyOptions["resolveActiveRunId"];
  private readonly approvalGate: ProxyApprovalGate;
  private readonly httpPipeline: ProxyHttpPipeline;
  private readonly server: http.Server;
  private readonly interceptedServer: http.Server;
  private readonly sockets = new Set<Socket>();
  private listenAddress: SentinelProxyAddress | null = null;
  private closing = false;

  constructor(options: SentinelProxyOptions) {
    this.sentinel = options.sentinel;
    this.ca = options.ca;
    this.maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
    this.resolveActiveRunId = options.resolveActiveRunId;
    const clock = options.clock ?? (() => new Date());
    this.httpPipeline = new ProxyHttpPipeline({
      sentinel: this.sentinel,
      vault: options.vault,
      clock,
      upstreamTls: options.upstreamTls ?? {},
      isClosing: () => this.closing,
    });
    this.approvalGate = new ProxyApprovalGate({
      sentinel: this.sentinel,
      realtime: options.realtime,
      clock,
      approvalTimeoutMs:
        options.approvalTimeoutMs ?? DEFAULT_APPROVAL_TIMEOUT_MS,
      appendAudit: (action, decision, auditOptions) =>
        this.httpPipeline.appendAudit(action, decision, auditOptions),
    });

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
    const runId = this.resolveRunId({
      headers: rawHeaders,
      host: targetHost,
      method,
      preferredRunId: context.connectRunId ?? null,
    });
    const client = this.sentinel.runProxyAuth.getMeta(runId)?.client ?? detectClient(rawHeaders);
    const headers = stripControlHeaders(rawHeaders);
    const approvalParams = buildProxyApprovalParams({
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
    const initialValidation = validateStandInTokens(
      initialTokens,
      targetHost,
      method,
      this.sentinel.standInTokens,
    );
    if (!initialValidation.ok) {
      const decision = standInBindingDenialDecision(initialValidation);
      this.httpPipeline.appendAudit(
        this.httpPipeline.auditActionFor(action, approvalParams, initialTokens, initialValidation.details),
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

    const decision = this.httpPipeline.evaluateForRun(action, runId);
    if (decision.effect === "deny") {
      this.httpPipeline.appendAudit(
        this.httpPipeline.auditActionFor(action, approvalParams, initialTokens),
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
        decided = await this.approvalGate.createAndWaitForApproval({
          action,
          auditAction: this.httpPipeline.auditActionFor(action, approvalParams, initialTokens),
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
      const resolved = resolveEditedProxyRequest(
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
      await this.httpPipeline.resolveAndForwardHttp({
        res,
        request: resolved.request,
        auditActionBase: action,
        approvalParams,
        appendAllowAudit: false,
        runId,
      });
      return;
    }

    await this.httpPipeline.resolveAndForwardHttp({
      res,
      request: originalRequest,
      auditActionBase: action,
      approvalParams,
      appendAllowAudit: true,
      decision,
      runId,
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
    const runId = this.resolveRunId({
      headers: rawHeaders,
      host,
      method: "CONNECT",
    });
    const client = this.sentinel.runProxyAuth.getMeta(runId)?.client ?? detectClient(rawHeaders);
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
    const approvalParams = buildProxyApprovalParams({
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
    const validation = validateStandInTokens(
      tokens,
      host,
      "CONNECT",
      this.sentinel.standInTokens,
    );
    const rejectRaw = (
      status: number,
      statusText: string,
      code: string,
      decision: PolicyDecision,
      security?: Record<string, unknown>,
    ) => {
      this.httpPipeline.appendAudit(
        this.httpPipeline.auditActionFor(action, approvalParams, tokens, security),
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
        standInBindingDenialDecision(validation),
        validation.details,
      );
      return;
    }

    const decision = this.httpPipeline.evaluateForRun(action, runId);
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
        decided = await this.approvalGate.createAndWaitForApproval({
          action,
          auditAction: this.httpPipeline.auditActionFor(action, approvalParams, tokens),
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
      this.httpPipeline.appendAudit(
        this.httpPipeline.auditActionFor(action, approvalParams, tokens),
        decision,
        { runId },
      );
    }

    openPassthroughTunnel({
      clientSocket,
      head,
      host,
      port,
      trackSocket: (socket) => this.trackSocket(socket),
      onFailure: (status, statusText, body) => {
        sendRawSocketResponse(clientSocket, status, statusText, body);
      },
    });
  }
}
