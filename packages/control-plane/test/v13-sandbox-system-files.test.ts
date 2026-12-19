import { mkdir, readFile as readFileOnDisk, rm, writeFile as writeFileOnDisk } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SandboxWorkspace, SandboxWorkspaceError } from "@muse/sandbox";
import {
  SYSTEM_FILE_NAMES,
  type MainChatStateResponse,
  type MemoryListResponse,
  type RunDto,
  type SandboxFileContentResponse,
  type SendMessageResponse,
  type SystemFileContentResponse,
  type SystemFilesListResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { SandboxRpcError } from "../src/sandbox/client.js";
import type { SandboxHealthOutcome } from "../src/sandbox/client.js";
import type { SandboxClientLike } from "../src/sandbox/client.js";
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
} from "./scripted-gateway.js";
import { createFakeClock, type FakeClock } from "./sentinel-helpers.js";
import { connectRealtime } from "./ws-helpers.js";

async function translateWorkspaceError<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof SandboxWorkspaceError) {
      throw new SandboxRpcError(error.code, error.message, error.status);
    }
    throw error;
  }
}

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
    return translateWorkspaceError(
      this.workspace.readFile(filePath, { signal: options?.signal }),
    );
  }

  readFileRaw(filePath: string, options?: { signal?: AbortSignal }) {
    return translateWorkspaceError(
      this.workspace.readFileRaw(filePath, { signal: options?.signal }),
    );
  }

  writeFile(filePath: string, content: string, options?: { signal?: AbortSignal }) {
    return translateWorkspaceError(
      this.workspace.writeFile(filePath, content, {
        signal: options?.signal,
      }),
    );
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

  deleteFile(filePath: string, options?: { signal?: AbortSignal }) {
    return translateWorkspaceError(
      this.workspace.deleteFile(filePath, { signal: options?.signal }),
    );
  }

  listDirectory(dirPath = ".", options?: { signal?: AbortSignal }) {
    return translateWorkspaceError(
      this.workspace.listDirectory(dirPath, { signal: options?.signal }),
    );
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
    return this.workspace.readArtifact(artifactId, { signal: options?.signal });
  }

  deleteArtifact(artifactId: string, options?: { signal?: AbortSignal }) {
    return this.workspace.deleteArtifact(artifactId, { signal: options?.signal });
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
  gateway: ScriptedLlmGateway;
  workspaceRoot: string;
  clock?: FakeClock;
}

async function createHarness(
  temp: TempDir,
  options: {
    gateway?: ScriptedLlmGateway;
    clock?: FakeClock;
    configureModel?: boolean;
    heartbeatIntervalMs?: number;
    heartbeatSweepIntervalMs?: number;
  } = {},
): Promise<Harness> {
  const gateway = options.gateway ?? new ScriptedLlmGateway();
  const workspaceRoot = path.join(temp.dir, "workspace");
  await mkdir(workspaceRoot, { recursive: true });
  const sandboxClient = new LocalTempSandboxClient(
    new SandboxWorkspace({ root: workspaceRoot }),
  );
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    sandboxClient,
    llmGateway: gateway,
    approvalSweepIntervalMs: 0,
    routineSweepIntervalMs: 0,
    ...(options.clock ? { clock: options.clock.clock } : {}),
    ...(options.heartbeatSweepIntervalMs !== undefined
      ? { heartbeatSweepIntervalMs: options.heartbeatSweepIntervalMs }
      : { heartbeatSweepIntervalMs: 0 }),
    ...(options.heartbeatIntervalMs !== undefined
      ? { heartbeatIntervalMs: options.heartbeatIntervalMs }
      : {}),
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const cookie = sessionCookieFrom(setup);
  if (options.configureModel !== false) {
    const key = await fetch(
      `${server.url}/api/settings/models/providers/anthropic`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ apiKey: "sk-ant-v13-test-4321" }),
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
    const memory = await fetch(`${server.url}/api/settings/memory`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ autoExtract: false }),
    });
    expect(memory.status).toBe(200);
  }
  return {
    cp,
    server,
    cookie,
    gateway,
    workspaceRoot,
    ...(options.clock ? { clock: options.clock } : {}),
  };
}

