import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SandboxWorkspace } from "@muse/sandbox";
import type {
  DataExportResponse,
  DataResetResponse,
  MainChatStateResponse,
  SessionListResponse,
  ThreadResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { messages, systemFiles } from "../src/db/schema.js";
import type { SandboxClientLike, SandboxHealthOutcome } from "../src/sandbox/client.js";
import {
  createTempDir,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type RunningServer,
  type TempDir,
} from "./helpers.js";
import { ScriptedLlmGateway } from "./scripted-gateway.js";

class LocalTempSandboxClient implements SandboxClientLike {
  constructor(private readonly workspace: SandboxWorkspace) {}

  isConfigured(): boolean {
    return true;
  }

  async health(): Promise<SandboxHealthOutcome> {
    return {
      ok: true,
      health: { status: "ok", service: "muse-sandbox", version: "test" },
      latencyMs: 0,
    };
  }

  readFile(filePath: string, options?: { signal?: AbortSignal }) {
    return this.workspace.readFile(filePath, { signal: options?.signal });
  }

  writeFile(filePath: string, content: string, options?: { signal?: AbortSignal }) {
    return this.workspace.writeFile(filePath, content, {
      signal: options?.signal,
    });
  }

  writeFileBytes(filePath: string, bytes: Uint8Array, options?: { signal?: AbortSignal }) {
    return this.workspace.writeFile(filePath, Buffer.from(bytes).toString("base64"), {
      encoding: "base64",
      signal: options?.signal,
    });
  }

  listDirectory(dirPath = ".", options?: { signal?: AbortSignal }) {
    return this.workspace.listDirectory(dirPath, { signal: options?.signal });
  }

  runShell(command: string, options?: { timeoutMs?: number; signal?: AbortSignal }) {
    return this.workspace.runShell(command, options);
  }

  publishArtifact(artifactId: string, sourcePath: string, options?: { signal?: AbortSignal }) {
    return this.workspace.publishArtifact(artifactId, sourcePath, {
      signal: options?.signal,
    });
  }

  readArtifact(artifactId: string, options?: { signal?: AbortSignal }) {
    return this.workspace.readArtifact(artifactId, {
      signal: options?.signal,
    });
  }

  deleteArtifact(artifactId: string, options?: { signal?: AbortSignal }) {
    return this.workspace.deleteArtifact(artifactId, {
      signal: options?.signal,
    });
  }

  resetWorkspace(options?: { clearBrowserProfile?: boolean; signal?: AbortSignal }) {
    return this.workspace.resetWorkspace(options);
  }
}

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  workspaceRoot: string;
  artifactsRoot: string;
  browserProfileRoot: string;
}

async function createHarness(
  temp: TempDir,
  options: { userAgent?: string } = {},
): Promise<Harness> {
  const workspaceRoot = path.join(temp.dir, "workspace");
  const artifactsRoot = path.join(temp.dir, "artifacts");
  const browserProfileRoot = path.join(temp.dir, "browser-profile");
  await mkdir(workspaceRoot, { recursive: true });
  await mkdir(browserProfileRoot, { recursive: true });
  const sandboxClient = new LocalTempSandboxClient(
    new SandboxWorkspace({
      root: workspaceRoot,
      artifactsRoot,
      browserProfileRoot,
    }),
  );
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    sandboxClient,
    llmGateway: new ScriptedLlmGateway(),
    routineSweepIntervalMs: 0,
    heartbeatSweepIntervalMs: 0,
    approvalSweepIntervalMs: 0,
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "user-agent": options.userAgent ?? "MuseTest/1.0",
    },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const cookie = sessionCookieFrom(setup);
  return {
    cp,
    server,
    cookie,
    workspaceRoot,
    artifactsRoot,
    browserProfileRoot,
  };
}

