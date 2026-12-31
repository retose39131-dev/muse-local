import { describe, expect, it } from "vitest";
import { DEFAULT_SIDE_THREAD_TITLE, MAIN_THREAD_ID } from "@muse/shared";
import { AuthService } from "../src/auth/service.js";
import { ThreadMessageStore } from "../src/chat/thread-message-store.js";
import { openDatabase } from "../src/db/client.js";
import { messages, threads } from "../src/db/schema.js";
import { RealtimeHub } from "../src/realtime/hub.js";
import { Vault } from "../src/vault/vault.js";
import { TEST_MASTER_KEY } from "./helpers.js";
import {
  GoogleOAuthSession,
  type GoogleOAuthApi,
} from "../src/connectors/google-oauth.js";
import {
  defaultConnectorPermission,
  getConnectorAccessEffect,
  getConnectorPermissions,
  updateConnectorPermissions,
} from "../src/connectors/google-permissions.js";
import {
  approvalDecisionKind,
  approvalHumanDescription,
  approvalHumanTitle,
  approvalIconKind,
  approvalSite,
  parseApprovalParams,
  projectApprovalDto,
  resolveDecisionScope,
  type ApprovalRow,
} from "../src/sentinel/approval-presenter.js";
import {
  CustomProviderStore,
  normalizeProviderHeaders,
  parseProviderHeaderNames,
  parseProviderHeadersSecret,
} from "../src/llm/custom-provider-store.js";
import {
  ModelRouteStore,
} from "../src/llm/model-route-store.js";
import {
  buildGmailRawMessage,
  decodeBase64Url,
  extractPayloadBody,
  normalizeCalendarEvent,
  normalizeGmailDetail,
  normalizeGmailSummary,
  parseGmailHeaders,
} from "../src/connectors/google-mime.js";
import {
  GoogleApiError,
  resolveGoogleWorkspaceEndpoints,
} from "../src/connectors/google-api.js";

function base64Url(text: string): string {
  return Buffer.from(text, "utf8").toString("base64url");
}

