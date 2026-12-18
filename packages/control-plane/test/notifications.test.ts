import {
  createDecipheriv,
  createECDH,
  createHmac,
  randomBytes,
} from "node:crypto";
import http from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  MainChatStateResponse,
  NotificationLogListResponse,
  NotificationSettingsResponse,
  NotificationTestResponse,
  PushSubscriptionListResponse,
  PushSubscriptionResponse,
  RunDto,
  SendMessageResponse,
  WebhookListResponse,
  WebhookResponse,
  WebhookTestResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { decodeVapidPublicKey } from "../src/notifications/web-push.js";
import type { AgentTool } from "../src/agent/tools.js";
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
  hangingStream,
  streamText,
  toolCallStream,
} from "./scripted-gateway.js";
import {
  createFakeClock,
  createGmailTool,
  type EmailToolRecorder,
} from "./sentinel-helpers.js";

interface RecordedWebhook {
  method: string;
  path: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

interface WebhookServer {
  url: string;
  requests: RecordedWebhook[];
  close: () => Promise<void>;
}

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Server has no numeric port"));
        return;
      }
      resolve(address.port);
    });
  });
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve) => {
    server.closeAllConnections?.();
    server.close(() => resolve());
  });
}

async function startWebhookServer(): Promise<WebhookServer> {
  const requests: RecordedWebhook[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      const url = req.url ?? "/";
      requests.push({
        method: req.method ?? "",
        path: url,
        headers: req.headers,
        body,
      });
      if (url.startsWith("/fail")) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "simulated webhook failure" }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  const port = await listen(server);
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => closeServer(server),
  };
}

interface RecordedPush {
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

interface PushServer {
  url: string;
  requests: RecordedPush[];
  close: () => Promise<void>;
}

async function startPushServer(): Promise<PushServer> {
  const requests: RecordedPush[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const url = req.url ?? "/";
      requests.push({ headers: req.headers, body });
      if (url.startsWith("/fail")) {
        res.writeHead(500, { "content-type": "text/plain" });
        res.end("push rejected");
        return;
      }
      res.writeHead(201);
      res.end();
    });
  });
  const port = await listen(server);
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => closeServer(server),
  };
}

function base64Url(value: Buffer): string {
  return value
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function hmac(key: Buffer, data: Buffer): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

function hkdfExpand(prk: Buffer, info: Buffer, length: number): Buffer {
  const chunks: Buffer[] = [];
  let previous: Buffer = Buffer.alloc(0);
  let counter = 1;
  let total = 0;
  while (total < length) {
    const block = hmac(
      prk,
      Buffer.concat([previous, info, Buffer.from([counter])]),
    );
    chunks.push(block);
    previous = block;
    total += block.length;
    counter += 1;
  }
  return Buffer.concat(chunks).subarray(0, length);
}

function createBrowserSubscription() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const publicKey = ecdh.getPublicKey();
  const authSecret = randomBytes(16);
  return {
    ecdh,
    publicKey,
    authSecret,
    keys: {
      p256dh: base64Url(publicKey),
      auth: base64Url(authSecret),
    },
  };
}

function decryptPushBody(
  body: Buffer,
  receiver: ReturnType<typeof createBrowserSubscription>,
): Record<string, unknown> {
  const salt = body.subarray(0, 16);
  const recordSize = body.readUInt32BE(16);
  expect(recordSize).toBe(4096);
  const keyLength = body.readUInt8(20);
  expect(keyLength).toBe(65);
  const serverPublic = body.subarray(21, 21 + keyLength);
  const ciphertext = body.subarray(21 + keyLength);
  const sharedSecret = receiver.ecdh.computeSecret(serverPublic);
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "ascii"),
    receiver.publicKey,
    serverPublic,
  ]);
  const prk = hmac(receiver.authSecret, sharedSecret);
  const ikm = hkdfExpand(prk, keyInfo, 32);
  const prk2 = hmac(salt, ikm);
  const cek = hkdfExpand(
    prk2,
    Buffer.from("Content-Encoding: aes128gcm\0", "ascii"),
    16,
  );
  const nonce = hkdfExpand(
    prk2,
    Buffer.from("Content-Encoding: nonce\0", "ascii"),
    12,
  );
  const tag = ciphertext.subarray(ciphertext.length - 16);
  const encrypted = ciphertext.subarray(0, ciphertext.length - 16);
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  expect(plaintext[plaintext.length - 1]).toBe(0x02);
  return JSON.parse(
    plaintext.subarray(0, plaintext.length - 1).toString("utf8"),
  ) as Record<string, unknown>;
}

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  gateway: ScriptedLlmGateway;
  clock: ReturnType<typeof createFakeClock>;
  recorder: EmailToolRecorder;
}

