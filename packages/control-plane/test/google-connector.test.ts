import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  ApprovalListResponse,
  ApprovalResponse,
  AuditLogListResponse,
  ConnectorListResponse,
  ConnectorPermissionsResponse,
  ConnectorResponse,
  MainChatStateResponse,
  RunDto,
  SendMessageResponse,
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
import {
  ScriptedLlmGateway,
  streamText,
  toolCallStream,
} from "./scripted-gateway.js";
import { createFakeClock, type FakeClock } from "./sentinel-helpers.js";

const CLIENT_ID = "test-client-id.apps.googleusercontent.com";
const CLIENT_SECRET = "GOCSPX-test-client-secret";
const AUTH_CODE = "test-auth-code";
const SCOPE =
  "openid email https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/calendar";

interface RecordedGoogleRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: http.IncomingHttpHeaders;
  body: string;
}

interface FakeGoogleServer {
  url: string;
  requests: RecordedGoogleRequest[];
  tokenRequests: URLSearchParams[];
  revokeTokens: string[];
  sentRawMessages: string[];
  draftRawMessages: string[];
  calendarWrites: Array<{ method: string; path: string; body: Record<string, unknown> }>;
  authExpiresIn: number;
  failRefresh: boolean;
  requestsTo: (method: string, pathPrefix: string) => RecordedGoogleRequest[];
  close: () => Promise<void>;
}

function decodeBase64Url(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(
    normalized.length + ((4 - (normalized.length % 4)) % 4),
    "=",
  );
  return Buffer.from(padded, "base64").toString("utf8");
}

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      resolve(address.port);
    });
  });
}