describe("Ticket 03 v9 Google MIME and Google API compatibility", () => {
  it("builds an RFC 2822 Gmail raw message with sanitized headers and optional recipients", () => {
    const raw = buildGmailRawMessage({
      to: "owner@example.com",
      cc: "  cc@example.com  ",
      bcc: "   ",
      subject: "Quarterly review\r\nBcc: attacker@example.com",
      body: "Line one\nLine two",
    });

    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    expect(decoded).toBe(
      [
        "To: owner@example.com",
        "Cc: cc@example.com",
        "Subject: Quarterly review Bcc: attacker@example.com",
        "MIME-Version: 1.0",
        'Content-Type: text/plain; charset="UTF-8"',
        "Content-Transfer-Encoding: 8bit",
        "",
        "Line one\nLine two",
      ].join("\r\n"),
    );
  });

  it("decodes Base64URL payloads and extracts the text/plain body from multipart payloads", () => {
    expect(decodeBase64Url("SGVsbG8sIE11c2Uh")).toBe("Hello, Muse!");
    expect(decodeBase64Url("Pz4_")).toBe("?>?");

    expect(
      extractPayloadBody({
        mimeType: "multipart/alternative",
        parts: [
          {
            mimeType: "text/html",
            body: { data: base64Url("<p>HTML only</p>") },
          },
          {
            mimeType: "text/plain",
            body: { data: base64Url("Preferred plain body") },
          },
        ],
      }),
    ).toBe("Preferred plain body");
    expect(
      extractPayloadBody({
        mimeType: "multipart/mixed",
        parts: [
          {
            mimeType: "multipart/related",
            parts: [
              {
                mimeType: "text/plain",
                body: { data: base64Url("Plain body from nested part") },
              },
            ],
          },
        ],
      }),
    ).toBe("Plain body from nested part");
    expect(
      extractPayloadBody({
        mimeType: "text/plain",
        body: { data: base64Url("Plain body") },
      }),
    ).toBe("Plain body");
    expect(extractPayloadBody({})).toBe("");
  });

  it("normalizes Gmail headers, summaries, details and Calendar events", () => {
    const payload = {
      mimeType: "text/plain",
      headers: [
        { name: "Subject", value: "Quarterly plan" },
        { name: "From", value: "Alice <alice@example.com>" },
        { name: "Date", value: "Mon, 01 Sep 2026 09:00:00 +0000" },
        { name: "To", value: "owner@example.com" },
        { name: "Cc", value: "bob@example.com" },
        { name: "Broken", value: 123 },
      ],
      body: { data: base64Url("Full body") },
    };
    const raw = {
      id: "msg-1",
      threadId: "thread-1",
      snippet: "Quarterly plan",
      labelIds: ["INBOX", 42, "UNREAD"],
      payload,
    };

    expect(parseGmailHeaders(payload)).toEqual({
      subject: "Quarterly plan",
      from: "Alice <alice@example.com>",
      date: "Mon, 01 Sep 2026 09:00:00 +0000",
      to: "owner@example.com",
      cc: "bob@example.com",
    });
    expect(normalizeGmailSummary(raw)).toEqual({
      id: "msg-1",
      threadId: "thread-1",
      subject: "Quarterly plan",
      from: "Alice <alice@example.com>",
      date: "Mon, 01 Sep 2026 09:00:00 +0000",
      snippet: "Quarterly plan",
      labelIds: ["INBOX", "UNREAD"],
    });
    expect(normalizeGmailDetail(raw)).toEqual({
      id: "msg-1",
      threadId: "thread-1",
      subject: "Quarterly plan",
      from: "Alice <alice@example.com>",
      date: "Mon, 01 Sep 2026 09:00:00 +0000",
      snippet: "Quarterly plan",
      labelIds: ["INBOX", "UNREAD"],
      to: "owner@example.com",
      cc: "bob@example.com",
      body: "Full body",
    });

    expect(
      normalizeCalendarEvent({
        id: "evt-1",
        summary: "Sync",
        status: "confirmed",
        htmlLink: "https://calendar.google.com/event?eid=evt-1",
        description: "Agenda",
        location: "Room A",
        start: { dateTime: "2026-09-02T09:00:00.000Z" },
        end: { dateTime: "2026-09-02T10:00:00.000Z" },
        attendees: [{ email: "alice@example.com" }],
      }),
    ).toEqual({
      id: "evt-1",
      summary: "Sync",
      status: "confirmed",
      htmlLink: "https://calendar.google.com/event?eid=evt-1",
      description: "Agenda",
      location: "Room A",
      start: { dateTime: "2026-09-02T09:00:00.000Z" },
      end: { dateTime: "2026-09-02T10:00:00.000Z" },
      attendees: [{ email: "alice@example.com" }],
    });
    expect(normalizeCalendarEvent({})).toEqual({
      id: null,
      summary: null,
      status: null,
      htmlLink: null,
      description: null,
      location: null,
      start: null,
      end: null,
      attendees: [],
    });
  });

  it("keeps google-api endpoint resolution and GoogleApiError public exports", () => {
    const endpoints = resolveGoogleWorkspaceEndpoints({
      tokenUrl: "https://oauth.example.com/token",
      gmailBaseUrl: "   ",
    });
    expect(endpoints.tokenUrl).toBe("https://oauth.example.com/token");
    expect(endpoints.gmailBaseUrl).toBe(
      "https://gmail.googleapis.com/gmail/v1/users/me",
    );

    const error = new GoogleApiError(404, "not found", "raw details");
    expect(error.name).toBe("GoogleApiError");
    expect(error.status).toBe(404);
    expect(error.message).toBe("not found");
    expect(error.details).toBe("raw details");
  });
});

function createFakeGoogleOAuthApi(): {
  api: GoogleOAuthApi;
  exchangeInputs: Array<{
    clientId: string;
    clientSecret: string;
    code: string;
    redirectUri: string;
  }>;
  refreshInputs: Array<{
    clientId: string;
    clientSecret: string;
    refreshToken: string;
  }>;
  revokedTokens: string[];
  userInfoTokens: string[];
  setRefreshFailure: (fail: boolean) => void;
  setExchangeResponse: (response: {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  }) => void;
} {
  const exchangeInputs: Array<{
    clientId: string;
    clientSecret: string;
    code: string;
    redirectUri: string;
  }> = [];
  const refreshInputs: Array<{
    clientId: string;
    clientSecret: string;
    refreshToken: string;
  }> = [];
  const revokedTokens: string[] = [];
  const userInfoTokens: string[] = [];
  let failRefresh = false;
  let tokenCounter = 0;
  let exchangeResponse = {
    access_token: "access-token-1",
    refresh_token: "refresh-token-1",
    expires_in: 3_600,
    scope:
      "openid email https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/calendar",
  };
  return {
    exchangeInputs,
    refreshInputs,
    revokedTokens,
    userInfoTokens,
    setRefreshFailure: (fail) => {
      failRefresh = fail;
    },
    setExchangeResponse: (response) => {
      exchangeResponse = response;
    },
    api: {
      async exchangeAuthorizationCode(input) {
        exchangeInputs.push(input);
        return exchangeResponse;
      },
      async refreshAccessToken(input) {
        refreshInputs.push(input);
        if (failRefresh) {
          throw new Error("invalid_grant");
        }
        tokenCounter += 1;
        return {
          access_token: `refreshed-access-token-${tokenCounter}`,
          expires_in: 1_800,
        };
      },
      async revokeToken(token) {
        revokedTokens.push(token);
      },
      async fetchUserInfo(accessToken) {
        userInfoTokens.push(accessToken);
        return { email: "owner@example.com" };
      },
    },
  };
}