async function createHarness(
  temp: TempDir,
  options: { tools?: AgentTool[]; start?: string } = {},
): Promise<Harness> {
  const clock = createFakeClock(options.start ?? "2026-05-01T10:00:00.000Z");
  const gateway = new ScriptedLlmGateway();
  const recorder: EmailToolRecorder = { calls: [] };
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    llmGateway: gateway,
    tools: options.tools ?? [createGmailTool(recorder)],
    approvalSweepIntervalMs: 0,
    notificationFetchTimeoutMs: 2_000,
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const cookie = sessionCookieFrom(setup);
  const key = await fetch(`${server.url}/api/settings/models/providers/anthropic`, {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ apiKey: "sk-ant-test-key-4321" }),
  });
  expect(key.status).toBe(200);
  const route = await fetch(`${server.url}/api/settings/models/routes/reasoning`, {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ provider: "anthropic", model: "claude-sonnet-4-5" }),
  });
  expect(route.status).toBe(200);
  return { cp, server, cookie, gateway, clock, recorder };
}

async function apiFetch<T>(
  harness: Harness,
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; body: T }> {
  const response = await fetch(`${harness.server.url}${path}`, {
    ...init,
    headers: {
      cookie: harness.cookie,
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });
  const text = await response.text();
  return {
    status: response.status,
    body: (text ? JSON.parse(text) : null) as T,
  };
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

async function sendMessage(
  harness: Harness,
  content: string,
): Promise<SendMessageResponse> {
  const response = await apiFetch<SendMessageResponse>(
    harness,
    "/api/threads/main/messages",
    {
      method: "POST",
      body: JSON.stringify({ content }),
    },
  );
  expect(response.status).toBe(201);
  return response.body;
}

async function getRun(harness: Harness, runId: string): Promise<RunDto> {
  const response = await apiFetch<RunDto>(harness, `/api/runs/${runId}`);
  expect(response.status).toBe(200);
  return response.body;
}

describe("PWA Web Push and generic Webhook notifications", () => {
  let temp: TempDir;
  let harness: Harness | null = null;
  const servers: Array<{ close: () => Promise<void> }> = [];

  beforeEach(async () => {
    temp = await createTempDir("notifications");
  });

  afterEach(async () => {
    await harness?.cp.notifications.flush();
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    while (servers.length > 0) {
      await servers.pop()?.close();
    }
    await temp.cleanup();
  });

  it("auto-generates and persists VAPID keys and exposes notification settings", async () => {
    harness = await createHarness(temp);
    const settings = await apiFetch<NotificationSettingsResponse>(
      harness,
      "/api/notifications/settings",
    );
    expect(settings.status).toBe(200);
    expect(settings.body.settings).toMatchObject({
      enabled: true,
      webPushEnabled: true,
      webhookEnabled: true,
      events: {
        approvalCreated: true,
        waitingTakeover: true,
        budgetExceeded: true,
        runCompleted: true,
      },
    });
    const publicKey = settings.body.vapidPublicKey;
    expect(decodeVapidPublicKey(publicKey)).toHaveLength(65);
    expect(
      harness.cp.vault.getSecret("notification_vapid", "private_key"),
    ).toBeTruthy();
    expect(
      harness.cp.vault.getSecret("notification_vapid", "public_key"),
    ).toBe(publicKey);

    // Updating event preferences is persisted.
    const updated = await apiFetch<NotificationSettingsResponse>(
      harness,
      "/api/notifications/settings",
      {
        method: "PUT",
        body: JSON.stringify({ events: { runCompleted: false } }),
      },
    );
    expect(updated.status).toBe(200);
    expect(updated.body.settings.events.runCompleted).toBe(false);
    expect(updated.body.settings.events.approvalCreated).toBe(true);

    // Restarting against the same database/Vault keeps the same VAPID pair.
    await harness.cp.notifications.flush();
    await harness.server.close();
    harness.cp.close();
    harness = null;

    const restarted = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      approvalSweepIntervalMs: 0,
    });
    try {
      expect(restarted.notifications.getVapidPublicKey()).toBe(publicKey);
    } finally {
      restarted.close();
    }
  });

  it("manages browser push subscriptions and delivers encrypted Web Push with VAPID headers", async () => {
    const pushServer = await startPushServer();
    servers.push(pushServer);
    harness = await createHarness(temp);
    const receiver = createBrowserSubscription();

    const subscribe = await apiFetch<PushSubscriptionResponse>(
      harness,
      "/api/notifications/subscriptions",
      {
        method: "POST",
        body: JSON.stringify({
          endpoint: `${pushServer.url}/push/abc`,
          keys: receiver.keys,
          userAgent: "Muse Test Browser",
        }),
      },
    );
    expect(subscribe.status).toBe(201);
    expect(subscribe.body.subscription.endpoint).toBe(
      `${pushServer.url}/push/abc`,
    );
    const list = await apiFetch<PushSubscriptionListResponse>(
      harness,
      "/api/notifications/subscriptions",
    );
    expect(list.body.subscriptions).toHaveLength(1);

    const testPush = await apiFetch<NotificationTestResponse>(
      harness,
      "/api/notifications/test-push",
      { method: "POST", body: JSON.stringify({}) },
    );
    expect(testPush.status).toBe(200);
    expect(testPush.body).toMatchObject({ ok: true, sent: 1, failed: 0 });

    await waitUntil(() => pushServer.requests.length === 1);
    const request = pushServer.requests[0]!;
    expect(request.headers["content-encoding"]).toBe("aes128gcm");
    expect(String(request.headers.authorization)).toMatch(
      /^vapid t=[^,]+, k=[A-Za-z0-9_-]+$/,
    );
    const payload = decryptPushBody(request.body, receiver);
    expect(payload).toMatchObject({
      event: "test",
      title: "Muse Local test notification",
      deepLink: "/threads/main",
      threadId: "main",
    });

    const logs = await apiFetch<NotificationLogListResponse>(
      harness,
      "/api/notifications/logs?channel=web_push&status=sent",
    );
    expect(logs.body.logs).toHaveLength(1);
    expect(logs.body.logs[0]).toMatchObject({
      channel: "web_push",
      event: "test",
      status: "sent",
      statusCode: 201,
      deepLink: "/threads/main",
    });

    // A failing push endpoint is logged and never throws.
    const failing = createBrowserSubscription();
    await apiFetch<PushSubscriptionResponse>(
      harness,
      "/api/notifications/subscriptions",
      {
        method: "POST",
        body: JSON.stringify({
          endpoint: `${pushServer.url}/fail/abc`,
          keys: failing.keys,
        }),
      },
    );
    const failedPush = await apiFetch<NotificationTestResponse>(
      harness,
      "/api/notifications/test-push",
      { method: "POST", body: JSON.stringify({}) },
    );
    expect(failedPush.body.ok).toBe(false);
    expect(failedPush.body.failed).toBe(1);
    const failedDelivery = failedPush.body.deliveries.find(
      (delivery) => !delivery.ok,
    );
    expect(failedDelivery?.error).toMatch(/HTTP 500/);
    const failedLogs = await apiFetch<NotificationLogListResponse>(
      harness,
      "/api/notifications/logs?channel=web_push&status=failed",
    );
    expect(failedLogs.body.logs).toHaveLength(1);
    expect(failedLogs.body.logs[0]?.error).toMatch(/HTTP 500/);

    // Unsubscribe removes the browser subscription.
    const subscriptionId = subscribe.body.subscription.id;
    const removed = await apiFetch<null>(
      harness,
      `/api/notifications/subscriptions/${subscriptionId}`,
      { method: "DELETE" },
    );
    expect(removed.status).toBe(204);
    const remaining = await apiFetch<PushSubscriptionListResponse>(
      harness,
      "/api/notifications/subscriptions",
    );
    expect(remaining.body.subscriptions).toHaveLength(1);
  });

  it("stores webhook auth headers encrypted in Vault and verifies delivery with custom templates", async () => {
    const receiver = await startWebhookServer();
    servers.push(receiver);
    harness = await createHarness(temp);

    const created = await apiFetch<WebhookResponse>(
      harness,
      "/api/notifications/webhooks",
      {
        method: "POST",
        body: JSON.stringify({
          name: "Local receiver",
          url: `${receiver.url}/hook`,
          headers: {
            Authorization: "Bearer super-secret-token",
            "X-Muse-Test": "yes",
          },
        }),
      },
    );
    expect(created.status).toBe(201);
    const webhook = created.body.webhook;
    expect(webhook.headerNames.sort()).toEqual(["Authorization", "X-Muse-Test"]);
    expect(JSON.stringify(created.body)).not.toContain("super-secret-token");

    const storedSecret = harness.cp.vault.getSecret(
      "notification_webhook",
      webhook.id,
    );
    expect(storedSecret).toContain("super-secret-token");
    // The Vault row itself is encrypted, not plaintext.
    const rawRow = harness.cp.sqlite
      .prepare(
        "select ciphertext from vault_secrets where scope = ? and name = ?",
      )
      .get("notification_webhook", webhook.id) as { ciphertext: string };
    expect(rawRow.ciphertext).not.toContain("super-secret-token");

    const listed = await apiFetch<WebhookListResponse>(
      harness,
      "/api/notifications/webhooks",
    );
    expect(listed.body.webhooks).toHaveLength(1);
    expect(JSON.stringify(listed.body)).not.toContain("super-secret-token");

    const tested = await apiFetch<WebhookTestResponse>(
      harness,
      `/api/notifications/webhooks/${webhook.id}/test`,
      { method: "POST" },
    );
    expect(tested.status).toBe(200);
    expect(tested.body).toMatchObject({ ok: true, statusCode: 200 });
    await waitUntil(() => receiver.requests.length === 1);
    const first = receiver.requests[0]!;
    expect(first.method).toBe("POST");
    expect(first.headers.authorization).toBe("Bearer super-secret-token");
    expect(first.headers["x-muse-test"]).toBe("yes");
    expect(first.headers["content-type"]).toContain("application/json");
    const defaultPayload = JSON.parse(first.body) as Record<string, unknown>;
    expect(defaultPayload).toMatchObject({
      event: "test",
      title: "Muse Local test notification",
      deepLink: "/threads/main",
      url: "/threads/main",
      message: "Your webhook is connected to Muse Local notifications.",
    });

    // Custom templates and removing auth headers are supported.
    const updated = await apiFetch<WebhookResponse>(
      harness,
      `/api/notifications/webhooks/${webhook.id}`,
      {
        method: "PUT",
        body: JSON.stringify({
          template:
            '{"title":"{{title}}","url":"{{deepLink}}","event":"{{event}}"}',
          headers: null,
        }),
      },
    );
    expect(updated.status).toBe(200);
    expect(updated.body.webhook.headerNames).toEqual([]);
    expect(
      harness.cp.vault.getSecret("notification_webhook", webhook.id),
    ).toBeNull();
    await apiFetch<WebhookTestResponse>(
      harness,
      `/api/notifications/webhooks/${webhook.id}/test`,
      { method: "POST" },
    );
    await waitUntil(() => receiver.requests.length === 2);
    const second = receiver.requests[1]!;
    expect(second.headers.authorization).toBeUndefined();
    expect(JSON.parse(second.body)).toEqual({
      title: "Muse Local test notification",
      url: "/threads/main",
      event: "test",
    });

    // Failing webhook reports the error and writes a queryable failure log.
    const failing = await apiFetch<WebhookResponse>(
      harness,
      "/api/notifications/webhooks",
      {
        method: "POST",
        body: JSON.stringify({
          name: "Failing receiver",
          url: `${receiver.url}/fail`,
        }),
      },
    );
    const failedTest = await apiFetch<WebhookTestResponse>(
      harness,
      `/api/notifications/webhooks/${failing.body.webhook.id}/test`,
      { method: "POST" },
    );
    expect(failedTest.status).toBe(200);
    expect(failedTest.body.ok).toBe(false);
    expect(failedTest.body.error).toMatch(/HTTP 500/);
    const logs = await apiFetch<NotificationLogListResponse>(
      harness,
      "/api/notifications/logs?channel=webhook&status=failed",
    );
    expect(logs.body.logs).toHaveLength(1);
    expect(logs.body.logs[0]).toMatchObject({
      channel: "webhook",
      event: "test",
      status: "failed",
    });
    expect(logs.body.logs[0]?.error).toMatch(/HTTP 500/);
  });

  it("dispatches Approval, budget_exceeded, waiting_takeover and Run completion notifications with deep links without blocking Runs", async () => {
    const receiver = await startWebhookServer();
    servers.push(receiver);
    harness = await createHarness(temp);

    const webhook = await apiFetch<WebhookResponse>(
      harness,
      "/api/notifications/webhooks",
      {
        method: "POST",
        body: JSON.stringify({
          name: "Receiver",
          url: `${receiver.url}/events`,
        }),
      },
    );
    expect(webhook.status).toBe(201);
    const failingWebhook = await apiFetch<WebhookResponse>(
      harness,
      "/api/notifications/webhooks",
      {
        method: "POST",
        body: JSON.stringify({
          name: "Broken receiver",
          url: `${receiver.url}/fail`,
        }),
      },
    );
    expect(failingWebhook.status).toBe(201);

    const findPayload = async (
      predicate: (payload: Record<string, unknown>) => boolean,
    ): Promise<Record<string, unknown>> => {
      let found: Record<string, unknown> | null = null;
      await waitUntil(() => {
        for (const request of receiver.requests) {
          if (!request.path.startsWith("/events")) continue;
          try {
            const parsed = JSON.parse(request.body) as Record<string, unknown>;
            if (predicate(parsed)) {
              found = parsed;
              return true;
            }
          } catch {
            // Ignore non-JSON.
          }
        }
        return false;
      });
      if (!found) throw new Error("Expected webhook payload was not received");
      return found;
    };

    // 1. Approval created with deep link to the inline approval card.
    harness.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "call-email-1",
            name: "gmail_send_email",
            arguments: {
              to: "friend@example.com",
              subject: "Weekend",
              body: "Still on?",
            },
          },
        ],
        { chunks: ["Preparing…"] },
      ),
    );
    harness.gateway.enqueue(streamText(["Email sent."]));
    const first = await sendMessage(harness, "Send the weekend email");
    const waiting = await waitUntil(async () => {
      const state = await apiFetch<MainChatStateResponse>(
        harness!,
        "/api/threads/main",
      );
      return state.body.latestRun?.id === first.run.id &&
        state.body.latestRun.status === "waiting_approval" &&
        state.body.approvals.some((approval) => approval.status === "pending")
        ? state.body
        : null;
    });
    const approval = waiting.approvals[0]!;
    const approvalPayload = await findPayload(
      (payload) =>
        payload.event === "approval_created" &&
        payload.approvalId === approval.id,
    );
    expect(approvalPayload).toMatchObject({
      event: "approval_created",
      title: "Approval needed",
      threadId: "main",
      runId: first.run.id,
      approvalId: approval.id,
      deepLink: `/threads/main?run=${first.run.id}&approval=${approval.id}`,
    });
    expect(String(approvalPayload.body)).toContain("gmail");
    expect(String(approvalPayload.body)).toContain("send_email");

    // 2. Run completed after approval, with deep link to the Thread/Run.
    const decision = await apiFetch<{ approval: { status: string } }>(
      harness,
      `/api/approvals/${approval.id}/decision`,
      { method: "POST", body: JSON.stringify({ action: "approve" }) },
    );
    expect(decision.status).toBe(200);
    await waitUntil(async () => {
      const run = await getRun(harness!, first.run.id);
      return run.status === "completed" ? run : null;
    });
    const completedPayload = await findPayload(
      (payload) =>
        payload.event === "run_completed" && payload.runId === first.run.id,
    );
    expect(completedPayload).toMatchObject({
      event: "run_completed",
      title: "Run completed",
      threadId: "main",
      runId: first.run.id,
      deepLink: `/threads/main?run=${first.run.id}`,
    });
    expect(String(completedPayload.body)).toContain("Email sent.");

    // 3. budget_exceeded emits a notification and does not stall the Run.
    await apiFetch<unknown>(harness, "/api/usage/budgets", {
      method: "PUT",
      body: JSON.stringify({ maxCostPerRunUsd: 0 }),
    });
    const budgetRun = await sendMessage(harness, "budget notification check");
    await waitUntil(async () => {
      const run = await getRun(harness!, budgetRun.run.id);
      return run.status === "budget_exceeded" ? run : null;
    });
    const budgetPayload = await findPayload(
      (payload) =>
        payload.event === "budget_exceeded" &&
        payload.runId === budgetRun.run.id,
    );
    expect(budgetPayload).toMatchObject({
      event: "budget_exceeded",
      title: "Budget limit reached",
      threadId: "main",
      runId: budgetRun.run.id,
      deepLink: `/threads/main?run=${budgetRun.run.id}`,
    });
    expect(String(budgetPayload.body)).toMatch(/cost limit/i);
    await apiFetch<unknown>(harness, "/api/usage/budgets", {
      method: "PUT",
      body: JSON.stringify({ maxCostPerRunUsd: 5 }),
    });

    // 4. waiting_takeover emits a notification with a Thread/Run deep link.
    harness.gateway.enqueue(hangingStream(["Working in the browser…"]));
    const takeoverRun = await sendMessage(harness, "open the browser");
    await waitUntil(async () => {
      const run = await getRun(harness!, takeoverRun.run.id);
      return run.status === "running" ? run : null;
    });
    const takeover = await apiFetch<RunDto>(
      harness,
      `/api/runs/${takeoverRun.run.id}/takeover`,
      { method: "POST" },
    );
    expect(takeover.status).toBe(200);
    expect(takeover.body.status).toBe("waiting_takeover");
    const takeoverPayload = await findPayload(
      (payload) =>
        payload.event === "waiting_takeover" &&
        payload.runId === takeoverRun.run.id,
    );
    expect(takeoverPayload).toMatchObject({
      event: "waiting_takeover",
      title: "Takeover requested",
      threadId: "main",
      runId: takeoverRun.run.id,
      deepLink: `/threads/main?run=${takeoverRun.run.id}`,
    });
    await apiFetch<RunDto>(
      harness,
      `/api/runs/${takeoverRun.run.id}/cancel`,
      { method: "POST" },
    );

    // 5. Proxy-level Approvals without a Thread deep-link to Sentinel.
    const proxyApproval = harness.cp.sentinel.approvals.create({
      runId: null,
      threadId: null,
      toolCallId: null,
      toolName: "sentinel_proxy",
      action: {
        kind: "http",
        target: "example.com",
        method: "POST",
        path: "/submit",
        params: {},
      },
      createdAt: harness.clock.nowMs(),
      expiresAt: harness.clock.nowMs() + 60_000,
    });
    const proxyPayload = await findPayload(
      (payload) =>
        payload.event === "approval_created" &&
        payload.approvalId === proxyApproval.id,
    );
    expect(proxyPayload.deepLink).toBe(
      `/sentinel?approval=${proxyApproval.id}`,
    );

    // 6. Failures are logged but never block or fail a Run.
    harness.gateway.enqueue(streamText(["Quick background result."]));
    const quick = await sendMessage(harness, "quick run with broken webhook");
    await waitUntil(async () => {
      const run = await getRun(harness!, quick.run.id);
      return run.status === "completed" ? run : null;
    });
    await harness.cp.notifications.flush();
    const failedLogs = await waitUntil(async () => {
      const logs = await apiFetch<NotificationLogListResponse>(
        harness!,
        "/api/notifications/logs?channel=webhook&status=failed&limit=50",
      );
      const matching = logs.body.logs.filter(
        (log) => log.event === "run_completed" && log.runId === quick.run.id,
      );
      return matching.length > 0 ? matching : null;
    });
    expect(failedLogs[0]).toMatchObject({
      channel: "webhook",
      event: "run_completed",
      status: "failed",
      runId: quick.run.id,
      deepLink: `/threads/main?run=${quick.run.id}`,
    });
    expect(failedLogs[0]?.error).toMatch(/HTTP 500/);
    expect(failedLogs[0]?.target).toBe(`${receiver.url}/fail`);

    // 7. Event preferences can suppress dispatch.
    await apiFetch<NotificationSettingsResponse>(
      harness,
      "/api/notifications/settings",
      {
        method: "PUT",
        body: JSON.stringify({ events: { runCompleted: false } }),
      },
    );
    const beforeCount = receiver.requests.length;
    harness.gateway.enqueue(streamText(["Muted completion."]));
    const muted = await sendMessage(harness, "muted run");
    await waitUntil(async () => {
      const run = await getRun(harness!, muted.run.id);
      return run.status === "completed" ? run : null;
    });
    await harness.cp.notifications.flush();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(receiver.requests.length).toBe(beforeCount);
  });
});