async function startFakeGoogle(): Promise<FakeGoogleServer> {
  const requests: RecordedGoogleRequest[] = [];
  const tokenRequests: URLSearchParams[] = [];
  const revokeTokens: string[] = [];
  const sentRawMessages: string[] = [];
  const draftRawMessages: string[] = [];
  const calendarWrites: Array<{
    method: string;
    path: string;
    body: Record<string, unknown>;
  }> = [];
  const issuedAccessTokens = new Set<string>();
  let accessCounter = 0;
  const state = {
    authExpiresIn: 3_600,
    failRefresh: false,
  };

  const jsonResponse = (
    res: http.ServerResponse,
    status: number,
    payload: unknown,
  ): void => {
    const text = JSON.stringify(payload);
    res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
    res.end(text);
  };

  const checkBearer = (
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): boolean => {
    const auth = req.headers.authorization ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (!token || !issuedAccessTokens.has(token)) {
      jsonResponse(res, 401, {
        error: { code: 401, message: "Invalid Credentials" },
      });
      return false;
    }
    return true;
  };

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const path = url.pathname;
      const body = Buffer.concat(chunks).toString("utf8");
      const method = req.method ?? "GET";
      requests.push({
        method,
        path,
        query: url.searchParams,
        headers: req.headers,
        body,
      });

      if (method === "POST" && path === "/oauth/token") {
        const params = new URLSearchParams(body);
        tokenRequests.push(params);
        const grantType = params.get("grant_type");
        if (params.get("client_id") !== CLIENT_ID || params.get("client_secret") !== CLIENT_SECRET) {
          jsonResponse(res, 401, {
            error: "invalid_client",
            error_description: "Wrong OAuth client credentials",
          });
          return;
        }
        if (grantType === "authorization_code") {
          if (
            params.get("code") !== AUTH_CODE ||
            params.get("redirect_uri") !==
              `${controlBaseUrl}/api/connectors/google/callback`
          ) {
            jsonResponse(res, 400, {
              error: "invalid_grant",
              error_description: "Wrong authorization code or redirect URI",
            });
            return;
          }
          accessCounter += 1;
          const accessToken = `access-token-${accessCounter}`;
          issuedAccessTokens.add(accessToken);
          jsonResponse(res, 200, {
            access_token: accessToken,
            refresh_token: "refresh-token-1",
            expires_in: state.authExpiresIn,
            token_type: "Bearer",
            scope: SCOPE,
          });
          return;
        }
        if (grantType === "refresh_token") {
          if (state.failRefresh) {
            jsonResponse(res, 400, {
              error: "invalid_grant",
              error_description: "Token has been expired or revoked.",
            });
            return;
          }
          if (params.get("refresh_token") !== "refresh-token-1") {
            jsonResponse(res, 400, {
              error: "invalid_grant",
              error_description: "Unknown refresh token",
            });
            return;
          }
          accessCounter += 1;
          const accessToken = `access-token-${accessCounter}`;
          issuedAccessTokens.add(accessToken);
          jsonResponse(res, 200, {
            access_token: accessToken,
            expires_in: state.authExpiresIn,
            token_type: "Bearer",
            scope: SCOPE,
          });
          return;
        }
        jsonResponse(res, 400, { error: "unsupported_grant_type" });
        return;
      }

      if (method === "POST" && path === "/oauth/revoke") {
        revokeTokens.push(new URLSearchParams(body).get("token") ?? "");
        res.writeHead(200, { "content-type": "application/json" });
        res.end("{}");
        return;
      }

      if (method === "GET" && path === "/oauth/userinfo") {
        if (!checkBearer(req, res)) return;
        jsonResponse(res, 200, {
          email: "owner@example.com",
          verified_email: true,
        });
        return;
      }

      if (path.startsWith("/gmail/v1/users/me")) {
        if (!checkBearer(req, res)) return;
        if (method === "GET" && path === "/gmail/v1/users/me/messages") {
          const q = url.searchParams.get("q") ?? "";
          const ids = q.includes("from:alice") ? ["msg-search"] : ["msg-1", "msg-2"];
          jsonResponse(res, 200, {
            messages: ids.map((id) => ({ id, threadId: `thread-${id}` })),
            resultSizeEstimate: ids.length,
          });
          return;
        }
        const modifyMatch = path.match(
          /^\/gmail\/v1\/users\/me\/messages\/([^/]+)\/modify$/,
        );
        if (method === "POST" && modifyMatch?.[1]) {
          const messageId = decodeURIComponent(modifyMatch[1]);
          const parsed = JSON.parse(body || "{}") as {
            addLabelIds?: string[];
            removeLabelIds?: string[];
          };
          const labels = new Set(["INBOX"]);
          for (const label of parsed.addLabelIds ?? []) labels.add(label);
          for (const label of parsed.removeLabelIds ?? []) labels.delete(label);
          jsonResponse(res, 200, {
            id: messageId,
            labelIds: [...labels],
          });
          return;
        }
        const messageMatch = path.match(/^\/gmail\/v1\/users\/me\/messages\/([^/]+)$/);
        if (method === "GET" && messageMatch?.[1]) {
          const messageId = decodeURIComponent(messageMatch[1]);
          jsonResponse(res, 200, {
            id: messageId,
            threadId: `thread-${messageId}`,
            labelIds: ["INBOX", "UNREAD"],
            snippet: `Snippet for ${messageId}`,
            payload: {
              mimeType: "text/plain",
              headers: [
                { name: "From", value: "Alice <alice@example.com>" },
                { name: "To", value: "owner@example.com" },
                {
                  name: "Subject",
                  value: messageId === "msg-1" ? "Welcome" : "Invoice",
                },
                { name: "Date", value: "Wed, 1 Apr 2026 08:00:00 +0000" },
              ],
              body: {
                data: Buffer.from(`Body for ${messageId}`, "utf8").toString(
                  "base64url",
                ),
              },
            },
          });
          return;
        }
        if (method === "DELETE" && messageMatch?.[1]) {
          res.writeHead(204);
          res.end();
          return;
        }
        if (method === "POST" && path === "/gmail/v1/users/me/drafts") {
          const parsed = JSON.parse(body || "{}") as {
            message?: { raw?: string };
          };
          const raw = parsed.message?.raw ?? "";
          draftRawMessages.push(decodeBase64Url(raw));
          jsonResponse(res, 200, {
            id: "draft-1",
            message: { id: "msg-draft-1", threadId: "thread-draft-1" },
          });
          return;
        }
        if (method === "POST" && path === "/gmail/v1/users/me/messages/send") {
          const parsed = JSON.parse(body || "{}") as { raw?: string };
          sentRawMessages.push(decodeBase64Url(parsed.raw ?? ""));
          jsonResponse(res, 200, {
            id: "sent-1",
            threadId: "thread-sent-1",
            labelIds: ["SENT"],
          });
          return;
        }
        jsonResponse(res, 404, { error: { message: "Unknown Gmail route" } });
        return;
      }

      if (path.startsWith("/calendar/v3")) {
        if (!checkBearer(req, res)) return;
        if (
          method === "GET" &&
          path === "/calendar/v3/calendars/primary/events"
        ) {
          jsonResponse(res, 200, {
            items: [
              {
                id: "evt-1",
                summary: "Team sync",
                status: "confirmed",
                start: { dateTime: "2026-05-01T09:00:00.000Z" },
                end: { dateTime: "2026-05-01T10:00:00.000Z" },
              },
            ],
          });
          return;
        }
        if (method === "POST" && path === "/calendar/v3/freeBusy") {
          const parsed = JSON.parse(body || "{}") as {
            timeMin?: string;
            timeMax?: string;
          };
          jsonResponse(res, 200, {
            timeMin: parsed.timeMin,
            timeMax: parsed.timeMax,
            calendars: {
              primary: {
                busy: [
                  {
                    start: "2026-05-01T09:00:00.000Z",
                    end: "2026-05-01T10:00:00.000Z",
                  },
                ],
              },
            },
          });
          return;
        }
        if (
          method === "POST" &&
          path === "/calendar/v3/calendars/primary/events"
        ) {
          const parsed = JSON.parse(body || "{}") as Record<string, unknown>;
          calendarWrites.push({ method, path, body: parsed });
          jsonResponse(res, 200, {
            id: "evt-created-1",
            status: "confirmed",
            ...parsed,
          });
          return;
        }
        const eventMatch = path.match(
          /^\/calendar\/v3\/calendars\/primary\/events\/([^/]+)$/,
        );
        if (method === "PATCH" && eventMatch?.[1]) {
          const parsed = JSON.parse(body || "{}") as Record<string, unknown>;
          calendarWrites.push({ method, path, body: parsed });
          jsonResponse(res, 200, {
            id: decodeURIComponent(eventMatch[1]),
            status: "confirmed",
            summary: "Team sync",
            ...parsed,
          });
          return;
        }
        if (method === "DELETE" && eventMatch?.[1]) {
          calendarWrites.push({ method, path, body: {} });
          res.writeHead(204);
          res.end();
          return;
        }
        jsonResponse(res, 404, { error: { message: "Unknown Calendar route" } });
        return;
      }

      jsonResponse(res, 404, { error: { message: "Unknown fake Google route" } });
    });
  });
  const port = await listen(server);
  // Filled by createHarness once the control-plane test server is listening.
  let controlBaseUrl = "";
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    tokenRequests,
    revokeTokens,
    sentRawMessages,
    draftRawMessages,
    calendarWrites,
    get authExpiresIn() {
      return state.authExpiresIn;
    },
    set authExpiresIn(value: number) {
      state.authExpiresIn = value;
    },
    get failRefresh() {
      return state.failRefresh;
    },
    set failRefresh(value: boolean) {
      state.failRefresh = value;
    },
    requestsTo(method, pathPrefix) {
      return requests.filter(
        (request) =>
          request.method === method && request.path.startsWith(pathPrefix),
      );
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
    // Internal hook used by tests through the assignment below.
    setControlBaseUrl(value: string) {
      controlBaseUrl = value;
    },
  } as FakeGoogleServer & { setControlBaseUrl: (value: string) => void };
}

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  clock: FakeClock;
  gateway: ScriptedLlmGateway;
  google: FakeGoogleServer & { setControlBaseUrl: (value: string) => void };
}

