import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { SandboxWorkspace } from "@muse/sandbox";
import type {
  ApprovalListResponse,
  ApprovalResponse,
  AuditLogListResponse,
  MainChatStateResponse,
  SandboxProxyAuth,
  SendMessageResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type {
  SandboxClientLike,
  SandboxHealthOutcome,
  SandboxShellOptions,
} from "../src/sandbox/client.js";
import { InternalCertificateAuthority } from "../src/sentinel/certificate-authority.js";
import { SentinelProxy } from "../src/sentinel/proxy.js";
import {
  SentinelRunProxyAuth,
  parseProxyAuthorizationHeader,
  resolveProxyRunId,
} from "../src/sentinel/proxy-run-auth.js";
import {
  createTempDir,
  readJson,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type RunningServer,
  type TempDir,
} from "./helpers.js";
import {
  ScriptedLlmGateway,
  deferred,
  streamText,
  streamToolCalls,
} from "./scripted-gateway.js";

interface TargetServer {
  port: number;
  requests: Array<{
    method: string;
    url: string;
    headers: http.IncomingHttpHeaders;
  }>;
  close: () => Promise<void>;
}

function listen(server: http.Server | https.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Target server has no numeric port"));
        return;
      }
      resolve(address.port);
    });
  });
}

function closeServer(server: http.Server | https.Server): Promise<void> {
  return new Promise((resolve) => {
    server.closeAllConnections?.();
    server.close(() => resolve());
  });
}

async function startHttpTarget(): Promise<TargetServer> {
  const requests: TargetServer["requests"] = [];
  const server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      requests.push({
        method: req.method ?? "",
        url: req.url ?? "",
        headers: req.headers,
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  const port = await listen(server);
  return { port, requests, close: () => closeServer(server) };
}

async function startHttpsTarget(hostname = "localhost"): Promise<
  TargetServer & { ca: InternalCertificateAuthority }
> {
  const requests: TargetServer["requests"] = [];
  const ca = InternalCertificateAuthority.createEphemeral();
  const leaf = ca.issueCertificate(hostname);
  const server = https.createServer(
    { key: leaf.keyPem, cert: leaf.certPem },
    (req, res) => {
      req.resume();
      req.on("end", () => {
        requests.push({
          method: req.method ?? "",
          url: req.url ?? "",
          headers: req.headers,
        });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, secure: true }));
      });
    },
  );
  const port = await listen(server);
  return { port, requests, ca, close: () => closeServer(server) };
}

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  proxyHost: string;
  proxyPort: number;
  gateway?: ScriptedLlmGateway;
}

async function createHarness(
  temp: TempDir,
  options: {
    sentinelUpstreamTls?: {
      ca?: string | Buffer | Array<string | Buffer>;
      rejectUnauthorized?: boolean;
    };
    gateway?: ScriptedLlmGateway;
    configureModel?: boolean;
    sandboxClient?: SandboxClientLike;
  } = {},
): Promise<Harness> {
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    approvalSweepIntervalMs: 0,
    ...(options.gateway ? { llmGateway: options.gateway } : {}),
    ...(options.sentinelUpstreamTls
      ? { sentinelUpstreamTls: options.sentinelUpstreamTls }
      : {}),
    ...(options.sandboxClient
      ? { sandboxClient: options.sandboxClient }
      : {}),
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const cookie = sessionCookieFrom(setup);
  if (options.configureModel) {
    const key = await fetch(
      `${server.url}/api/settings/models/providers/anthropic`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ apiKey: "sk-ant-test-key-4321" }),
      },
    );
    expect(key.status).toBe(200);
    const route = await fetch(
      `${server.url}/api/settings/models/routes/reasoning`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({
          provider: "anthropic",
          model: "claude-sonnet-4-5",
        }),
      },
    );
    expect(route.status).toBe(200);
  }
  const address = await cp.sentinelProxy.listen(0, "127.0.0.1");
  return {
    cp,
    server,
    cookie,
    proxyHost: address.host,
    proxyPort: address.port,
    gateway: options.gateway,
  };
}

async function destroyHarness(harness: Harness | null): Promise<void> {
  if (!harness) return;
  await harness.cp.sentinelProxy.close();
  await harness.server.close();
  harness.cp.close();
}

async function waitUntil<T>(
  check: () =>
    | Promise<T | null | undefined | false>
    | T
    | null
    | undefined
    | false,
  timeoutMs = 8_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(`Timed out waiting for condition: ${String(last ?? "")}`);
}

