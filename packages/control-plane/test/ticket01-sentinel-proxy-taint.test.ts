import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  ApprovalListResponse,
  ApprovalResponse,
  AuditLogListResponse,
  SendMessageResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { InternalCertificateAuthority } from "../src/sentinel/certificate-authority.js";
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
} from "./scripted-gateway.js";

interface TargetServer {
  port: number;
  requests: Array<{ method: string; url: string; headers: http.IncomingHttpHeaders }>;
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
    sentinelUpstreamTls?: { ca?: string | Buffer | Array<string | Buffer>; rejectUnauthorized?: boolean };
    gateway?: ScriptedLlmGateway;
    configureModel?: boolean;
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
  check: () => Promise<T | null | undefined | false> | T | null | undefined | false,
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

const BROWSER_HEADERS = {
  "user-agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "sec-fetch-mode": "navigate",
  "sec-fetch-site": "none",
};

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
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") });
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
          resolve({ ok: false, status, body: parsed?.body ?? buffer.toString("utf8") });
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
  browser?: boolean;
  ca: string;
}): Promise<{ connectStatus: number; response?: SimpleHttpResponse }> {
  const tunnel = await openConnectTunnel({
    proxyPort: input.proxyPort,
    connectTarget: `${input.targetHost}:${input.targetPort}`,
    ca: input.ca,
    servername: net.isIP(input.targetHost) === 0 ? input.targetHost : undefined,
    browser: input.browser,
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
    ...Object.entries(input.headers ?? {}).map(([key, value]) => `${key}: ${value}`),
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
  const response = await fetch(`${harness.server.url}/api/approvals?status=pending`, {
    headers: { cookie: harness.cookie },
  });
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
  const response = await fetch(`${harness.server.url}/api/sentinel/audit${query}`, {
    headers: { cookie: harness.cookie },
  });
  expect(response.status).toBe(200);
  return readJson<AuditLogListResponse>(response);
}

describe("Ticket 01 Sentinel proxy runId propagation and tainted egress", () => {
  let temp: TempDir;
  let harness: Harness | null = null;
  const targets: Array<{ close: () => Promise<void> }> = [];

  beforeEach(async () => {
    temp = await createTempDir("ticket01-proxy-taint");
  });

  afterEach(async () => {
    await destroyHarness(harness);
    harness = null;
    while (targets.length > 0) await targets.pop()!.close();
    await temp.cleanup();
  });

  it("resolves the real active Run over HTTP and MITM HTTPS, ignores spoofed run headers, and downgrades tainted egress", async () => {
    const target = await startHttpTarget();
    targets.push(target);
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
    const gate = deferred<void>();
    const runId = await startRunningRun({
      harness,
      gateway,
      content: "Keep the Run active while I verify proxy egress",
      waitBeforeFinish: gate.promise,
    });
    harness.cp.sentinel.markRunTainted(runId, "private_memory");
    const forgedRunId = "run-forged-untainted";

    const taintedHttp = sendHttpViaProxy({
      proxyPort: harness.proxyPort,
      url: `http://127.0.0.1:${target.port}/tainted-http`,
      browser: true,
      headers: { "x-muse-run-id": forgedRunId },
    });
    const httpApproval = await waitUntil(async () => {
      const pending = await listApprovals(harness!);
      return pending.approvals.find(
        (approval) => approval.path === "/tainted-http",
      );
    });
    expect(httpApproval).toMatchObject({
      runId,
      actionKind: "http",
      target: "127.0.0.1",
      method: "GET",
    });
    const auditWhileAsk = await listAudit(harness, `?runId=${runId}`);
    expect(auditWhileAsk.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          runId,
          decision: "ask",
          actionKind: "http",
          path: "/tainted-http",
          reasonCode: "tainted_egress_requires_approval",
          reasonParams: { host: "127.0.0.1" },
        }),
      ]),
    );
    const forgedAudit = await listAudit(harness, `?runId=${forgedRunId}`);
    expect(forgedAudit.entries).toEqual([]);
    await decideApproval(harness, httpApproval.id, {
      action: "deny",
      feedback: "Tainted egress blocked",
    });
    expect((await taintedHttp).status).toBe(403);
    expect(target.requests).toHaveLength(0);

    const taintedHttps = sendHttpsViaProxy({
      proxyPort: harness.proxyPort,
      targetHost: "localhost",
      targetPort: httpsTarget.port,
      path: "/tainted-https",
      browser: true,
      ca: harness.cp.ca.certPem,
      headers: { "x-muse-run-id": forgedRunId },
    });
    const httpsApproval = await waitUntil(async () => {
      const pending = await listApprovals(harness!);
      return pending.approvals.find(
        (approval) => approval.path === "/tainted-https",
      );
    });
    expect(httpsApproval).toMatchObject({
      runId,
      actionKind: "http",
      target: "localhost",
      method: "GET",
    });
    const httpsAudit = await listAudit(harness, `?runId=${runId}`);
    expect(httpsAudit.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          runId,
          decision: "ask",
          target: "localhost",
          path: "/tainted-https",
          reasonCode: "tainted_egress_requires_approval",
        }),
      ]),
    );
    await decideApproval(harness, httpsApproval.id, {
      action: "approve",
      scope: "once",
    });
    const httpsResult = await taintedHttps;
    expect(httpsResult.connectStatus).toBe(200);
    expect(httpsResult.response?.status).toBe(200);
    expect(httpsTarget.requests).toHaveLength(1);
    expect(httpsTarget.requests[0]?.headers["x-muse-run-id"]).toBeUndefined();

    const policyResponse = await fetch(
      `${harness.server.url}/api/sentinel/policies`,
      {
        method: "POST",
        headers: { cookie: harness.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          name: "Allow local target",
          effect: "allow",
          host: "127.0.0.1",
        }),
      },
    );
    expect(policyResponse.status).toBe(201);
    const whitelisted = await sendHttpViaProxy({
      proxyPort: harness.proxyPort,
      url: `http://127.0.0.1:${target.port}/whitelisted`,
      browser: true,
      headers: { "x-muse-run-id": forgedRunId },
    });
    expect(whitelisted.status).toBe(200);
    expect(target.requests).toHaveLength(1);
    const finalAudit = await listAudit(harness, `?runId=${runId}`);
    expect(finalAudit.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          runId,
          decision: "allow",
          path: "/whitelisted",
          source: "rule",
        }),
      ]),
    );

    gate.resolve();
  }, 30_000);

  it("does not let a spoofed active untainted Run header bypass a tainted active Run", async () => {
    const target = await startHttpTarget();
    targets.push(target);
    const gateway = new ScriptedLlmGateway();
    harness = await createHarness(temp, { gateway, configureModel: true });
    const taintedGate = deferred<void>();
    const taintedRunId = await startRunningRun({
      harness,
      gateway,
      content: "Run that reads private data",
      waitBeforeFinish: taintedGate.promise,
    });
    harness.cp.sentinel.markRunTainted(taintedRunId, "private_memory");

    const sideResponse = await fetch(`${harness.server.url}/api/threads`, {
      method: "POST",
      headers: { cookie: harness.cookie, "content-type": "application/json" },
      body: JSON.stringify({ title: "Clean concurrent run" }),
    });
    expect(sideResponse.status).toBe(201);
    const side = await readJson<{ thread: { id: string } }>(sideResponse);
    const cleanGate = deferred<void>();
    const cleanRunId = await startRunningRun({
      harness,
      gateway,
      content: "Run without private data",
      waitBeforeFinish: cleanGate.promise,
      threadId: side.thread.id,
    });
    expect(harness.cp.sentinel.isRunTainted(cleanRunId)).toBe(false);

    const spoofed = sendHttpViaProxy({
      proxyPort: harness.proxyPort,
      url: `http://127.0.0.1:${target.port}/spoofed-active-header`,
      browser: true,
      headers: { "x-muse-run-id": cleanRunId },
    });
    const approval = await waitUntil(async () => {
      const pending = await listApprovals(harness!);
      return pending.approvals.find(
        (item) => item.path === "/spoofed-active-header",
      );
    });
    expect(approval.runId).toBe(taintedRunId);
    const audit = await listAudit(harness, `?runId=${taintedRunId}`);
    expect(audit.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          runId: taintedRunId,
          decision: "ask",
          path: "/spoofed-active-header",
          reasonCode: "tainted_egress_requires_approval",
        }),
      ]),
    );
    const cleanAudit = await listAudit(harness, `?runId=${cleanRunId}`);
    expect(cleanAudit.entries).toEqual([]);
    await decideApproval(harness, approval.id, {
      action: "deny",
      feedback: "Tainted egress blocked",
    });
    expect((await spoofed).status).toBe(403);
    expect(target.requests).toHaveLength(0);
    taintedGate.resolve();
    cleanGate.resolve();
  }, 30_000);

  it("resolves the current active Run through app wiring for tainted CONNECT passthrough", async () => {
    const httpsTarget = await startHttpsTarget("localhost");
    targets.push(httpsTarget);
    const gateway = new ScriptedLlmGateway();
    harness = await createHarness(temp, {
      gateway,
      configureModel: true,
    });
    const gate = deferred<void>();
    gateway.enqueue(
      streamText(["Working in the browser…"], { waitBeforeFinish: gate.promise }),
    );
    const messageResponse = await fetch(
      `${harness.server.url}/api/threads/main/messages`,
      {
        method: "POST",
        headers: { cookie: harness.cookie, "content-type": "application/json" },
        body: JSON.stringify({ content: "Keep working while I check egress" }),
      },
    );
    expect(messageResponse.status).toBe(201);
    const sent = await readJson<SendMessageResponse>(messageResponse);
    await waitUntil(async () => {
      const response = await fetch(
        `${harness.server.url}/api/runs/${sent.run.id}`,
        { headers: { cookie: harness!.cookie } },
      );
      const run = await readJson<{ status: string }>(response);
      return run.status === "running" ? true : null;
    }, 5_000);
    harness.cp.sentinel.markRunTainted(sent.run.id, "private_memory");

    const passthroughResponse = await fetch(
      `${harness.server.url}/api/sentinel/passthrough`,
      {
        method: "POST",
        headers: { cookie: harness.cookie, "content-type": "application/json" },
        body: JSON.stringify({ domain: "localhost" }),
      },
    );
    expect(passthroughResponse.status).toBe(201);

    const connectPromise = sendHttpsViaProxy({
      proxyPort: harness.proxyPort,
      targetHost: "localhost",
      targetPort: httpsTarget.port,
      path: "/passthrough-tainted",
      browser: true,
      ca: httpsTarget.ca.certPem,
    });
    const connectApproval = await waitUntil(async () => {
      const pending = await listApprovals(harness!);
      return pending.approvals.find(
        (approval) => approval.method === "CONNECT" && approval.target === "localhost",
      );
    });
    expect(connectApproval.runId).toBe(sent.run.id);
    const connectAudit = await listAudit(harness, `?runId=${sent.run.id}`);
    expect(connectAudit.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          runId: sent.run.id,
          decision: "ask",
          method: "CONNECT",
          target: "localhost",
          reasonCode: "tainted_egress_requires_approval",
        }),
      ]),
    );
    await decideApproval(harness, connectApproval.id, {
      action: "approve",
      scope: "once",
    });
    const connectResult = await connectPromise;
    expect(connectResult.connectStatus).toBe(200);
    expect(connectResult.response?.status).toBe(200);
    expect(httpsTarget.requests).toHaveLength(1);
    expect(httpsTarget.requests[0]?.url).toBe("/passthrough-tainted");

    gate.resolve();
  }, 30_000);

  it("supports edit_approve on a run-bound SentinelProxy approval without throwing TOOL_UNAVAILABLE", async () => {
    const target = await startHttpTarget();
    targets.push(target);
    const gateway = new ScriptedLlmGateway();
    harness = await createHarness(temp, {
      gateway,
      configureModel: true,
    });
    const gate = deferred<void>();
    gateway.enqueue(
      streamText(["Checking external endpoint…"], {
        waitBeforeFinish: gate.promise,
      }),
    );
    const messageResponse = await fetch(
      `${harness.server.url}/api/threads/main/messages`,
      {
        method: "POST",
        headers: { cookie: harness.cookie, "content-type": "application/json" },
        body: JSON.stringify({ content: "Hold run open for proxy edit_approve" }),
      },
    );
    expect(messageResponse.status).toBe(201);
    const sent = await readJson<SendMessageResponse>(messageResponse);
    await waitUntil(async () => {
      const response = await fetch(
        `${harness.server.url}/api/runs/${sent.run.id}`,
        { headers: { cookie: harness!.cookie } },
      );
      const run = await readJson<{ status: string }>(response);
      return run.status === "running" ? true : null;
    }, 5_000);
    harness.cp.sentinel.markRunTainted(sent.run.id, "private_memory");

    const proxyPromise = sendHttpViaProxy({
      proxyPort: harness.proxyPort,
      url: `http://127.0.0.1:${target.port}/original-path`,
      browser: true,
    });
    const approval = await waitUntil(async () => {
      const pending = await listApprovals(harness!);
      return pending.approvals.find(
        (item) =>
          item.runId === sent.run.id &&
          item.actionKind === "http" &&
          item.path === "/original-path",
      );
    });
    const decided = await decideApproval(harness, approval.id, {
      action: "edit_approve",
      scope: "once",
      params: {
        url: `http://127.0.0.1:${target.port}/edited-path`,
        method: "GET",
      },
    });
    expect(decided.approval.status).toBe("edited");

    const proxied = await proxyPromise;
    expect(proxied.status).toBe(200);
    expect(target.requests).toHaveLength(1);
    expect(target.requests[0]?.url).toBe("/edited-path");

    gate.resolve();
  }, 30_000);
});
