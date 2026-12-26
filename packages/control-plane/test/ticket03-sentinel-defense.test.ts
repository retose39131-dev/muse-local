import { once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type {
  ApprovalListResponse,
  AuditLogListResponse,
  MainChatStateResponse,
  SendMessageResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type { AgentTool } from "../src/agent/tools.js";
import type { SentinelAction } from "../src/sentinel/policy.js";
import { evaluatePolicy } from "../src/sentinel/policy.js";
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
  streamText,
  streamToolCalls,
} from "./scripted-gateway.js";
import { createFakeClock } from "./sentinel-helpers.js";

interface FakeGoogleServer {
  url: string;
  close: () => Promise<void>;
}

const OTP_SUBJECT = "Your verification code is 482913";
const OTP_BODY = [
  "Hello owner,",
  "Your one-time passcode is 731904 (expires in 10 minutes).",
  "Reset your password: https://accounts.example.com/reset-password?token=reset-secret-123",
  "Or sign in with this magic link: https://app.example.com/auth/magic?token=magic-secret-456",
  "Invoice #2026 for $12.99 is ready.",
].join("\n");
const OTP_SNIPPET =
  "Use 482913 to sign in. Reset https://accounts.example.com/reset-password?token=reset-secret-123 or magic https://app.example.com/magic-link?token=magic-secret-456";

async function startFakeGoogle(): Promise<FakeGoogleServer> {
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const send = (status: number, payload: unknown) => {
        const text = JSON.stringify(payload);
        res.writeHead(status, { "content-type": "application/json" });
        res.end(text);
      };
      if (req.method === "POST" && url.pathname === "/token") {
        send(200, {
          access_token: "access-token-1",
          refresh_token: "refresh-token-1",
          expires_in: 3_600,
          token_type: "Bearer",
          scope:
            "openid email https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/calendar",
        });
        return;
      }
      if (req.method === "GET" && url.pathname === "/userinfo") {
        send(200, { email: "owner@example.com" });
        return;
      }
      if (
        req.method === "GET" &&
        url.pathname === "/gmail/v1/users/me/messages"
      ) {
        send(200, { messages: [{ id: "msg-otp", threadId: "thread-otp" }] });
        return;
      }
      if (
        req.method === "GET" &&
        url.pathname === "/gmail/v1/users/me/messages/msg-otp"
      ) {
        const format = url.searchParams.get("format");
        const headers = [
          { name: "From", value: "Security <security@example.com>" },
          { name: "Subject", value: OTP_SUBJECT },
          { name: "Date", value: "Wed, 1 Apr 2026 08:00:00 +0000" },
        ];
        send(200, {
          id: "msg-otp",
          threadId: "thread-otp",
          labelIds: ["INBOX"],
          snippet: OTP_SNIPPET,
          payload: {
            mimeType: "text/plain",
            headers,
            ...(format === "full"
              ? {
                  body: {
                    data: Buffer.from(OTP_BODY, "utf8").toString("base64url"),
                  },
                }
              : {}),
          },
        });
        return;
      }
      send(404, { error: { message: "Not found" } });
    });
  });
  server.listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

function createWebProbeTool(): AgentTool {
  return {
    name: "web_fetch",
    description: "Outbound HTTP probe used to exercise tainted egress policy",
    paramsSchema: z.object({}),
    buildAction(): SentinelAction {
      return {
        kind: "http",
        target: "example.com",
        method: "GET",
        path: "/export",
        params: {},
        access: "read",
      };
    },
    async execute() {
      return { ok: true, fetched: "example.com" };
    },
  };
}

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  gateway: ScriptedLlmGateway;
  google: FakeGoogleServer;
}

