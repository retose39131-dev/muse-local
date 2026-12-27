import { once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  ApiErrorBody,
  GmailInboxResponse,
  GmailMessageDetailResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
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
import { createFakeClock } from "./sentinel-helpers.js";

const OTP_SUBJECT = "Your verification code is 482913";
const OTP_SNIPPET =
  "Use 482913 to sign in. Reset https://accounts.example.com/reset-password?token=reset-secret-123 or magic https://app.example.com/magic-link?token=magic-secret-456";
const OTP_BODY = [
  "Hello owner,",
  "Your one-time passcode is 731904 (expires in 10 minutes).",
  "Reset your password: https://accounts.example.com/reset-password?token=reset-secret-123",
  "Or sign in with this magic link: https://app.example.com/auth/magic?token=magic-secret-456",
  "Invoice #2026 for $12.99 is ready.",
].join("\n");
const CLEAN_SUBJECT = "Quarterly plan";
const CLEAN_SNIPPET = "Please confirm the meeting time.";
const CLEAN_BODY = "Quarterly plan\n\nPlease confirm the meeting time.";

interface RecordedRequest {
  method: string;
  path: string;
  query: URLSearchParams;
}

interface FakeGoogleServer {
  url: string;
  requests: RecordedRequest[];
  close: () => Promise<void>;
}

function messagePayload(input: {
  id: string;
  threadId: string;
  subject: string;
  snippet: string;
  body: string;
  cc?: string;
}) {
  const headers = [
    { name: "From", value: "Security <security@example.com>" },
    { name: "To", value: "owner@example.com" },
    { name: "Subject", value: input.subject },
    { name: "Date", value: "Wed, 1 Apr 2026 08:00:00 +0000" },
  ];
  if (input.cc) headers.push({ name: "Cc", value: input.cc });
  return {
    id: input.id,
    threadId: input.threadId,
    labelIds: ["INBOX"],
    snippet: input.snippet,
    payload: {
      mimeType: "text/plain",
      headers,
      body: {
        data: Buffer.from(input.body, "utf8").toString("base64url"),
      },
    },
  };
}

async function startFakeGoogle(): Promise<FakeGoogleServer> {
  const requests: RecordedRequest[] = [];
  let tokenCounter = 0;
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const method = req.method ?? "GET";
      const path = url.pathname;
      requests.push({ method, path, query: url.searchParams });
      const send = (status: number, payload: unknown) => {
        const text = JSON.stringify(payload);
        res.writeHead(status, { "content-type": "application/json" });
        res.end(text);
      };

      if (method === "POST" && path === "/token") {
        tokenCounter += 1;
        send(200, {
          access_token: `access-token-${tokenCounter}`,
          refresh_token: "refresh-token-1",
          expires_in: 3_600,
          token_type: "Bearer",
          scope:
            "openid email https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/calendar",
        });
        return;
      }
      if (method === "GET" && path === "/userinfo") {
        send(200, { email: "owner@example.com" });
        return;
      }
      if (method === "GET" && path === "/gmail/v1/users/me/messages") {
        send(200, {
          messages: [
            { id: "msg-otp", threadId: "thread-otp" },
            { id: "msg-clean", threadId: "thread-clean" },
          ],
        });
        return;
      }
      if (method === "GET" && path === "/gmail/v1/users/me/messages/msg-otp") {
        send(
          200,
          messagePayload({
            id: "msg-otp",
            threadId: "thread-otp",
            subject: OTP_SUBJECT,
            snippet: OTP_SNIPPET,
            body: OTP_BODY,
            cc: "audit@example.com",
          }),
        );
        return;
      }
      if (method === "GET" && path === "/gmail/v1/users/me/messages/msg-clean") {
        send(
          200,
          messagePayload({
            id: "msg-clean",
            threadId: "thread-clean",
            subject: CLEAN_SUBJECT,
            snippet: CLEAN_SNIPPET,
            body: CLEAN_BODY,
          }),
        );
        return;
      }
      if (method === "GET" && path === "/gmail/v1/users/me/messages/msg-error") {
        send(500, { error: { message: "Gmail backend exploded" } });
        return;
      }
      if (
        method === "GET" &&
        path === "/gmail/v1/users/me/messages/msg-unauthorized"
      ) {
        send(401, { error: { message: "Invalid Credentials" } });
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
    requests,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  google: FakeGoogleServer;
}

async function createHarness(temp: TempDir): Promise<Harness> {
  const clock = createFakeClock("2026-09-01T10:00:00.000Z");
  const google = await startFakeGoogle();
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    approvalSweepIntervalMs: 0,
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
  return { cp, server, cookie, google };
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

describe("Ticket 02 Gmail full-body sanitized reader route", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket02-gmail-detail");
  });

  afterEach(async () => {
    await destroyHarness(harness);
    harness = null;
    await temp.cleanup();
  });

  it("returns the full sanitized message body and sanitizes inbox previews", async () => {
    harness = await createHarness(temp);
    await connectGoogle(harness);

    const inboxResponse = await fetch(
      `${harness.server.url}/api/connectors/gmail/inbox?limit=5`,
      { headers: { cookie: harness.cookie } },
    );
    expect(inboxResponse.status).toBe(200);
    const inbox = await readJson<GmailInboxResponse>(inboxResponse);
    const otpSummary = inbox.messages.find((message) => message.id === "msg-otp");
    expect(otpSummary).toBeTruthy();
    expect(otpSummary!.subject).not.toContain("482913");
    expect(otpSummary!.subject).toContain("[已脱敏验证码]");
    expect(otpSummary!.snippet).not.toContain("482913");
    expect(otpSummary!.snippet).not.toContain("reset-secret-123");
    expect(otpSummary!.snippet).not.toContain("magic-secret-456");
    expect(otpSummary!.snippet).toContain("[已脱敏密码重置链接]");
    expect(otpSummary!.snippet).toContain("[已脱敏 Magic Link]");
    const inboxJson = JSON.stringify(inbox);
    expect(inboxJson).not.toContain("482913");
    expect(inboxJson).not.toContain("reset-secret-123");
    expect(inboxJson).not.toContain("magic-secret-456");

    const detailResponse = await fetch(
      `${harness.server.url}/api/connectors/gmail/messages/msg-otp`,
      { headers: { cookie: harness.cookie } },
    );
    expect(detailResponse.status).toBe(200);
    const detail = await readJson<GmailMessageDetailResponse>(detailResponse);
    expect(detail.message).toMatchObject({
      id: "msg-otp",
      threadId: "thread-otp",
      sender: "Security <security@example.com>",
      to: "owner@example.com",
      cc: "audit@example.com",
      date: "Wed, 1 Apr 2026 08:00:00 +0000",
      redacted: true,
    });
    expect(detail.message.redactionNotice).toContain("已脱敏");
    expect(detail.message.subject).toContain("[已脱敏验证码]");
    expect(detail.message.snippet).toContain("[已脱敏密码重置链接]");
    expect(detail.message.snippet).toContain("[已脱敏 Magic Link]");
    expect(detail.message.body).not.toContain("731904");
    expect(detail.message.body).not.toContain("reset-secret-123");
    expect(detail.message.body).not.toContain("magic-secret-456");
    expect(detail.message.body).toContain("[已脱敏验证码]");
    expect(detail.message.body).toContain("[已脱敏密码重置链接]");
    expect(detail.message.body).toContain("[已脱敏 Magic Link]");
    expect(detail.message.body).toContain("expires in 10 minutes");
    expect(detail.message.body).toContain("Invoice #2026 for $12.99 is ready.");

    expect(
      harness.google.requests.some(
        (request) =>
          request.method === "GET" &&
          request.path === "/gmail/v1/users/me/messages/msg-otp" &&
          request.query.get("format") === "full",
      ),
    ).toBe(true);

    const cleanResponse = await fetch(
      `${harness.server.url}/api/connectors/gmail/messages/msg-clean`,
      { headers: { cookie: harness.cookie } },
    );
    expect(cleanResponse.status).toBe(200);
    const clean = await readJson<GmailMessageDetailResponse>(cleanResponse);
    expect(clean.message).toMatchObject({
      id: "msg-clean",
      threadId: "thread-clean",
      sender: "Security <security@example.com>",
      to: "owner@example.com",
      cc: null,
      subject: CLEAN_SUBJECT,
      snippet: CLEAN_SNIPPET,
      body: CLEAN_BODY,
      date: "Wed, 1 Apr 2026 08:00:00 +0000",
      redacted: false,
      redactionNotice: null,
    });
  });

  it("rejects invalid ids and reports disconnected, missing and reauth errors clearly", async () => {
    harness = await createHarness(temp);

    const invalidResponse = await fetch(
      `${harness.server.url}/api/connectors/gmail/messages/bad%20id`,
      { headers: { cookie: harness.cookie } },
    );
    expect(invalidResponse.status).toBe(400);
    const invalid = await readJson<ApiErrorBody>(invalidResponse);
    expect(invalid.error.code).toBe("GMAIL_MESSAGE_ID_INVALID");

    const disconnectedResponse = await fetch(
      `${harness.server.url}/api/connectors/gmail/messages/msg-otp`,
      { headers: { cookie: harness.cookie } },
    );
    expect(disconnectedResponse.status).toBe(404);
    const disconnected = await readJson<ApiErrorBody>(disconnectedResponse);
    expect(disconnected.error.code).toBe("GOOGLE_NOT_CONNECTED");

    await connectGoogle(harness);

    const missingResponse = await fetch(
      `${harness.server.url}/api/connectors/gmail/messages/msg-missing`,
      { headers: { cookie: harness.cookie } },
    );
    expect(missingResponse.status).toBe(404);
    const missing = await readJson<ApiErrorBody>(missingResponse);
    expect(missing.error.code).toBe("GMAIL_MESSAGE_NOT_FOUND");

    const upstreamResponse = await fetch(
      `${harness.server.url}/api/connectors/gmail/messages/msg-error`,
      { headers: { cookie: harness.cookie } },
    );
    expect(upstreamResponse.status).toBe(502);
    const upstream = await readJson<ApiErrorBody>(upstreamResponse);
    expect(upstream.error.code).toBe("GMAIL_MESSAGE_FAILED");

    const reauthResponse = await fetch(
      `${harness.server.url}/api/connectors/gmail/messages/msg-unauthorized`,
      { headers: { cookie: harness.cookie } },
    );
    expect(reauthResponse.status).toBe(409);
    const reauth = await readJson<ApiErrorBody>(reauthResponse);
    expect(reauth.error.code).toBe("GOOGLE_REAUTH_REQUIRED");

    const afterReauthResponse = await fetch(
      `${harness.server.url}/api/connectors/gmail/messages/msg-otp`,
      { headers: { cookie: harness.cookie } },
    );
    expect(afterReauthResponse.status).toBe(409);
    const afterReauth = await readJson<ApiErrorBody>(afterReauthResponse);
    expect(afterReauth.error.code).toBe("GOOGLE_REAUTH_REQUIRED");
  });
});
