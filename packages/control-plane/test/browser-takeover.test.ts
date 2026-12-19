import { once } from "node:events";
import { mkdir, stat } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WebSocket, { WebSocketServer } from "ws";
import { createSandboxRuntime, type SandboxRuntime } from "@muse/sandbox";
import type {
  ApprovalListResponse,
  AuditLogListResponse,
  BrowserReleaseResponse,
  BrowserStateResponse,
  BrowserTakeoverResponse,
  MainChatStateResponse,
  RealtimeServerEvent,
  SendMessageResponse,
} from "@muse/shared";
import { attachControlPlaneWebSocket, createControlPlane, type ControlPlane } from "../src/app.js";
import { InternalCertificateAuthority } from "../src/sentinel/certificate-authority.js";
import { SandboxRpcError } from "../src/sandbox/client.js";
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
import { connectRealtime } from "./ws-helpers.js";

interface TargetRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

interface LocalTarget {
  port: number;
  url: string;
  requests: TargetRequest[];
  close: () => Promise<void>;
}

function listen(server: http.Server | https.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("No port"));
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

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      const port = address.port;
      server.close(() => resolve(port));
    });
  });
}

async function startHttpTarget(): Promise<LocalTarget> {
  const requests: TargetRequest[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      const url = req.url ?? "/";
      if (url === "/favicon.ico") {
        res.writeHead(204);
        res.end();
        return;
      }
      requests.push({
        method: req.method ?? "",
        url,
        headers: req.headers,
        body,
      });
      if (url === "/submit" && (req.method ?? "").toUpperCase() === "POST") {
        const html = `<!doctype html><html><head><title>Submitted</title></head><body>Received: ${body}</body></html>`;
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(html);
        return;
      }
      if (url === "/page") {
        const html = [
          "<!doctype html><html><head><title>Target Page</title></head><body>",
          "<h1>Welcome target</h1>",
          '<form action="/submit" method="POST">',
          '<input id="q" name="q" />',
          '<button id="submit" type="submit">Send</button>',
          "</form></body></html>",
        ].join("");
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(html);
        return;
      }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(
        "<!doctype html><html><head><title>Generic Target</title></head><body>ok</body></html>",
      );
    });
  });
  const port = await listen(server);
  return {
    port,
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => closeServer(server),
  };
}

interface HttpsTarget extends LocalTarget {
  ca: InternalCertificateAuthority;
}

async function startHttpsTarget(): Promise<HttpsTarget> {
  const requests: TargetRequest[] = [];
  const ca = InternalCertificateAuthority.createEphemeral();
  const leaf = ca.issueCertificate("127.0.0.1");
  const server = https.createServer(
    { key: leaf.keyPem, cert: leaf.certPem },
    (req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const url = req.url ?? "/";
        if (url === "/favicon.ico") {
          res.writeHead(204);
          res.end();
          return;
        }
        requests.push({
          method: req.method ?? "",
          url,
          headers: req.headers,
          body: Buffer.concat(chunks).toString("utf8"),
        });
        const html =
          "<!doctype html><html><head><title>Secure Target</title></head><body>secure content</body></html>";
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(html);
      });
    },
  );
  const port = await listen(server);
  return {
    port,
    url: `https://127.0.0.1:${port}`,
    requests,
    ca,
    close: () => closeServer(server),
  };
}

async function startServerOnPort(
  app: ReturnType<typeof createControlPlane>["app"] | SandboxRuntime["app"],
  port: number,
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port });
  if (!server.listening) await once(server, "listening");
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  sandboxRuntime: SandboxRuntime;
  sandboxServer: { url: string; close: () => Promise<void> };
  cookie: string;
  gateway: ScriptedLlmGateway;
  httpTarget: LocalTarget;
  httpsTarget: HttpsTarget;
  workspaceRoot: string;
}