async function startRunningRun(input: {
  harness: Harness;
  gateway: ScriptedLlmGateway;
  content: string;
  waitBeforeFinish: Promise<void>;
  threadId?: string;
}): Promise<string> {
  input.gateway.enqueue(
    streamText(["Working in the background…"], {
      waitBeforeFinish: input.waitBeforeFinish,
    }),
  );
  const response = await fetch(
    `${input.harness.server.url}/api/threads/${input.threadId ?? "main"}/messages`,
    {
      method: "POST",
      headers: {
        cookie: input.harness.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ content: input.content }),
    },
  );
  expect(response.status).toBe(201);
  const sent = await readJson<SendMessageResponse>(response);
  await waitUntil(async () => {
    const runResponse = await fetch(
      `${input.harness.server.url}/api/runs/${sent.run.id}`,
      { headers: { cookie: input.harness!.cookie } },
    );
    const run = await readJson<{ status: string }>(runResponse);
    return run.status === "running" ? true : null;
  }, 5_000);
  return sent.run.id;
}


async function sendMessage(harness: Harness, content: string): Promise<string> {
  const response = await fetch(
    `${harness.server.url}/api/threads/main/messages`,
    {
      method: "POST",
      headers: {
        cookie: harness.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ content }),
    },
  );
  expect(response.status).toBe(201);
  const sent = await readJson<SendMessageResponse>(response);
  return sent.run.id;
}

const BROWSER_HEADERS = {
  "user-agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "sec-fetch-mode": "navigate",
  "sec-fetch-site": "none",
};

function basicProxyAuth(auth: { username: string; password: string }): string {
  return `Basic ${Buffer.from(`${auth.username}:${auth.password}`).toString("base64")}`;
}

interface SimpleHttpResponse {
  status: number;
  body: string;
}

function sendHttpViaProxy(input: {
  proxyPort: number;
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  browser?: boolean;
}): Promise<SimpleHttpResponse> {
  const target = new URL(input.url);
  const headers: Record<string, string> = {
    host: target.host,
    ...(input.browser ? BROWSER_HEADERS : {}),
    ...(input.headers ?? {}),
  };
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: input.proxyPort,
        method: input.method ?? "GET",
        path: input.url,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", reject);
    if (input.body !== undefined) req.write(input.body);
    req.end();
  });
}

function parseRawHttpResponse(raw: string): SimpleHttpResponse | null {
  const boundary = raw.indexOf("\r\n\r\n");
  if (boundary === -1) return null;
  const headerLines = raw.slice(0, boundary).split("\r\n");
  const status = /^HTTP\/1\.[01] (\d{3})/.exec(headerLines[0] ?? "");
  if (!status) return null;
  const headers: Record<string, string> = {};
  for (const line of headerLines.slice(1)) {
    const index = line.indexOf(":");
    if (index === -1) continue;
    headers[line.slice(0, index).trim().toLowerCase()] = line
      .slice(index + 1)
      .trim();
  }
  const contentLength = headers["content-length"]
    ? Number(headers["content-length"])
    : null;
  const bodyBuffer = Buffer.from(raw.slice(boundary + 4), "utf8");
  if (contentLength !== null && bodyBuffer.length < contentLength) return null;
  const body =
    contentLength !== null
      ? bodyBuffer.subarray(0, contentLength).toString("utf8")
      : bodyBuffer.toString("utf8");
  return { status: Number(status[1]), body };
}

function openConnectTunnel(input: {
  proxyPort: number;
  connectTarget: string;
  ca: string;
  servername?: string;
  browser?: boolean;
  headers?: Record<string, string>;
}): Promise<
  | { ok: true; tlsSocket: tls.TLSSocket }
  | { ok: false; status: number; body: string }
> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(input.proxyPort, "127.0.0.1");
    let settled = false;
    let buffer = Buffer.alloc(0);
    const headers = [
      `CONNECT ${input.connectTarget} HTTP/1.1`,
      `Host: ${input.connectTarget}`,
    ];
    if (input.browser) {
      headers.push(`User-Agent: ${BROWSER_HEADERS["user-agent"]}`);
      headers.push(`Sec-Fetch-Mode: ${BROWSER_HEADERS["sec-fetch-mode"]}`);
    }
    for (const [key, value] of Object.entries(input.headers ?? {})) {
      headers.push(`${key}: ${value}`);
    }
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(error);
    };
    socket.on("error", fail);
    socket.on("connect", () => socket.write(`${headers.join("\r\n")}\r\n\r\n`));
    const onData = (chunk: Buffer) => {
      if (settled) return;
      buffer = Buffer.concat([buffer, chunk]);
      const boundary = buffer.indexOf("\r\n\r\n");
      if (boundary === -1) return;
      const head = buffer.subarray(0, boundary).toString("utf8");
      const statusMatch = /^HTTP\/1\.[01] (\d{3})/.exec(head);
      if (!statusMatch) {
        fail(new Error(`Invalid CONNECT response: ${head}`));
        return;
      }
      const status = Number(statusMatch[1]);
      if (status !== 200) {
        const finish = () => {
          if (settled) return;
          const parsed = parseRawHttpResponse(buffer.toString("utf8"));
          settled = true;
          socket.destroy();
          resolve({
            ok: false,
            status,
            body: parsed?.body ?? buffer.toString("utf8"),
          });
        };
        socket.on("end", finish);
        finish();
        return;
      }
      settled = true;
      socket.off("data", onData);
      socket.off("error", fail);
      const leftover = buffer.subarray(boundary + 4);
      if (leftover.length > 0) socket.unshift(leftover);
      const tlsSocket = tls.connect(
        {
          socket,
          ...(input.servername ? { servername: input.servername } : {}),
          ca: input.ca,
          rejectUnauthorized: true,
          ALPNProtocols: ["http/1.1"],
        },
        () => resolve({ ok: true, tlsSocket }),
      );
      tlsSocket.once("error", reject);
    };
    socket.on("data", onData);
  });
}

