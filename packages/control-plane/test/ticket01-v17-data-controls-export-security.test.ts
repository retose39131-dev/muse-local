import { mkdir } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SandboxWorkspace } from "@muse/sandbox";
import type { DataExportResponse, ThreadResponse } from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { messages, systemFiles } from "../src/db/schema.js";
import type {
  SandboxClientLike,
  SandboxHealthOutcome,
} from "../src/sandbox/client.js";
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

  writeFile(
    filePath: string,
    content: string,
    options?: { signal?: AbortSignal },
  ) {
    return this.workspace.writeFile(filePath, content, {
      signal: options?.signal,
    });
  }

  writeFileBytes(
    filePath: string,
    bytes: Uint8Array,
    options?: { signal?: AbortSignal },
  ) {
    return this.workspace.writeFile(
      filePath,
      Buffer.from(bytes).toString("base64"),
      { encoding: "base64", signal: options?.signal },
    );
  }

  listDirectory(dirPath = ".", options?: { signal?: AbortSignal }) {
    return this.workspace.listDirectory(dirPath, { signal: options?.signal });
  }

  runShell(
    command: string,
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ) {
    return this.workspace.runShell(command, options);
  }

  publishArtifact(
    artifactId: string,
    sourcePath: string,
    options?: { signal?: AbortSignal },
  ) {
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

  resetWorkspace(options?: {
    clearBrowserProfile?: boolean;
    signal?: AbortSignal;
  }) {
    return this.workspace.resetWorkspace(options);
  }
}

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
}

async function createHarness(temp: TempDir): Promise<Harness> {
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
      "user-agent": "MuseTest/1.0",
    },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  return { cp, server, cookie: sessionCookieFrom(setup) };
}

async function apiJson<T>(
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
  return {
    status: response.status,
    body: (text ? JSON.parse(text) : null) as T,
  };
}