async function api<T>(
  harness: Harness,
  pathName: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${harness.server.url}${pathName}`, {
    ...init,
    headers: {
      cookie: harness.cookie,
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });
  const text = await response.text();
  expect(
    response.ok,
    `${init.method ?? "GET"} ${pathName} -> ${response.status} ${text}`,
  ).toBe(true);
  return (text ? JSON.parse(text) : null) as T;
}

async function waitUntil<T>(
  check: () => Promise<T | null | undefined | false> | T | null | undefined | false,
  timeoutMs = 6_000,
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
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out waiting for condition: ${String(last ?? "")}`);
}

const PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nS8AAAAASUVORK5CYII=",
  "base64",
);

describe("Ticket 20 binary-safe Sandbox files, System Files and Heartbeat", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("v13-files");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("detects binary files, serves raw images and text and protects write/delete paths", async () => {
    harness = await createHarness(temp, { configureModel: false });

    const writeText = await api<{ path: string; bytesWritten: number }>(
      harness,
      "/api/sandbox/files/content",
      {
        method: "PUT",
        body: JSON.stringify({ path: "notes/plan.md", content: "# 计划\n中文内容" }),
      },
    );
    expect(writeText.path).toBe("notes/plan.md");
    expect(writeText.bytesWritten).toBeGreaterThan(0);

    const content = await api<SandboxFileContentResponse>(
      harness,
      `/api/sandbox/files/content?path=${encodeURIComponent("notes/plan.md")}`,
    );
    expect(content).toMatchObject({
      path: "notes/plan.md",
      isBinary: false,
      mimeType: "text/markdown",
      size: Buffer.byteLength("# 计划\n中文内容", "utf8"),
      truncated: false,
      content: "# 计划\n中文内容",
    });

    await writeFileOnDisk(path.join(harness.workspaceRoot, "shot.png"), PNG_BYTES);
    const imageContent = await api<SandboxFileContentResponse>(
      harness,
      `/api/sandbox/files/content?path=shot.png`,
    );
    expect(imageContent).toMatchObject({
      path: "shot.png",
      isBinary: true,
      mimeType: "image/png",
      size: PNG_BYTES.byteLength,
      truncated: false,
    });
    expect("content" in imageContent).toBe(false);

    const rawImage = await fetch(
      `${harness.server.url}/api/sandbox/files/raw?path=shot.png`,
      { headers: { cookie: harness.cookie } },
    );
    expect(rawImage.status).toBe(200);
    expect(rawImage.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await rawImage.arrayBuffer())).toEqual(PNG_BYTES);

    const rawText = await fetch(
      `${harness.server.url}/api/sandbox/files/raw?path=${encodeURIComponent("notes/plan.md")}`,
      { headers: { cookie: harness.cookie } },
    );
    expect(rawText.status).toBe(200);
    expect(rawText.headers.get("content-type")).toContain("charset=utf-8");
    expect(await rawText.text()).toBe("# 计划\n中文内容");

    const deleteResponse = await fetch(
      `${harness.server.url}/api/sandbox/files?path=${encodeURIComponent("notes/plan.md")}`,
      { method: "DELETE", headers: { cookie: harness.cookie } },
    );
    expect(deleteResponse.status).toBe(204);
    const missing = await fetch(
      `${harness.server.url}/api/sandbox/files/content?path=${encodeURIComponent("notes/plan.md")}`,
      { headers: { cookie: harness.cookie } },
    );
    expect(missing.status).toBe(404);

    const outsideFile = path.join(temp.dir, "outside.txt");
    await writeFileOnDisk(outsideFile, "secret");
    for (const [method, pathName, body] of [
      [
        "PUT",
        "/api/sandbox/files/content",
        JSON.stringify({ path: "../outside.txt", content: "hacked" }),
      ],
      ["GET", `/api/sandbox/files/raw?path=${encodeURIComponent("../outside.txt")}`, undefined],
      ["DELETE", `/api/sandbox/files?path=${encodeURIComponent("../outside.txt")}`, undefined],
    ] as const) {
      const response = await fetch(`${harness.server.url}${pathName}`, {
        method,
        headers: {
          cookie: harness.cookie,
          ...(body ? { "content-type": "application/json" } : {}),
        },
        ...(body ? { body } : {}),
      });
      expect(response.status).toBe(403);
      expect(await readJson<{ error: { code: string } }>(response)).toMatchObject({
        error: { code: "PATH_ESCAPE" },
      });
    }
    expect(await readFileOnDisk(outsideFile, "utf8")).toBe("secret");
    await rm(outsideFile, { force: true });
  });

  it("persists System Files, keeps SOUL/MEMORY synced and injects prompt files into reasoning", async () => {
    harness = await createHarness(temp);
    await mkdir(path.join(harness.workspaceRoot, "workspace"), { recursive: true });

    const listed = await api<SystemFilesListResponse>(harness, "/api/system-files");
    const core = listed.files.filter((file) => file.isCore);
    expect(core.map((file) => file.name)).toEqual([...SYSTEM_FILE_NAMES]);
    expect(core.every((file) => file.editable && typeof file.updatedAt === "string")).toBe(
      true,
    );
    const workspaceFolder = listed.files.find((file) => file.path === "workspace");
    expect(workspaceFolder).toMatchObject({
      name: "workspace",
      kind: "directory",
      editable: false,
      isCore: false,
    });

    const soulContent = "# SOUL\n始终用简洁中文回答。";
    const savedSoul = await api<SystemFileContentResponse>(
      harness,
      "/api/system-files/content",
      {
        method: "PUT",
        body: JSON.stringify({ path: "SOUL.md", content: soulContent }),
      },
    );
    expect(savedSoul).toMatchObject({
      path: "SOUL.md",
      content: soulContent,
      isCore: true,
      editable: true,
    });
    const assistantSoul = await api<{ soulMarkdown: string }>(
      harness,
      "/api/assistant/soul",
    );
    expect(assistantSoul.soulMarkdown).toBe(soulContent);

    const updatedSoul = "# SOUL\n保持冷静并解释风险。";
    await api<{ soulMarkdown: string }>(harness, "/api/assistant/soul", {
      method: "PUT",
      body: JSON.stringify({ soulMarkdown: updatedSoul }),
    });
    const systemSoul = await api<SystemFileContentResponse>(
      harness,
      "/api/system-files/content?path=SOUL.md",
    );
    expect(systemSoul.content).toBe(updatedSoul);

    const promptFiles: Record<string, string> = {
      "SOUL.md": updatedSoul,
      "IDENTITY.md": "我是 Muse 本地助手。",
      "USER.md": "主人住在上海。",
      "PROACTIVE_PREFERENCES.md": "仅在重要事项时主动提醒。",
      "AGENTS.md": "操作前先说明风险。",
      "TOOLS.md": "优先使用沙箱文件工具。",
    };
    for (const [filePath, content] of Object.entries(promptFiles)) {
      await api<SystemFileContentResponse>(harness, "/api/system-files/content", {
        method: "PUT",
        body: JSON.stringify({ path: filePath, content }),
      });
    }

    await api<{ memory: { id: number } }>(harness, "/api/memories", {
      method: "POST",
      body: JSON.stringify({
        content: "Owner likes jazz.",
        category: "fact",
        pinned: true,
      }),
    });
    const memoryFile = await api<SystemFileContentResponse>(
      harness,
      "/api/system-files/content?path=MEMORY.md",
    );
    expect(memoryFile.content).toContain("Owner likes jazz.");
    expect(memoryFile.content).toContain("<!-- muse-memory:start -->");

    const replacementMemoryMd = `# Muse Memory

<!-- muse-memory:start -->
category: preference
pinned: true
sourceThreadId: main
sourceRunId: 
createdAt: 2026-01-01T00:00:00.000Z
updatedAt: 2026-01-02T00:00:00.000Z

Owner plays piano.
<!-- muse-memory:end -->
`;
    await api<SystemFileContentResponse>(harness, "/api/system-files/content", {
      method: "PUT",
      body: JSON.stringify({ path: "MEMORY.md", content: replacementMemoryMd }),
    });
    const memories = await api<MemoryListResponse>(harness, "/api/memories");
    expect(memories.memories).toHaveLength(1);
    expect(memories.memories[0]).toMatchObject({
      content: "Owner plays piano.",
      category: "preference",
      pinned: true,
    });

    harness.gateway.enqueue(streamText(["收到。"]));
    const sent = await api<SendMessageResponse>(
      harness,
      "/api/threads/main/messages",
      {
        method: "POST",
        body: JSON.stringify({ content: "请确认系统提示上下文" }),
      },
    );
    await waitUntil(async () => {
      const run = await api<RunDto>(harness!, `/api/runs/${sent.run.id}`);
      return run.status === "completed" ? run : null;
    });
    const systemMessages = harness.gateway.requests[0]?.messages
      .filter((message) => message.role === "system")
      .map((message) => message.content)
      .join("\n");
    for (const content of Object.values(promptFiles)) {
      expect(systemMessages).toContain(content);
    }
    expect(systemMessages).not.toContain("HEARTBEAT.md");
  });

  it("broadcasts system_file.updated when REST saves a core or workspace file", async () => {
    harness = await createHarness(temp, { configureModel: false });
    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      const created = await api<SystemFileContentResponse>(
        harness,
        "/api/system-files/content",
        {
          method: "PUT",
          body: JSON.stringify({
            path: "notes.md",
            content: "# Notes\n\nCreated from the Document Editor.",
          }),
        },
      );
      expect(created).toMatchObject({
        path: "notes.md",
        name: "notes.md",
        isCore: false,
        content: "# Notes\n\nCreated from the Document Editor.",
      });
      const workspaceEvent = await socket.waitFor(
        (event) =>
          event.type === "system_file.updated" && event.path === "notes.md",
      );
      expect(workspaceEvent).toMatchObject({
        type: "system_file.updated",
        path: "notes.md",
        name: "notes.md",
        isCore: false,
      });

      socket.events.length = 0;
      await api<SystemFileContentResponse>(
        harness,
        "/api/system-files/content",
        {
          method: "PUT",
          body: JSON.stringify({
            path: "HEARTBEAT.md",
            content: "# Heartbeat\n\n- [ ] Check mail\n",
          }),
        },
      );
      const coreEvent = await socket.waitFor(
        (event) =>
          event.type === "system_file.updated" &&
          event.path === "HEARTBEAT.md",
      );
      expect(coreEvent).toMatchObject({
        type: "system_file.updated",
        path: "HEARTBEAT.md",
        name: "HEARTBEAT.md",
        isCore: true,
        updatedAt: expect.any(String),
      });
    } finally {
      await socket.close();
    }
  });

  it("skips empty HEARTBEAT.md silently and runs the checklist into Main Chat when present", async () => {
    const clock = createFakeClock("2026-06-01T00:00:00.000Z");
    harness = await createHarness(temp, {
      clock,
      heartbeatIntervalMs: 30 * 60 * 1000,
      heartbeatSweepIntervalMs: 0,
    });

    const early = harness.cp.heartbeat.tick();
    expect(early).toMatchObject({
      checked: false,
      triggered: false,
      reason: "not_due",
    });

    await api<SystemFileContentResponse>(harness, "/api/system-files/content", {
      method: "PUT",
      body: JSON.stringify({
        path: "HEARTBEAT.md",
        content: "# Heartbeat\n\n<!-- 每日巡检 -->\n\n---\n",
      }),
    });
    clock.advance(31 * 60 * 1000);
    const emptyResult = harness.cp.heartbeat.tick();
    expect(emptyResult).toMatchObject({
      checked: true,
      triggered: false,
      skipped: true,
      reason: "empty",
      runId: null,
    });
    expect(harness.gateway.requests).toHaveLength(0);
    const stateAfterEmpty = await api<MainChatStateResponse>(
      harness,
      "/api/threads/main",
    );
    expect(stateAfterEmpty.messages).toHaveLength(0);

    await api<SystemFileContentResponse>(harness, "/api/system-files/content", {
      method: "PUT",
      body: JSON.stringify({
        path: "HEARTBEAT.md",
        content:
          "# Heartbeat\n<!-- 注释 -->\n- [ ] 检查今天的邮件并总结重要事项\n",
      }),
    });
    harness.gateway.enqueue(streamText(["今天有一封需要回复的邮件：项目排期确认。"]));
    clock.advance(31 * 60 * 1000);
    const triggered = harness.cp.heartbeat.tick();
    expect(triggered.triggered).toBe(true);
    expect(triggered.runId).toEqual(expect.any(String));

    await waitUntil(async () => {
      const run = await api<RunDto>(harness!, `/api/runs/${triggered.runId}`);
      return run.status === "completed" ? run : null;
    });
    expect(harness.gateway.requests).toHaveLength(1);
    const userMessage = harness.gateway.requests[0]?.messages.find(
      (message) => message.role === "user",
    );
    expect(userMessage?.content).toContain("检查今天的邮件并总结重要事项");
    const state = await api<MainChatStateResponse>(harness, "/api/threads/main");
    expect(state.messages.map((message) => message.content)).toEqual([
      expect.stringContaining("检查今天的邮件并总结重要事项"),
      "今天有一封需要回复的邮件：项目排期确认。",
    ]);
  });
});
