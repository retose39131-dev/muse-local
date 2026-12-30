import { X509Certificate } from "node:crypto";
import { statSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import path from "node:path";
import tls from "node:tls";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  ApprovalListResponse,
  ApprovalResponse,
  AuditLogListResponse,
  StandInTokenListResponse,
  StandInTokenResponse,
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

interface RecordedRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

interface TargetServer {
  port: number;
  requests: RecordedRequest[];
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
  const requests: RecordedRequest[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      requests.push({
        method: req.method ?? "",
        url: req.url ?? "",
        headers: req.headers,
        body,
      });
      const payload = JSON.stringify({
        ok: true,
        method: req.method,
        url: req.url,
        authorization: req.headers.authorization ?? null,
        body,
      });
      res.writeHead(200, {
        "content-type": "application/json; charset=utf-8",
        "content-length": String(Buffer.byteLength(payload)),
      });
      res.end(payload);
    });
  });
  const port = await listen(server);
  return {
    port,
    requests,
    close: () => closeServer(server),
  };
}

interface HttpsTarget extends TargetServer {
  ca: InternalCertificateAuthority;
  leafCertPem: string;
}

async function startHttpsTarget(hostname = "localhost"): Promise<HttpsTarget> {
  const requests: RecordedRequest[] = [];
  const ca = InternalCertificateAuthority.createEphemeral();
  const leaf = ca.issueCertificate(hostname);
  const server = https.createServer(
    { key: leaf.keyPem, cert: leaf.certPem },
    (req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        requests.push({
          method: req.method ?? "",
          url: req.url ?? "",
          headers: req.headers,
          body,
        });
        const payload = JSON.stringify({
          ok: true,
          secure: true,
          method: req.method,
          url: req.url,
          body,
        });
        res.writeHead(200, {
          "content-type": "application/json; charset=utf-8",
          "content-length": String(Buffer.byteLength(payload)),
        });
        res.end(payload);
      });
    },
  );
  const port = await listen(server);
  return {
    port,
    requests,
    ca,
    leafCertPem: leaf.certPem,
    close: () => closeServer(server),
  };
}

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  proxyHost: string;
  proxyPort: number;
}

async function createHarness(
  temp: TempDir,
  options: {
    sentinelUpstreamTls?: { ca?: string | Buffer | Array<string | Buffer>; rejectUnauthorized?: boolean };
  } = {},
): Promise<Harness> {
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    approvalSweepIntervalMs: 0,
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
  const address = await cp.sentinelProxy.listen(0, "127.0.0.1");
  return {
    cp,
    server,
    cookie,
    proxyHost: address.host,
    proxyPort: address.port,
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
  timeoutMs = 5_000,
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

const BROWSER_HEADERS = {
  "user-agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "sec-fetch-mode": "navigate",
  "sec-fetch-site": "none",
};

interface SimpleHttpResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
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
            headers: res.headers,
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
  const statusLine = headerLines[0] ?? "";
  const match = /^HTTP\/1\.[01] (\d{3})/.exec(statusLine);
  if (!match) return null;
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
  return { status: Number(match[1]), headers, body };
}

function openConnectTunnel(input: {
  proxyPort: number;
  connectTarget: string;
  ca: string;
  servername?: string;
  browser?: boolean;
}): Promise<
  | { ok: true; tlsSocket: tls.TLSSocket; peerFingerprint: string }
  | { ok: false; status: number; body: string }
> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(input.proxyPort, "127.0.0.1");
    let settled = false;
    let buffer = Buffer.alloc(0);
    const headers: string[] = [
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
    socket.on("connect", () => {
      socket.write(`${headers.join("\r\n")}\r\n\r\n`);
    });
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
        const parse = () => {
          const parsed = parseRawHttpResponse(buffer.toString("utf8"));
          if (parsed) {
            settled = true;
            socket.destroy();
            resolve({ ok: false, status: parsed.status, body: parsed.body });
          }
        };
        parse();
        socket.on("end", () => {
          if (settled) return;
          const parsed = parseRawHttpResponse(buffer.toString("utf8"));
          settled = true;
          resolve({
            ok: false,
            status,
            body: parsed?.body ?? buffer.toString("utf8"),
          });
        });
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
        () => {
          const peer = tlsSocket.getPeerCertificate();
          resolve({
            ok: true,
            tlsSocket,
            peerFingerprint: String(peer.fingerprint256 ?? ""),
          });
        },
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
  body?: string;
  browser?: boolean;
  ca: string;
}): Promise<{
  connectStatus: number;
  response?: SimpleHttpResponse;
  peerFingerprint?: string;
}> {
  const tunnel = await openConnectTunnel({
    proxyPort: input.proxyPort,
    connectTarget: `${input.targetHost}:${input.targetPort}`,
    ca: input.ca,
    servername: net.isIP(input.targetHost) === 0 ? input.targetHost : undefined,
    browser: input.browser,
  });
  if (!tunnel.ok) {
    return { connectStatus: tunnel.status };
  }
  const { tlsSocket } = tunnel;
  const method = input.method ?? "GET";
  const body = input.body ?? "";
  const headerLines = [
    `${method} ${input.path} HTTP/1.1`,
    `Host: ${input.targetHost}:${input.targetPort}`,
    "Connection: close",
    ...(body.length > 0 || ["POST", "PUT", "PATCH"].includes(method)
      ? [`Content-Length: ${Buffer.byteLength(body)}`]
      : []),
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
      resolve({
        connectStatus: 200,
        response: parsed,
        peerFingerprint: tunnel.peerFingerprint,
      });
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
    tlsSocket.write(`${headerLines.join("\r\n")}\r\n\r\n${body}`);
  });
}