async function createHarness(temp: TempDir): Promise<Harness> {
  const clock = createFakeClock("2026-04-01T08:00:00.000Z");
  const gateway = new ScriptedLlmGateway();
  const google = await startFakeGoogle();
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    llmGateway: gateway,
    approvalSweepIntervalMs: 0,
    googleWorkspaceEndpoints: {
      authorizeUrl: `${google.url}/oauth/authorize`,
      tokenUrl: `${google.url}/oauth/token`,
      revokeUrl: `${google.url}/oauth/revoke`,
      userInfoUrl: `${google.url}/oauth/userinfo`,
      gmailBaseUrl: `${google.url}/gmail/v1/users/me`,
      calendarBaseUrl: `${google.url}/calendar/v3`,
    },
  });
  const server = await startHttpServer(cp.app);
  google.setControlBaseUrl(server.url);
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
  return { cp, server, cookie, clock, gateway, google };
}

async function cleanupHarness(harness: Harness | null): Promise<void> {
  if (!harness) return;
  await harness.server.close();
  harness.cp.close();
  await harness.google.close();
}

async function waitUntil<T>(
  check: () =>
    | Promise<T | null | undefined | false>
    | T
    | null
    | undefined
    | false,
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

async function getConnectors(harness: Harness): Promise<ConnectorListResponse> {
  const response = await fetch(`${harness.server.url}/api/connectors`, {
    headers: { cookie: harness.cookie },
  });
  expect(response.status).toBe(200);
  return readJson<ConnectorListResponse>(response);
}

async function saveCredentials(harness: Harness): Promise<ConnectorResponse> {
  const response = await fetch(
    `${harness.server.url}/api/connectors/google/credentials`,
    {
      method: "PUT",
      headers: {
        cookie: harness.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
      }),
    },
  );
  expect(response.status).toBe(200);
  return readJson<ConnectorResponse>(response);
}

async function authorizeGoogle(harness: Harness): Promise<void> {
  const authorize = await fetch(
    `${harness.server.url}/api/connectors/google/authorize`,
    {
      headers: { cookie: harness.cookie },
      redirect: "manual",
    },
  );
  expect(authorize.status).toBe(302);
  const location = authorize.headers.get("location");
  expect(location).toBeTruthy();
  const authorizeUrl = new URL(location!);
  expect(authorizeUrl.searchParams.get("client_id")).toBe(CLIENT_ID);
  expect(authorizeUrl.searchParams.get("response_type")).toBe("code");
  expect(authorizeUrl.searchParams.get("access_type")).toBe("offline");
  expect(authorizeUrl.searchParams.get("prompt")).toBe("consent");
  expect(authorizeUrl.searchParams.get("scope")).toContain("gmail.modify");
  expect(authorizeUrl.searchParams.get("scope")).toContain("calendar");
  const state = authorizeUrl.searchParams.get("state");
  expect(state).toBeTruthy();

  const callback = await fetch(
    `${harness.server.url}/api/connectors/google/callback?code=${AUTH_CODE}&state=${state}`,
    {
      headers: { cookie: harness.cookie },
      redirect: "manual",
    },
  );
  expect(callback.status).toBe(302);
  expect(callback.headers.get("location")).toContain("view=connectors");
  expect(callback.headers.get("location")).toContain("google=connected");
}

