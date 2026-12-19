import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type {
  BrowserPermissionsResponse,
  PermissionsOverviewResponse,
  PermissionPresetsResponse,
  WebsiteCredentialListResponse,
  WebsiteCredentialResponse,
  WebsiteCredentialRevealResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type { AgentTool } from "../src/agent/tools.js";
import type { SandboxClientLike } from "../src/sandbox/client.js";
import type { SentinelAction } from "../src/sentinel/policy.js";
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

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
}

async function setup(
  temp: TempDir,
  options: {
    tools?: AgentTool[];
    sandboxClient?: SandboxClientLike;
  } = {},
): Promise<Harness> {
  const clock = createFakeClock("2026-07-01T09:00:00.000Z");
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    ...(options.sandboxClient ? { sandboxClient: options.sandboxClient } : {}),
    ...(options.tools ? { tools: options.tools } : {}),
    clock: clock.clock,
    approvalSweepIntervalMs: 0,
    routineSweepIntervalMs: 0,
    heartbeatSweepIntervalMs: 0,
  });
  const server = await startHttpServer(cp.app);
  const response = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(response.status).toBe(201);
  return { cp, server, cookie: sessionCookieFrom(response) };
}

async function jsonFetch<T>(
  harness: Harness,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<{ status: number; body: T }> {
  const response = await fetch(`${harness.server.url}${path}`, {
    method: init.method ?? "GET",
    headers: {
      cookie: harness.cookie,
      ...(init.body !== undefined
        ? { "content-type": "application/json" }
        : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const body = (await readJson<T>(response)) as T;
  return { status: response.status, body };
}

function addRun(cp: ControlPlane, runId: string): void {
  cp.sqlite
    .prepare(
      `INSERT INTO runs (id, thread_id, status, title, input_tokens, output_tokens, created_at)
       VALUES (?, 'main', 'waiting_approval', '', 0, 0, ?)`,
    )
    .run(runId, Date.now());
}

const customAskTool: AgentTool = {
  name: "custom_ask",
  description: "Non-sensitive custom ask tool",
  paramsSchema: z.object({
    path: z.string().optional(),
    note: z.string().optional(),
  }),
  buildAction(params): SentinelAction {
    return {
      kind: "tool",
      target: "custom_write",
      method: "write_thing",
      path: typeof params.path === "string" ? params.path : null,
      params,
      access: "write",
    };
  },
  async execute() {
    return { ok: true };
  },
};

const credentialFillTool: AgentTool = {
  name: "browser_fill_credential",
  description: "Fill saved credential",
  paramsSchema: z.object({
    credentialId: z.string(),
    usernameSelector: z.string(),
    passwordSelector: z.string(),
  }),
  buildAction(params): SentinelAction {
    return {
      kind: "tool",
      target: "browser",
      method: "browser_fill_credential",
      params,
      access: "write",
    };
  },
  async execute() {
    return { ok: true };
  },
};

class FakeSandbox implements SandboxClientLike {
  currentUrl = "https://login.example.com/signin";
  fills: Array<{ runId: string; selector: string; value: string; submit?: boolean }> = [];
  clearedCookies = false;
  moved: Array<{ from: string; to: string }> = [];

  isConfigured(): boolean {
    return true;
  }

  async health() {
    return { ok: false as const, detail: "fake" };
  }

  async readFile() {
    throw new Error("not used");
  }

  async writeFile() {
    return { path: "x", bytesWritten: 0 };
  }

  async deleteFile(filePath: string) {
    return { path: filePath, deleted: true };
  }

  async moveFile(from: string, to: string) {
    this.moved.push({ from, to });
    return { from, to, moved: true };
  }

  async glob(pattern: string, dirPath = ".") {
    return { path: dirPath, pattern, matches: ["docs/a.md"] };
  }

  async listDirectory() {
    return { path: ".", entries: [] };
  }

  async runShell() {
    return {
      command: "true",
      exitCode: 0,
      signal: null,
      stdout: "",
      stderr: "",
      timedOut: false,
      truncated: false,
      durationMs: 1,
    };
  }

  async browserNavigate(runId: string, url: string) {
    this.currentUrl = url;
    return { runId, url, title: "Login", text: "", status: 200 };
  }

  async browserRead(runId: string) {
    return {
      runId,
      url: this.currentUrl,
      title: "Login",
      text: "login form",
      status: 200,
    };
  }

  async browserClick(runId: string) {
    return this.browserRead(runId);
  }

  async browserFill(
    runId: string,
    input: { selector: string; value: string; submit?: boolean },
  ) {
    this.fills.push({
      runId,
      selector: input.selector,
      value: input.value,
      ...(input.submit !== undefined ? { submit: input.submit } : {}),
    });
    return this.browserRead(runId);
  }

  async browserScreenshot(runId: string) {
    return {
      path: "screenshots/x.png",
      mimeType: "image/png" as const,
      bytes: 10,
      url: this.currentUrl,
      title: "Login",
    };
  }

  async browserState() {
    return {
      available: true,
      activeRunId: "run-cred",
      url: this.currentUrl,
      title: "Login",
      takeoverLocked: false,
      tabs: [{ runId: "run-cred", url: this.currentUrl, title: "Login" }],
    };
  }

  async browserCloseTab(runId: string) {
    return { runId, closed: true };
  }

  async browserTakeoverLock() {
    return {
      locked: true,
      state: await this.browserState(),
    };
  }

  async browserTakeoverRelease() {
    return {
      locked: false,
      page: null,
      state: await this.browserState(),
    };
  }

  async browserClearCookies() {
    this.clearedCookies = true;
    return { cleared: true as const, closed: true };
  }

  async browserThumbnail() {
    return {
      runId: "run-cred",
      url: this.currentUrl,
      title: "Login",
      mimeType: "image/jpeg" as const,
      base64: Buffer.from("fake-jpeg-bytes").toString("base64"),
    };
  }

  async publishArtifact(artifactId: string) {
    return { artifactId, size: 1 };
  }

  async readArtifact(artifactId: string) {
    return { artifactId, contentBase64: "", size: 0 };
  }

  async deleteArtifact(artifactId: string) {
    return { artifactId, deleted: true };
  }

  async resetWorkspace() {
    return {
      cleared: true as const,
      browserProfileCleared: false,
      artifactsPreserved: true as const,
    };
  }
}

describe("Ticket 27 secure credential storage", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket27");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("CRUDs website credentials, encrypts passwords with AES-256-GCM, and reveals only on request", async () => {
    harness = await setup(temp);
    const created = await jsonFetch<WebsiteCredentialResponse>(
      harness,
      "/api/credentials",
      {
        method: "POST",
        body: {
          url: "https://accounts.example.com/login",
          name: "Example Account",
          username: "owner@example.com",
          password: "super-secret-password!",
        },
      },
    );
    expect(created.status).toBe(201);
    const id = created.body.credential.id;
    expect(created.body.credential).toMatchObject({
      url: "https://accounts.example.com/login",
      host: "accounts.example.com",
      name: "Example Account",
      username: "owner@example.com",
    });
    expect(JSON.stringify(created.body)).not.toContain("super-secret-password!");

    const list = await jsonFetch<WebsiteCredentialListResponse>(
      harness,
      "/api/credentials",
    );
    expect(list.body.credentials).toHaveLength(1);
    expect(JSON.stringify(list.body)).not.toContain("super-secret-password!");

    const rawRow = harness.cp.sqlite
      .prepare("SELECT * FROM website_credentials WHERE id = ?")
      .get(id) as Record<string, unknown>;
    expect(JSON.stringify(rawRow)).not.toContain("super-secret-password!");
    expect(Object.keys(rawRow).length).toBeGreaterThan(3);

    const revealed = await jsonFetch<WebsiteCredentialRevealResponse>(
      harness,
      `/api/credentials/${id}/reveal`,
      { method: "POST" },
    );
    expect(revealed.status).toBe(200);
    expect(revealed.body).toEqual({
      credentialId: id,
      password: "super-secret-password!",
    });

    const updated = await jsonFetch<WebsiteCredentialResponse>(
      harness,
      `/api/credentials/${id}`,
      {
        method: "PUT",
        body: { username: "new@example.com", password: "rotated-password" },
      },
    );
    expect(updated.status).toBe(200);
    expect(updated.body.credential.username).toBe("new@example.com");
    const revealedAgain = await jsonFetch<WebsiteCredentialRevealResponse>(
      harness,
      `/api/credentials/${id}/reveal`,
      { method: "POST" },
    );
    expect(revealedAgain.body.password).toBe("rotated-password");

    const removed = await fetch(
      `${harness.server.url}/api/credentials/${id}`,
      { method: "DELETE", headers: { cookie: harness.cookie } },
    );
    expect(removed.status).toBe(204);
    const afterDelete = await jsonFetch<WebsiteCredentialListResponse>(
      harness,
      "/api/credentials",
    );
    expect(afterDelete.body.credentials).toHaveLength(0);
  });

  it("exposes credential summaries to the agent without passwords and fills only matching hosts", async () => {
    const sandbox = new FakeSandbox();
    harness = await setup(temp, { sandboxClient: sandbox });
    const created = await jsonFetch<WebsiteCredentialResponse>(
      harness,
      "/api/credentials",
      {
        method: "POST",
        body: {
          url: "https://login.example.com/account",
          name: "Example Login",
          username: "alice@example.com",
          password: "never-leak-this",
        },
      },
    );
    const credentialId = created.body.credential.id;

    const listTool = harness.cp.tools.get("browser_list_credentials");
    expect(listTool).toBeTruthy();
    const listed = await listTool!.execute(
      {},
      {
        runId: "run-cred",
        threadId: "main",
        toolCallId: "call-list",
        signal: new AbortController().signal,
      },
    );
    expect(String(listed)).toContain(credentialId);
    expect(String(listed)).toContain("alice@example.com");
    expect(String(listed)).not.toContain("never-leak-this");
    expect(String(listed)).not.toContain("password");

    const fillTool = harness.cp.tools.get("browser_fill_credential");
    expect(fillTool).toBeTruthy();
    const params = {
      credentialId,
      usernameSelector: "#username",
      passwordSelector: "#password",
      submit: true,
    };
    const action = fillTool!.buildAction(params);
    expect(action.method).toBe("browser_fill_credential");
    const decision = harness.cp.sentinel.evaluate(action);
    expect(decision.effect).toBe("ask");
    expect(decision.reason).toContain("credential_fill");
    expect(JSON.stringify(action.params)).not.toContain("never-leak-this");
    expect(action.params).toMatchObject({
      credentialName: "Example Login",
      username: "alice@example.com",
      url: "https://login.example.com/account",
    });
    expect(action.path).toBe(credentialId);

    const output = await fillTool!.execute(params, {
      runId: "run-cred",
      threadId: "main",
      toolCallId: "call-fill",
      signal: new AbortController().signal,
    });
    expect(String(output)).not.toContain("never-leak-this");
    expect(sandbox.fills).toEqual([
      {
        runId: "run-cred",
        selector: "#username",
        value: "alice@example.com",
      },
      {
        runId: "run-cred",
        selector: "#password",
        value: "never-leak-this",
        submit: true,
      },
    ]);

    sandbox.currentUrl = "https://evil.example.net/phish";
    await expect(
      fillTool!.execute(params, {
        runId: "run-cred",
        threadId: "main",
        toolCallId: "call-fill-2",
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow(/CREDENTIAL_HOST_MISMATCH/);
  });

  it("clears browser cookies and serves a real thumbnail without resetting the workspace", async () => {
    const sandbox = new FakeSandbox();
    harness = await setup(temp, { sandboxClient: sandbox });
    const cleared = await jsonFetch<{ cleared: true }>(
      harness,
      "/api/browser/clear-cookies",
      { method: "POST" },
    );
    expect(cleared.status).toBe(200);
    expect(cleared.body).toEqual({ cleared: true });
    expect(sandbox.clearedCookies).toBe(true);

    const response = await fetch(
      `${harness.server.url}/api/browser/thumbnail?runId=run-cred`,
      { headers: { cookie: harness.cookie } },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await response.arrayBuffer()).toString("utf8")).toBe(
      "fake-jpeg-bytes",
    );
  });

  it("exposes sandbox delete, move and glob tools through the registry", async () => {
    const sandbox = new FakeSandbox();
    harness = await setup(temp, { sandboxClient: sandbox });
    for (const name of [
      "sandbox_delete_file",
      "sandbox_move_file",
      "sandbox_glob",
    ]) {
      expect(harness.cp.tools.get(name)).toBeTruthy();
    }
    const deleteTool = harness.cp.tools.get("sandbox_delete_file")!;
    expect(
      harness.cp.sentinel.evaluate(deleteTool.buildAction({ path: "old.txt" })),
    ).toMatchObject({
      effect: "allow",
      reason: expect.stringContaining("Sandbox workspace tools"),
    });
    const deleted = await deleteTool.execute(
      { path: "old.txt" },
      {
        runId: "run-s",
        threadId: "main",
        toolCallId: "call-d",
        signal: new AbortController().signal,
      },
    );
    expect(String(deleted)).toContain("Deleted old.txt");
    const moved = await harness.cp.tools.get("sandbox_move_file")!.execute(
      { from: "a.txt", to: "b.txt" },
      {
        runId: "run-s",
        threadId: "main",
        toolCallId: "call-m",
        signal: new AbortController().signal,
      },
    );
    expect(String(moved)).toContain("Moved a.txt to b.txt");
    const globbed = await harness.cp.tools.get("sandbox_glob")!.execute(
      { pattern: "**/*.md" },
      {
        runId: "run-s",
        threadId: "main",
        toolCallId: "call-g",
        signal: new AbortController().signal,
      },
    );
    expect(String(globbed)).toContain("docs/a.md");
  });
});

describe("Ticket 27 persisted browser permissions, presets and real HITL scopes", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket27-hitl");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("persists the browser 5-item permission matrix and enforces it on Sentinel evaluation", async () => {
    harness = await setup(temp);
    const defaults = await jsonFetch<BrowserPermissionsResponse>(
      harness,
      "/api/settings/browser-permissions",
    );
    expect(defaults.body.permissions).toEqual({
      visit: "allow",
      form: "ask",
      download: "allow",
      upload: "ask",
      credentials: "ask",
    });

    const denied = await jsonFetch<BrowserPermissionsResponse>(
      harness,
      "/api/settings/browser-permissions",
      {
        method: "PUT",
        body: { visit: "deny", form: "allow", credentials: "ask" },
      },
    );
    expect(denied.status).toBe(200);
    expect(denied.body.permissions.visit).toBe("deny");
    expect(denied.body.permissions.form).toBe("allow");

    expect(
      harness.cp.sentinel.evaluate({
        kind: "tool",
        target: "browser",
        method: "browser_navigate",
        params: {},
        access: "write",
      }).effect,
    ).toBe("deny");
    expect(
      harness.cp.sentinel.evaluate({
        kind: "tool",
        target: "browser",
        method: "browser_fill",
        params: {},
        access: "write",
      }).effect,
    ).toBe("allow");

    const reset = await jsonFetch<BrowserPermissionsResponse>(
      harness,
      "/api/settings/browser-permissions/reset",
      { method: "POST" },
    );
    expect(reset.body.permissions.visit).toBe("allow");
    expect(
      harness.cp.sentinel.evaluate({
        kind: "tool",
        target: "browser",
        method: "browser_fill",
        params: {},
        access: "write",
      }).effect,
    ).toBe("ask");
  });

  it("persists permission presets and exposes real grouped permission overview with reset", async () => {
    harness = await setup(temp);
    const defaults = await jsonFetch<PermissionPresetsResponse>(
      harness,
      "/api/settings/permission-presets",
    );
    expect(defaults.body.presets).toEqual({
      connectorDefault: "partial",
      networkDefault: "partial",
    });

    await jsonFetch<PermissionPresetsResponse>(
      harness,
      "/api/settings/permission-presets",
      {
        method: "PUT",
        body: { connectorDefault: "always", networkDefault: "always" },
      },
    );
    expect(
      harness.cp.sentinel.evaluate({
        kind: "connector",
        target: "gmail",
        method: "list_messages",
        params: {},
      }).effect,
    ).toBe("ask");
    expect(
      harness.cp.sentinel.evaluate({
        kind: "http",
        target: "example.com",
        method: "GET",
        path: "/",
        params: {},
      }).effect,
    ).toBe("ask");

    await jsonFetch<unknown>(harness, "/api/sentinel/policies", {
      method: "POST",
      body: { name: "Allow site", effect: "allow", host: "example.com" },
    });
    await jsonFetch<unknown>(harness, "/api/sentinel/passthrough", {
      method: "POST",
      body: { domain: "direct.example.com" },
    });
    await jsonFetch<unknown>(harness, "/api/connectors/google/permissions", {
      method: "PUT",
      body: { gmail: { read: "ask" } },
    });

    const overview = await jsonFetch<PermissionsOverviewResponse>(
      harness,
      "/api/settings/permissions-overview",
    );
    expect(overview.body.groups.map((group) => group.id)).toEqual([
      "browser_permissions",
      "permission_presets",
      "connectors",
      "tool_policies",
      "websites",
      "spaces",
      "routines",
      "direct_network",
    ]);
    const websites = overview.body.groups.find((g) => g.id === "websites")!;
    expect(websites.count).toBe(1);
    expect(websites.items[0]?.name).toBe("example.com");
    const direct = overview.body.groups.find((g) => g.id === "direct_network")!;
    expect(direct.count).toBe(1);
    expect(direct.items[0]?.name).toBe("direct.example.com");
    const connectors = overview.body.groups.find((g) => g.id === "connectors")!;
    expect(connectors.count).toBeGreaterThanOrEqual(4);
    const browser = overview.body.groups.find(
      (g) => g.id === "browser_permissions",
    )!;
    expect(browser.count).toBe(5);
    const presets = overview.body.groups.find(
      (g) => g.id === "permission_presets",
    )!;
    expect(presets.count).toBe(2);
    expect(
      presets.items.find((item) => item.referenceId === "connectorDefault")
        ?.presetValue,
    ).toBe("always");

    const reset = await jsonFetch<{
      policiesRemoved: number;
      presets: { connectorDefault: string; networkDefault: string };
    }>(harness, "/api/settings/permissions/reset", { method: "POST" });
    expect(reset.body.policiesRemoved).toBe(1);
    expect(reset.body.presets).toEqual({
      connectorDefault: "partial",
      networkDefault: "partial",
    });
    const overviewAfter = await jsonFetch<PermissionsOverviewResponse>(
      harness,
      "/api/settings/permissions-overview",
    );
    const websitesAfter = overviewAfter.body.groups.find(
      (g) => g.id === "websites",
    )!;
    expect(websitesAfter.count).toBe(0);
    const browserAfter = overviewAfter.body.groups.find(
      (g) => g.id === "browser_permissions",
    )!;
    expect(browserAfter.count).toBe(5);
  });

  it("aggregates actionable permission overview groups with effective values and updates", async () => {
    harness = await setup(temp);
    const empty = await jsonFetch<PermissionsOverviewResponse>(
      harness,
      "/api/settings/permissions-overview",
    );
    expect(empty.body.groups.map((group) => group.id)).toEqual([
      "browser_permissions",
      "permission_presets",
      "connectors",
      "tool_policies",
      "websites",
      "spaces",
      "routines",
      "direct_network",
    ]);
    const group = (id: string) =>
      empty.body.groups.find((item) => item.id === id)!;
    expect(group("browser_permissions").count).toBe(5);
    expect(group("browser_permissions").items.map((item) => item.name)).toEqual([
      "Visit websites",
      "Submit forms",
      "Download files",
      "Upload files",
      "Fill credentials",
    ]);
    expect(group("browser_permissions").items[0]).toMatchObject({
      kind: "browser",
      effect: "allow",
      navigateTab: "browser",
      editable: true,
    });
    expect(group("permission_presets").count).toBe(2);
    expect(group("permission_presets").items[0]).toMatchObject({
      kind: "preset",
      navigateTab: "permissions",
      presetValue: "partial",
      detail: "Ask before some actions",
    });
    expect(group("connectors").count).toBe(4);
    expect(
      group("connectors").items.map((item) => [
        item.id,
        item.effect,
        item.kind,
        item.navigateTab,
      ]),
    ).toEqual([
      ["gmail:read", "allow", "connector", "connectors"],
      ["gmail:write", "ask", "connector", "connectors"],
      ["calendar:read", "allow", "connector", "connectors"],
      ["calendar:write", "ask", "connector", "connectors"],
    ]);
    expect(group("tool_policies").count).toBe(0);
    expect(group("websites").count).toBe(0);
    expect(group("spaces").count).toBe(0);
    expect(group("routines").count).toBe(0);
    expect(group("direct_network").count).toBe(0);

    const repeat = await jsonFetch<PermissionsOverviewResponse>(
      harness,
      "/api/settings/permissions-overview",
    );
    expect(repeat.body).toEqual(empty.body);

    await jsonFetch<BrowserPermissionsResponse>(
      harness,
      "/api/settings/browser-permissions",
      { method: "PUT", body: { visit: "deny" } },
    );
    await jsonFetch<unknown>(harness, "/api/connectors/google/permissions", {
      method: "PUT",
      body: { gmail: { read: "ask" } },
    });
    const withOverride = await jsonFetch<PermissionsOverviewResponse>(
      harness,
      "/api/settings/permissions-overview",
    );
    const connectorsWithOverride = withOverride.body.groups.find(
      (item) => item.id === "connectors",
    )!;
    expect(
      connectorsWithOverride.items.find((item) => item.id === "gmail:read"),
    ).toMatchObject({ effect: "ask", detail: "Custom override" });
    expect(
      connectorsWithOverride.items.find((item) => item.id === "calendar:read"),
    ).toMatchObject({ effect: "allow", detail: "Default permission" });

    await jsonFetch<PermissionPresetsResponse>(
      harness,
      "/api/settings/permission-presets",
      {
        method: "PUT",
        body: { connectorDefault: "always", networkDefault: "always" },
      },
    );

    await jsonFetch<unknown>(harness, "/api/sentinel/policies", {
      method: "POST",
      body: {
        name: "Allow site",
        effect: "allow",
        host: "example.com",
      },
    });
    const connectorPolicy = await jsonFetch<{ policy: { id: string } }>(
      harness,
      "/api/sentinel/policies",
      {
        method: "POST",
        body: {
          name: "Gmail send",
          effect: "deny",
          connector: "gmail",
          action: "send_email",
        },
      },
    );
    const toolPolicy = await jsonFetch<{ policy: { id: string } }>(
      harness,
      "/api/sentinel/policies",
      {
        method: "POST",
        body: {
          name: "Tool write",
          effect: "allow",
          target: "custom_write",
          path: "docs/a.md",
        },
      },
    );
    await jsonFetch<unknown>(harness, "/api/sentinel/passthrough", {
      method: "POST",
      body: { domain: "direct.example.com" },
    });
    await jsonFetch<unknown>(harness, "/api/routines", {
      method: "POST",
      body: {
        name: "Morning report",
        cronExpression: "0 9 * * *",
        instruction: "Summarize inbox",
        threadId: "main",
      },
    });
    const now = Date.now();
    harness.cp.sqlite
      .prepare(
        `INSERT INTO connector_mcp_servers
         (id, name, transport, url, args, header_names, env_names, enabled, status, restart_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        "mcp-1",
        "Notes MCP",
        "http",
        "https://mcp.example.com",
        "[]",
        "[]",
        "[]",
        1,
        "connected",
        0,
        now,
        now,
      );
    harness.cp.sqlite
      .prepare(
        `INSERT INTO connector_mcp_tools
         (id, server_id, name, agent_tool_name, description, input_schema, read_only, default_effect, discovered_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        "mcp-tool-1",
        "mcp-1",
        "search_notes",
        "mcp_notes_search_notes",
        "Search notes",
        "{}",
        1,
        "ask",
        now,
        now,
      );
    harness.cp.sqlite
      .prepare(
        `INSERT INTO artifacts
         (id, title, file_name, storage_path, kind, mime_type, size, thread_id, run_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        "space-1",
        "Daily dashboard",
        "index.html",
        "/tmp/index.html",
        "other",
        "text/html",
        123,
        "main",
        null,
        now,
      );

    const populated = await jsonFetch<PermissionsOverviewResponse>(
      harness,
      "/api/settings/permissions-overview",
    );
    const populatedGroup = (id: string) =>
      populated.body.groups.find((item) => item.id === id)!;
    expect(
      populatedGroup("browser_permissions").items.find(
        (item) => item.referenceId === "visit",
      )?.effect,
    ).toBe("deny");
    expect(populatedGroup("permission_presets").items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          referenceId: "connectorDefault",
          presetValue: "always",
          detail: "Always ask",
        }),
        expect.objectContaining({
          referenceId: "networkDefault",
          presetValue: "always",
          detail: "Always ask",
        }),
      ]),
    );
    const populatedConnectors = populatedGroup("connectors");
    expect(
      populatedConnectors.items
        .filter((item) => item.id.includes(":"))
        .filter((item) => item.id.startsWith("gmail:") || item.id.startsWith("calendar:")),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "gmail:read",
          effect: "ask",
          detail: "Preset: Always ask",
        }),
        expect.objectContaining({
          id: "calendar:write",
          effect: "ask",
          detail: "Preset: Always ask",
        }),
      ]),
    );
    expect(
      populatedConnectors.items.find((item) => item.id === "mcp:mcp-1"),
    ).toMatchObject({
      kind: "mcp",
      referenceId: "mcp-1",
      navigateTab: "connectors",
    });
    expect(
      populatedConnectors.items.find((item) => item.id === "mcp:mcp-1")?.detail,
    ).toContain("http · connected · 1 tool");
    expect(
      populatedConnectors.items.find(
        (item) => item.id === connectorPolicy.body.policy.id,
      ),
    ).toMatchObject({
      name: "Gmail send",
      kind: "connector",
      effect: "deny",
      navigateTab: "connectors",
    });
    expect(
      populatedConnectors.items.find(
        (item) => item.id === connectorPolicy.body.policy.id,
      )?.detail,
    ).toContain("connector=gmail");
    expect(new Set(populatedConnectors.items.map((item) => item.id)).size).toBe(
      populatedConnectors.items.length,
    );
    expect(populatedGroup("tool_policies").count).toBe(1);
    expect(populatedGroup("tool_policies").items[0]).toMatchObject({
      id: toolPolicy.body.policy.id,
      name: "Tool write",
      kind: "tool_policy",
      referenceId: toolPolicy.body.policy.id,
      effect: "allow",
      editable: true,
    });
    expect(populatedGroup("tool_policies").items[0]?.detail).toContain(
      "target=custom_write",
    );
    expect(populatedGroup("tool_policies").items[0]?.detail).toContain(
      "path=docs/a.md",
    );
    expect(populatedGroup("websites").items[0]).toMatchObject({
      name: "example.com",
      kind: "website_policy",
      editable: true,
    });
    expect(populatedGroup("spaces").items[0]).toMatchObject({
      id: "space-1",
      kind: "space",
      navigateTab: "library",
    });
    expect(populatedGroup("routines").items[0]).toMatchObject({
      name: "Morning report",
      kind: "routine",
      navigateTab: "notifications",
    });
    expect(populatedGroup("direct_network").items[0]).toMatchObject({
      name: "direct.example.com",
      kind: "direct_network",
      effect: "allow",
    });

    await jsonFetch<unknown>(
      harness,
      `/api/sentinel/policies/${toolPolicy.body.policy.id}`,
      { method: "PUT", body: { effect: "deny" } },
    );
    const domainId = populatedGroup("direct_network").items[0]!.id;
    const removedDomain = await fetch(
      `${harness.server.url}/api/sentinel/passthrough/${domainId}`,
      { method: "DELETE", headers: { cookie: harness.cookie } },
    );
    expect(removedDomain.status).toBe(204);
    const updated = await jsonFetch<PermissionsOverviewResponse>(
      harness,
      "/api/settings/permissions-overview",
    );
    const updatedTool = updated.body.groups.find(
      (item) => item.id === "tool_policies",
    )!;
    expect(updatedTool.items[0]?.effect).toBe("deny");
    const updatedDirect = updated.body.groups.find(
      (item) => item.id === "direct_network",
    )!;
    expect(updatedDirect.count).toBe(0);
  });

  it("wires Allow for this task (run scoped), Allow for this site (host scoped), and forbids Always allow for Sensitive Write", async () => {
    harness = await setup(temp, {
      tools: [customAskTool, credentialFillTool],
    });
    const cp = harness.cp;
    addRun(cp, "run-task");
    addRun(cp, "run-other");
    addRun(cp, "run-site");
    addRun(cp, "run-cred");

    const taskAction = customAskTool.buildAction({ path: "docs/a.md" });
    const taskApproval = cp.sentinel.approvals.create({
      runId: "run-task",
      threadId: "main",
      toolCallId: "call-task",
      toolName: "custom_ask",
      action: taskAction,
      createdAt: 1_000,
      expiresAt: Date.parse("2027-01-01T00:00:00.000Z"),
    });
    const taskDecided = cp.chat.decideApproval(taskApproval.id, {
      action: "approve",
      scope: "task",
    });
    expect(taskDecided).toMatchObject({
      status: "approved",
      decisionKind: "approved_task",
      decisionScope: "task",
      remember: true,
      policyId: null,
    });
    expect(
      cp.sentinel.evaluate(taskAction, { runId: "run-task" }).effect,
    ).toBe("allow");
    expect(
      cp.sentinel.evaluate(taskAction, { runId: "run-other" }).effect,
    ).toBe("ask");
    const taskHistory = cp.sentinel.approvals.list({ status: "approved_task" });
    expect(taskHistory.map((item) => item.id)).toEqual([taskApproval.id]);

    const siteAction: SentinelAction = {
      kind: "http",
      target: "example.com",
      method: "POST",
      path: "/submit",
      params: {},
    };
    const siteApproval = cp.sentinel.approvals.create({
      runId: "run-site",
      threadId: "main",
      toolCallId: "call-site",
      toolName: "web_request",
      action: siteAction,
      createdAt: 1_100,
      expiresAt: Date.parse("2027-01-01T00:00:00.000Z"),
    });
    const siteDecided = cp.chat.decideApproval(siteApproval.id, {
      action: "approve",
      scope: "site",
    });
    expect(siteDecided).toMatchObject({
      status: "approved",
      decisionKind: "approved_site",
      decisionScope: "site",
      site: "example.com",
    });
    expect(siteDecided.policyId).toBeTruthy();
    expect(
      cp.sentinel.evaluate(siteAction).effect,
    ).toBe("allow");
    expect(
      cp.sentinel.evaluate({
        kind: "http",
        target: "other.example.com",
        method: "POST",
        path: "/submit",
        params: {},
      }).effect,
    ).toBe("ask");
    const siteHistory = cp.sentinel.approvals.list({ status: "approved_site" });
    expect(siteHistory.map((item) => item.id)).toEqual([siteApproval.id]);

    const credAction = credentialFillTool.buildAction({
      credentialId: "cred-1",
      usernameSelector: "#u",
      passwordSelector: "#p",
    });
    const credApproval = cp.sentinel.approvals.create({
      runId: "run-cred",
      threadId: "main",
      toolCallId: "call-cred",
      toolName: "browser_fill_credential",
      action: credAction,
      createdAt: 1_200,
      expiresAt: Date.parse("2027-01-01T00:00:00.000Z"),
    });
    expect(credApproval).toMatchObject({
      riskLevel: "sensitive_write",
      riskCategory: "credential_fill",
      canAlwaysAllow: false,
    });
    expect(() =>
      cp.chat.decideApproval(credApproval.id, {
        action: "approve",
        scope: "always",
      }),
    ).toThrow(/cannot be remembered as Always allow/);
    expect(() =>
      cp.chat.decideApproval(credApproval.id, {
        action: "approve",
        scope: "site",
      }),
    ).toThrow(/cannot be remembered as Always allow/);
    expect(() =>
      cp.chat.decideApproval(credApproval.id, {
        action: "approve",
        remember: true,
      }),
    ).toThrow(/cannot be remembered as Always allow/);
    expect(
      cp.sentinel.policies
        .list()
        .some((policy) => policy.action === "browser_fill_credential"),
    ).toBe(false);
    const once = cp.chat.decideApproval(credApproval.id, {
      action: "approve",
      scope: "once",
    });
    expect(once).toMatchObject({
      status: "approved",
      decisionKind: "approved_once",
      decisionScope: "once",
      policyId: null,
    });
  });

  it("rejects task-scoped approvals that are not bound to a Run", async () => {
    harness = await setup(temp, { tools: [customAskTool] });
    const cp = harness.cp;
    const approval = cp.sentinel.approvals.create({
      runId: null,
      threadId: null,
      toolCallId: "call-proxy",
      toolName: "sentinel_proxy",
      action: {
        kind: "http",
        target: "example.com",
        method: "POST",
        path: "/submit",
        params: {
          url: "https://example.com/submit",
          method: "POST",
          headers: {},
          client: "browser",
        },
      },
      createdAt: 1_000,
      expiresAt: Date.parse("2027-01-01T00:00:00.000Z"),
    });
    expect(() =>
      cp.chat.decideApproval(approval.id, { action: "approve", scope: "task" }),
    ).toThrow(/Allow for this task requires an approval bound to a Run/);
  });

  it("binds Remember rules on non-sensitive tool paths exactly and blocks protected System File Remember", async () => {
    harness = await setup(temp, { tools: [customAskTool] });
    const cp = harness.cp;
    addRun(cp, "run-rule");

    const action = customAskTool.buildAction({ path: "docs/a.md" });
    const approval = cp.sentinel.approvals.create({
      runId: "run-rule",
      threadId: "main",
      toolCallId: "call-rule",
      toolName: "custom_ask",
      action,
      createdAt: 1_000,
      expiresAt: Date.parse("2027-01-01T00:00:00.000Z"),
    });
    const decided = cp.chat.decideApproval(approval.id, {
      action: "approve",
      scope: "always",
    });
    expect(decided.policyId).toBeTruthy();
    const policy = cp.sentinel.policies.get(decided.policyId!)!;
    expect(policy).toMatchObject({
      effect: "allow",
      action: "write_thing",
      path: "docs/a.md",
    });
    expect(cp.sentinel.evaluate(action).effect).toBe("allow");
    expect(
      cp.sentinel.evaluate(customAskTool.buildAction({ path: "docs/b.md" })).effect,
    ).toBe("ask");

    // A wildcard tool path can never satisfy a tool policy rule.
    cp.sentinel.policies.create({
      name: "Wildcard tool path",
      effect: "allow",
      action: "write_thing",
      path: "*",
    });
    expect(
      cp.sentinel.evaluate(customAskTool.buildAction({ path: "docs/c.md" })).effect,
    ).toBe("ask");

    const protectedAction = cp.tools
      .get("update_system_file")!
      .buildAction({ path: "SOUL.md", content: "changed" });
    const protectedApproval = cp.sentinel.approvals.create({
      runId: "run-rule",
      threadId: "main",
      toolCallId: "call-soul",
      toolName: "update_system_file",
      action: protectedAction,
      createdAt: 1_100,
      expiresAt: Date.parse("2027-01-01T00:00:00.000Z"),
    });
    expect(protectedApproval).toMatchObject({
      riskLevel: "sensitive_write",
      riskCategory: "protected_system_file",
      canAlwaysAllow: false,
    });
    expect(() =>
      cp.chat.decideApproval(protectedApproval.id, {
        action: "approve",
        scope: "always",
      }),
    ).toThrow(/cannot be remembered as Always allow/);
    expect(
      cp.sentinel.policies
        .list()
        .some((item) => item.action === "update_system_file" && item.path === null),
    ).toBe(false);
  });
});