async function sendHttpsViaProxy(input: {
  proxyPort: number;
  targetHost: string;
  targetPort: number;
  path: string;
  method?: string;
  headers?: Record<string, string>;
  connectHeaders?: Record<string, string>;
  browser?: boolean;
  ca: string;
}): Promise<{ connectStatus: number; response?: SimpleHttpResponse }> {
  const tunnel = await openConnectTunnel({
    proxyPort: input.proxyPort,
    connectTarget: `${input.targetHost}:${input.targetPort}`,
    ca: input.ca,
    servername:
      net.isIP(input.targetHost) === 0 ? input.targetHost : undefined,
    browser: input.browser,
    ...(input.connectHeaders ? { headers: input.connectHeaders } : {}),
  });
  if (!tunnel.ok) return { connectStatus: tunnel.status };
  const { tlsSocket } = tunnel;
  const method = input.method ?? "GET";
  const headerLines = [
    `${method} ${input.path} HTTP/1.1`,
    `Host: ${input.targetHost}:${input.targetPort}`,
    "Connection: close",
    ...(input.browser
      ? [
          `User-Agent: ${BROWSER_HEADERS["user-agent"]}`,
          `Sec-Fetch-Mode: ${BROWSER_HEADERS["sec-fetch-mode"]}`,
        ]
      : []),
    ...Object.entries(input.headers ?? {}).map(
      ([key, value]) => `${key}: ${value}`,
    ),
  ];
  return new Promise((resolve, reject) => {
    let raw = "";
    let settled = false;
    const finish = () => {
      if (settled) return;
      const parsed = parseRawHttpResponse(raw);
      if (!parsed) return;
      settled = true;
      tlsSocket.destroy();
      resolve({ connectStatus: 200, response: parsed });
    };
    tlsSocket.on("data", (chunk: Buffer) => {
      raw += chunk.toString("utf8");
      finish();
    });
    tlsSocket.on("end", finish);
    tlsSocket.on("error", (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
    tlsSocket.write(`${headerLines.join("\r\n")}\r\n\r\n`);
  });
}

async function listApprovals(harness: Harness): Promise<ApprovalListResponse> {
  const response = await fetch(
    `${harness.server.url}/api/approvals?status=pending`,
    { headers: { cookie: harness.cookie } },
  );
  expect(response.status).toBe(200);
  return readJson<ApprovalListResponse>(response);
}

async function decideApproval(
  harness: Harness,
  approvalId: string,
  body: Record<string, unknown>,
): Promise<ApprovalResponse> {
  const response = await fetch(
    `${harness.server.url}/api/approvals/${approvalId}/decision`,
    {
      method: "POST",
      headers: { cookie: harness.cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  expect(response.status).toBe(200);
  return readJson<ApprovalResponse>(response);
}

async function listAudit(
  harness: Harness,
  query = "",
): Promise<AuditLogListResponse> {
  const response = await fetch(
    `${harness.server.url}/api/sentinel/audit${query}`,
    { headers: { cookie: harness.cookie } },
  );
  expect(response.status).toBe(200);
  return readJson<AuditLogListResponse>(response);
}

async function listPendingApprovalForPath(
  harness: Harness,
  path: string,
) {
  return waitUntil(async () => {
    const pending = await listApprovals(harness);
    return pending.approvals.find((approval) => approval.path === path);
  });
}

class RecordingWorkspaceSandboxClient implements SandboxClientLike {
  readonly capturedRuns: Array<{
    command: string;
    proxyAuth?: SandboxProxyAuth;
  }> = [];

  constructor(private readonly workspace: SandboxWorkspace) {}

  isConfigured(): boolean {
    return true;
  }

  async health(): Promise<SandboxHealthOutcome> {
    return {
      ok: true,
      health: { status: "ok", service: "muse-sandbox", version: "test" },
      latencyMs: 0,
    };
  }

  readFile(
    filePath: string,
    options?: { signal?: AbortSignal },
  ): ReturnType<SandboxWorkspace["readFile"]> {
    return this.workspace.readFile(filePath, options);
  }

  writeFile(
    filePath: string,
    content: string,
    options?: { signal?: AbortSignal; encoding?: "utf8" | "base64" },
  ): ReturnType<SandboxWorkspace["writeFile"]> {
    return this.workspace.writeFile(filePath, content, options);
  }

  listDirectory(
    dirPath = ".",
    options?: { signal?: AbortSignal },
  ): ReturnType<SandboxWorkspace["listDirectory"]> {
    return this.workspace.listDirectory(dirPath, options);
  }

  runShell(
    command: string,
    options: SandboxShellOptions = {},
  ): ReturnType<SandboxWorkspace["runShell"]> {
    this.capturedRuns.push({
      command,
      ...(options.proxyAuth ? { proxyAuth: options.proxyAuth } : {}),
    });
    return this.workspace.runShell(command, options);
  }

  publishArtifact(
    artifactId: string,
    sourcePath: string,
    options?: { signal?: AbortSignal },
  ): ReturnType<SandboxWorkspace["publishArtifact"]> {
    return this.workspace.publishArtifact(artifactId, sourcePath, options);
  }

  readArtifact(
    artifactId: string,
    options?: { signal?: AbortSignal },
  ): ReturnType<SandboxWorkspace["readArtifact"]> {
    return this.workspace.readArtifact(artifactId, options);
  }

  deleteArtifact(
    artifactId: string,
    options?: { signal?: AbortSignal },
  ): ReturnType<SandboxWorkspace["deleteArtifact"]> {
    return this.workspace.deleteArtifact(artifactId, options);
  }

  resetWorkspace(
    options?: { clearBrowserProfile?: boolean; signal?: AbortSignal },
  ): ReturnType<SandboxWorkspace["resetWorkspace"]> {
    return this.workspace.resetWorkspace(options);
  }
}

describe("Ticket 01 v7 per-Run Sentinel proxy auth attribution", () => {
  let temp: TempDir;
  let harness: Harness | null = null;
  const targets: Array<{ close: () => Promise<void> }> = [];

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v7-proxy-auth");
  });

  afterEach(async () => {
    await destroyHarness(harness);
    harness = null;
    while (targets.length > 0) await targets.pop()!.close();
    await temp.cleanup();
  });

  it("isolates concurrent tainted and clean Runs by per-Run Proxy-Authorization tokens over HTTP, strips proxy headers, and fails closed for forged or revoked tokens", async () => {
    const target = await startHttpTarget();
    targets.push(target);
    const gateway = new ScriptedLlmGateway();
    harness = await createHarness(temp, { gateway, configureModel: true });

    const taintedGate = deferred<void>();
    const taintedRunId = await startRunningRun({
      harness,
      gateway,
      content: "Tainted Run holding proxy attribution",
      waitBeforeFinish: taintedGate.promise,
    });
    harness.cp.sentinel.markRunTainted(taintedRunId, "private_memory");

    const sideResponse = await fetch(`${harness.server.url}/api/threads`, {
      method: "POST",
      headers: { cookie: harness.cookie, "content-type": "application/json" },
      body: JSON.stringify({ title: "Clean concurrent Run" }),
    });
    expect(sideResponse.status).toBe(201);
    const side = await readJson<{ thread: { id: string } }>(sideResponse);
    const cleanGate = deferred<void>();
    const cleanRunId = await startRunningRun({
      harness,
      gateway,
      content: "Clean Run holding proxy attribution",
      waitBeforeFinish: cleanGate.promise,
      threadId: side.thread.id,
    });
    expect(harness.cp.sentinel.isRunTainted(cleanRunId)).toBe(false);

    const taintedAuth = harness.cp.sentinel.issueRunProxyToken(taintedRunId);
    const cleanAuth = harness.cp.sentinel.issueRunProxyToken(cleanRunId);
    expect(taintedAuth.username).toBe("muse");
    expect(taintedAuth.password).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(cleanAuth.password).not.toBe(taintedAuth.password);

    try {
      const taintedPromise = sendHttpViaProxy({
        proxyPort: harness.proxyPort,
        url: `http://127.0.0.1:${target.port}/run-a-http`,
        browser: true,
        headers: {
          "proxy-authorization": basicProxyAuth(taintedAuth),
          "x-muse-run-id": cleanRunId,
        },
      });
      const taintedApproval = await listPendingApprovalForPath(
        harness,
        "/run-a-http",
      );
      expect(taintedApproval.runId).toBe(taintedRunId);
      expect(JSON.stringify(taintedApproval)).not.toContain(taintedAuth.password);
      const taintedAudit = await listAudit(harness, `?runId=${taintedRunId}`);
      expect(JSON.stringify(taintedAudit)).not.toContain(taintedAuth.password);
      expect(taintedAudit.entries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            runId: taintedRunId,
            decision: "ask",
            actionKind: "http",
            path: "/run-a-http",
            reasonCode: "tainted_egress_requires_approval",
          }),
        ]),
      );
      expect(
        (await listAudit(harness, `?runId=${cleanRunId}`)).entries,
      ).toEqual([]);
      await decideApproval(harness, taintedApproval.id, {
        action: "approve",
        scope: "once",
      });
      const taintedResult = await taintedPromise;
      expect(taintedResult.status).toBe(200);
      expect(target.requests).toHaveLength(1);
      expect(target.requests[0]?.headers["proxy-authorization"]).toBeUndefined();
      expect(target.requests[0]?.headers["x-muse-run-id"]).toBeUndefined();

      const cleanResult = await sendHttpViaProxy({
        proxyPort: harness.proxyPort,
        url: `http://127.0.0.1:${target.port}/run-b-http`,
        browser: true,
        headers: {
          "proxy-authorization": basicProxyAuth(cleanAuth),
          "x-muse-run-id": taintedRunId,
        },
      });
      expect(cleanResult.status).toBe(200);
      expect(target.requests).toHaveLength(2);
      expect(target.requests[1]?.headers["proxy-authorization"]).toBeUndefined();
      expect(target.requests[1]?.headers["x-muse-run-id"]).toBeUndefined();
      const cleanAudit = await listAudit(harness, `?runId=${cleanRunId}`);
      expect(cleanAudit.entries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            runId: cleanRunId,
            decision: "allow",
            actionKind: "http",
            path: "/run-b-http",
            reasonCode: "public_web_get_allowed",
          }),
        ]),
      );
      expect(
        (await listAudit(harness, `?runId=${taintedRunId}`)).entries.some(
          (entry) => entry.path === "/run-b-http",
        ),
      ).toBe(false);

      const forgedToken = "forged-token-never-issued";
      const forgedPromise = sendHttpViaProxy({
        proxyPort: harness.proxyPort,
        url: `http://127.0.0.1:${target.port}/forged-token`,
        browser: true,
        headers: {
          "proxy-authorization": `Basic ${Buffer.from(`muse:${forgedToken}`).toString("base64")}`,
          "x-muse-run-id": cleanRunId,
        },
      });
      const forgedApproval = await listPendingApprovalForPath(
        harness,
        "/forged-token",
      );
      expect(forgedApproval.runId).toBe(taintedRunId);
      expect(JSON.stringify(forgedApproval)).not.toContain(forgedToken);
      await decideApproval(harness, forgedApproval.id, {
        action: "deny",
        feedback: "Forged proxy attribution must fail closed",
      });
      expect((await forgedPromise).status).toBe(403);
      expect(target.requests).toHaveLength(2);

      expect(harness.cp.sentinel.revokeRunProxyToken(cleanRunId)).toBe(true);
      const revokedPromise = sendHttpViaProxy({
        proxyPort: harness.proxyPort,
        url: `http://127.0.0.1:${target.port}/revoked-token`,
        browser: true,
        headers: {
          "proxy-authorization": basicProxyAuth(cleanAuth),
          "x-muse-run-id": cleanRunId,
        },
      });
      const revokedApproval = await listPendingApprovalForPath(
        harness,
        "/revoked-token",
      );
      expect(revokedApproval.runId).toBe(taintedRunId);
      await decideApproval(harness, revokedApproval.id, {
        action: "deny",
        feedback: "Revoked proxy token must fail closed",
      });
      expect((await revokedPromise).status).toBe(403);
      expect(target.requests).toHaveLength(2);
    } finally {
      taintedGate.resolve();
      cleanGate.resolve();
    }
  }, 30_000);

  it("attributes HTTPS MITM and CONNECT egress to the per-Run token while stripping proxy headers upstream", async () => {
    const httpsTarget = await startHttpsTarget("localhost");
    targets.push(httpsTarget);
    const gateway = new ScriptedLlmGateway();
    harness = await createHarness(temp, {
      gateway,
      configureModel: true,
      sentinelUpstreamTls: {
        ca: httpsTarget.ca.certPem,
        rejectUnauthorized: true,
      },
    });

    const taintedGate = deferred<void>();
    const taintedRunId = await startRunningRun({
      harness,
      gateway,
      content: "Tainted Run holding HTTPS proxy attribution",
      waitBeforeFinish: taintedGate.promise,
    });
    harness.cp.sentinel.markRunTainted(taintedRunId, "private_memory");

    const sideResponse = await fetch(`${harness.server.url}/api/threads`, {
      method: "POST",
      headers: { cookie: harness.cookie, "content-type": "application/json" },
      body: JSON.stringify({ title: "Clean HTTPS Run" }),
    });
    expect(sideResponse.status).toBe(201);
    const side = await readJson<{ thread: { id: string } }>(sideResponse);
    const cleanGate = deferred<void>();
    const cleanRunId = await startRunningRun({
      harness,
      gateway,
      content: "Clean Run holding HTTPS proxy attribution",
      waitBeforeFinish: cleanGate.promise,
      threadId: side.thread.id,
    });
    const taintedAuth = harness.cp.sentinel.issueRunProxyToken(taintedRunId);
    const cleanAuth = harness.cp.sentinel.issueRunProxyToken(cleanRunId);

    try {
      const cleanResult = await sendHttpsViaProxy({
        proxyPort: harness.proxyPort,
        targetHost: "localhost",
        targetPort: httpsTarget.port,
        path: "/run-b-https",
        browser: true,
        ca: harness.cp.ca.certPem,
        connectHeaders: {
          "Proxy-Authorization": basicProxyAuth(cleanAuth),
          "X-Muse-Run-Id": taintedRunId,
        },
      });
      expect(cleanResult.connectStatus).toBe(200);
      expect(cleanResult.response?.status).toBe(200);
      expect(httpsTarget.requests).toHaveLength(1);
      expect(
        httpsTarget.requests[0]?.headers["proxy-authorization"],
      ).toBeUndefined();
      expect(httpsTarget.requests[0]?.headers["x-muse-run-id"]).toBeUndefined();
      const cleanAudit = await listAudit(harness, `?runId=${cleanRunId}`);
      expect(cleanAudit.entries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            runId: cleanRunId,
            decision: "allow",
            actionKind: "http",
            path: "/run-b-https",
            reasonCode: "public_web_get_allowed",
          }),
        ]),
      );

      const taintedPromise = sendHttpsViaProxy({
        proxyPort: harness.proxyPort,
        targetHost: "localhost",
        targetPort: httpsTarget.port,
        path: "/run-a-https",
        browser: true,
        ca: harness.cp.ca.certPem,
        connectHeaders: {
          "Proxy-Authorization": basicProxyAuth(taintedAuth),
        },
      });
      const taintedApproval = await listPendingApprovalForPath(
        harness,
        "/run-a-https",
      );
      expect(taintedApproval.runId).toBe(taintedRunId);
      await decideApproval(harness, taintedApproval.id, {
        action: "approve",
        scope: "once",
      });
      const taintedResult = await taintedPromise;
      expect(taintedResult.connectStatus).toBe(200);
      expect(taintedResult.response?.status).toBe(200);
      expect(httpsTarget.requests).toHaveLength(2);
      expect(
        httpsTarget.requests[1]?.headers["proxy-authorization"],
      ).toBeUndefined();
      expect(httpsTarget.requests[1]?.headers["x-muse-run-id"]).toBeUndefined();
      const taintedAudit = await listAudit(harness, `?runId=${taintedRunId}`);
      expect(taintedAudit.entries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            runId: taintedRunId,
            decision: "ask",
            actionKind: "http",
            path: "/run-a-https",
            reasonCode: "tainted_egress_requires_approval",
          }),
        ]),
      );
    } finally {
      taintedGate.resolve();
      cleanGate.resolve();
    }
  }, 30_000);


  it("mints, resolves, and revokes proxy tokens only for active Runs and rejects malformed credentials", () => {
    const auth = new SentinelRunProxyAuth();
    const issued = auth.issue("run-alpha");
    expect(issued.username).toBe("muse");
    expect(issued.password).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(auth.issue("run-alpha")).toEqual(issued);
    expect(auth.hasToken("run-alpha")).toBe(true);

    const header = `Basic ${Buffer.from(`muse:${issued.password}`).toString("base64")}`;
    expect(
      auth.resolveRunIdFromProxyAuth(
        { "Proxy-Authorization": header },
        (runId) => runId === "run-alpha",
      ),
    ).toBe("run-alpha");
    expect(
      auth.resolveRunIdFromProxyAuth(
        { "proxy-authorization": header },
        () => false,
      ),
    ).toBeNull();
    expect(auth.resolveRunIdFromProxyAuth({}, () => true)).toBeNull();
    expect(
      auth.resolveRunIdFromProxyAuth(
        { "proxy-authorization": "Bearer not-basic" },
        () => true,
      ),
    ).toBeNull();
    expect(
      auth.resolveRunIdFromProxyAuth(
        { "proxy-authorization": "Basic !!!not-base64!!!" },
        () => true,
      ),
    ).toBeNull();
    expect(
      auth.resolveRunIdFromProxyAuth(
        {
          "proxy-authorization": `Basic ${Buffer.from(`other:${issued.password}`).toString("base64")}`,
        },
        () => true,
      ),
    ).toBeNull();
    expect(
      auth.resolveRunIdFromProxyAuth(
        { "proxy-authorization": `Basic ${Buffer.from("muse:").toString("base64")}` },
        () => true,
      ),
    ).toBeNull();

    expect(auth.revoke("run-alpha")).toBe(true);
    expect(auth.revoke("run-alpha")).toBe(false);
    expect(auth.hasToken("run-alpha")).toBe(false);
    expect(
      auth.resolveRunIdFromProxyAuth({ "proxy-authorization": header }, () => true),
    ).toBeNull();
    expect(() => auth.issue("   ")).toThrow(/Run id is required/);
    expect(parseProxyAuthorizationHeader(header)).toEqual({
      username: "muse",
      password: issued.password,
    });
    expect(parseProxyAuthorizationHeader("Basic not-valid")).toBeNull();
  });


  it("passes the active Run proxyAuth into sandbox_run_command and revokes the token when the Run completes or is cancelled", async () => {
    const root = path.join(temp.dir, "workspace");
    await mkdir(root, { recursive: true });
    const workspace = new SandboxWorkspace({ root });
    const recordingClient = new RecordingWorkspaceSandboxClient(workspace);
    const savedProxy = process.env.HTTP_PROXY;
    process.env.HTTP_PROXY = "http://127.0.0.1:4310";
    try {
      const gateway = new ScriptedLlmGateway();
      harness = await createHarness(temp, {
        gateway,
        configureModel: true,
        sandboxClient: recordingClient,
      });
      gateway.enqueue(
        streamToolCalls([
          {
            id: "call-proxy-shell",
            name: "sandbox_run_command",
            input: {
              command: `node -e 'const u = new URL(process.env.HTTP_PROXY); console.log(JSON.stringify({ username: u.username, host: u.host, hasToken: u.password.length >= 32 }))'`,
            },
          },
        ]),
      );
      gateway.enqueue(streamText(["Command finished."]));

      const sent = await sendMessage(harness, "Check the sandbox proxy environment");
      const completed = await waitUntil(async () => {
        const response = await fetch(
          `${harness!.server.url}/api/runs/${sent}`,
          { headers: { cookie: harness!.cookie } },
        );
        const run = await readJson<{
          status: string;
          steps?: Array<{ toolName?: string; output?: string }>;
        }>(response);
        return run.status === "completed" ? run : null;
      }, 8_000);
      expect(completed.status).toBe("completed");
      expect(recordingClient.capturedRuns).toHaveLength(1);
      const capturedAuth = recordingClient.capturedRuns[0]?.proxyAuth;
      expect(capturedAuth?.username).toBe("muse");
      expect(capturedAuth?.password).toMatch(/^[A-Za-z0-9_-]{32}$/);
      const shellStep = completed.steps?.find(
        (step) => step.toolName === "sandbox_run_command",
      );
      expect(shellStep?.output ?? "").toContain('"username":"muse"');
      expect(shellStep?.output ?? "").toContain('"host":"127.0.0.1:4310"');
      expect(shellStep?.output ?? "").toContain('"hasToken":true');
      expect(shellStep?.output ?? "").not.toContain(capturedAuth?.password ?? "");
      expect(JSON.stringify(completed)).not.toContain(capturedAuth?.password ?? "");

      const reissuedAfterComplete = harness.cp.sentinel.issueRunProxyToken(sent);
      expect(reissuedAfterComplete.password).not.toBe(capturedAuth?.password);
      harness.cp.sentinel.revokeRunProxyToken(sent);

      const gate = deferred<void>();
      const activeRunId = await startRunningRun({
        harness,
        gateway,
        content: "Hold a Run open for cancellation proxy-token revocation",
        waitBeforeFinish: gate.promise,
      });
      const activeAuth = harness.cp.sentinel.issueRunProxyToken(activeRunId);
      harness.cp.chat.cancelRun(activeRunId);
      const reissuedAfterCancel =
        harness.cp.sentinel.issueRunProxyToken(activeRunId);
      expect(reissuedAfterCancel.password).not.toBe(activeAuth.password);
      harness.cp.sentinel.revokeRunProxyToken(activeRunId);
      gate.resolve();
    } finally {
      if (savedProxy === undefined) delete process.env.HTTP_PROXY;
      else process.env.HTTP_PROXY = savedProxy;
    }
  }, 30_000);

  it("ignores tunnel preferredRunId when an explicit forged Proxy-Authorization header is supplied", () => {
    const auth = new SentinelRunProxyAuth();
    const cleanToken = auth.issue("run-clean");
    const forged = `Basic ${Buffer.from(`muse:${cleanToken.password}-bad`).toString("base64")}`;
    const resolved = resolveProxyRunId(
      {
        headers: { "proxy-authorization": forged },
        host: "example.com",
        method: "GET",
        preferredRunId: "run-clean",
      },
      {
        auth,
        isRunActive: (id) => id === "run-clean" || id === "run-tainted",
        resolveActiveRunId: () => "run-tainted",
      },
    );
    expect(resolved).toBe("run-tainted");

    const inherited = resolveProxyRunId(
      {
        headers: {},
        host: "example.com",
        method: "GET",
        preferredRunId: "run-clean",
      },
      {
        auth,
        isRunActive: (id) => id === "run-clean" || id === "run-tainted",
        resolveActiveRunId: () => "run-tainted",
      },
    );
    expect(inherited).toBe("run-clean");
  });

  it("fails closed for x-muse-run-id unless legacy header fallback is explicitly opted in", () => {
    const auth = new SentinelRunProxyAuth();
    const input = {
      headers: { "x-muse-run-id": "run-active" },
      host: "example.com",
      method: "GET",
    };
    expect(
      resolveProxyRunId(input, {
        auth,
        isRunActive: (id) => id === "run-active",
      }),
    ).toBeNull();
    expect(
      resolveProxyRunId(input, {
        auth,
        isRunActive: (id) => id === "run-active",
        resolveActiveRunId: () => null,
      }),
    ).toBeNull();
    expect(
      resolveProxyRunId(input, {
        auth,
        isRunActive: (id) => id === "run-active",
        allowLegacyHeaderFallback: true,
      }),
    ).toBe("run-active");
  });

  it("ignores a spoofed x-muse-run-id header on a SentinelProxy constructed without resolveActiveRunId", async () => {
    const target = await startHttpTarget();
    targets.push(target);
    const gateway = new ScriptedLlmGateway();
    harness = await createHarness(temp, { gateway, configureModel: true });
    const gate = deferred<void>();
    const activeRunId = await startRunningRun({
      harness,
      gateway,
      content: "Active tainted Run held open for fail-closed proxy proof",
      waitBeforeFinish: gate.promise,
    });
    harness.cp.sentinel.markRunTainted(activeRunId, "private_memory");
    const proxy = new SentinelProxy({
      sentinel: harness.cp.sentinel,
      vault: harness.cp.vault,
      ca: harness.cp.ca,
    });
    try {
      const address = await proxy.listen(0, "127.0.0.1");
      const result = await sendHttpViaProxy({
        proxyPort: address.port,
        url: `http://127.0.0.1:${target.port}/untrusted-header`,
        browser: true,
        headers: { "x-muse-run-id": activeRunId },
      });
      expect(result.status).toBe(200);
      expect(target.requests).toHaveLength(1);
      expect(target.requests[0]?.headers["x-muse-run-id"]).toBeUndefined();
      const pending = await listApprovals(harness);
      expect(
        pending.approvals.some(
          (approval) => approval.path === "/untrusted-header",
        ),
      ).toBe(false);
      const audit = await listAudit(harness);
      const entries = audit.entries.filter(
        (entry) => entry.path === "/untrusted-header",
      );
      expect(entries).not.toHaveLength(0);
      for (const entry of entries) {
        expect(entry.runId).toBeNull();
        expect(entry.decision).toBe("allow");
      }
    } finally {
      gate.resolve();
      await proxy.close();
    }
  }, 30_000);

});