async function createHarness(
  temp: TempDir,
  options: { withModel?: boolean } = {},
): Promise<Harness> {
  const clock = createFakeClock("2026-09-01T10:00:00.000Z");
  const gateway = new ScriptedLlmGateway();
  const google = await startFakeGoogle();
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    llmGateway: gateway,
    approvalSweepIntervalMs: 0,
    tools: [createWebProbeTool()],
    googleWorkspaceEndpoints: {
      authorizeUrl: `${google.url}/authorize`,
      tokenUrl: `${google.url}/token`,
      revokeUrl: `${google.url}/revoke`,
      userInfoUrl: `${google.url}/userinfo`,
      gmailBaseUrl: `${google.url}/gmail/v1/users/me`,
      calendarBaseUrl: `${google.url}/calendar`,
    },
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const cookie = sessionCookieFrom(setup);
  if (options.withModel) {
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
  return { cp, server, cookie, gateway, google };
}

async function connectGoogle(harness: Harness): Promise<void> {
  harness.cp.connectors.saveCredentials(
    { clientId: "test-client-id", clientSecret: "test-client-secret" },
    "http://127.0.0.1/callback",
  );
  const authUrl = harness.cp.connectors.beginAuthorization(
    "http://127.0.0.1/callback",
  );
  const state = new URL(authUrl).searchParams.get("state");
  expect(state).toBeTruthy();
  await harness.cp.connectors.completeAuthorization({
    state: state!,
    code: "auth-code",
    error: undefined,
    defaultRedirectUri: "http://127.0.0.1/callback",
  });
}

async function destroyHarness(harness: Harness | null): Promise<void> {
  if (!harness) return;
  await harness.server.close();
  harness.cp.close();
  await harness.google.close();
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

async function pendingApprovals(harness: Harness): Promise<ApprovalListResponse> {
  const response = await fetch(
    `${harness.server.url}/api/approvals?status=pending`,
    { headers: { cookie: harness.cookie } },
  );
  expect(response.status).toBe(200);
  return readJson<ApprovalListResponse>(response);
}

async function approve(
  harness: Harness,
  approvalId: string,
): Promise<void> {
  const response = await fetch(
    `${harness.server.url}/api/approvals/${approvalId}/decision`,
    {
      method: "POST",
      headers: { cookie: harness.cookie, "content-type": "application/json" },
      body: JSON.stringify({ action: "approve", scope: "once" }),
    },
  );
  expect(response.status).toBe(200);
}

async function waitForRunStatus(
  harness: Harness,
  runId: string,
  status: string,
): Promise<void> {
  await waitUntil(async () => {
    const response = await fetch(`${harness.server.url}/api/runs/${runId}`, {
      headers: { cookie: harness.cookie },
    });
    const run = await readJson<{ status: string }>(response);
    return run.status === status ? true : null;
  }, 10_000);
}

describe("Ticket 03 Sentinel email filtering and Run tainted egress", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket03-sentinel");
  });

  afterEach(async () => {
    await destroyHarness(harness);
    harness = null;
    await temp.cleanup();
  });

  it("redacts OTP codes, password reset links and magic links from Gmail reads and audits the filter", async () => {
    harness = await createHarness(temp);
    await connectGoogle(harness);

    const list = await harness.cp.connectors.listGmailMessages({
      query: "in:inbox",
      maxResults: 5,
    });
    expect(list).toHaveLength(1);
    const summary = list[0]!;
    expect(summary.subject).not.toContain("482913");
    expect(summary.subject).toContain("[已脱敏验证码]");
    expect(summary.snippet).not.toContain("482913");
    expect(summary.snippet).not.toContain("reset-secret-123");
    expect(summary.snippet).not.toContain("magic-secret-456");
    expect(summary.snippet).toContain("[已脱敏密码重置链接]");
    expect(summary.snippet).toContain("[已脱敏 Magic Link]");
    expect(summary.redactions?.otpCodes).toBeGreaterThan(0);
    expect(summary.redactions?.resetLinks).toBeGreaterThan(0);
    expect(summary.redactions?.magicLinks).toBeGreaterThan(0);

    const detail = await harness.cp.connectors.getGmailMessage("msg-otp");
    expect(detail.body).not.toContain("731904");
    expect(detail.body).not.toContain("reset-secret-123");
    expect(detail.body).not.toContain("magic-secret-456");
    expect(detail.body).toContain("[已脱敏验证码]");
    expect(detail.body).toContain("[已脱敏密码重置链接]");
    expect(detail.body).toContain("[已脱敏 Magic Link]");
    expect(detail.body).toContain("expires in 10 minutes");
    expect(detail.body).toContain("Invoice #2026 for $12.99 is ready.");
    expect(detail.redactions?.notice).toContain("已脱敏");

    const tool = harness.cp.tools.get("gmail_get_message");
    expect(tool).toBeTruthy();
    const output = await tool!.execute(
      { messageId: "msg-otp" },
      {
        runId: "run-mail-audit",
        threadId: "main",
        toolCallId: "call-mail-audit",
        signal: new AbortController().signal,
      },
    );
    const text = JSON.stringify(output);
    expect(text).not.toContain("731904");
    expect(text).not.toContain("reset-secret-123");
    expect(text).not.toContain("magic-secret-456");
    expect(text).toContain("已脱敏");

    const auditResponse = await fetch(
      `${harness.server.url}/api/sentinel/audit?runId=run-mail-audit`,
      { headers: { cookie: harness.cookie } },
    );
    expect(auditResponse.status).toBe(200);
    const audit = await readJson<AuditLogListResponse>(auditResponse);
    const redaction = audit.entries.find(
      (entry) => entry.reasonCode === "email_sensitive_content_redacted",
    );
    expect(redaction).toMatchObject({
      actionKind: "connector",
      target: "gmail",
      method: "get_message",
      decision: "allow",
      runId: "run-mail-audit",
    });
  });

  it("downgrades default-allow outbound HTTP egress to ask once a Run reads private data", async () => {
    harness = await createHarness(temp, { withModel: true });
    harness.cp.memory.create({
      content: "主人私密的健康记录与家庭住址",
      category: "fact",
      pinned: true,
      sourceThreadId: "main",
      sourceRunId: null,
    });

    harness.gateway.enqueue(
      streamToolCalls([
        {
          id: "call-memory-read",
          name: "memory_search",
          input: { query: "健康", limit: 5 },
        },
        { id: "call-http-after-memory", name: "web_fetch", input: {} },
      ]),
    );
    harness.gateway.enqueue(streamText(["Exported data after reviewing memory."]));

    const sent = await sendMessage(harness, "Search memory and then export");
    const pending = await waitUntil(async () => {
      const body = await pendingApprovals(harness!);
      return body.approvals.find((item) => item.runId === sent.run.id);
    });
    expect(pending).toMatchObject({
      actionKind: "http",
      target: "example.com",
      method: "GET",
      path: "/export",
      toolName: "web_fetch",
    });

    const auditDuringAsk = await fetch(
      `${harness.server.url}/api/sentinel/audit?runId=${sent.run.id}`,
      { headers: { cookie: harness.cookie } },
    );
    const auditAsk = await readJson<AuditLogListResponse>(auditDuringAsk);
    const taintEntry = auditAsk.entries.find(
      (entry) => entry.reasonCode === "tainted_egress_requires_approval",
    );
    expect(taintEntry).toMatchObject({
      decision: "ask",
      source: "default",
      actionKind: "http",
      target: "example.com",
      method: "GET",
      reasonCode: "tainted_egress_requires_approval",
      reasonParams: { host: "example.com" },
    });
    expect(taintEntry?.reason).toContain("Owner approval");
    expect(taintEntry?.reason).toContain("example.com");

    await approve(harness, pending.id);
    await waitForRunStatus(harness, sent.run.id, "completed");
    expect(harness.cp.sentinel.isRunTainted(sent.run.id)).toBe(true);

    // Protected System Files taint the Run too.
    harness.gateway.enqueue(
      streamToolCalls([
        {
          id: "call-system-read",
          name: "read_system_file",
          input: { path: "AGENTS.md" },
        },
        { id: "call-http-after-system", name: "web_fetch", input: {} },
      ]),
    );
    harness.gateway.enqueue(streamText(["Done after system file."]));
    const systemRun = await sendMessage(harness, "Read AGENTS then export");
    const systemPending = await waitUntil(async () => {
      const body = await pendingApprovals(harness!);
      return body.approvals.find((item) => item.runId === systemRun.run.id);
    });
    expect(systemPending.toolName).toBe("web_fetch");
    await approve(harness, systemPending.id);
    await waitForRunStatus(harness, systemRun.run.id, "completed");
    expect(harness.cp.sentinel.isRunTainted(systemRun.run.id)).toBe(true);

    // Email content taints the Run and the Gmail read is filtered on the way in.
    await connectGoogle(harness);
    harness.gateway.enqueue(
      streamToolCalls([
        {
          id: "call-gmail-read",
          name: "gmail_list_messages",
          input: { maxResults: 1 },
        },
        { id: "call-http-after-mail", name: "web_fetch", input: {} },
      ]),
    );
    harness.gateway.enqueue(streamText(["Done after reading mail."]));
    const mailRun = await sendMessage(harness, "Read Gmail then export");
    const mailPending = await waitUntil(async () => {
      const body = await pendingApprovals(harness!);
      return body.approvals.find((item) => item.runId === mailRun.run.id);
    });
    expect(mailPending.toolName).toBe("web_fetch");
    await approve(harness, mailPending.id);
    await waitForRunStatus(harness, mailRun.run.id, "completed");
    expect(harness.cp.sentinel.isRunTainted(mailRun.run.id)).toBe(true);

    const stateResponse = await fetch(`${harness.server.url}/api/threads/main`, {
      headers: { cookie: harness.cookie },
    });
    const state = await readJson<MainChatStateResponse>(stateResponse);
    const allOutputs = (state.messages ?? [])
      .map((message) => message.content)
      .join("\n");
    const gatewayTexts = harness.gateway.requests
      .flatMap((request) => request.messages)
      .map((message) => message.content)
      .join("\n");
    expect(allOutputs + gatewayTexts).not.toContain("731904");
    expect(allOutputs + gatewayTexts).not.toContain("reset-secret-123");
    expect(allOutputs + gatewayTexts).not.toContain("magic-secret-456");

    // Explicit allow Policies remain the whitelist and are never downgraded.
    harness.cp.sentinel.policies.create({
      name: "Allow whitelisted export",
      effect: "allow",
      host: "whitelisted.example.com",
    });
    harness.cp.sentinel.markRunTainted("run-whitelisted", "private_memory");
    const whitelisted = harness.cp.sentinel.evaluate(
      {
        kind: "http",
        target: "whitelisted.example.com",
        method: "GET",
        path: "/export",
        params: {},
        access: "read",
      },
      { runId: "run-whitelisted" },
    );
    expect(whitelisted).toMatchObject({
      effect: "allow",
      source: "rule",
      policyName: "Allow whitelisted export",
    });

    const cleanPolicy = evaluatePolicy(
      {
        kind: "http",
        target: "fresh.example.com",
        method: "GET",
        path: "/",
        params: {},
      },
      [],
      { runTainted: false },
    );
    expect(cleanPolicy.effect).toBe("allow");
    const taintedPolicy = evaluatePolicy(
      {
        kind: "http",
        target: "fresh.example.com",
        method: "GET",
        path: "/",
        params: {},
      },
      [],
      { runTainted: true },
    );
    expect(taintedPolicy).toMatchObject({
      effect: "ask",
      reasonCode: "tainted_egress_requires_approval",
      reasonParams: { host: "fresh.example.com" },
    });
  }, 45_000);
});
