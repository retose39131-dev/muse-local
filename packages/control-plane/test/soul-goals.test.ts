import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  AssistantSoulResponse,
  GoalListResponse,
  GoalResponse,
  MainChatStateResponse,
  SendMessageResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type { SandboxClientLike } from "../src/sandbox/client.js";
import {
  createTempDir,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type RunningServer,
  type TempDir,
} from "./helpers.js";
import { ScriptedLlmGateway, streamText } from "./scripted-gateway.js";

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
}

async function setupOwner(serverUrl: string): Promise<string> {
  const setup = await fetch(`${serverUrl}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  return sessionCookieFrom(setup);
}

async function jsonRequest<T>(
  serverUrl: string,
  cookie: string,
  pathName: string,
  init: { method?: string; body?: unknown } = {},
): Promise<{ status: number; body: T; text: string }> {
  const response = await fetch(`${serverUrl}${pathName}`, {
    method: init.method ?? "GET",
    headers: {
      cookie,
      ...(init.body !== undefined
        ? { "content-type": "application/json" }
        : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: (text ? JSON.parse(text) : null) as T,
    text,
  };
}

async function waitUntil<T>(
  check: () => Promise<T | null | undefined | false> | T | null | undefined | false,
  timeoutMs = 8_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("Timed out waiting for condition");
}

function createFakeSandbox(): SandboxClientLike {
  return {
    isConfigured: () => true,
    health: async () => ({
      ok: false,
      detail: "fake sandbox",
    }),
    readFile: async (filePath) => ({
      path: filePath,
      content: "hello from sandbox workspace",
      size: 26,
      truncated: false,
    }),
    writeFile: async (filePath) => ({ path: filePath, bytesWritten: 0 }),
    listDirectory: async (dirPath = ".") => ({
      path: dirPath,
      entries: [
        { name: "notes", kind: "directory", size: null },
        { name: "report.md", kind: "file", size: 26 },
      ],
    }),
    runShell: async (command) => ({
      command,
      exitCode: 0,
      signal: null,
      stdout: "",
      stderr: "",
      timedOut: false,
      truncated: false,
      durationMs: 0,
    }),
    publishArtifact: async (artifactId) => ({
      artifactId,
      size: 0,
    }),
    readArtifact: async (artifactId) => ({
      artifactId,
      contentBase64: "",
      size: 0,
    }),
    deleteArtifact: async (artifactId) => ({
      artifactId,
      deleted: true,
    }),
    resetWorkspace: async () => ({
      cleared: true,
      browserProfileCleared: false,
      artifactsPreserved: true,
    }),
  };
}

describe("SOUL markdown, Goals persistence and Sandbox workspace files", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("soul-goals");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("persists SOUL markdown and injects it into the reasoning system prompt", async () => {
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(streamText(["Soul reply"]));
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      llmGateway: gateway,
      approvalSweepIntervalMs: 0,
    });
    const server = await startHttpServer(cp.app);
    const cookie = await setupOwner(server.url);
    harness = { cp, server, cookie };
    await jsonRequest(server.url, cookie, "/api/settings/memory", {
      method: "PUT",
      body: { autoExtract: false },
    });

    const initial = await jsonRequest<AssistantSoulResponse>(
      server.url,
      cookie,
      "/api/assistant/soul",
    );
    expect(initial.status).toBe(200);
    expect(initial.body.soulMarkdown).toBe("");

    const soul = "# SOUL\n\n始终用简洁中文回答，并在行动前说明风险。";
    const updated = await jsonRequest<AssistantSoulResponse>(
      server.url,
      cookie,
      "/api/assistant/soul",
      { method: "PUT", body: { soulMarkdown: soul } },
    );
    expect(updated.status).toBe(200);
    expect(updated.body.soulMarkdown).toBe(soul);

    const persisted = await jsonRequest<AssistantSoulResponse>(
      server.url,
      cookie,
      "/api/assistant/soul",
    );
    expect(persisted.body.soulMarkdown).toBe(soul);

    const tooLong = await jsonRequest<{ error: { code: string } }>(
      server.url,
      cookie,
      "/api/assistant/soul",
      { method: "PUT", body: { soulMarkdown: "x".repeat(50_000) } },
    );
    expect(tooLong.status).toBe(400);

    await jsonRequest(server.url, cookie, "/api/settings/models/providers/anthropic", {
      method: "PUT",
      body: { apiKey: "sk-ant-soul-test-1234" },
    });
    await jsonRequest(server.url, cookie, "/api/settings/models/routes/reasoning", {
      method: "PUT",
      body: { provider: "anthropic", model: "claude-sonnet-4-5" },
    });

    const sent = await jsonRequest<SendMessageResponse>(
      server.url,
      cookie,
      "/api/threads/main/messages",
      { method: "POST", body: { content: "你好" } },
    );
    expect(sent.status).toBe(201);
    await waitUntil(async () => {
      const state = await jsonRequest<MainChatStateResponse>(
        server.url,
        cookie,
        "/api/threads/main",
      );
      return state.body.latestRun?.status === "completed" ? state.body : null;
    });

    expect(gateway.requests.length).toBe(1);
    const systemMessages = gateway.requests[0]?.messages.filter(
      (message) => message.role === "system",
    );
    expect(systemMessages?.some((message) => message.content.includes(soul))).toBe(
      true,
    );
  });

  it("creates, lists, updates and deletes tracking and goal items with category and routine link", async () => {
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      llmGateway: new ScriptedLlmGateway(),
      approvalSweepIntervalMs: 0,
    });
    const server = await startHttpServer(cp.app);
    const cookie = await setupOwner(server.url);
    harness = { cp, server, cookie };

    const routine = await jsonRequest<{ routine: { id: string } }>(
      server.url,
      cookie,
      "/api/routines",
      {
        method: "POST",
        body: {
          name: "每周复盘",
          cronExpression: "0 9 * * 1",
          instruction: "生成本周目标复盘",
          threadId: "main",
        },
      },
    );
    expect(routine.status).toBe(201);

    const created = await jsonRequest<GoalResponse>(
      server.url,
      cookie,
      "/api/goals",
      {
        method: "POST",
        body: {
          title: "每周家庭聚餐计划",
          description: "为全家安排一周菜单",
          kind: "tracking",
          category: "health",
          checkInCron: "0 9 * * 1",
          routineId: routine.body.routine.id,
        },
      },
    );
    expect(created.status).toBe(201);
    expect(created.body.goal).toMatchObject({
      title: "每周家庭聚餐计划",
      description: "为全家安排一周菜单",
      kind: "tracking",
      category: "health",
      status: "active",
      checkInCron: "0 9 * * 1",
      routineId: routine.body.routine.id,
    });

    const longGoal = await jsonRequest<GoalResponse>(
      server.url,
      cookie,
      "/api/goals",
      {
        method: "POST",
        body: {
          title: "规律睡眠",
          kind: "goal",
          category: "health",
        },
      },
    );
    expect(longGoal.status).toBe(201);

    const list = await jsonRequest<GoalListResponse>(
      server.url,
      cookie,
      "/api/goals",
    );
    expect(list.status).toBe(200);
    expect(list.body.goals).toHaveLength(2);
    expect(list.body.goals.map((goal) => goal.kind).sort()).toEqual([
      "goal",
      "tracking",
    ]);

    const updated = await jsonRequest<GoalResponse>(
      server.url,
      cookie,
      `/api/goals/${created.body.goal.id}`,
      {
        method: "PATCH",
        body: {
          status: "completed",
          description: "已安排完成",
          routineId: null,
        },
      },
    );
    expect(updated.status).toBe(200);
    expect(updated.body.goal).toMatchObject({
      status: "completed",
      description: "已安排完成",
      routineId: null,
    });

    const invalid = await jsonRequest<{ error: { code: string } }>(
      server.url,
      cookie,
      "/api/goals",
      { method: "POST", body: { title: "Bad", routineId: "missing-routine" } },
    );
    expect(invalid.status).toBe(400);

    const invalidKind = await jsonRequest<{ error: { code: string } }>(
      server.url,
      cookie,
      "/api/goals",
      { method: "POST", body: { title: "Bad", kind: "other" } },
    );
    expect(invalidKind.status).toBe(400);

    const deleted = await fetch(
      `${server.url}/api/goals/${longGoal.body.goal.id}`,
      { method: "DELETE", headers: { cookie } },
    );
    expect(deleted.status).toBe(204);
    const missingDelete = await fetch(
      `${server.url}/api/goals/${longGoal.body.goal.id}`,
      { method: "DELETE", headers: { cookie } },
    );
    expect(missingDelete.status).toBe(404);
  });

  it("lists real Sandbox workspace directories and reads text files through the Control Plane", async () => {
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      sandboxClient: createFakeSandbox(),
      llmGateway: new ScriptedLlmGateway(),
      approvalSweepIntervalMs: 0,
    });
    const server = await startHttpServer(cp.app);
    const cookie = await setupOwner(server.url);
    harness = { cp, server, cookie };

    const listed = await jsonRequest<{
      path: string;
      entries: Array<{ name: string; kind: string; size: number | null }>;
    }>(server.url, cookie, "/api/sandbox/files?path=.");
    expect(listed.status).toBe(200);
    expect(listed.body.path).toBe(".");
    expect(listed.body.entries).toEqual([
      { name: "notes", kind: "directory", size: null },
      { name: "report.md", kind: "file", size: 26 },
    ]);

    const content = await jsonRequest<{
      path: string;
      content: string;
      size: number;
      truncated: boolean;
    }>(server.url, cookie, "/api/sandbox/files/content?path=report.md");
    expect(content.status).toBe(200);
    expect(content.body).toMatchObject({
      path: "report.md",
      content: "hello from sandbox workspace",
      size: 26,
      truncated: false,
    });

    const missingPath = await jsonRequest<{ error: { code: string } }>(
      server.url,
      cookie,
      "/api/sandbox/files/content",
    );
    expect(missingPath.status).toBe(400);
  });
});