describe("Ticket 03 v9 connector permissions and OAuth helpers", () => {
  it("resolves default connector permission effects and persists overrides", () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      expect(defaultConnectorPermission("read")).toBe("allow");
      expect(defaultConnectorPermission("write")).toBe("ask");
      expect(getConnectorPermissions(handle.db)).toEqual({
        gmail: { read: "allow", write: "ask" },
        calendar: { read: "allow", write: "ask" },
      });
      expect(getConnectorAccessEffect(handle.db, "gmail", "write")).toBeNull();
      expect(getConnectorAccessEffect(handle.db, "unknown", "read")).toBeNull();

      const updated = updateConnectorPermissions(
        handle.db,
        { gmail: { read: "deny", write: "allow" }, calendar: { read: "ask" } },
        1_700_000_000_000,
      );
      expect(updated).toEqual({
        gmail: { read: "deny", write: "allow" },
        calendar: { read: "ask", write: "ask" },
      });
      expect(getConnectorAccessEffect(handle.db, "gmail", "read")).toBe("deny");
      expect(getConnectorPermissions(handle.db)).toEqual(updated);
    } finally {
      handle.close();
    }
  });

  it("runs the Google OAuth credentials and authorization state lifecycle", async () => {
    const now = 1_767_225_600_000;
    const clock = () => new Date(now);
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const vault = new Vault(handle.db, TEST_MASTER_KEY, { clock });
      const fake = createFakeGoogleOAuthApi();
      const endpoints = resolveGoogleWorkspaceEndpoints();
      const session = new GoogleOAuthSession({
        db: handle.db,
        vault,
        clock,
        api: fake.api,
        endpoints,
      });

      expect(session.getCredentials()).toBeNull();
      expect(() => session.beginAuthorization("https://muse.test/cb")).toThrow(
        /Save your Google OAuth Client ID and Client Secret/,
      );

      session.saveCredentials({
        clientId: "  client-1234  ",
        clientSecret: "  secret-5678  ",
        redirectUri: "https://muse.test/oauth/callback",
      });
      expect(session.getCredentials()).toEqual({
        clientId: "client-1234",
        clientSecret: "secret-5678",
      });
      expect(session.getConnectionRow()).toMatchObject({
        status: "disconnected",
        clientIdLast4: "1234",
        redirectUri: "https://muse.test/oauth/callback",
      });

      const authorizeUrl = new URL(
        session.beginAuthorization("https://muse.test/default-cb"),
      );
      expect(authorizeUrl.origin + authorizeUrl.pathname).toBe(
        "https://accounts.google.com/o/oauth2/v2/auth",
      );
      expect(authorizeUrl.searchParams.get("client_id")).toBe("client-1234");
      expect(authorizeUrl.searchParams.get("redirect_uri")).toBe(
        "https://muse.test/oauth/callback",
      );
      expect(authorizeUrl.searchParams.get("response_type")).toBe("code");
      expect(authorizeUrl.searchParams.get("access_type")).toBe("offline");
      expect(authorizeUrl.searchParams.get("prompt")).toBe("consent");
      expect(authorizeUrl.searchParams.get("include_granted_scopes")).toBe(
        "true",
      );
      expect(authorizeUrl.searchParams.get("scope")).toContain(
        "https://www.googleapis.com/auth/calendar",
      );
      const state = authorizeUrl.searchParams.get("state");
      expect(state).toBeTruthy();

      await session.completeAuthorization({
        state: state ?? undefined,
        code: "auth-code-1",
        error: undefined,
      });
      expect(fake.exchangeInputs).toEqual([
        {
          clientId: "client-1234",
          clientSecret: "secret-5678",
          code: "auth-code-1",
          redirectUri: "https://muse.test/oauth/callback",
        },
      ]);
      expect(fake.userInfoTokens).toEqual(["access-token-1"]);
      expect(session.getConnectionRow()).toMatchObject({
        status: "connected",
        clientIdLast4: "1234",
        redirectUri: "https://muse.test/oauth/callback",
        accountEmail: "owner@example.com",
        accessTokenExpiresAt: now + 3_600_000,
        connectedAt: now,
        lastRefreshAt: null,
        lastError: null,
      });
      await expect(
        session.withAccessToken(async (token) => token),
      ).resolves.toBe("access-token-1");

      await expect(
        session.completeAuthorization({
          state,
          code: "auth-code-2",
          error: undefined,
        }),
      ).rejects.toMatchObject({ code: "OAUTH_STATE_INVALID" });

      const expiredUrl = new URL(
        session.beginAuthorization("https://muse.test/oauth/callback"),
      );
      const expiredState = expiredUrl.searchParams.get("state") ?? undefined;
      const lateSession = new GoogleOAuthSession({
        db: handle.db,
        vault,
        clock: () => new Date(now + 11 * 60 * 1000),
        api: fake.api,
        endpoints,
      });
      await expect(
        lateSession.completeAuthorization({
          state: expiredState,
          code: "late-code",
          error: undefined,
        }),
      ).rejects.toMatchObject({ code: "OAUTH_STATE_EXPIRED" });
    } finally {
      handle.close();
    }
  });

  it("refreshes expired Google tokens, marks needs_reauth and disconnects", async () => {
    let now = 1_767_225_600_000;
    const clock = () => new Date(now);
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const vault = new Vault(handle.db, TEST_MASTER_KEY, { clock });
      const fake = createFakeGoogleOAuthApi();
      const reauthMessages: string[] = [];
      const session = new GoogleOAuthSession({
        db: handle.db,
        vault,
        clock,
        api: fake.api,
        endpoints: resolveGoogleWorkspaceEndpoints(),
        onNeedsReauth: (message) => reauthMessages.push(message),
      });
      session.saveCredentials({
        clientId: "client-1234",
        clientSecret: "secret-5678",
        redirectUri: "",
      });
      const authorizeUrl = new URL(
        session.beginAuthorization("https://muse.test/default-cb"),
      );
      await session.completeAuthorization({
        state: authorizeUrl.searchParams.get("state") ?? undefined,
        code: "auth-code",
        error: undefined,
      });

      now += 3_600_000 + 1;
      await expect(
        session.withAccessToken(async (token) => token),
      ).resolves.toBe("refreshed-access-token-1");
      expect(fake.refreshInputs).toEqual([
        {
          clientId: "client-1234",
          clientSecret: "secret-5678",
          refreshToken: "refresh-token-1",
        },
      ]);
      expect(session.getConnectionRow()).toMatchObject({
        status: "connected",
        lastRefreshAt: now,
        accessTokenExpiresAt: now + 1_800_000,
        lastError: null,
      });

      now += 1_800_000 + 1;
      fake.setRefreshFailure(true);
      await expect(
        session.withAccessToken(async (token) => token),
      ).rejects.toMatchObject({ code: "GOOGLE_REAUTH_REQUIRED" });
      expect(session.getConnectionRow()).toMatchObject({
        status: "needs_reauth",
        lastError: "Google token refresh failed: invalid_grant",
      });
      expect(reauthMessages).toEqual([
        "Google token refresh failed: invalid_grant",
      ]);

      await session.disconnect();
      expect(fake.revokedTokens).toEqual(["refresh-token-1"]);
      expect(session.getConnectionRow()).toMatchObject({
        status: "disconnected",
        accountEmail: null,
        scopes: null,
        accessTokenExpiresAt: null,
        connectedAt: null,
        lastRefreshAt: null,
        lastError: null,
      });
    } finally {
      handle.close();
    }
  });
});

