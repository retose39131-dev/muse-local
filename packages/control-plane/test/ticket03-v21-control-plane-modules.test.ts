import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { MAX_ASSISTANT_AVATAR_BYTES, SESSION_COOKIE_NAME } from "@muse/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  decodeAvatarDataUrl,
} from "../src/assistant/assistant-avatar.js";
import { AssistantService } from "../src/assistant/service.js";
import { AuthService } from "../src/auth/service.js";
import {
  buildServerDto as buildServerDtoFromConfig,
  buildToolDto as buildToolDtoFromConfig,
  isRecord as isRecordFromConfig,
  parseAnnotations as parseAnnotationsFromConfig,
  parseInputSchema as parseInputSchemaFromConfig,
  parseRecord as parseRecordFromConfig,
  parseStringArray as parseStringArrayFromConfig,
  policyConnectorFor as policyConnectorForFromConfig,
  sanitizeSecretRecord as sanitizeSecretRecordFromConfig,
  slugify as slugifyFromConfig,
  toServerStatus as toServerStatusFromConfig,
  toTransportKind as toTransportKindFromConfig,
  validateMcpServerConfig as validateMcpServerConfigFromConfig,
} from "../src/connectors/mcp/mcp-config.js";
import {
  buildServerDto,
  buildToolDto,
  getMcpServerRow,
  isRecord,
  listMcpToolRows,
  McpPolicyIndex,
  parseAnnotations,
  parseInputSchema,
  parseRecord,
  parseStringArray,
  policyConnectorFor,
  readMcpSecretRecord,
  requireMcpServerRow,
  sanitizeSecretRecord,
  slugify,
  toServerStatus,
  toTransportKind,
  validateMcpServerConfig,
  writeMcpSecretRecord,
} from "../src/connectors/mcp/mcp-store.js";
import { openDatabase } from "../src/db/client.js";
import { connectorMcpServers, connectorMcpTools } from "../src/db/schema.js";
import type { MuseAppEnv } from "../src/http/context.js";
import {
  registerAuthenticatedAuthRoutes,
  registerAuthGuard,
  registerPublicAuthRoutes,
} from "../src/http/routes/auth-routes.js";
import {
  registerAuthenticatedPasskeyRoutes,
  registerPublicPasskeyRoutes,
} from "../src/http/routes/passkey-routes.js";
import {
  approvalHumanDescription as approvalHumanDescriptionFromCopy,
  approvalHumanTitle as approvalHumanTitleFromCopy,
  type ApprovalRow,
} from "../src/sentinel/approval-copy.js";
import {
  approvalHumanDescription,
  approvalHumanTitle,
  projectApprovalDto,
} from "../src/sentinel/approval-presenter.js";
import {
  createTempDir,
  readJson,
  sessionCookieFrom,
  startHttpServer,
  TEST_OWNER_PASSWORD,
  type TempDir,
} from "./helpers.js";
import { SoftwareAuthenticator } from "./passkey-authenticator.js";