async function createHarness(
  temp: TempDir,
  gateway: ScriptedLlmGateway,
): Promise<Harness> {
  const httpTarget = await startHttpTarget();
  const httpsTarget = await startHttpsTarget();
  const sandboxPort = await freePort();
  const workspaceRoot = path.join(temp.dir, "workspace");
  const profileDir = path.join(temp.dir, "browser-profile");
  await mkdir(workspaceRoot, { recursive: true });

  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: `http://127.0.0.1:${sandboxPort}`,
    llmGateway: gateway,
    approvalSweepIntervalMs: 0,
    sentinelUpstreamTls: { ca: httpsTarget.ca.certPem },
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const cookie = sessionCookieFrom(setup);
  const key = await fetch(
    `${server.url}/api/settings/models/providers/anthropic`,
    {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ apiKey: "sk-ant-browser-test" }),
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

  const proxyAddress = await cp.sentinelProxy.listen(0, "127.0.0.1");
  const sandboxRuntime = createSandboxRuntime({
    workspaceRoot,
    browserProfileDir: profileDir,
    browserOptions: {
      headless: true,
      proxyServer: `http://127.0.0.1:${proxyAddress.port}`,
      proxyBypassList: "<-loopback>",
      ignoreHttpsErrors: true,
      defaultTimeoutMs: 15_000,
    },
  });
  const sandboxServer = await startServerOnPort(
    sandboxRuntime.app,
    sandboxPort,
  );
  return {
    cp,
    server,
    sandboxRuntime,
    sandboxServer,
    cookie,
    gateway,
    httpTarget,
    httpsTarget,
    workspaceRoot,
  };
}

async function destroyHarness(harness: Harness | null): Promise<void> {
  if (!harness) return;
  await harness.sandboxRuntime.close();
  await harness.sandboxServer.close();
  await harness.cp.sentinelProxy.close();
  await harness.server.close();
  harness.cp.close();
  await harness.httpTarget.close();
  await harness.httpsTarget.close();
}