async function connectGoogle(harness: Harness): Promise<void> {
  await saveCredentials(harness);
  await authorizeGoogle(harness);
}

async function sendMessage(
  harness: Harness,
  content: string,
): Promise<SendMessageResponse> {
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
  return readJson<SendMessageResponse>(response);
}

async function getRun(harness: Harness, runId: string): Promise<RunDto> {
  const response = await fetch(`${harness.server.url}/api/runs/${runId}`, {
    headers: { cookie: harness.cookie },
  });
  expect(response.status).toBe(200);
  return readJson<RunDto>(response);
}

async function waitForRun(
  harness: Harness,
  runId: string,
  status = "completed",
): Promise<RunDto> {
  return waitUntil(async () => {
    const run = await getRun(harness, runId);
    return run.status === status ? run : null;
  });
}

async function getState(harness: Harness): Promise<MainChatStateResponse> {
  const response = await fetch(`${harness.server.url}/api/threads/main`, {
    headers: { cookie: harness.cookie },
  });
  expect(response.status).toBe(200);
  return readJson<MainChatStateResponse>(response);
}

async function getPendingApprovals(
  harness: Harness,
): Promise<ApprovalListResponse> {
  const response = await fetch(
    `${harness.server.url}/api/approvals?status=pending`,
    { headers: { cookie: harness.cookie } },
  );
  expect(response.status).toBe(200);
  return readJson<ApprovalListResponse>(response);
}