describe("Ticket 03 v21 auth-routes and passkey-routes decomposition", () => {
  it("delegates public and authenticated Passkey routes with Cache-Control: no-store", async () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    const auth = new AuthService(handle.db);
    const app = new Hono<MuseAppEnv>();
    registerPublicAuthRoutes(app, {
      version: "0.0.0-test",
      auth,
      cookieSecure: false,
      sessionMaxAgeSeconds: 3600,
    });
    registerAuthGuard(app, auth);
    registerAuthenticatedAuthRoutes(app, { auth, cookieSecure: false });
    const server = await startHttpServer(app);

    try {
      const availBefore = await fetch(
        `${server.url}/api/auth/passkeys/availability`,
      );
      expect(availBefore.status).toBe(200);
      expect(availBefore.headers.get("cache-control")).toBe("no-store");
      expect(await readJson(availBefore)).toEqual({
        available: false,
        count: 0,
      });

      const loginOptsBefore = await fetch(
        `${server.url}/api/auth/passkeys/login/options`,
        { method: "POST" },
      );
      expect(loginOptsBefore.status).toBe(409);
      expect(loginOptsBefore.headers.get("cache-control")).toBe("no-store");
      expect(
        (await readJson<{ error: { code: string } }>(loginOptsBefore)).error
          .code,
      ).toBe("SETUP_REQUIRED");

      const loginVerifyBefore = await fetch(
        `${server.url}/api/auth/passkeys/login/verify`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ flowId: "missing", response: {} }),
        },
      );
      expect(loginVerifyBefore.status).toBe(409);
      expect(loginVerifyBefore.headers.get("cache-control")).toBe("no-store");
      expect(
        (await readJson<{ error: { code: string } }>(loginVerifyBefore)).error
          .code,
      ).toBe("SETUP_REQUIRED");

      const unauthList = await fetch(`${server.url}/api/auth/passkeys`);
      expect(unauthList.status).toBe(401);
      expect(unauthList.headers.get("cache-control")).toBe("no-store");
      expect(
        (await readJson<{ error: { code: string } }>(unauthList)).error.code,
      ).toBe("UNAUTHENTICATED");

      const setupRes = await fetch(`${server.url}/api/auth/setup`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
      });
      expect(setupRes.status).toBe(201);
      const cookie = sessionCookieFrom(setupRes);

      const authenticator = new SoftwareAuthenticator(
        new URL(server.url).hostname,
      );
      const regOpts = await fetch(
        `${server.url}/api/auth/passkeys/register/options`,
        { method: "POST", headers: { cookie } },
      );
      expect(regOpts.status).toBe(200);
      expect(regOpts.headers.get("cache-control")).toBe("no-store");
      const regStart = await readJson<{
        flowId: string;
        options: { challenge: string };
      }>(regOpts);

      const regVerify = await fetch(
        `${server.url}/api/auth/passkeys/register/verify`,
        {
          method: "POST",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify({
            flowId: regStart.flowId,
            name: "Owner Key",
            response: authenticator.registrationResponse({
              challenge: regStart.options.challenge,
              origin: server.url,
            }),
          }),
        },
      );
      expect(regVerify.status).toBe(201);
      expect(regVerify.headers.get("cache-control")).toBe("no-store");
      const created = await readJson<{
        passkey: { id: string; name: string };
      }>(regVerify);
      expect(created.passkey.name).toBe("Owner Key");

      const listRes = await fetch(`${server.url}/api/auth/passkeys`, {
        headers: { cookie },
      });
      expect(listRes.status).toBe(200);
      expect(listRes.headers.get("cache-control")).toBe("no-store");
      expect(
        (await readJson<{ passkeys: Array<{ id: string }> }>(listRes)).passkeys
          .length,
      ).toBe(1);

      const renameRes = await fetch(
        `${server.url}/api/auth/passkeys/${created.passkey.id}`,
        {
          method: "PATCH",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify({ name: "Primary Passkey" }),
        },
      );
      expect(renameRes.status).toBe(200);
      expect(renameRes.headers.get("cache-control")).toBe("no-store");
      expect(
        (await readJson<{ passkey: { name: string } }>(renameRes)).passkey.name,
      ).toBe("Primary Passkey");

      const loginOpts = await fetch(
        `${server.url}/api/auth/passkeys/login/options`,
        { method: "POST" },
      );
      expect(loginOpts.status).toBe(200);
      expect(loginOpts.headers.get("cache-control")).toBe("no-store");
      const loginStart = await readJson<{
        flowId: string;
        options: { challenge: string };
      }>(loginOpts);

      const loginVerify = await fetch(
        `${server.url}/api/auth/passkeys/login/verify`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            flowId: loginStart.flowId,
            response: authenticator.authenticationResponse({
              challenge: loginStart.options.challenge,
              origin: server.url,
            }),
          }),
        },
      );
      expect(loginVerify.status).toBe(200);
      expect(loginVerify.headers.get("cache-control")).toBe("no-store");
      expect(loginVerify.headers.get("set-cookie")).toMatch(/HttpOnly/i);
      const loginBody = await readJson<{ authenticated: boolean }>(loginVerify);
      expect(loginBody.authenticated).toBe(true);

      const deleteRes = await fetch(
        `${server.url}/api/auth/passkeys/${created.passkey.id}`,
        { method: "DELETE", headers: { cookie } },
      );
      expect(deleteRes.status).toBe(204);
      expect(deleteRes.headers.get("cache-control")).toBe("no-store");

      const availAfter = await fetch(
        `${server.url}/api/auth/passkeys/availability`,
      );
      expect(availAfter.status).toBe(200);
      expect(await readJson(availAfter)).toEqual({
        available: false,
        count: 0,
      });
    } finally {
      await server.close();
      handle.close();
    }
  });

  it("enforces Cache-Control: no-store when passkey-routes are mounted standalone", async () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    const auth = new AuthService(handle.db);
    const app = new Hono<MuseAppEnv>();
    registerPublicPasskeyRoutes(app, {
      auth,
      cookieSecure: false,
      sessionMaxAgeSeconds: 3600,
    });
    registerAuthGuard(app, auth);
    registerAuthenticatedPasskeyRoutes(app, { auth });
    const server = await startHttpServer(app);

    try {
      const publicRes = await fetch(
        `${server.url}/api/auth/passkeys/availability`,
      );
      expect(publicRes.status).toBe(200);
      expect(publicRes.headers.get("cache-control")).toBe("no-store");

      const protectedRes = await fetch(`${server.url}/api/auth/passkeys`);
      expect(protectedRes.status).toBe(401);
      expect(protectedRes.headers.get("cache-control")).toBe("no-store");

      const bundle = auth.setupOwner(TEST_OWNER_PASSWORD);
      const authedRes = await fetch(`${server.url}/api/auth/passkeys`, {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${bundle.token}` },
      });
      expect(authedRes.status).toBe(200);
      expect(authedRes.headers.get("cache-control")).toBe("no-store");
      expect(await readJson(authedRes)).toEqual({ passkeys: [] });
    } finally {
      await server.close();
      handle.close();
    }
  });
});

describe("Ticket 03 v21 assistant service and assistant-avatar decomposition", () => {
  let temp: TempDir;

  beforeEach(async () => {
    temp = await createTempDir("t03-v21-assistant");
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  it("validates and decodes supported avatar data URLs while rejecting invalid/oversized payloads", () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    expect(
      decodeAvatarDataUrl(
        `data:image/png;base64,${pngBytes.toString("base64")}`,
      ),
    ).toEqual({ bytes: pngBytes, mimeType: "image/png" });

    expect(
      decodeAvatarDataUrl(`data:image/jpg;base64,${pngBytes.toString("base64")}`)
        .mimeType,
    ).toBe("image/jpeg");
    expect(
      decodeAvatarDataUrl(
        `data:image/webp;base64,${pngBytes.toString("base64")}`,
      ).mimeType,
    ).toBe("image/webp");
    expect(
      decodeAvatarDataUrl(`data:image/gif;base64,${pngBytes.toString("base64")}`)
        .mimeType,
    ).toBe("image/gif");

    for (const bad of [
      "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
      "data:text/html;base64,PHNjcmlwdD4=",
      "not-a-data-url",
      "data:image/png;base64,   ",
    ]) {
      expect(() => decodeAvatarDataUrl(bad)).toThrowError(
        /Avatar|base64/i,
      );
    }

    const oversized = Buffer.alloc(MAX_ASSISTANT_AVATAR_BYTES + 1, 1);
    expect(() =>
      decodeAvatarDataUrl(
        `data:image/png;base64,${oversized.toString("base64")}`,
      ),
    ).toThrowError(/exceeds/i);
  });

  it("persists profile, custom avatar lifecycle, SOUL markdown, and warming/connected/working status", () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    let now = new Date("2026-06-01T12:00:00.000Z");
    const service = new AssistantService({
      db: handle.db,
      dataDir: temp.dir,
      clock: () => now,
      startWarming: true,
    });

    try {
      const initial = service.getProfile();
      expect(initial.avatar.kind).toBe("preset");
      expect(initial.avatar.url).toBeNull();
      expect(service.getAvatar()).toBeNull();
      expect(service.computeStatus({ activeRuns: [], pendingApprovals: 0 })).toBe(
        "warming",
      );

      const firstBytes = Buffer.from("first-avatar-bytes");
      const withAvatar = service.updateProfile({
        name: "  Muse Local  ",
        locale: "en",
        avatarDataUrl: `data:image/png;base64,${firstBytes.toString("base64")}`,
      });
      expect(withAvatar.name).toBe("Muse Local");
      expect(withAvatar.locale).toBe("en");
      expect(withAvatar.avatar).toEqual({
        kind: "custom",
        preset: null,
        url: `/api/assistant/avatar?v=${now.getTime()}`,
      });
      expect(service.getAvatar()).toEqual({
        bytes: firstBytes,
        mimeType: "image/png",
      });

      const avatarDir = path.join(temp.dir, "assistant");
      const firstFiles = readdirSync(avatarDir);
      expect(firstFiles).toHaveLength(1);

      now = new Date("2026-06-01T12:01:00.000Z");
      const secondBytes = Buffer.from("second-avatar-bytes");
      service.updateProfile({
        avatarDataUrl: `data:image/jpeg;base64,${secondBytes.toString("base64")}`,
      });
      const secondFiles = readdirSync(avatarDir);
      expect(secondFiles).toHaveLength(1);
      expect(secondFiles[0]).not.toBe(firstFiles[0]);
      expect(service.getAvatar()).toEqual({
        bytes: secondBytes,
        mimeType: "image/jpeg",
      });

      now = new Date("2026-06-01T12:02:00.000Z");
      const presetProfile = service.updateProfile({ avatarPreset: "aurora" });
      expect(presetProfile.avatar).toEqual({
        kind: "preset",
        preset: "aurora",
        url: null,
      });
      expect(service.getAvatar()).toBeNull();
      expect(
        existsSync(path.join(avatarDir, secondFiles[0] ?? "")),
      ).toBe(false);

      expect(() => service.updateProfile({ name: "   " })).toThrowError(
        /Assistant name is required/,
      );
      expect(() =>
        service.updateProfile({
          avatarPreset: "invalid-preset" as never,
        }),
      ).toThrowError(/Unsupported avatar preset/);

      const soul = service.updateSoul("# Muse\nBe helpful.");
      expect(soul.soulMarkdown).toBe("# Muse\nBe helpful.");
      expect(service.getSoulMarkdown()).toBe("# Muse\nBe helpful.");
      expect(service.getSoul()).toEqual(soul);

      service.markReady();
      expect(service.isWarming()).toBe(false);
      expect(service.computeStatus({ activeRuns: [], pendingApprovals: 0 })).toBe(
        "connected",
      );
      expect(
        service.computeStatus({
          activeRuns: [{ status: "queued" }],
          pendingApprovals: 0,
        }),
      ).toBe("warming");
      expect(
        service.getStatusResponse({
          activeRuns: [{ status: "running" }],
          pendingApprovals: 2,
        }),
      ).toMatchObject({
        status: "working",
        activeRunCount: 1,
        pendingApprovalCount: 2,
      });
    } finally {
      handle.close();
    }
  });
});

describe("Ticket 03 v21 mcp-store and mcp-config decomposition", () => {
  it("re-exports every config helper identically from mcp-store and validates MCP configs", () => {
    expect(isRecord).toBe(isRecordFromConfig);
    expect(parseStringArray).toBe(parseStringArrayFromConfig);
    expect(parseRecord).toBe(parseRecordFromConfig);
    expect(parseInputSchema).toBe(parseInputSchemaFromConfig);
    expect(parseAnnotations).toBe(parseAnnotationsFromConfig);
    expect(sanitizeSecretRecord).toBe(sanitizeSecretRecordFromConfig);
    expect(slugify).toBe(slugifyFromConfig);
    expect(toTransportKind).toBe(toTransportKindFromConfig);
    expect(toServerStatus).toBe(toServerStatusFromConfig);
    expect(policyConnectorFor).toBe(policyConnectorForFromConfig);
    expect(validateMcpServerConfig).toBe(validateMcpServerConfigFromConfig);
    expect(buildToolDto).toBe(buildToolDtoFromConfig);
    expect(buildServerDto).toBe(buildServerDtoFromConfig);

    expect(
      validateMcpServerConfig({
        transport: "http",
        url: " https://mcp.example.com/rpc ",
        command: "ignored",
        args: ["--flag"],
      }),
    ).toEqual({
      transport: "http",
      url: "https://mcp.example.com/rpc",
      command: null,
      args: [],
    });

    expect(
      validateMcpServerConfig({
        transport: "sse",
        url: "http://localhost:8080/sse",
        command: null,
        args: [],
      }),
    ).toEqual({
      transport: "sse",
      url: "http://localhost:8080/sse",
      command: null,
      args: [],
    });

    expect(
      validateMcpServerConfig({
        transport: "stdio",
        url: "https://ignored.example.com",
        command: "  node  ",
        args: ["server.js"],
      }),
    ).toEqual({
      transport: "stdio",
      url: null,
      command: "node",
      args: ["server.js"],
    });

    for (const invalid of [
      { transport: "http" as const, url: "  ", command: null, args: [] },
      { transport: "http" as const, url: "not-a-url", command: null, args: [] },
      {
        transport: "http" as const,
        url: "file:///etc/passwd",
        command: null,
        args: [],
      },
      {
        transport: "sse" as const,
        url: "javascript:alert(1)",
        command: null,
        args: [],
      },
      { transport: "stdio" as const, url: null, command: "   ", args: [] },
    ]) {
      expect(() => validateMcpServerConfig(invalid)).toThrow();
    }
  });

  it("reads/writes Vault secret records, queries SQLite rows, and projects server/tool DTOs with policy precedence", () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    const now = Date.UTC(2026, 5, 1, 12, 0, 0);
    const secrets = new Map<string, string>();
    const vault = {
      getSecret: (scope: string, name: string) =>
        secrets.get(`${scope}/${name}`) ?? null,
      putSecret: (scope: string, name: string, value: string) => {
        secrets.set(`${scope}/${name}`, value);
      },
      deleteSecret: (scope: string, name: string) =>
        secrets.delete(`${scope}/${name}`),
    };

    try {
      expect(getMcpServerRow(handle.db, "missing")).toBeUndefined();
      expect(() => requireMcpServerRow(handle.db, "missing")).toThrowError(
        /was not found/,
      );

      handle.db
        .insert(connectorMcpServers)
        .values({
          id: "srv-1",
          name: "Demo MCP",
          transport: "http",
          url: "https://mcp.example.com",
          command: null,
          args: "[]",
          headerNames: '["Authorization"]',
          envNames: "[]",
          enabled: true,
          status: "connected",
          lastError: null,
          serverName: "demo",
          serverVersion: "1.0.0",
          protocolVersion: "2025-03-26",
          restartCount: 0,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      handle.db
        .insert(connectorMcpTools)
        .values([
          {
            id: "tool-explicit",
            serverId: "srv-1",
            name: "read_doc",
            agentToolName: "mcp_demo_read_doc",
            description: "Read doc",
            inputSchema: '{"type":"object","properties":{}}',
            annotations: '{"readOnlyHint":true}',
            readOnly: true,
            defaultEffect: "allow",
            policyId: "pol-explicit",
            discoveredAt: now,
            updatedAt: now,
          },
          {
            id: "tool-auto",
            serverId: "srv-1",
            name: "write_doc",
            agentToolName: "mcp_demo_write_doc",
            description: "Write doc",
            inputSchema: "{bad json",
            annotations: null,
            readOnly: false,
            defaultEffect: "ask",
            policyId: null,
            discoveredAt: now,
            updatedAt: now,
          },
        ])
        .run();

      const serverRow = requireMcpServerRow(handle.db, "srv-1");
      const toolRows = listMcpToolRows(handle.db, "srv-1");
      expect(toolRows).toHaveLength(2);
      expect(listMcpToolRows(handle.db)).toHaveLength(2);

      const policies = new McpPolicyIndex([
        {
          id: "pol-explicit",
          name: "Explicit read deny",
          effect: "deny",
          target: null,
          connector: "mcp:srv-1",
          action: "read_doc",
          host: null,
          method: null,
          path: null,
          description: null,
          priority: 100,
          enabled: true,
          createdAt: new Date(now).toISOString(),
          updatedAt: new Date(now).toISOString(),
        },
        {
          id: "pol-auto",
          name: "Auto write allow",
          effect: "allow",
          target: null,
          connector: "mcp:srv-1",
          action: "write_doc",
          host: null,
          method: null,
          path: null,
          description: null,
          priority: 10,
          enabled: true,
          createdAt: new Date(now).toISOString(),
          updatedAt: new Date(now).toISOString(),
        },
      ]);

      const dto = buildServerDto(serverRow, toolRows, policies);
      expect(dto.headerNames).toEqual(["Authorization"]);
      expect(dto.tools.find((t) => t.id === "tool-explicit")).toMatchObject({
        defaultEffect: "allow",
        effect: "deny",
        policyId: "pol-explicit",
        isOverride: true,
        annotations: { readOnlyHint: true },
      });
      expect(dto.tools.find((t) => t.id === "tool-auto")).toMatchObject({
        defaultEffect: "ask",
        effect: "allow",
        policyId: "pol-auto",
        isOverride: true,
        inputSchema: { type: "object", properties: {} },
      });

      writeMcpSecretRecord(vault, "srv-1", "headers", {
        Authorization: "Bearer tok",
      });
      expect(readMcpSecretRecord(vault, "srv-1", "headers")).toEqual({
        Authorization: "Bearer tok",
      });
      writeMcpSecretRecord(vault, "srv-1", "headers", {});
      expect(readMcpSecretRecord(vault, "srv-1", "headers")).toEqual({});
    } finally {
      handle.close();
    }
  });
});

describe("Ticket 03 v21 approval-presenter and approval-copy decomposition", () => {
  const baseMs = Date.UTC(2026, 5, 1, 12, 0, 0);
  const makeRow = (overrides: Partial<ApprovalRow> = {}): ApprovalRow => ({
    id: "apr-1",
    runId: "run-1",
    threadId: "thread-1",
    toolCallId: "tc-1",
    toolName: "http_request",
    actionKind: "http",
    target: "example.com",
    method: "POST",
    path: "/submit",
    params: "{}",
    editedParams: null,
    status: "pending",
    feedback: null,
    remember: false,
    decisionScope: "once",
    policyId: null,
    policyDomain: null,
    sourceKind: null,
    sourceId: null,
    sourceName: null,
    createdAt: baseMs,
    expiresAt: baseMs + 60_000,
    decidedAt: null,
    ...overrides,
  });

  it("re-exports copy helpers identically and enforces Muse brand copy across all action kinds", () => {
    expect(approvalHumanTitle).toBe(approvalHumanTitleFromCopy);
    expect(approvalHumanDescription).toBe(approvalHumanDescriptionFromCopy);

    const cases: Array<{
      row: ApprovalRow;
      iconKind: Parameters<typeof approvalHumanTitle>[1];
      params: Record<string, unknown>;
      expectedTitle: string;
      expectedDescriptionPart: string;
    }> = [
      {
        row: makeRow(),
        iconKind: "web",
        params: {},
        expectedTitle: "把信息分享给 example.com",
        expectedDescriptionPart: "Muse 想要向 example.com/submit 发送 POST 请求。",
      },
      {
        row: makeRow({
          actionKind: "connector",
          target: "gmail",
          method: "gmail_send",
          toolName: "gmail_send",
        }),
        iconKind: "gmail",
        params: { to: "owner@example.com", subject: "Weekly   update" },
        expectedTitle: "用 Gmail 发送邮件",
        expectedDescriptionPart: "Muse 想要使用 Gmail gmail_send，收件人：owner@example.com，主题：Weekly update。",
      },
      {
        row: makeRow({
          actionKind: "connector",
          target: "gmail",
          method: "gmail_draft",
          toolName: "gmail_draft",
        }),
        iconKind: "gmail",
        params: {},
        expectedTitle: "在 Gmail 中保存草稿",
        expectedDescriptionPart: "Muse 想要使用 Gmail gmail_draft。",
      },
      {
        row: makeRow({
          actionKind: "connector",
          target: "gmail",
          method: "gmail_delete",
          toolName: "gmail_delete",
        }),
        iconKind: "gmail",
        params: {},
        expectedTitle: "删除 Gmail 邮件",
        expectedDescriptionPart: "Muse 想要使用 Gmail gmail_delete。",
      },
      {
        row: makeRow({
          actionKind: "connector",
          target: "gmail",
          method: "gmail_list",
          toolName: "gmail_list",
        }),
        iconKind: "gmail",
        params: {},
        expectedTitle: "读取 Gmail 邮件",
        expectedDescriptionPart: "Muse 想要使用 Gmail gmail_list。",
      },
      {
        row: makeRow({
          actionKind: "connector",
          target: "calendar",
          method: "calendar_create",
          toolName: "calendar_create",
        }),
        iconKind: "calendar",
        params: { summary: "Design sync" },
        expectedTitle: "在日历中创建日程",
        expectedDescriptionPart: "Muse 想要使用日历 calendar_create，主题：Design sync。",
      },
      {
        row: makeRow({
          actionKind: "connector",
          target: "calendar",
          method: "calendar_update",
          toolName: "calendar_update",
        }),
        iconKind: "calendar",
        params: {},
        expectedTitle: "修改日历日程",
        expectedDescriptionPart: "Muse 想要使用日历 calendar_update。",
      },
      {
        row: makeRow({
          actionKind: "connector",
          target: "calendar",
          method: "calendar_delete",
          toolName: "calendar_delete",
        }),
        iconKind: "calendar",
        params: {},
        expectedTitle: "删除日历日程",
        expectedDescriptionPart: "Muse 想要使用日历 calendar_delete。",
      },
      {
        row: makeRow({
          actionKind: "connector",
          target: "calendar",
          method: "calendar_list",
          toolName: "calendar_list",
        }),
        iconKind: "calendar",
        params: {},
        expectedTitle: "读取日历",
        expectedDescriptionPart: "Muse 想要使用日历 calendar_list。",
      },
      {
        row: makeRow({
          actionKind: "connector",
          target: "mcp:srv",
          method: "call",
          toolName: "mcp_demo_search",
        }),
        iconKind: "mcp",
        params: {},
        expectedTitle: "调用 MCP 工具 mcp_demo_search",
        expectedDescriptionPart: "Muse 想要调用 MCP 工具 mcp_demo_search。",
      },
      {
        row: makeRow({
          actionKind: "connector",
          target: "Notion",
          method: "read_page",
          toolName: "notion_read",
        }),
        iconKind: "connector",
        params: {},
        expectedTitle: "允许 Muse 使用 notion",
        expectedDescriptionPart: "Muse 想要使用连接器 Notion 执行 read_page。",
      },
      {
        row: makeRow({
          actionKind: "tool",
          target: "system_file",
          method: "write",
          toolName: "update_system_file",
          path: "soul.md",
        }),
        iconKind: "tool",
        params: { path: "soul.md", mode: "append", content: "x".repeat(200) },
        expectedTitle: "修改核心系统文件 SOUL.md",
        expectedDescriptionPart: "内容预览：",
      },
      {
        row: makeRow({
          actionKind: "tool",
          target: "browser",
          method: "browser_fill_credential",
          toolName: "browser_fill_credential",
        }),
        iconKind: "tool",
        params: {
          credentialName: "GitHub",
          credentialHost: "github.com",
          username: "owner",
        },
        expectedTitle: "使用安全凭证填写登录表单",
        expectedDescriptionPart: "Muse 想要使用安全存储中的网站凭证「GitHub」（github.com） 账号 owner自动填写账号与密码。",
      },
      {
        row: makeRow({
          actionKind: "tool",
          target: "sandbox",
          method: "exec",
          toolName: "sandbox_run_command",
        }),
        iconKind: "shell",
        params: { command: "ls -la" },
        expectedTitle: "在沙箱终端运行命令",
        expectedDescriptionPart: "Muse 想要在沙箱终端执行命令：ls -la。",
      },
      {
        row: makeRow({
          actionKind: "tool",
          target: "local",
          method: "inspect",
          toolName: "custom_inspect",
        }),
        iconKind: "tool",
        params: {},
        expectedTitle: "运行工具 custom_inspect",
        expectedDescriptionPart: "Muse 想要调用工具 custom_inspect。",
      },
      {
        row: makeRow({
          actionKind: "custom" as never,
          target: "vault",
          method: "rotate",
          toolName: "rotate_key",
        }),
        iconKind: "connector",
        params: {},
        expectedTitle: "允许 Muse 执行 rotate",
        expectedDescriptionPart: "Muse 想要执行 rotate（目标 vault）。",
      },
    ];

    for (const item of cases) {
      const title = approvalHumanTitle(item.row, item.iconKind, item.params);
      const description = approvalHumanDescription(
        item.row,
        item.params,
        item.iconKind,
      );
      expect(title).toBe(item.expectedTitle);
      expect(description).toContain(item.expectedDescriptionPart);
      expect(`${title}\n${description}`).not.toMatch(/phoenix/i);
    }
  });

  it("projects editedParams over params for site, risk, and human-readable copy", () => {
    const dto = projectApprovalDto(
      makeRow({
        actionKind: "tool",
        target: "browser",
        method: "navigate",
        toolName: "browser_navigate",
        params: JSON.stringify({ url: "https://original.example.com/a" }),
        editedParams: JSON.stringify({ url: "https://edited.example.com/b" }),
        status: "edited",
        decisionScope: "always",
        remember: true,
        policyId: "pol-1",
        decidedAt: baseMs + 5_000,
      }),
      { policyRevoked: true },
    );

    expect(dto.site).toBe("edited.example.com");
    expect(dto.decisionKind).toBe("approved_always");
    expect(dto.decision).toBe("approved_always");
    expect(dto.decisionScope).toBe("always");
    expect(dto.policyRevoked).toBe(true);
    expect(dto.iconKind).toBe("tool");
    expect(dto.humanTitle).toBe("运行工具 browser_navigate");
    expect(dto.createdAt).toBe(new Date(baseMs).toISOString());
    expect(dto.expiresAt).toBe(new Date(baseMs + 60_000).toISOString());
    expect(dto.decidedAt).toBe(new Date(baseMs + 5_000).toISOString());
  });
});