async function waitUntil<T>(
  check: () => Promise<T | null | undefined | false> | T | null | undefined | false,
  timeoutMs = 15_000,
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
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for condition: ${String(last ?? "")}`);
}

async function sendMessage(
  harness: Harness,
  content: string,
): Promise<SendMessageResponse> {
  const response = await fetch(
    `${harness.server.url}/api/threads/main/messages`,
    {
      method: "POST",
      headers: { cookie: harness.cookie, "content-type": "application/json" },
      body: JSON.stringify({ content }),
    },
  );
  expect(response.status).toBe(201);
  return readJson<SendMessageResponse>(response);
}

async function threadState(harness: Harness): Promise<MainChatStateResponse> {
  const response = await fetch(`${harness.server.url}/api/threads/main`, {
    headers: { cookie: harness.cookie },
  });
  expect(response.status).toBe(200);
  return readJson<MainChatStateResponse>(response);
}

async function browserState(harness: Harness): Promise<BrowserStateResponse> {
  const response = await fetch(`${harness.server.url}/api/browser/state`, {
    headers: { cookie: harness.cookie },
  });
  expect(response.status).toBe(200);
  return readJson<BrowserStateResponse>(response);
}

async function approvePending(
  harness: Harness,
  predicate: (approval: ApprovalListResponse["approvals"][number]) => boolean,
): Promise<ApprovalListResponse["approvals"][number]> {
  const approval = await waitUntil(async () => {
    const response = await fetch(
      `${harness.server.url}/api/approvals?status=pending`,
      { headers: { cookie: harness.cookie } },
    );
    const body = await readJson<ApprovalListResponse>(response);
    return body.approvals.find(predicate);
  });
  const decision = await fetch(
    `${harness.server.url}/api/approvals/${approval.id}/decision`,
    {
      method: "POST",
      headers: { cookie: harness.cookie, "content-type": "application/json" },
      body: JSON.stringify({ action: "approve" }),
    },
  );
  expect(decision.status).toBe(200);
  return approval;
}

describe("Sandbox browser tools, Sentinel proxy and Owner Takeover", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("browser-takeover");
  });

  afterEach(async () => {
    await destroyHarness(harness);
    harness = null;
    await temp.cleanup();
  });

  it("runs browser navigation and form submission through Sentinel with GET allow, POST approval and audit", async () => {
    const gateway = new ScriptedLlmGateway();
    harness = await createHarness(temp, gateway);
    gateway.enqueue(
      streamToolCalls(
        [
          {
            id: "call-nav",
            name: "browser_navigate",
            input: { url: `${harness.httpTarget.url}/page` },
          },
          {
            id: "call-fill",
            name: "browser_fill",
            input: { selector: "#q", value: "hello muse" },
          },
          {
            id: "call-click",
            name: "browser_click",
            input: { selector: "#submit" },
          },
          {
            id: "call-shot",
            name: "browser_screenshot",
            input: { path: "screenshots/control.png" },
          },
        ],
        { usage: { inputTokens: 20, outputTokens: 10 } },
      ),
    );
    gateway.enqueue(
      streamText(["Finished browsing the target."]),
    );
    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      const sent = await sendMessage(harness, "Browse the local page and submit");
      // The persisted browser permission matrix defaults "Submit forms" to Ask.
      await approvePending(
        harness,
        (item) =>
          item.toolName === "browser_fill" && item.actionKind === "tool",
      );
      const approval = await approvePending(
        harness,
        (item) =>
          item.toolName === "sentinel_proxy" &&
          item.actionKind === "http" &&
          item.method === "POST" &&
          item.path === "/submit",
      );
      expect(approval.target).toBe("127.0.0.1");
      expect(approval.params).toMatchObject({
        method: "POST",
        client: "browser",
      });

      const completed = await socket.waitFor(
        (event): event is Extract<RealtimeServerEvent, { type: "run.updated" }> =>
          event.type === "run.updated" &&
          event.run.id === sent.run.id &&
          event.run.status === "completed",
      );
      expect(completed.run.status).toBe("completed");

      const state = await threadState(harness);
      expect(state.latestRun?.status).toBe("completed");
      const toolSteps = state.latestRun?.steps.filter(
        (step) => step.kind === "tool",
      );
      expect(toolSteps?.map((step) => step.toolName)).toEqual([
        "browser_navigate",
        "browser_fill",
        "browser_click",
        "browser_screenshot",
      ]);
      expect(toolSteps?.every((step) => step.status === "completed")).toBe(true);
      expect(toolSteps?.at(-1)?.output).toContain("screenshots/control.png");
      expect((await stat(path.join(harness.workspaceRoot, "screenshots/control.png"))).size).toBeGreaterThan(100);

      expect(harness.httpTarget.requests.map((r) => `${r.method} ${r.url}`)).toEqual([
        "GET /page",
        "POST /submit",
      ]);
      expect(harness.httpTarget.requests[1]?.body).toContain("q=hello");

      const browser = await browserState(harness);
      expect(browser.browser.available).toBe(true);
      expect(browser.browser.availability).toBe("ready");
      expect(browser.browser.url).toBe(`${harness.httpTarget.url}/submit`);
      expect(browser.browser.title).toBe("Submitted");
      expect(browser.browser.activeThreadId).toBe("main");

      const auditResponse = await fetch(
        `${harness.server.url}/api/sentinel/audit?target=127.0.0.1`,
        { headers: { cookie: harness.cookie } },
      );
      const audit = await readJson<AuditLogListResponse>(auditResponse);
      const getEntry = audit.entries.find(
        (entry) => entry.method === "GET" && entry.path === "/page",
      );
      const postEntry = audit.entries.find(
        (entry) => entry.method === "POST" && entry.path === "/submit",
      );
      expect(getEntry).toMatchObject({ decision: "allow", actionKind: "http" });
      expect(getEntry?.params).toMatchObject({ client: "browser" });
      expect(postEntry).toMatchObject({ decision: "ask", actionKind: "http" });
      expect(postEntry?.approvalStatus).toBe("approved");

      const lastRequest = gateway.requests.at(-1);
      expect(
        lastRequest?.messages.some(
          (message) =>
            message.role === "tool" &&
            message.content.includes("Submitted") &&
            message.content.includes("/submit"),
        ),
      ).toBe(true);
    } finally {
      await socket.close();
    }
  }, 45_000);

  it("intercepts HTTPS browser traffic through Sentinel and records browser audit", async () => {
    const gateway = new ScriptedLlmGateway();
    harness = await createHarness(temp, gateway);
    gateway.enqueue(
      streamToolCalls([
        {
          id: "call-https",
          name: "browser_navigate",
          input: { url: `${harness.httpsTarget.url}/secure` },
        },
      ]),
    );
    gateway.enqueue(streamText(["Secure page loaded."]));
    const sent = await sendMessage(harness, "Open the HTTPS target");
    const state = await waitUntil(async () => {
      const current = await threadState(harness!);
      return current.latestRun?.id === sent.run.id &&
        current.latestRun.status === "completed"
        ? current
        : null;
    }, 20_000);
    const navStep = state.latestRun?.steps.find(
      (step) => step.toolName === "browser_navigate",
    );
    expect(navStep?.status).toBe("completed");
    expect(navStep?.output).toContain("Secure Target");
    expect(navStep?.output).toContain("secure content");
    expect(harness.httpsTarget.requests).toHaveLength(1);
    expect(harness.httpsTarget.requests[0]).toMatchObject({
      method: "GET",
      url: "/secure",
    });

    const auditResponse = await fetch(
      `${harness.server.url}/api/sentinel/audit?target=127.0.0.1`,
      { headers: { cookie: harness.cookie } },
    );
    const audit = await readJson<AuditLogListResponse>(auditResponse);
    expect(
      audit.entries.some(
        (entry) =>
          entry.method === "GET" &&
          entry.path === "/secure" &&
          entry.decision === "allow" &&
          entry.params.client === "browser",
      ),
    ).toBe(true);
  }, 45_000);

  it("locks browser tools during Takeover, pauses the Run, then syncs the page snapshot and resumes", async () => {
    const gateway = new ScriptedLlmGateway();
    harness = await createHarness(temp, gateway);
    const secondStarted = deferred<void>();
    const releaseStream = deferred<void>();

    gateway.enqueue(
      streamToolCalls([
        {
          id: "call-nav",
          name: "browser_navigate",
          input: { url: `${harness.httpTarget.url}/page` },
        },
      ]),
    );
    gateway.enqueue(async function* (request) {
      yield { type: "text-delta", text: "Thinking while takeover is requested." };
      secondStarted.resolve();
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => reject(new Error("aborted"));
        request.signal?.addEventListener("abort", onAbort, { once: true });
        void releaseStream.promise.then(() => {
          request.signal?.removeEventListener("abort", onAbort);
          resolve();
        });
      });
      if (request.signal?.aborted) return;
      yield {
        type: "tool-call",
        toolCallId: "call-read-after",
        toolName: "browser_read",
        input: {},
      };
      yield {
        type: "done",
        usage: { inputTokens: 11, outputTokens: 4 },
        finishReason: "tool-calls",
      };
    });
    gateway.enqueue(streamText(["Resumed after Takeover."]));

    const sent = await sendMessage(harness, "Open the target page");
    await secondStarted.promise;

    const takeoverResponse = await fetch(
      `${harness.server.url}/api/browser/takeover`,
      {
        method: "POST",
        headers: { cookie: harness.cookie, "content-type": "application/json" },
        body: JSON.stringify({ threadId: "main" }),
      },
    );
    expect(takeoverResponse.status).toBe(200);
    const takeover = await readJson<BrowserTakeoverResponse>(takeoverResponse);
    expect(takeover.browser.takeoverLocked).toBe(true);
    expect(takeover.browser.takeoverThreadId).toBe("main");
    expect(takeover.browser.takeoverRunId).toBe(sent.run.id);
    expect(takeover.run?.status).toBe("waiting_takeover");
    expect(takeover.browser.url).toBe(`${harness.httpTarget.url}/page`);

    const lockedState = await threadState(harness);
    expect(lockedState.latestRun?.status).toBe("waiting_takeover");

    await expect(
      harness.cp.sandboxClient.browserRead!(sent.run.id),
    ).rejects.toMatchObject({
      code: "BROWSER_TAKEOVER_LOCKED",
    } satisfies Partial<SandboxRpcError>);

    // Let the model stream finish while Takeover is still active. The
    // orchestrator must pause before executing the next browser tool call.
    releaseStream.resolve();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(gateway.requests).toHaveLength(2);
    const pausedState = await threadState(harness);
    expect(pausedState.latestRun?.status).toBe("waiting_takeover");
    expect(
      pausedState.latestRun?.steps.some(
        (step) => step.toolName === "browser_read" && step.status === "completed",
      ),
    ).toBe(false);

    const releaseResponse = await fetch(
      `${harness.server.url}/api/browser/release`,
      {
        method: "POST",
        headers: { cookie: harness.cookie, "content-type": "application/json" },
        body: JSON.stringify({ threadId: "main" }),
      },
    );
    expect(releaseResponse.status).toBe(200);
    const released = await readJson<BrowserReleaseResponse>(releaseResponse);
    expect(released.browser.takeoverLocked).toBe(false);
    expect(released.page).toMatchObject({
      url: `${harness.httpTarget.url}/page`,
      title: "Target Page",
    });
    expect(released.run?.status).toBe("running");

    const finalState = await waitUntil(async () => {
      const current = await threadState(harness!);
      return current.latestRun?.id === sent.run.id &&
        current.latestRun.status === "completed"
        ? current
        : null;
    }, 20_000);
    expect(finalState.latestRun?.status).toBe("completed");
    const syncStep = finalState.latestRun?.steps.find(
      (step) => step.toolName === "browser_takeover_sync",
    );
    expect(syncStep).toMatchObject({ status: "completed" });
    expect(syncStep?.output).toContain(`${harness.httpTarget.url}/page`);
    expect(syncStep?.output).toContain("Target Page");

    const finalRequest = gateway.requests.at(-1);
    expect(
      finalRequest?.messages.some(
        (message) =>
          message.role === "tool" &&
          message.toolName === "browser_takeover_sync" &&
          message.content.includes(`${harness.httpTarget.url}/page`),
      ),
    ).toBe(true);
    expect(gateway.requests).toHaveLength(3);
  }, 45_000);
});

describe("Authenticated noVNC WebSocket proxy", () => {
  let temp: TempDir;
  let cp: ControlPlane | null = null;
  let server: RunningServer | null = null;
  let upstream: WebSocketServer | null = null;

  beforeEach(async () => {
    temp = await createTempDir("vnc-proxy");
  });

  afterEach(async () => {
    await server?.close();
    server = null;
    cp?.close();
    cp = null;
    await new Promise<void>((resolve) => {
      if (!upstream) {
        resolve();
        return;
      }
      upstream.close(() => resolve());
      upstream = null;
    });
    await temp.cleanup();
  });

  function connectVnc(
    serverUrl: string,
    cookie?: string,
  ): Promise<WebSocket> {
    const url = `${serverUrl.replace(/^http/, "ws")}/api/browser/vnc`;
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, ["binary"], {
        ...(cookie ? { headers: { cookie } } : {}),
      });
      ws.once("open", () => resolve(ws));
      ws.once("unexpected-response", (_request, response) => {
        ws.terminate();
        reject(new Error(`Unexpected HTTP ${response.statusCode}`));
      });
      ws.once("error", (error) => reject(error));
    });
  }

  it("requires the Owner session and forwards text and binary frames to the Sandbox websockify upstream", async () => {
    upstream = new WebSocketServer({ port: 0, host: "127.0.0.1", path: "/websockify" });
    await once(upstream, "listening");
    const upstreamPort = (upstream.address() as AddressInfo).port;
    const protocols: string[] = [];
    upstream.on("connection", (socket, request) => {
      protocols.push(String(request.headers["sec-websocket-protocol"] ?? ""));
      socket.on("message", (data, isBinary) => {
        socket.send(data, { binary: isBinary });
      });
    });

    cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      approvalSweepIntervalMs: 0,
      sandboxVncUrl: `ws://127.0.0.1:${upstreamPort}/websockify`,
    });
    server = await startHttpServer(cp.app);
    const setup = await fetch(`${server.url}/api/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    const cookie = sessionCookieFrom(setup);

    await expect(connectVnc(server.url)).rejects.toThrow(/401/);

    const ws = await connectVnc(server.url, cookie);
    try {
      const messages: Array<{ data: Buffer; binary: boolean }> = [];
      ws.on("message", (data, isBinary) => {
        messages.push({
          data: Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer),
          binary: isBinary,
        });
      });
      ws.send("hello-vnc");
      ws.send(Buffer.from([1, 2, 3, 4]), { binary: true });
      await waitUntil(() => messages.length >= 2, 5_000);
      expect(messages[0]?.data.toString("utf8")).toBe("hello-vnc");
      expect(messages[0]?.binary).toBe(false);
      expect([...(messages[1]?.data ?? [])]).toEqual([1, 2, 3, 4]);
      expect(messages[1]?.binary).toBe(true);
      expect(protocols[0]).toContain("binary");
    } finally {
      ws.close();
    }
  });
});