async function decide(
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

async function getAudit(harness: Harness): Promise<AuditLogListResponse> {
  const response = await fetch(`${harness.server.url}/api/sentinel/audit`, {
    headers: { cookie: harness.cookie },
  });
  expect(response.status).toBe(200);
  return readJson<AuditLogListResponse>(response);
}

describe("Google Workspace BYO OAuth Connector", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("google-connector");
  });

  afterEach(async () => {
    await cleanupHarness(harness);
    harness = null;
    await temp.cleanup();
  });

  it("serves a read-only Gmail inbox that stays disconnected until Google is connected", async () => {
    harness = await createHarness(temp);
    const before = await fetch(
      `${harness.server.url}/api/connectors/gmail/inbox`,
      { headers: { cookie: harness.cookie } },
    );
    expect(before.status).toBe(200);
    expect(await readJson(before)).toEqual({
      connected: false,
      accountEmail: null,
      messages: [],
    });

    await connectGoogle(harness);
    const response = await fetch(
      `${harness.server.url}/api/connectors/gmail/inbox`,
      { headers: { cookie: harness.cookie } },
    );
    expect(response.status).toBe(200);
    const body = await readJson<{
      connected: boolean;
      accountEmail: string | null;
      messages: Array<Record<string, unknown>>;
    }>(response);
    expect(body.connected).toBe(true);
    expect(body.accountEmail).toBe("owner@example.com");
    expect(body.messages).toHaveLength(2);
    expect(body.messages[0]).toMatchObject({
      id: "msg-1",
      sender: "Alice <alice@example.com>",
      subject: "Welcome",
      snippet: "Snippet for msg-1",
      date: "Wed, 1 Apr 2026 08:00:00 +0000",
    });
    expect(
      harness.google.requests.some(
        (request) =>
          request.method === "GET" &&
          request.path === "/gmail/v1/users/me/messages",
      ),
    ).toBe(true);
  });

  it("guides BYO OAuth credentials, encrypts client/token secrets in Vault, completes callback and revokes on disconnect", async () => {
    harness = await createHarness(temp);
    const initial = await getConnectors(harness);
    expect(initial.connectors[0]).toMatchObject({
      id: "google",
      configured: false,
      connected: false,
      needsReauth: false,
      status: "disconnected",
      clientIdMasked: null,
    });
    expect(initial.connectors[0]?.redirectUri).toBe(
      `${harness.server.url}/api/connectors/google/callback`,
    );
    expect(initial.permissions).toEqual({
      gmail: { read: "allow", write: "ask" },
      calendar: { read: "allow", write: "ask" },
    });

    const saved = await saveCredentials(harness);
    expect(saved.connector.configured).toBe(true);
    expect(saved.connector.clientIdMasked).toBe("••••.com");
    expect(JSON.stringify(saved)).not.toContain(CLIENT_SECRET);
    expect(JSON.stringify(saved)).not.toContain(CLIENT_ID);

    const vaultRows = harness.cp.sqlite
      .prepare("select name, ciphertext from vault_secrets where scope = ?")
      .all("connector_google") as Array<{ name: string; ciphertext: string }>;
    const names = vaultRows.map((row) => row.name).sort();
    expect(names).toEqual(["client_id", "client_secret"]);
    for (const row of vaultRows) {
      expect(row.ciphertext).not.toContain(CLIENT_SECRET);
      expect(row.ciphertext).not.toContain(CLIENT_ID);
    }

    await authorizeGoogle(harness);
    const connected = await getConnectors(harness);
    expect(connected.connectors[0]).toMatchObject({
      configured: true,
      connected: true,
      needsReauth: false,
      status: "connected",
      accountEmail: "owner@example.com",
    });
    expect(connected.connectors[0]?.accessTokenExpiresAt).toBe(
      "2026-04-01T09:00:00.000Z",
    );
    const exchange = harness.google.tokenRequests.find(
      (params) => params.get("grant_type") === "authorization_code",
    );
    expect(exchange?.get("code")).toBe(AUTH_CODE);
    expect(exchange?.get("client_id")).toBe(CLIENT_ID);
    expect(exchange?.get("client_secret")).toBe(CLIENT_SECRET);
    expect(exchange?.get("redirect_uri")).toBe(
      `${harness.server.url}/api/connectors/google/callback`,
    );

    const tokenRows = harness.cp.sqlite
      .prepare("select name, ciphertext from vault_secrets where scope = ?")
      .all("connector_google") as Array<{ name: string; ciphertext: string }>;
    expect(tokenRows.map((row) => row.name).sort()).toEqual([
      "access_token",
      "client_id",
      "client_secret",
      "refresh_token",
    ]);
    for (const row of tokenRows) {
      expect(row.ciphertext).not.toContain("access-token-1");
      expect(row.ciphertext).not.toContain("refresh-token-1");
    }

    const disconnect = await fetch(
      `${harness.server.url}/api/connectors/google`,
      {
        method: "DELETE",
        headers: { cookie: harness.cookie },
      },
    );
    expect(disconnect.status).toBe(200);
    const disconnectBody = await readJson<ConnectorResponse>(disconnect);
    expect(disconnectBody.connector).toMatchObject({
      configured: true,
      connected: false,
      status: "disconnected",
      accountEmail: null,
    });
    expect(harness.google.revokeTokens).toContain("refresh-token-1");
    const remainingRows = harness.cp.sqlite
      .prepare("select name from vault_secrets where scope = ?")
      .all("connector_google") as Array<{ name: string }>;
    expect(remainingRows.map((row) => row.name).sort()).toEqual([
      "client_id",
      "client_secret",
    ]);

    const invalidState = await fetch(
      `${harness.server.url}/api/connectors/google/callback?code=${AUTH_CODE}&state=unknown`,
      {
        headers: { cookie: harness.cookie },
        redirect: "manual",
      },
    );
    expect(invalidState.status).toBe(302);
    expect(invalidState.headers.get("location")).toContain("google=error");
  });

  it("allows Gmail and Calendar reads through Sentinel audit and refreshes expired access tokens over real HTTP", async () => {
    harness = await createHarness(temp);
    await connectGoogle(harness);

    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-gmail-list",
          name: "gmail_list_messages",
          arguments: { maxResults: 2 },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Inbox loaded."]));
    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-gmail-search",
          name: "gmail_search_messages",
          arguments: { query: "from:alice", maxResults: 1 },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Search complete."]));
    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-gmail-get",
          name: "gmail_get_message",
          arguments: { messageId: "msg-1" },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Message read."]));
    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-calendar-list",
          name: "calendar_list_events",
          arguments: {
            timeMin: "2026-05-01T00:00:00.000Z",
            timeMax: "2026-05-02T00:00:00.000Z",
          },
        },
        {
          id: "call-calendar-freebusy",
          name: "calendar_get_freebusy",
          arguments: {
            timeMin: "2026-05-01T00:00:00.000Z",
            timeMax: "2026-05-02T00:00:00.000Z",
          },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Calendar checked."]));

    const first = await sendMessage(harness, "Check my Gmail");
    await waitForRun(harness, first.run.id);
    const second = await sendMessage(harness, "Search Gmail from Alice");
    await waitForRun(harness, second.run.id);
    const third = await sendMessage(harness, "Read message msg-1");
    await waitForRun(harness, third.run.id);
    const fourth = await sendMessage(harness, "Check my calendar");
    await waitForRun(harness, fourth.run.id);

    expect((await getPendingApprovals(harness)).approvals).toHaveLength(0);
    const state = await getState(harness);
    const toolMessages = state.messages
      .filter((message) => message.role === "assistant")
      .map((message) => message.content);
    expect(toolMessages).toContain("Inbox loaded.");
    expect(toolMessages).toContain("Calendar checked.");

    const gmailListRequests = harness.google.requestsTo(
      "GET",
      "/gmail/v1/users/me/messages",
    );
    expect(gmailListRequests.length).toBeGreaterThan(0);
    expect(gmailListRequests[0]?.headers.authorization).toBe(
      "Bearer access-token-1",
    );
    expect(
      gmailListRequests.some((request) =>
        (request.query.get("q") ?? "").includes("from:alice"),
      ),
    ).toBe(true);
    const calendarList = harness.google.requestsTo(
      "GET",
      "/calendar/v3/calendars/primary/events",
    );
    expect(calendarList).toHaveLength(1);
    expect(
      harness.google.requestsTo("POST", "/calendar/v3/freeBusy"),
    ).toHaveLength(1);

    const auditBeforeRefresh = await getAudit(harness);
    expect(
      auditBeforeRefresh.entries.find(
        (entry) =>
          entry.actionKind === "connector" &&
          entry.target === "gmail" &&
          entry.method === "list_messages" &&
          entry.runId === first.run.id,
      ),
    ).toMatchObject({
      decision: "allow",
      source: "default",
      approvalId: null,
    });
    expect(
      auditBeforeRefresh.entries.find(
        (entry) =>
          entry.target === "calendar" && entry.method === "get_freebusy",
      ),
    ).toMatchObject({ decision: "allow", approvalId: null });

    // Advance past token expiry: the next tool call must silently refresh.
    harness.clock.advance(3_601_000);
    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-gmail-list-after-expiry",
          name: "gmail_list_messages",
          arguments: { maxResults: 1 },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Refreshed and loaded."]));
    const fifth = await sendMessage(harness, "Check Gmail after expiry");
    await waitForRun(harness, fifth.run.id);

    const refreshRequest = harness.google.tokenRequests.find(
      (params) => params.get("grant_type") === "refresh_token",
    );
    expect(refreshRequest?.get("refresh_token")).toBe("refresh-token-1");
    expect(refreshRequest?.get("client_id")).toBe(CLIENT_ID);
    expect(refreshRequest?.get("client_secret")).toBe(CLIENT_SECRET);
    const refreshedStatus = await getConnectors(harness);
    expect(refreshedStatus.connectors[0]).toMatchObject({
      status: "connected",
      lastRefreshAt: harness.clock.clock().toISOString(),
      accessTokenExpiresAt: new Date(
        harness.clock.nowMs() + 3_600_000,
      ).toISOString(),
    });
    const latestGmailRequest = harness.google.requestsTo(
      "GET",
      "/gmail/v1/users/me/messages",
    ).at(-1);
    expect(latestGmailRequest?.headers.authorization).toBe(
      "Bearer access-token-2",
    );
  });

  it("asks for writes and executes Owner-edited email bodies and calendar times after approval", async () => {
    harness = await createHarness(temp);
    await connectGoogle(harness);

    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-send-email",
          name: "gmail_send_email",
          arguments: {
            to: "friend@example.com",
            subject: "Weekend plan",
            body: "Original body from the model",
          },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Email sent after review."]));
    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-create-event",
          name: "calendar_create_event",
          arguments: {
            summary: "Lunch",
            start: "2026-05-02T12:00:00.000Z",
            end: "2026-05-02T13:00:00.000Z",
          },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Calendar event created."]));

    const emailRun = await sendMessage(harness, "Send the weekend email");
    const emailApproval = await waitUntil(async () => {
      const pending = await getPendingApprovals(harness!);
      return pending.approvals.find(
        (approval) => approval.runId === emailRun.run.id,
      );
    });
    expect(emailApproval).toMatchObject({
      actionKind: "connector",
      target: "gmail",
      method: "send_email",
      status: "pending",
      params: {
        to: "friend@example.com",
        subject: "Weekend plan",
        body: "Original body from the model",
      },
    });
    expect((await getRun(harness, emailRun.run.id)).status).toBe(
      "waiting_approval",
    );
    expect(harness.google.sentRawMessages).toHaveLength(0);

    const editedEmail = await decide(harness, emailApproval.id, {
      action: "edit_approve",
      params: {
        to: "friend@example.com",
        subject: "Updated weekend plan",
        body: "Edited body from the Owner",
      },
    });
    expect(editedEmail.approval).toMatchObject({
      status: "edited",
      editedParams: {
        to: "friend@example.com",
        subject: "Updated weekend plan",
        body: "Edited body from the Owner",
      },
    });
    await waitForRun(harness, emailRun.run.id);
    expect(harness.google.sentRawMessages).toHaveLength(1);
    expect(harness.google.sentRawMessages[0]).toContain(
      "Subject: Updated weekend plan",
    );
    expect(harness.google.sentRawMessages[0]).toContain(
      "Edited body from the Owner",
    );
    expect(harness.google.sentRawMessages[0]).not.toContain(
      "Original body from the model",
    );

    const calendarRun = await sendMessage(harness, "Create a lunch event");
    const calendarApproval = await waitUntil(async () => {
      const pending = await getPendingApprovals(harness!);
      return pending.approvals.find(
        (approval) => approval.runId === calendarRun.run.id,
      );
    });
    expect(calendarApproval).toMatchObject({
      actionKind: "connector",
      target: "calendar",
      method: "create_event",
      status: "pending",
    });
    const editedCalendar = await decide(harness, calendarApproval.id, {
      action: "edit_approve",
      params: {
        summary: "Late lunch",
        start: "2026-05-02T14:00:00.000Z",
        end: "2026-05-02T15:00:00.000Z",
      },
    });
    expect(editedCalendar.approval.status).toBe("edited");
    await waitForRun(harness, calendarRun.run.id);
    expect(harness.google.calendarWrites).toHaveLength(1);
    expect(harness.google.calendarWrites[0]).toMatchObject({
      method: "POST",
      path: "/calendar/v3/calendars/primary/events",
      body: {
        summary: "Late lunch",
        start: { dateTime: "2026-05-02T14:00:00.000Z" },
        end: { dateTime: "2026-05-02T15:00:00.000Z" },
      },
    });

    const audit = await getAudit(harness);
    const emailAudit = audit.entries.find(
      (entry) => entry.approvalId === emailApproval.id,
    );
    expect(emailAudit).toMatchObject({
      target: "gmail",
      method: "send_email",
      decision: "ask",
      approvalStatus: "edited",
    });
    const calendarAudit = audit.entries.find(
      (entry) => entry.approvalId === calendarApproval.id,
    );
    expect(calendarAudit).toMatchObject({
      target: "calendar",
      method: "create_event",
      decision: "ask",
      approvalStatus: "edited",
    });
  });

  it("executes every built-in Gmail and Calendar write tool and records Sentinel audit entries", async () => {
    harness = await createHarness(temp);
    await connectGoogle(harness);
    const permissionsResponse = await fetch(
      `${harness.server.url}/api/connectors/google/permissions`,
      {
        method: "PUT",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          gmail: { write: "allow" },
          calendar: { write: "allow" },
        }),
      },
    );
    expect(permissionsResponse.status).toBe(200);
    const permissions = await readJson<ConnectorPermissionsResponse>(
      permissionsResponse,
    );
    expect(permissions.permissions.gmail.write).toBe("allow");
    expect(permissions.permissions.calendar.write).toBe("allow");

    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-draft",
          name: "gmail_create_draft",
          arguments: {
            to: "draft@example.com",
            subject: "Draft subject",
            body: "Draft body",
          },
        },
        {
          id: "call-archive",
          name: "gmail_archive_message",
          arguments: { messageId: "msg-1" },
        },
        {
          id: "call-star",
          name: "gmail_star_message",
          arguments: { messageId: "msg-1", starred: true },
        },
        {
          id: "call-delete-mail",
          name: "gmail_delete_message",
          arguments: { messageId: "msg-2" },
        },
        {
          id: "call-update-event",
          name: "calendar_update_event",
          arguments: {
            eventId: "evt-1",
            summary: "Moved sync",
            start: "2026-05-01T11:00:00.000Z",
            end: "2026-05-01T12:00:00.000Z",
          },
        },
        {
          id: "call-delete-event",
          name: "calendar_delete_event",
          arguments: { eventId: "evt-1" },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["All writes completed."]));

    const run = await sendMessage(harness, "Run all connector writes");
    await waitForRun(harness, run.run.id);
    expect((await getPendingApprovals(harness)).approvals).toHaveLength(0);

    expect(harness.google.draftRawMessages).toHaveLength(1);
    expect(harness.google.draftRawMessages[0]).toContain("Draft body");
    expect(
      harness.google.requestsTo("DELETE", "/gmail/v1/users/me/messages/msg-2"),
    ).toHaveLength(1);
    const modifyRequests = harness.google.requestsTo(
      "POST",
      "/gmail/v1/users/me/messages/",
    );
    expect(
      modifyRequests.filter((request) => request.path.endsWith("/modify")),
    ).toHaveLength(2);
    expect(
      harness.google.calendarWrites.some(
        (write) =>
          write.method === "PATCH" && write.path.includes("/events/evt-1"),
      ),
    ).toBe(true);
    expect(
      harness.google.calendarWrites.some(
        (write) =>
          write.method === "DELETE" && write.path.includes("/events/evt-1"),
      ),
    ).toBe(true);

    const audit = await getAudit(harness);
    const methods = audit.entries
      .filter((entry) => entry.runId === run.run.id)
      .map((entry) => `${entry.target}:${entry.method}:${entry.decision}`);
    expect(methods).toEqual(
      expect.arrayContaining([
        "gmail:create_draft:allow",
        "gmail:archive_message:allow",
        "gmail:star_message:allow",
        "gmail:delete_message:allow",
        "calendar:update_event:allow",
        "calendar:delete_event:allow",
      ]),
    );
  });

  it("applies Connector read/write permission overrides to Sentinel decisions", async () => {
    harness = await createHarness(temp);
    await connectGoogle(harness);

    const update = await fetch(
      `${harness.server.url}/api/connectors/google/permissions`,
      {
        method: "PUT",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          gmail: { read: "ask", write: "allow" },
          calendar: { read: "deny" },
        }),
      },
    );
    expect(update.status).toBe(200);

    // Gmail read now requires approval.
    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-gmail-read-ask",
          name: "gmail_list_messages",
          arguments: { maxResults: 1 },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Read after approval."]));
    const askRun = await sendMessage(harness, "List Gmail with ask policy");
    const askApproval = await waitUntil(async () => {
      const pending = await getPendingApprovals(harness!);
      return pending.approvals.find(
        (approval) => approval.runId === askRun.run.id,
      );
    });
    expect(askApproval).toMatchObject({
      target: "gmail",
      method: "list_messages",
      status: "pending",
    });
    await decide(harness, askApproval.id, { action: "approve" });
    await waitForRun(harness, askRun.run.id);
    const askAudit = (await getAudit(harness)).entries.find(
      (entry) => entry.approvalId === askApproval.id,
    );
    expect(askAudit).toMatchObject({
      decision: "ask",
      approvalStatus: "approved",
    });

    // Gmail write now runs without approval.
    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-gmail-write-allow",
          name: "gmail_send_email",
          arguments: {
            to: "allowed@example.com",
            subject: "Allowed",
            body: "No approval needed",
          },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Sent automatically."]));
    const allowRun = await sendMessage(harness, "Send Gmail with allow policy");
    await waitForRun(harness, allowRun.run.id);
    expect(harness.google.sentRawMessages).toHaveLength(1);
    expect(
      (await getPendingApprovals(harness)).approvals.filter(
        (approval) => approval.runId === allowRun.run.id,
      ),
    ).toHaveLength(0);
    const allowAudit = (await getAudit(harness)).entries.find(
      (entry) => entry.runId === allowRun.run.id,
    );
    expect(allowAudit).toMatchObject({
      target: "gmail",
      method: "send_email",
      decision: "allow",
    });

    // Calendar read now denied without creating an approval.
    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-calendar-read-deny",
          name: "calendar_list_events",
          arguments: {
            timeMin: "2026-05-01T00:00:00.000Z",
            timeMax: "2026-05-02T00:00:00.000Z",
          },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Calendar denied."]));
    const denyRun = await sendMessage(harness, "List calendar with deny policy");
    await waitForRun(harness, denyRun.run.id);
    expect(
      (await getPendingApprovals(harness)).approvals.filter(
        (approval) => approval.runId === denyRun.run.id,
      ),
    ).toHaveLength(0);
    const denyAudit = (await getAudit(harness)).entries.find(
      (entry) => entry.runId === denyRun.run.id,
    );
    expect(denyAudit).toMatchObject({
      target: "calendar",
      method: "list_events",
      decision: "deny",
    });
    const state = await getState(harness);
    const lastTool = state.messages
      .filter((message) => message.role === "assistant")
      .at(-1)?.content;
    expect(lastTool).toContain("Calendar denied.");
  });

  it("marks the connector needs_reauth on refresh failure and allows reauthorization", async () => {
    harness = await createHarness(temp);
    await connectGoogle(harness);

    harness.google.failRefresh = true;
    harness.clock.advance(3_601_000);
    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-gmail-refresh-fail",
          name: "gmail_list_messages",
          arguments: { maxResults: 1 },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["I need you to reconnect Google."]));
    const failedRun = await sendMessage(harness, "Check Gmail after token expiry");
    await waitForRun(harness, failedRun.run.id);

    expect(
      harness.google.tokenRequests.filter(
        (params) => params.get("grant_type") === "refresh_token",
      ),
    ).toHaveLength(1);
    const status = await getConnectors(harness);
    expect(status.connectors[0]).toMatchObject({
      configured: true,
      connected: false,
      needsReauth: true,
      status: "needs_reauth",
    });
    expect(status.connectors[0]?.lastError).toContain(
      "Token has been expired or revoked",
    );

    const toolContents = harness.gateway.requests
      .flatMap((request) => request.messages)
      .filter((message) => message.role === "tool")
      .map((message) => message.content);
    expect(
      toolContents.some(
        (content) =>
          content.includes("GOOGLE_REAUTH_REQUIRED") &&
          content.includes("Google token refresh failed"),
      ),
    ).toBe(true);

    // While needs_reauth, tools refuse to run until the Owner reconnects.
    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-gmail-still-broken",
          name: "gmail_list_messages",
          arguments: { maxResults: 1 },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Still needs reauthorization."]));
    const retryRun = await sendMessage(harness, "Try Gmail again");
    await waitForRun(harness, retryRun.run.id);
    const retryToolContents = harness.gateway.requests
      .flatMap((request) => request.messages)
      .filter((message) => message.role === "tool")
      .map((message) => message.content);
    expect(
      retryToolContents.some(
        (content) =>
          content.includes("GOOGLE_REAUTH_REQUIRED") &&
          content.includes("needs to be reconnected"),
      ),
    ).toBe(true);

    harness.google.failRefresh = false;
    await authorizeGoogle(harness);
    const restored = await getConnectors(harness);
    expect(restored.connectors[0]).toMatchObject({
      connected: true,
      needsReauth: false,
      status: "connected",
      lastError: null,
    });
    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-gmail-after-reconnect",
          name: "gmail_list_messages",
          arguments: { maxResults: 1 },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Gmail works again."]));
    const finalRun = await sendMessage(harness, "Check Gmail after reconnect");
    await waitForRun(harness, finalRun.run.id);
    const finalState = await getState(harness);
    expect(
      finalState.messages
        .filter((message) => message.role === "assistant")
        .at(-1)?.content,
    ).toContain("Gmail works again.");
  });
});