async function api<T>(
  harness: Harness,
  pathName: string,
  init: RequestInit = {},
): Promise<{ status: number; body: T }> {
  const response = await fetch(`${harness.server.url}${pathName}`, {
    ...init,
    headers: {
      cookie: harness.cookie,
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });
  const text = await response.text();
  const body = (text ? JSON.parse(text) : null) as T;
  return { status: response.status, body };
}

describe("Ticket 34 data controls and Owner sessions", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket34-data");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("exports all Owner data as a secret-free JSON bundle", async () => {
    harness = await createHarness(temp);
    await api(harness, "/api/settings/models/providers/anthropic", {
      method: "PUT",
      body: JSON.stringify({ apiKey: "sk-ant-super-secret-9999" }),
    });
    await api(harness, "/api/credentials", {
      method: "POST",
      body: JSON.stringify({
        url: "https://example.com",
        name: "Export Bank",
        username: "owner",
        password: "WebsitePassword123!",
      }),
    });
    const side = await api<ThreadResponse>(harness, "/api/threads", {
      method: "POST",
      body: JSON.stringify({ title: "Export Side Chat" }),
    });
    const threadId = side.body.thread.id;
    const now = Date.now();
    harness.cp.db
      .insert(messages)
      .values({
        threadId,
        role: "owner",
        content: "Exportable message content",
        status: "complete",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    harness.cp.db
      .insert(systemFiles)
      .values({
        path: "CUSTOM_EXPORT.md",
        content: "custom exportable note",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    await api(harness, "/api/memories", {
      method: "POST",
      body: JSON.stringify({
        content: "Owner exports memories",
        category: "fact",
      }),
    });
    await api(harness, "/api/goals", {
      method: "POST",
      body: JSON.stringify({ title: "Export goal", kind: "goal" }),
    });
    await api(harness, "/api/ideas", {
      method: "POST",
      body: JSON.stringify({ title: "Export idea", prompt: "Expand this idea" }),
    });
    await api(harness, "/api/feed", {
      method: "POST",
      body: JSON.stringify({ title: "Export feed post", body: "Feed body" }),
    });
    await api(harness, "/api/routines", {
      method: "POST",
      body: JSON.stringify({
        name: "Export routine",
        cronExpression: "0 8 * * *",
        instruction: "Summarize inbox",
        threadId: "main",
      }),
    });
    await harness.cp.sandboxClient.writeFile("report.md", "# Export artifact\n");
    await harness.cp.artifacts.publish({
      path: "report.md",
      title: "Export Artifact",
      threadId: "main",
      runId: "run-export",
    });

    const response = await api<DataExportResponse>(harness, "/api/data/export");
    expect(response.status).toBe(200);
    const bundle = response.body;
    expect(bundle.schemaVersion).toBe(1);
    expect(bundle.threads.some((thread) => thread.id === threadId)).toBe(true);
    expect(
      bundle.messages.some((message) => message.content === "Exportable message content"),
    ).toBe(true);
    expect(bundle.memories.some((memory) => memory.content === "Owner exports memories")).toBe(
      true,
    );
    expect(bundle.goals.some((goal) => goal.title === "Export goal")).toBe(true);
    expect(bundle.ideas.some((idea) => idea.title === "Export idea")).toBe(true);
    expect(bundle.feed.some((post) => post.title === "Export feed post")).toBe(true);
    expect(bundle.routines.some((routine) => routine.name === "Export routine")).toBe(true);
    expect(bundle.artifacts.some((artifact) => artifact.title === "Export Artifact")).toBe(true);
    expect(
      bundle.systemFiles.some(
        (file) =>
          file.path === "CUSTOM_EXPORT.md" && file.content.includes("custom exportable note"),
      ),
    ).toBe(true);
    expect(bundle.settings.owner.timezone).toBeTruthy();
    expect(bundle.settings.models.providers.length).toBeGreaterThan(0);

    const serialized = JSON.stringify(bundle);
    expect(serialized).not.toContain("sk-ant-super-secret-9999");
    expect(serialized).not.toContain(TEST_OWNER_PASSWORD);
    expect(serialized).not.toContain("WebsitePassword123!");
    expect(serialized).not.toContain("passwordHash");
    expect(serialized).not.toContain("ciphertext");
    expect(serialized).not.toContain("password_hash");
    expect(serialized).not.toContain("vault_secrets");
  });

  it("requires typed confirmation and resets user data while preserving Owner login", async () => {
    harness = await createHarness(temp);
    await api(harness, "/api/settings/models/providers/anthropic", {
      method: "PUT",
      body: JSON.stringify({ apiKey: "sk-ant-preserved-key-4321" }),
    });
    await api(harness, "/api/memories", {
      method: "POST",
      body: JSON.stringify({ content: "Reset me", category: "fact" }),
    });
    await api(harness, "/api/goals", {
      method: "POST",
      body: JSON.stringify({ title: "Reset goal", kind: "goal" }),
    });
    await api(harness, "/api/ideas", {
      method: "POST",
      body: JSON.stringify({ title: "Reset idea", prompt: "reset" }),
    });
    await api(harness, "/api/feed", {
      method: "POST",
      body: JSON.stringify({ title: "Reset feed", body: "reset" }),
    });
    await api(harness, "/api/routines", {
      method: "POST",
      body: JSON.stringify({
        name: "Reset routine",
        cronExpression: "0 8 * * *",
        instruction: "Reset",
        threadId: "main",
      }),
    });
    await api(harness, "/api/threads", {
      method: "POST",
      body: JSON.stringify({ title: "Reset side chat" }),
    });
    const now = Date.now();
    harness.cp.db
      .insert(messages)
      .values({
        threadId: "main",
        role: "owner",
        content: "Reset message",
        status: "complete",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    await harness.cp.sandboxClient.writeFile("artifact-reset.md", "artifact");
    await harness.cp.artifacts.publish({
      path: "artifact-reset.md",
      title: "Reset artifact",
      threadId: "main",
      runId: "run-reset",
    });
    await writeFile(path.join(harness.workspaceRoot, "temp-marker.txt"), "x");
    await mkdir(path.join(harness.browserProfileRoot, "Default"), { recursive: true });
    await writeFile(path.join(harness.browserProfileRoot, "Default", "Cookies"), "cookie");

    const rejected = await api<{ error: { code: string } }>(harness, "/api/data/reset", {
      method: "POST",
      body: JSON.stringify({ confirmation: "nope" }),
    });
    expect(rejected.status).toBe(400);
    const stillThere = await api<DataExportResponse>(harness, "/api/data/export");
    expect(stillThere.body.goals.length).toBeGreaterThan(0);

    const reset = await api<DataResetResponse>(harness, "/api/data/reset", {
      method: "POST",
      body: JSON.stringify({ confirmation: "RESET" }),
    });
    expect(reset.status).toBe(200);
    expect(reset.body.reset).toBe(true);
    expect(reset.body.sandboxReset).toBe(true);
    expect(reset.body.preserved).toEqual({ owner: true, masterKey: true });

    const empty = await api<DataExportResponse>(harness, "/api/data/export");
    expect(empty.body.threads.map((thread) => thread.id)).toEqual(["main"]);
    expect(empty.body.messages).toEqual([]);
    expect(empty.body.memories).toEqual([]);
    expect(empty.body.goals).toEqual([]);
    expect(empty.body.ideas).toEqual([]);
    expect(empty.body.feed).toEqual([]);
    expect(empty.body.routines).toEqual([]);
    expect(empty.body.artifacts).toEqual([]);
    expect(empty.body.systemFiles).toEqual([]);
    expect(existsSync(path.join(harness.workspaceRoot, "temp-marker.txt"))).toBe(false);
    expect(existsSync(path.join(harness.browserProfileRoot, "Default", "Cookies"))).toBe(false);

    const state = await api<MainChatStateResponse>(harness, "/api/threads/main");
    expect(state.status).toBe(200);
    expect(state.body.messages).toEqual([]);

    const login = await fetch(`${harness.server.url}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    expect(login.status).toBe(200);
    const models = await api<{
      providers: Array<{ id: string; configured: boolean; keyMasked: string | null }>;
    }>(harness, "/api/settings/models");
    expect(models.body.providers.find((provider) => provider.id === "anthropic")?.configured).toBe(
      true,
    );
  });

  it("lists real Owner sessions and revokes another session", async () => {
    harness = await createHarness(temp, { userAgent: "MuseTest/1.0" });
    const second = await fetch(`${harness.server.url}/api/auth/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "SecondDevice/2.0",
      },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    expect(second.status).toBe(200);
    const secondCookie = sessionCookieFrom(second);

    const listed = await api<SessionListResponse>(harness, "/api/auth/sessions");
    expect(listed.status).toBe(200);
    expect(listed.body.sessions).toHaveLength(2);
    expect(listed.body.sessions.filter((session) => session.current)).toHaveLength(1);
    expect(
      listed.body.sessions.some((session) => session.userAgent?.includes("SecondDevice")),
    ).toBe(true);
    const other = listed.body.sessions.find((session) => !session.current);
    expect(other).toBeTruthy();

    const revoked = await api<null>(
      harness,
      `/api/auth/sessions/${encodeURIComponent(other!.id)}`,
      { method: "DELETE" },
    );
    expect(revoked.status).toBe(204);
    const me = await fetch(`${harness.server.url}/api/auth/me`, {
      headers: { cookie: secondCookie },
    });
    expect(me.status).toBe(401);
  });
});