describe("Ticket 03 v9 custom provider store and model route store", () => {
  it("normalizes provider header metadata and parses header vault payloads", () => {
    expect(
      normalizeProviderHeaders({
        " X-Api-Key ": " secret ",
        "": "dropped",
        " X-Empty ": "   ",
      }),
    ).toEqual({ "X-Api-Key": "secret", "X-Empty": "" });
    expect(parseProviderHeaderNames('["X-Api-Key", 42, "X-Other"]')).toEqual([
      "X-Api-Key",
      "X-Other",
    ]);
    expect(parseProviderHeaderNames("not-json")).toEqual([]);
    expect(
      parseProviderHeadersSecret(
        JSON.stringify({ Authorization: "Bearer token", "X-Count": 4 }),
      ),
    ).toEqual({ Authorization: "Bearer token" });
    expect(parseProviderHeadersSecret(null)).toEqual({});
    expect(parseProviderHeadersSecret("[]")).toEqual({});
  });

  it("persists custom providers, model lists and resolves routes through extracted stores", () => {
    const now = 1_767_225_600_000;
    const clock = () => new Date(now);
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const vault = new Vault(handle.db, TEST_MASTER_KEY, { clock });
      const customStore = new CustomProviderStore({
        db: handle.db,
        vault,
        clock,
      });
      const routeStore = new ModelRouteStore({
        db: handle.db,
        vault,
        clock,
        customProviders: customStore,
      });

      routeStore.setProviderKey("anthropic", "  sk-ant-key-9876  ");
      expect(routeStore.hasProviderKey("anthropic")).toBe(true);
      expect(routeStore.getRoute("reasoning")).toEqual({
        role: "reasoning",
        provider: "anthropic",
        model: "claude-sonnet-4-5",
        configured: true,
      });
      expect(routeStore.resolveRoute("reasoning")).toEqual({
        role: "reasoning",
        provider: "anthropic",
        model: "claude-sonnet-4-5",
      });
      expect(routeStore.getProviderRuntimeConfig("anthropic")).toEqual({
        id: "anthropic",
        kind: "builtin",
        protocol: "anthropic",
        baseUrl: null,
        headers: {},
        apiKey: "sk-ant-key-9876",
      });

      const created = customStore.create({
        name: "  Local Gateway  ",
        protocol: "openai-compatible",
        baseUrl: "https://gateway.example/v1/",
        apiKey: "  sk-custom-1234  ",
        headers: { " X-Team ": " core ", "": "dropped" },
      });
      expect(created).toMatchObject({
        name: "Local Gateway",
        protocol: "openai-compatible",
        baseUrl: "https://gateway.example/v1",
        headerNames: '["X-Team"]',
        keyLast4: "1234",
      });
      expect(created.id).toMatch(/^custom_[0-9a-f]{16}$/);
      expect(customStore.getHeadersSecret(created.id)).toEqual({
        "X-Team": "core",
      });

      customStore.addModel(created.id, "local-model", now);
      customStore.addModel(created.id, "local-model", now);
      expect(customStore.savedModels(created.id)).toEqual(["local-model"]);
      expect(customStore.dedupeModels(["a", "b", "a", "c", "b"])).toEqual([
        "a",
        "b",
        "c",
      ]);
      expect(routeStore.providerExists(created.id)).toBe(true);
      expect(routeStore.setRoute("reasoning", created.id, " local-model ")).toEqual(
        {
          role: "reasoning",
          provider: created.id,
          model: "local-model",
          configured: true,
        },
      );
      expect(routeStore.resolveRoute("reasoning")).toEqual({
        role: "reasoning",
        provider: created.id,
        model: "local-model",
      });
      expect(routeStore.getProviderRuntimeConfig(created.id)).toEqual({
        id: created.id,
        kind: "custom",
        protocol: "openai-compatible",
        baseUrl: "https://gateway.example/v1",
        headers: { "X-Team": "core" },
        apiKey: "sk-custom-1234",
      });

      const updated = customStore.update(created.id, {
        name: "Renamed Gateway",
        headers: null,
        apiKey: "sk-replacement-5678",
      });
      expect(updated).toMatchObject({
        name: "Renamed Gateway",
        headerNames: "[]",
        keyLast4: "5678",
      });
      expect(customStore.getHeadersSecret(created.id)).toEqual({});

      const deleted = customStore.delete(created.id);
      expect(deleted.id).toBe(created.id);
      expect(customStore.getRow(created.id)).toBeUndefined();
      expect(routeStore.providerExists(created.id)).toBe(false);
      expect(() => routeStore.resolveRoute("reasoning")).toThrow(
        /no longer exists/,
      );
      expect(() => customStore.delete(created.id)).toThrow(
        /Custom provider .* was not found/,
      );
    } finally {
      handle.close();
    }
  });
});