async function listApprovals(
  harness: Harness,
  query = "",
): Promise<ApprovalListResponse> {
  const response = await fetch(
    `${harness.server.url}/api/approvals${query}`,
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
      headers: {
        cookie: harness.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
  expect(response.status).toBe(200);
  return readJson<ApprovalResponse>(response);
}

async function listAudit(harness: Harness, query = ""): Promise<AuditLogListResponse> {
  const response = await fetch(
    `${harness.server.url}/api/sentinel/audit${query}`,
    { headers: { cookie: harness.cookie } },
  );
  expect(response.status).toBe(200);
  return readJson<AuditLogListResponse>(response);
}

describe("Sentinel internal CA, HTTPS intercept proxy, passthrough and Stand-in Tokens", () => {
  let temp: TempDir;
  let harness: Harness | null = null;
  const targets: Array<{ close: () => Promise<void> }> = [];

  beforeEach(async () => {
    temp = await createTempDir("sentinel-proxy");
  });

  afterEach(async () => {
    while (targets.length > 0) {
      await targets.pop()!.close();
    }
    await destroyHarness(harness);
    harness = null;
    await temp.cleanup();
  });

  it("generates and persists an internal CA while keeping the private key in the Control Plane", async () => {
    harness = await createHarness(temp);
    const ca = harness.cp.ca;
    expect(ca.certPath).toBeTruthy();
    expect(ca.keyPath).toBeTruthy();
    expect(ca.certPem).toContain("BEGIN CERTIFICATE");
    expect(ca.certPem).not.toContain("PRIVATE KEY");
    const certStat = statSync(ca.certPath!);
    const keyStat = statSync(ca.keyPath!);
    expect(certStat.isFile()).toBe(true);
    expect(keyStat.isFile()).toBe(true);
    expect(keyStat.mode & 0o777).toBe(0o600);

    const reloaded = InternalCertificateAuthority.loadOrCreate(path.dirname(ca.certPath!));
    expect(reloaded.certPem).toBe(ca.certPem);
    const leaf = ca.issueCertificate("localhost");
    const caX509 = new X509Certificate(ca.certPem);
    const leafX509 = new X509Certificate(leaf.certPem);
    expect(leafX509.verify(caX509.publicKey)).toBe(true);
    expect(leafX509.subjectAltName).toContain("DNS:localhost");
    expect(caX509.ca).toBe(true);
  });

  it("allows browser GET, triggers Approval for writes and script outbound HTTP, and audits every decision", async () => {
    harness = await createHarness(temp);
    const target = await startHttpTarget();
    targets.push(target);
    const url = `http://127.0.0.1:${target.port}`;

    const browserGet = await sendHttpViaProxy({
      proxyPort: harness.proxyPort,
      url: `${url}/read`,
      browser: true,
    });
    expect(browserGet.status).toBe(200);
    expect(target.requests).toHaveLength(1);
    expect(target.requests[0]?.method).toBe("GET");

    const scriptGetPromise = sendHttpViaProxy({
      proxyPort: harness.proxyPort,
      url: `${url}/script-read`,
    });
    const scriptApproval = await waitUntil(async () => {
      const pending = await listApprovals(harness!, "?status=pending");
      return pending.approvals.find((approval) => approval.path === "/script-read");
    });
    expect(scriptApproval).toMatchObject({
      runId: null,
      threadId: null,
      toolName: "sentinel_proxy",
      actionKind: "http",
      target: "127.0.0.1",
      method: "GET",
      path: "/script-read",
    });
    expect(target.requests).toHaveLength(1);
    await decideApproval(harness, scriptApproval.id, {
      action: "deny",
      feedback: "Scripts need explicit domain policy",
    });
    const scriptDenied = await scriptGetPromise;
    expect(scriptDenied.status).toBe(403);
    expect(scriptDenied.body).toContain("Scripts need explicit domain policy");
    expect(target.requests).toHaveLength(1);

    const browserPostPromise = sendHttpViaProxy({
      proxyPort: harness.proxyPort,
      url: `${url}/submit`,
      method: "POST",
      body: JSON.stringify({ message: "hello" }),
      headers: { "content-type": "application/json" },
      browser: true,
    });
    const postApproval = await waitUntil(async () => {
      const pending = await listApprovals(harness!, "?status=pending");
      return pending.approvals.find((approval) => approval.path === "/submit");
    });
    expect(postApproval).toMatchObject({
      actionKind: "http",
      target: "127.0.0.1",
      method: "POST",
      path: "/submit",
    });
    expect(postApproval.params).toMatchObject({
      url: `${url}/submit`,
      method: "POST",
      body: JSON.stringify({ message: "hello" }),
    });
    expect(target.requests).toHaveLength(1);
    const decided = await decideApproval(harness, postApproval.id, {
      action: "approve",
      remember: false,
    });
    expect(decided.approval.status).toBe("approved");
    const browserPost = await browserPostPromise;
    expect(browserPost.status).toBe(200);
    expect(target.requests).toHaveLength(2);
    expect(target.requests[1]).toMatchObject({
      method: "POST",
      url: "/submit",
      body: JSON.stringify({ message: "hello" }),
    });
    expect(JSON.parse(browserPost.body)).toMatchObject({
      ok: true,
      method: "POST",
    });

    const audit = await listAudit(harness);
    const allowEntry = audit.entries.find(
      (entry) => entry.method === "GET" && entry.path === "/read",
    );
    expect(allowEntry).toMatchObject({
      decision: "allow",
      actionKind: "http",
      target: "127.0.0.1",
      source: "default",
    });
    const askEntry = audit.entries.find(
      (entry) => entry.path === "/submit" && entry.method === "POST",
    );
    expect(askEntry).toMatchObject({
      decision: "ask",
      approvalId: postApproval.id,
      approvalStatus: "approved",
    });
    const deniedEntry = audit.entries.find(
      (entry) => entry.path === "/script-read",
    );
    expect(deniedEntry).toMatchObject({
      decision: "ask",
      approvalId: scriptApproval.id,
      approvalStatus: "denied",
      approvalFeedback: "Scripts need explicit domain policy",
    });
  });

  it("decrypts HTTPS with the internal CA, trusts it at the client, and triggers Approval for HTTPS writes", async () => {
    const httpsTarget = await startHttpsTarget("localhost");
    targets.push(httpsTarget);
    harness = await createHarness(temp, {
      sentinelUpstreamTls: { ca: httpsTarget.ca.certPem, rejectUnauthorized: true },
    });

    const browserGet = await sendHttpsViaProxy({
      proxyPort: harness.proxyPort,
      targetHost: "localhost",
      targetPort: httpsTarget.port,
      path: "/secure?q=1",
      browser: true,
      ca: harness.cp.ca.certPem,
    });
    expect(browserGet.connectStatus).toBe(200);
    expect(browserGet.response?.status).toBe(200);
    expect(httpsTarget.requests).toHaveLength(1);
    expect(httpsTarget.requests[0]).toMatchObject({
      method: "GET",
      url: "/secure?q=1",
    });
    const expectedLeaf = new X509Certificate(httpsTarget.leafCertPem);
    expect(browserGet.peerFingerprint).not.toBe(expectedLeaf.fingerprint256);

    const postPromise = sendHttpsViaProxy({
      proxyPort: harness.proxyPort,
      targetHost: "localhost",
      targetPort: httpsTarget.port,
      path: "/secure-submit",
      method: "POST",
      body: "secret=42",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      browser: true,
      ca: harness.cp.ca.certPem,
    });
    const postApproval = await waitUntil(async () => {
      const pending = await listApprovals(harness!, "?status=pending");
      return pending.approvals.find(
        (approval) => approval.path === "/secure-submit",
      );
    });
    expect(postApproval).toMatchObject({
      target: "localhost",
      method: "POST",
      path: "/secure-submit",
    });
    expect(httpsTarget.requests).toHaveLength(1);
    await decideApproval(harness, postApproval.id, {
      action: "approve",
      remember: false,
    });
    const postResult = await postPromise;
    expect(postResult.response?.status).toBe(200);
    expect(httpsTarget.requests).toHaveLength(2);
    expect(httpsTarget.requests[1]).toMatchObject({
      method: "POST",
      body: "secret=42",
    });

    const scriptGetPromise = sendHttpsViaProxy({
      proxyPort: harness.proxyPort,
      targetHost: "localhost",
      targetPort: httpsTarget.port,
      path: "/script-https",
      ca: harness.cp.ca.certPem,
    });
    const scriptApproval = await waitUntil(async () => {
      const pending = await listApprovals(harness!, "?status=pending");
      return pending.approvals.find(
        (approval) => approval.path === "/script-https",
      );
    });
    await decideApproval(harness, scriptApproval.id, {
      action: "approve",
      remember: true,
    });
    const scriptResult = await scriptGetPromise;
    expect(scriptResult.response?.status).toBe(200);
    expect(httpsTarget.requests).toHaveLength(3);

    const audit = await listAudit(harness);
    const getEntry = audit.entries.find(
      (entry) => entry.path === "/secure" && entry.method === "GET",
    );
    expect(getEntry).toMatchObject({
      decision: "allow",
      target: "localhost",
    });
    const askEntry = audit.entries.find(
      (entry) => entry.path === "/secure-submit",
    );
    expect(askEntry).toMatchObject({
      decision: "ask",
      approvalId: postApproval.id,
      approvalStatus: "approved",
    });
    const policiesResponse = await fetch(
      `${harness.server.url}/api/sentinel/policies`,
      { headers: { cookie: harness.cookie } },
    );
    const policies = await readJson<{ policies: Array<{ host: string | null; effect: string }> }>(
      policiesResponse,
    );
    expect(
      policies.policies.some(
        (policy) => policy.host === "localhost" && policy.effect === "allow",
      ),
    ).toBe(true);
  });

  it("honors Passthrough domains with domain-level Allow/Ask/Deny decisions and no TLS interception", async () => {
    const httpsTarget = await startHttpsTarget("localhost");
    targets.push(httpsTarget);
    harness = await createHarness(temp, {
      sentinelUpstreamTls: { ca: httpsTarget.ca.certPem, rejectUnauthorized: true },
    });

    const passthroughResponse = await fetch(
      `${harness.server.url}/api/sentinel/passthrough`,
      {
        method: "POST",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          domain: "localhost",
          description: "Pinned local test domain",
        }),
      },
    );
    expect(passthroughResponse.status).toBe(201);
    const listResponse = await fetch(
      `${harness.server.url}/api/sentinel/passthrough`,
      { headers: { cookie: harness.cookie } },
    );
    const listBody = await readJson<{ passthroughDomains: Array<{ domain: string }> }>(
      listResponse,
    );
    expect(listBody.passthroughDomains.map((item) => item.domain)).toContain(
      "localhost",
    );

    const trustedOriginal = await sendHttpsViaProxy({
      proxyPort: harness.proxyPort,
      targetHost: "localhost",
      targetPort: httpsTarget.port,
      path: "/passthrough-allow",
      browser: true,
      ca: httpsTarget.ca.certPem,
    });
    expect(trustedOriginal.connectStatus).toBe(200);
    expect(trustedOriginal.response?.status).toBe(200);
    expect(trustedOriginal.peerFingerprint).toBe(
      new X509Certificate(httpsTarget.leafCertPem).fingerprint256,
    );
    expect(httpsTarget.requests).toHaveLength(1);

    const askPolicyResponse = await fetch(
      `${harness.server.url}/api/sentinel/policies`,
      {
        method: "POST",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "Ask passthrough localhost",
          effect: "ask",
          host: "localhost",
        }),
      },
    );
    expect(askPolicyResponse.status).toBe(201);
    const askPolicy = await readJson<{ policy: { id: string } }>(askPolicyResponse);

    const pendingConnect = sendHttpsViaProxy({
      proxyPort: harness.proxyPort,
      targetHost: "localhost",
      targetPort: httpsTarget.port,
      path: "/passthrough-ask",
      browser: true,
      ca: httpsTarget.ca.certPem,
    });
    const connectApproval = await waitUntil(async () => {
      const pending = await listApprovals(harness!, "?status=pending");
      return pending.approvals.find(
        (approval) => approval.method === "CONNECT" && approval.target === "localhost",
      );
    });
    expect(connectApproval.params).toMatchObject({
      method: "CONNECT",
      passthrough: true,
    });
    expect(httpsTarget.requests).toHaveLength(1);
    await decideApproval(harness, connectApproval.id, {
      action: "approve",
      remember: false,
    });
    const askResult = await pendingConnect;
    expect(askResult.connectStatus).toBe(200);
    expect(askResult.response?.status).toBe(200);
    expect(httpsTarget.requests).toHaveLength(2);

    const denyResponse = await fetch(
      `${harness.server.url}/api/sentinel/policies/${askPolicy.policy.id}`,
      {
        method: "PUT",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ effect: "deny", name: "Deny passthrough localhost" }),
      },
    );
    expect(denyResponse.status).toBe(200);
    const deniedConnect = await sendHttpsViaProxy({
      proxyPort: harness.proxyPort,
      targetHost: "localhost",
      targetPort: httpsTarget.port,
      path: "/passthrough-deny",
      browser: true,
      ca: httpsTarget.ca.certPem,
    });
    expect(deniedConnect.connectStatus).toBe(403);
    expect(httpsTarget.requests).toHaveLength(2);

    const audit = await listAudit(harness);
    const passthroughEntries = audit.entries.filter(
      (entry) => entry.method === "CONNECT" && entry.target === "localhost",
    );
    expect(passthroughEntries.map((entry) => entry.decision).sort()).toEqual([
      "allow",
      "ask",
      "deny",
    ]);
    expect(
      passthroughEntries.every((entry) => entry.params.passthrough === true),
    ).toBe(true);
  });

  it("substitutes Stand-in Tokens outside the Sandbox and hard-rejects cross-domain leakage with a high-risk audit", async () => {
    harness = await createHarness(temp);
    const target = await startHttpTarget();
    targets.push(target);
    const realSecret = "ghp_real_secret_value_12345";
    harness.cp.vault.putSecret("connector", "github_token", realSecret);

    const createResponse = await fetch(
      `${harness.server.url}/api/sentinel/standin-tokens`,
      {
        method: "POST",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          label: "GitHub token",
          allowedHosts: ["localhost"],
          allowedMethods: ["GET", "POST"],
          vaultScope: "connector",
          vaultName: "github_token",
        }),
      },
    );
    expect(createResponse.status).toBe(201);
    const created = await readJson<StandInTokenResponse>(createResponse);
    const standinToken = created.standInToken.token;
    expect(standinToken.startsWith("muse_st_")).toBe(true);

    const listResponse = await fetch(
      `${harness.server.url}/api/sentinel/standin-tokens`,
      { headers: { cookie: harness.cookie } },
    );
    expect(listResponse.status).toBe(200);
    const listed = await readJson<StandInTokenListResponse>(listResponse);
    expect(listed.standInTokens).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain(standinToken);
    expect(JSON.stringify(listed)).not.toContain(realSecret);

    const stored = harness.cp.sqlite
      .prepare("SELECT token_hash, label FROM sentinel_standin_tokens")
      .get() as { token_hash: string; label: string };
    expect(stored.token_hash).not.toBe(standinToken);
    expect(stored.token_hash).toHaveLength(64);
    expect(stored.token_hash).not.toContain(realSecret);

    const allowed = await sendHttpViaProxy({
      proxyPort: harness.proxyPort,
      url: `http://localhost:${target.port}/api/user`,
      headers: { authorization: `Bearer ${standinToken}` },
      browser: true,
    });
    expect(allowed.status).toBe(200);
    expect(target.requests).toHaveLength(1);
    expect(target.requests[0]?.headers.authorization).toBe(
      `Bearer ${realSecret}`,
    );
    expect(target.requests[0]?.headers.authorization).not.toContain(
      "muse_st_",
    );

    const auditAfterAllowed = await listAudit(harness);
    const auditJsonBefore = JSON.stringify(auditAfterAllowed);
    expect(auditJsonBefore).not.toContain(realSecret);
    expect(auditJsonBefore).not.toContain(standinToken);

    const scriptPostPromise = sendHttpViaProxy({
      proxyPort: harness.proxyPort,
      url: `http://localhost:${target.port}/api/post`,
      method: "POST",
      body: "payload=1",
      headers: {
        authorization: `Bearer ${standinToken}`,
        "content-type": "application/x-www-form-urlencoded",
      },
    });
    const postApproval = await waitUntil(async () => {
      const pending = await listApprovals(harness!, "?status=pending");
      return pending.approvals.find((approval) => approval.path === "/api/post");
    });
    expect(JSON.stringify(postApproval.params)).toContain(
      "Bearer [stand-in-token]",
    );
    expect(JSON.stringify(postApproval.params)).not.toContain(standinToken);
    expect(JSON.stringify(postApproval.params)).not.toContain(realSecret);
    expect(target.requests).toHaveLength(1);
    await decideApproval(harness, postApproval.id, {
      action: "approve",
      remember: false,
    });
    const scriptPost = await scriptPostPromise;
    expect(scriptPost.status).toBe(200);
    expect(target.requests).toHaveLength(2);
    expect(target.requests[1]?.headers.authorization).toBe(
      `Bearer ${realSecret}`,
    );

    const leakAttempt = await sendHttpViaProxy({
      proxyPort: harness.proxyPort,
      url: `http://127.0.0.1:${target.port}/steal`,
      headers: { authorization: `Bearer ${standinToken}` },
      browser: true,
    });
    expect(leakAttempt.status).toBe(403);
    expect(leakAttempt.body).toMatch(/High-risk security event/i);
    expect(target.requests).toHaveLength(2);

    const unknownToken = `muse_st_${"x".repeat(32)}`;
    const unknownAttempt = await sendHttpViaProxy({
      proxyPort: harness.proxyPort,
      url: `http://localhost:${target.port}/unknown`,
      headers: { authorization: `Bearer ${unknownToken}` },
      browser: true,
    });
    expect(unknownAttempt.status).toBe(403);
    expect(target.requests).toHaveLength(2);

    const unboundMethod = await sendHttpViaProxy({
      proxyPort: harness.proxyPort,
      url: `http://localhost:${target.port}/delete`,
      method: "DELETE",
      headers: { authorization: `Bearer ${standinToken}` },
      browser: true,
    });
    expect(unboundMethod.status).toBe(403);
    expect(target.requests).toHaveLength(2);

    const audit = await listAudit(harness);
    const leakEntry = audit.entries.find(
      (entry) => entry.target === "127.0.0.1" && entry.path === "/steal",
    );
    expect(leakEntry).toMatchObject({
      decision: "deny",
      source: "security",
      method: "GET",
      path: "/steal",
      policyName: "Stand-in Token binding",
    });
    expect(leakEntry?.reason).toMatch(/High-risk security event/i);
    expect(leakEntry?.params.security).toMatchObject({
      severity: "high",
      event: "standin_token_binding_violation",
      reason: "cross_domain_leak_attempt",
      host: "127.0.0.1",
      tokenLabel: "GitHub token",
      boundHosts: ["localhost"],
    });
    const methodEntry = audit.entries.find(
      (entry) => entry.path === "/delete" && entry.method === "DELETE",
    );
    expect(methodEntry).toMatchObject({
      decision: "deny",
      source: "security",
    });
    expect(methodEntry?.params.security).toMatchObject({
      severity: "high",
      reason: "unbound_method",
    });
    const auditJson = JSON.stringify(audit);
    expect(auditJson).not.toContain(realSecret);
    expect(auditJson).not.toContain(standinToken);
  });
});