describe("Ticket 01 v17 GET /api/data/export security headers and Vault isolation", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v17-export");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("sets no-store and attachment headers while leaking zero Vault secrets across all secret classes", async () => {
    harness = await createHarness(temp);

    const secrets = {
      anthropicKey: "sk-ant-v17-secret-alpha-9999",
      customKey: "sk-custom-v17-secret-beta-8888",
      customHeader: "custom-header-v17-secret-7777",
      tavilyKey: "tvly-v17-secret-gamma-6666",
      braveKey: "BSA-v17-secret-delta-5555",
      webhookAuth: "webhook-v17-secret-epsilon-4444",
      mcpHeader: "mcp-header-v17-secret-3333",
      mcpEnv: "mcp-env-v17-secret-2222",
      websitePassword: "WebsiteVaultPass-v17-1111!",
    };

    expect(
      (
        await apiJson(harness, "/api/settings/models/providers/anthropic", {
          method: "PUT",
          body: JSON.stringify({ apiKey: secrets.anthropicKey }),
        })
      ).status,
    ).toBe(200);

    expect(
      (
        await apiJson(harness, "/api/settings/models/providers", {
          method: "POST",
          body: JSON.stringify({
            name: "V17 Vault Gateway",
            protocol: "openai-compatible",
            baseUrl: "https://llm.example.com/v1",
            apiKey: secrets.customKey,
            headers: { "X-Custom-Auth": `Bearer ${secrets.customHeader}` },
          }),
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await apiJson(harness, "/api/settings/search", {
          method: "PUT",
          body: JSON.stringify({
            provider: "tavily",
            tavilyApiKey: secrets.tavilyKey,
          }),
        })
      ).status,
    ).toBe(200);

    expect(
      (
        await apiJson(harness, "/api/settings/search", {
          method: "PUT",
          body: JSON.stringify({
            provider: "brave",
            braveApiKey: secrets.braveKey,
          }),
        })
      ).status,
    ).toBe(200);

    expect(
      (
        await apiJson(harness, "/api/notifications/webhooks", {
          method: "POST",
          body: JSON.stringify({
            name: "V17 Vault Hook",
            url: "https://hooks.example.com/v17",
            headers: { Authorization: `Bearer ${secrets.webhookAuth}` },
          }),
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await apiJson(harness, "/api/connectors/mcp", {
          method: "POST",
          body: JSON.stringify({
            name: "V17 Remote MCP",
            transport: "http",
            url: "https://mcp.example.com/mcp",
            headers: { Authorization: `Bearer ${secrets.mcpHeader}` },
            enabled: false,
          }),
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await apiJson(harness, "/api/connectors/mcp", {
          method: "POST",
          body: JSON.stringify({
            name: "V17 Local MCP",
            transport: "stdio",
            command: "node",
            args: ["server.js"],
            env: { MCP_SECRET_TOKEN: secrets.mcpEnv },
            enabled: false,
          }),
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await apiJson(harness, "/api/credentials", {
          method: "POST",
          body: JSON.stringify({
            url: "https://vault.example.com",
            name: "V17 Vault Bank",
            username: "owner",
            password: secrets.websitePassword,
          }),
        })
      ).status,
    ).toBe(201);

    const side = await apiJson<ThreadResponse>(harness, "/api/threads", {
      method: "POST",
      body: JSON.stringify({ title: "V17 Export Side Chat" }),
    });
    expect(side.status).toBe(201);
    const threadId = side.body.thread.id;
    const now = Date.now();
    harness.cp.db
      .insert(messages)
      .values({
        threadId,
        role: "owner",
        content: "V17 exportable message",
        status: "complete",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    harness.cp.db
      .insert(systemFiles)
      .values({
        path: "V17_SYSTEM_NOTE.md",
        content: "v17 exportable system file",
        createdAt: now,
        updatedAt: now,
      })
      .run();

    expect(
      (
        await apiJson(harness, "/api/memories", {
          method: "POST",
          body: JSON.stringify({
            content: "V17 exported memory",
            category: "fact",
          }),
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await apiJson(harness, "/api/goals", {
          method: "POST",
          body: JSON.stringify({ title: "V17 Export Goal", kind: "goal" }),
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await apiJson(harness, "/api/routines", {
          method: "POST",
          body: JSON.stringify({
            name: "V17 Export Routine",
            cronExpression: "0 9 * * *",
            instruction: "Prepare daily briefing",
            threadId: "main",
          }),
        })
      ).status,
    ).toBe(201);

    await harness.cp.sandboxClient.writeFile(
      "v17-report.md",
      "# V17 export artifact\n",
    );
    await harness.cp.artifacts.publish({
      path: "v17-report.md",
      title: "V17 Export Artifact",
      threadId: "main",
      runId: "run-v17-export",
    });

    const response = await fetch(`${harness.server.url}/api/data/export`, {
      headers: { cookie: harness.cookie },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="muse-export.json"',
    );
    expect(response.headers.get("content-type")?.toLowerCase()).toBe(
      "application/json; charset=utf-8",
    );

    const rawText = await response.text();
    const bundle = JSON.parse(rawText) as DataExportResponse;

    expect(bundle.schemaVersion).toBe(1);
    expect(bundle.threads.some((thread) => thread.id === threadId)).toBe(true);
    expect(
      bundle.messages.some((message) => message.content === "V17 exportable message"),
    ).toBe(true);
    expect(
      bundle.memories.some((memory) => memory.content === "V17 exported memory"),
    ).toBe(true);
    expect(
      bundle.goals.some((goal) => goal.title === "V17 Export Goal"),
    ).toBe(true);
    expect(
      bundle.routines.some((routine) => routine.name === "V17 Export Routine"),
    ).toBe(true);
    expect(
      bundle.artifacts.some((artifact) => artifact.title === "V17 Export Artifact"),
    ).toBe(true);
    expect(
      bundle.systemFiles.some(
        (file) =>
          file.path === "V17_SYSTEM_NOTE.md" &&
          file.content.includes("v17 exportable system file"),
      ),
    ).toBe(true);
    expect(bundle.settings.owner.timezone).toBeTruthy();
    expect(bundle.settings.search.provider).toBe("brave");
    expect(
      bundle.settings.models.providers.some(
        (provider) => provider.id === "anthropic" && provider.configured,
      ),
    ).toBe(true);
    expect(
      bundle.settings.models.providers.some(
        (provider) => provider.label === "V17 Vault Gateway" && provider.configured,
      ),
    ).toBe(true);

    for (const leaked of [
      ...Object.values(secrets),
      TEST_OWNER_PASSWORD,
      TEST_MASTER_KEY,
      "passwordHash",
      "password_hash",
      "ciphertext",
      "vault_secrets",
    ]) {
      expect(rawText).not.toContain(leaked);
    }
  });

  it("rejects unauthenticated GET /api/data/export requests with HTTP 401", async () => {
    harness = await createHarness(temp);
    const response = await fetch(`${harness.server.url}/api/data/export`);
    expect(response.status).toBe(401);
  });

  it("sets Cache-Control: no-store and attachment headers on GET /api/memories/export", async () => {
    harness = await createHarness(temp);
    const response = await fetch(`${harness.server.url}/api/memories/export`, {
      headers: { cookie: harness.cookie },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")?.toLowerCase()).toContain(
      "no-store",
    );
    expect(response.headers.get("content-disposition")).toContain(
      'attachment; filename="muse-memory.md"',
    );
  });
});