function createApprovalRow(overrides: Partial<ApprovalRow> = {}): ApprovalRow {
  return {
    id: "approval-1",
    runId: "run-1",
    threadId: "thread-1",
    toolCallId: "call-1",
    toolName: "gmail_send",
    actionKind: "connector",
    target: "gmail",
    method: "gmail_send",
    path: null,
    params: "{}",
    editedParams: null,
    status: "pending",
    feedback: null,
    remember: false,
    decisionScope: "once",
    policyId: null,
    createdAt: 1_767_225_600_000,
    expiresAt: 1_767_225_900_000,
    decidedAt: null,
    ...overrides,
  };
}

describe("Ticket 03 v9 approval presenter", () => {
  it("parses approval params and classifies action icon kinds", () => {
    expect(parseApprovalParams(null)).toBeNull();
    expect(parseApprovalParams('{"to":"owner@example.com"}')).toEqual({
      to: "owner@example.com",
    });
    expect(parseApprovalParams("not-json")).toEqual({});
    expect(parseApprovalParams("[1,2]")).toEqual({});

    expect(
      approvalIconKind(
        createApprovalRow({ actionKind: "http", target: "example.com" }),
      ),
    ).toBe("web");
    expect(approvalIconKind(createApprovalRow())).toBe("gmail");
    expect(
      approvalIconKind(
        createApprovalRow({
          target: "calendar",
          toolName: "calendar_create_event",
          method: "calendar_create_event",
        }),
      ),
    ).toBe("calendar");
    expect(
      approvalIconKind(
        createApprovalRow({
          target: "mcp_server",
          toolName: "mcporter_list_tools",
          method: "list",
        }),
      ),
    ).toBe("mcp");
    expect(
      approvalIconKind(
        createApprovalRow({
          actionKind: "tool",
          target: "sandbox",
          toolName: "sandbox_run_command",
          method: "shell_exec",
        }),
      ),
    ).toBe("shell");
    expect(
      approvalIconKind(
        createApprovalRow({
          actionKind: "tool",
          target: "sandbox",
          toolName: "read_file",
          method: "read_file",
        }),
      ),
    ).toBe("tool");
    expect(
      approvalIconKind(
        createApprovalRow({
          target: "custom",
          toolName: "custom_tool",
          method: "run",
        }),
      ),
    ).toBe("connector");
  });

  it("renders human-readable approval titles and descriptions for each action kind", () => {
    const httpRow = createApprovalRow({
      actionKind: "http",
      target: "example.com",
      method: "GET",
      path: "/articles/1",
    });
    expect(approvalHumanTitle(httpRow, "web", {})).toBe(
      "把信息分享给 example.com",
    );
    expect(approvalHumanDescription(httpRow, {}, "web")).toBe(
      "Muse 想要向 example.com/articles/1 发送 GET 请求。",
    );

    const gmailParams = {
      to: "alice@example.com",
      subject: "Quarterly update",
    };
    expect(approvalHumanTitle(createApprovalRow(), "gmail", gmailParams)).toBe(
      "用 Gmail 发送邮件",
    );
    expect(
      approvalHumanDescription(createApprovalRow(), gmailParams, "gmail"),
    ).toBe(
      "Muse 想要使用 Gmail gmail_send，收件人：alice@example.com，主题：Quarterly update。",
    );

    const calendarRow = createApprovalRow({
      target: "calendar",
      toolName: "calendar_create_event",
      method: "calendar_create_event",
    });
    expect(
      approvalHumanTitle(calendarRow, "calendar", { summary: "Team sync" }),
    ).toBe("在日历中创建日程");
    expect(
      approvalHumanDescription(
        calendarRow,
        { summary: "Team sync" },
        "calendar",
      ),
    ).toBe(
      "Muse 想要使用日历 calendar_create_event，主题：Team sync。",
    );

    const systemFileRow = createApprovalRow({
      actionKind: "tool",
      target: "system_file",
      toolName: "update_system_file",
      method: "update",
      path: "SOUL.md",
    });
    const systemFileParams = {
      path: "SOUL.md",
      mode: "append",
      content: "New rule",
    };
    expect(
      approvalHumanTitle(systemFileRow, "tool", systemFileParams),
    ).toBe("修改核心系统文件 SOUL.md");
    expect(
      approvalHumanDescription(systemFileRow, systemFileParams, "tool"),
    ).toContain("Muse 想要以 append 方式修改核心系统文件 SOUL.md。");
    expect(
      approvalHumanDescription(systemFileRow, systemFileParams, "tool"),
    ).toContain("内容预览：New rule");

    const credentialRow = createApprovalRow({
      actionKind: "tool",
      target: "browser",
      toolName: "browser_fill_credential",
      method: "browser_fill_credential",
    });
    const credentialParams = {
      credentialName: "GitHub",
      credentialHost: "github.com",
      username: "owner",
    };
    expect(
      approvalHumanTitle(credentialRow, "tool", credentialParams),
    ).toBe("使用安全凭证填写登录表单");
    expect(
      approvalHumanDescription(credentialRow, credentialParams, "tool"),
    ).toContain("网站凭证「GitHub」（github.com） 账号 owner自动填写账号与密码");
  });

  it("resolves decision scope, decision kind, site and projects approval DTOs", () => {
    expect(
      resolveDecisionScope(createApprovalRow({ decisionScope: "site" })),
    ).toBe("site");
    expect(
      resolveDecisionScope(
        createApprovalRow({
          decisionScope: null,
          status: "approved",
          remember: true,
          policyId: "policy-1",
        }),
      ),
    ).toBe("always");
    expect(
      resolveDecisionScope(
        createApprovalRow({
          decisionScope: null,
          status: "approved",
          remember: true,
        }),
      ),
    ).toBe("task");
    expect(
      resolveDecisionScope(
        createApprovalRow({ decisionScope: null, status: "pending" }),
      ),
    ).toBe("once");

    expect(
      approvalDecisionKind(
        createApprovalRow({ status: "approved", decisionScope: "always" }),
      ),
    ).toBe("approved_always");
    expect(
      approvalDecisionKind(
        createApprovalRow({ status: "edited", decisionScope: "site" }),
      ),
    ).toBe("approved_site");
    expect(
      approvalDecisionKind(
        createApprovalRow({ status: "approved", decisionScope: "task" }),
      ),
    ).toBe("approved_task");
    expect(
      approvalDecisionKind(
        createApprovalRow({ status: "approved", decisionScope: "once" }),
      ),
    ).toBe("approved_once");
    expect(
      approvalDecisionKind(createApprovalRow({ status: "denied" })),
    ).toBe("denied");
    expect(
      approvalDecisionKind(createApprovalRow({ status: "expired" })),
    ).toBe("expired");
    expect(
      approvalDecisionKind(createApprovalRow({ status: "cancelled" })),
    ).toBe("cancelled");

    expect(
      approvalSite(
        createApprovalRow({ actionKind: "http", target: "Example.COM" }),
        {},
      ),
    ).toBe("example.com");
    expect(
      approvalSite(createApprovalRow(), {
        url: "https://Docs.Example.com/guide",
      }),
    ).toBe("docs.example.com");
    expect(approvalSite(createApprovalRow(), {})).toBeNull();

    const row = createApprovalRow({
      actionKind: "tool",
      target: "browser",
      toolName: "browser_fill_credential",
      method: "browser_fill_credential",
      params: JSON.stringify({
        credentialName: "GitHub",
        credentialHost: "github.com",
        username: "owner",
      }),
      editedParams: JSON.stringify({
        credentialName: "GitLab",
        credentialHost: "gitlab.com",
        username: "owner",
      }),
      status: "approved",
      feedback: "approved by owner",
      remember: true,
      decisionScope: "always",
      policyId: "policy-1",
      decidedAt: 1_767_225_610_000,
    });
    expect(projectApprovalDto(row, { policyRevoked: true })).toEqual({
      id: "approval-1",
      runId: "run-1",
      threadId: "thread-1",
      toolCallId: "call-1",
      toolName: "browser_fill_credential",
      actionKind: "tool",
      target: "browser",
      method: "browser_fill_credential",
      path: null,
      params: {
        credentialName: "GitHub",
        credentialHost: "github.com",
        username: "owner",
      },
      editedParams: {
        credentialName: "GitLab",
        credentialHost: "gitlab.com",
        username: "owner",
      },
      status: "approved",
      decisionKind: "approved_always",
      decision: "approved_always",
      decisionScope: "always",
      riskLevel: "sensitive_write",
      riskCategory: "credential_fill",
      canAlwaysAllow: false,
      site: null,
      feedback: "approved by owner",
      remember: true,
      policyId: "policy-1",
      policyRevoked: true,
      policyDomain: "tool.browser",
      sourceKind: null,
      sourceId: null,
      sourceName: null,
      humanTitle: "使用安全凭证填写登录表单",
      humanDescription:
        "Muse 想要使用安全存储中的网站凭证「GitLab」（gitlab.com） 账号 owner自动填写账号与密码。明文密码不会进入模型上下文或沙箱文件，Sentinel 会先校验当前页面域名与凭证网址一致。",
      iconKind: "tool",
      createdAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2026-01-01T00:05:00.000Z",
      decidedAt: "2026-01-01T00:00:10.000Z",
    });
  });
});

describe("Ticket 03 v9 thread message store", () => {
  it("serializes messages with reply previews and reactions, and selects presented options", () => {
    const now = 1_767_225_600_000;
    let current = now;
    const clock = () => new Date(current);
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const auth = new AuthService(handle.db, { clock });
      const realtime = new RealtimeHub(auth);
      handle.db
        .insert(threads)
        .values({
          id: MAIN_THREAD_ID,
          kind: "main",
          title: "Main Chat",
          pinned: false,
          titleManuallySet: false,
          archived: false,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      const ownerMessageId = handle.db
        .insert(messages)
        .values({
          threadId: MAIN_THREAD_ID,
          role: "owner",
          content: "Please summarize the quarterly plan",
          status: "complete",
          runId: null,
          toolCallId: null,
          toolName: null,
          toolCalls: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get().id;
      const options = [
        { label: "Proceed", sendText: "Yes, proceed" },
        { label: "Cancel", sendText: "Cancel" },
      ];
      const assistantMessageId = handle.db
        .insert(messages)
        .values({
          threadId: MAIN_THREAD_ID,
          role: "assistant",
          content: "I can help with that",
          status: "complete",
          runId: null,
          toolCallId: null,
          toolName: null,
          toolCalls: null,
          replyToMessageId: ownerMessageId,
          options: JSON.stringify(options),
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      const store = new ThreadMessageStore({
        db: handle.db,
        clock,
        realtime,
      });

      const withReaction = store.addMessageReaction(
        MAIN_THREAD_ID,
        assistantMessageId.id,
        "  👍  ",
      );
      expect(withReaction.reactions).toEqual([
        { emoji: "👍", createdAt: "2026-01-01T00:00:00.000Z" },
      ]);
      const serialized = store.serializeMessage(assistantMessageId);
      expect(serialized).toMatchObject({
        id: assistantMessageId.id,
        threadId: MAIN_THREAD_ID,
        role: "assistant",
        content: "I can help with that",
        options,
        selectedOption: null,
        replyToMessageId: ownerMessageId,
        replyTo: {
          id: ownerMessageId,
          role: "owner",
          content: "Please summarize the quarterly plan",
        },
        reactions: [{ emoji: "👍", createdAt: "2026-01-01T00:00:00.000Z" }],
      });
      expect(
        store.removeMessageReaction(
          MAIN_THREAD_ID,
          assistantMessageId.id,
          "👍",
        ).reactions,
      ).toEqual([]);

      expect(() =>
        store.selectMessageOption(MAIN_THREAD_ID, ownerMessageId, "Yes, proceed"),
      ).toThrow(/Only assistant option groups can be answered/);
      expect(() =>
        store.selectMessageOption(
          MAIN_THREAD_ID,
          assistantMessageId.id,
          "Unknown option",
        ),
      ).toThrow(/Option does not belong to this message/);

      current += 5_000;
      const selected = store.selectMessageOption(
        MAIN_THREAD_ID,
        assistantMessageId.id,
        "  Yes, proceed  ",
      );
      expect(selected.selected).toBe(true);
      expect(selected.message).toMatchObject({
        selectedOption: "Yes, proceed",
        selectedOptionAt: "2026-01-01T00:00:05.000Z",
      });
      const repeated = store.selectMessageOption(
        MAIN_THREAD_ID,
        assistantMessageId.id,
        "Yes, proceed",
      );
      expect(repeated.selected).toBe(false);
      expect(repeated.message.selectedOption).toBe("Yes, proceed");

      expect(store.listMessages(MAIN_THREAD_ID).map((row) => row.id)).toEqual([
        ownerMessageId,
        assistantMessageId.id,
      ]);
      expect(store.countOwnerMessages(MAIN_THREAD_ID)).toBe(1);
      expect(store.latestOwnerQuery(MAIN_THREAD_ID)).toBe(
        "Please summarize the quarterly plan",
      );
      expect(store.threadMatchesQuery({ ...threadRow(handle, MAIN_THREAD_ID) }, "quarterly")).toBe(
        true,
      );

      const sideThreadId = "side-provisional";
      handle.db
        .insert(threads)
        .values({
          id: sideThreadId,
          kind: "side",
          title: DEFAULT_SIDE_THREAD_TITLE,
          pinned: false,
          titleManuallySet: false,
          archived: false,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      const sideRow = threadRow(handle, sideThreadId);
      expect(store.applyProvisionalSideTitle(sideRow, "整理季度计划")).toBe(
        "整理季度计划",
      );
      const titledSideRow = threadRow(handle, sideThreadId);
      expect(titledSideRow.title).toBe("整理季度计划");
      expect(
        store.applyProvisionalSideTitle(titledSideRow, "再次整理"),
      ).toBeNull();
    } finally {
      handle.close();
    }
  });
});

function threadRow(
  handle: ReturnType<typeof openDatabase>,
  threadId: string,
) {
  return handle.db.select().from(threads).all().find((row) => row.id === threadId)!;
}
