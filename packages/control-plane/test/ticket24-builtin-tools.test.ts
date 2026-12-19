import { mkdir } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SandboxWorkspace } from "@muse/sandbox";
import type {
  ApprovalListResponse,
  ArtifactListResponse,
  AuditLogListResponse,
  FeedPostListResponse,
  GoalListResponse,
  MainChatStateResponse,
  MemoryListResponse,
  RunDetailResponse,
  SearchSettingsResponse,
  SearchTestResponse,
  SendMessageResponse,
  SystemFileContentResponse,
  ThreadListResponse,
  ThreadResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type {
  SandboxClientLike,
  SandboxHealthOutcome,
} from "../src/sandbox/client.js";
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
import { connectRealtime } from "./ws-helpers.js";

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
  gateway: ScriptedLlmGateway;
}

async function createHarness(temp: TempDir): Promise<Harness> {
  const workspaceRoot = path.join(temp.dir, "workspace");
  const artifactsRoot = path.join(temp.dir, "artifacts");
  const browserProfileRoot = path.join(temp.dir, "browser-profile");
  await mkdir(workspaceRoot, { recursive: true });
  await mkdir(browserProfileRoot, { recursive: true });
  const gateway = new ScriptedLlmGateway();
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    sandboxClient: new LocalTempSandboxClient(
      new SandboxWorkspace({
        root: workspaceRoot,
        artifactsRoot,
        browserProfileRoot,
      }),
    ),
    llmGateway: gateway,
    approvalSweepIntervalMs: 0,
    routineSweepIntervalMs: 0,
    heartbeatSweepIntervalMs: 0,
  });
  const server = await startHttpServer(cp.app);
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
      body: JSON.stringify({ apiKey: "sk-ant-ticket24-4321" }),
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
  const memorySettings = await fetch(`${server.url}/api/settings/memory`, {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ autoExtract: false }),
  });
  expect(memorySettings.status).toBe(200);
  return { cp, server, cookie, gateway };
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
  timeoutMs = 8_000,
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

async function waitForRunStatus(
  harness: Harness,
  runId: string,
  status: string,
  threadId = "main",
): Promise<MainChatStateResponse> {
  return waitUntil(async () => {
    const state = await api<MainChatStateResponse>(
      harness,
      `/api/threads/${threadId}`,
    );
    const run = state.latestRun;
    return run && run.id === runId && run.status === status ? state : null;
  });
}

async function runTools(
  harness: Harness,
  calls: Array<{ id: string; name: string; input: Record<string, unknown> }>,
  finalText = "Done.",
): Promise<RunDetailResponse> {
  harness.gateway.enqueue(streamToolCalls(calls));
  harness.gateway.enqueue(streamText([finalText]));
  const sent = await sendMessage(harness, "Run the requested tools");
  await waitForRunStatus(harness, sent.run.id, "completed");
  return api<RunDetailResponse>(harness, `/api/runs/${sent.run.id}/detail`);
}

describe("Ticket 24 built-in Muse tools", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket24");
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("creates, lists, posts to and updates threads with readable Chinese timeline steps and realtime events", async () => {
    harness = await createHarness(temp);
    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      socket.events.length = 0;
      harness.gateway.enqueue(
        streamToolCalls([
          {
            id: "call-create-chat",
            name: "create_side_chat",
            input: {
              title: "Trip Planning",
              pinned: true,
              initialMessage: "Plan a weekend trip",
              startRun: false,
            },
          },
        ]),
      );
      harness.gateway.enqueue(streamText(["Created side chat."]));
      const createdRun = await sendMessage(harness, "Create a side chat");
      await waitForRunStatus(harness, createdRun.run.id, "completed");
      const createdEvent = await socket.waitFor(
        (event) => event.type === "thread.created",
      );
      expect(createdEvent.type).toBe("thread.created");
      const thread = createdEvent.type === "thread.created" ? createdEvent.thread : null;
      expect(thread).toMatchObject({
        kind: "side",
        title: "Trip Planning",
        pinned: true,
      });

      const threadState = await api<MainChatStateResponse>(
        harness,
        `/api/threads/${thread!.id}`,
      );
      expect(threadState.messages.some((m) => m.content === "Plan a weekend trip")).toBe(true);

      const listed = await api<ThreadListResponse>(harness, "/api/threads");
      expect(listed.threads.some((item) => item.id === thread!.id)).toBe(true);

      socket.events.length = 0;
      harness.gateway.enqueue(
        streamToolCalls([
          {
            id: "call-list-threads",
            name: "list_threads",
            input: { q: "Trip" },
          },
          {
            id: "call-post-thread",
            name: "post_to_thread",
            input: { threadId: thread!.id, content: "A reminder from Muse" },
          },
          {
            id: "call-update-thread",
            name: "update_thread",
            input: {
              threadId: thread!.id,
              title: "Weekend Escape",
              archived: true,
            },
          },
        ]),
      );
      harness.gateway.enqueue(streamText(["Updated threads."]));
      const secondRun = await sendMessage(harness, "List and update threads");
      await waitForRunStatus(harness, secondRun.run.id, "completed");
      const detail = await api<RunDetailResponse>(
        harness,
        `/api/runs/${secondRun.run.id}/detail`,
      );
      const steps = detail.mainSteps.filter((step) => step.kind === "tool");
      expect(steps.map((step) => step.status)).toEqual([
        "completed",
        "completed",
        "completed",
      ]);
      expect(steps[0]?.detail).toMatch(/找到 \d+ 个对话/);
      expect(steps[1]?.detail).toContain("发送消息");
      expect(steps[2]?.detail).toContain("更新对话");
      expect(steps.every((step) => /[\u4e00-\u9fff]/.test(step.detail ?? ""))).toBe(true);

      const updated = await api<ThreadResponse>(
        harness,
        `/api/threads/${thread!.id}`,
      );
      expect(updated.thread).toMatchObject({
        title: "Weekend Escape",
        archived: true,
        pinned: true,
      });
      const updatedState = await api<MainChatStateResponse>(
        harness,
        `/api/threads/${thread!.id}`,
      );
      expect(
        updatedState.messages.some((m) => m.content === "A reminder from Muse"),
      ).toBe(true);
    } finally {
      await socket.close();
    }
  });

  it("saves, searches and forgets memories with FTS, MEMORY.md sync, realtime events and tool-aware system prompt", async () => {
    harness = await createHarness(temp);
    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      socket.events.length = 0;
      const saved = await runTools(harness, [
        {
          id: "call-memory-save",
          name: "memory_save",
          input: {
            content: "Owner drinks oat milk flat white coffee every morning.",
            category: "preference",
            pinned: true,
          },
        },
      ]);
      const saveStep = saved.mainSteps.find(
        (step) => step.toolName === "memory_save",
      );
      expect(saveStep?.status).toBe("completed");
      expect(saveStep?.detail).toContain("记忆");
      const savedEvent = await socket.waitFor(
        (event) => event.type === "memory.updated",
      );
      expect(savedEvent.type).toBe("memory.updated");

      const memories = await api<MemoryListResponse>(harness, "/api/memories");
      expect(memories.memories).toHaveLength(1);
      expect(memories.memories[0]).toMatchObject({
        content: "Owner drinks oat milk flat white coffee every morning.",
        category: "preference",
        pinned: true,
      });
      const memoryFile = await api<SystemFileContentResponse>(
        harness,
        "/api/system-files/content?path=MEMORY.md",
      );
      expect(memoryFile.content).toContain("oat milk flat white coffee");

      const promptRequest = harness.gateway.requests[0];
      const systemText = promptRequest.messages
        .filter((message) => message.role === "system")
        .map((message) => message.content)
        .join("\n");
      expect(systemText).toContain("memory_save");
      expect(systemText).toContain("create_space");
      expect(systemText).toContain("create_document");
      expect(systemText).toContain("长期记忆");

      const searched = await runTools(harness, [
        {
          id: "call-memory-search",
          name: "memory_search",
          input: { query: "咖啡" },
        },
      ]);
      const searchStep = searched.mainSteps.find(
        (step) => step.toolName === "memory_search",
      );
      expect(searchStep?.detail).toContain("找到 0 条关于“咖啡”的记忆结果");

      const searchedCoffee = await runTools(harness, [
        {
          id: "call-memory-search-2",
          name: "memory_search",
          input: { query: "coffee" },
        },
      ]);
      const coffeeStep = searchedCoffee.mainSteps.find(
        (step) => step.toolName === "memory_search",
      );
      expect(coffeeStep?.detail).toContain(
        "找到 1 条关于“coffee”的记忆结果",
      );
      expect(coffeeStep?.iconKind).toBe("memory");

      const forgotten = await runTools(harness, [
        {
          id: "call-memory-forget",
          name: "memory_forget",
          input: { query: "coffee" },
        },
      ]);
      expect(
        forgotten.mainSteps.find((step) => step.toolName === "memory_forget")
          ?.status,
      ).toBe("completed");
      expect(
        (await api<MemoryListResponse>(harness, "/api/memories")).memories,
      ).toHaveLength(0);
      const fts = harness.cp.sqlite
        .prepare(
          "SELECT count(*) AS count FROM memories_fts WHERE memories_fts MATCH ?",
        )
        .get('"coffee"*') as { count: number };
      expect(fts.count).toBe(0);
    } finally {
      await socket.close();
    }
  });

  it("falls back to the configured reasoning route when the memory extraction route has no provider key", async () => {
    harness = await createHarness(temp);
    await api(harness, "/api/settings/memory", {
      method: "PUT",
      body: JSON.stringify({ autoExtract: true }),
    });
    await api(harness, "/api/settings/models/providers/openai", {
      method: "PUT",
      body: JSON.stringify({ apiKey: "sk-openai-unused-1234" }),
    });
    await api(harness, "/api/settings/models/routes/memory", {
      method: "PUT",
      body: JSON.stringify({ provider: "openai", model: "gpt-5" }),
    });
    await api(harness, "/api/settings/models/routes/memory_extract", {
      method: "PUT",
      body: JSON.stringify({ provider: "openai", model: "gpt-5-mini" }),
    });
    await api(harness, "/api/settings/models/providers/openai", {
      method: "DELETE",
    });
    harness.gateway.enqueueMemory(
      streamText([
        JSON.stringify([
          {
            content: "Owner prefers a quiet room when traveling.",
            category: "preference",
          },
        ]),
      ]),
    );
    harness.gateway.enqueue(streamText(["Noted."]));
    const sent = await sendMessage(harness, "Remember that I prefer quiet rooms.");
    await waitForRunStatus(harness, sent.run.id, "completed");
    await harness.cp.memory.waitForIdle();
    expect(harness.gateway.memoryRequests).toHaveLength(1);
    expect(harness.gateway.memoryRequests[0]).toMatchObject({
      role: "memory",
      provider: "anthropic",
      model: "claude-sonnet-4-5",
    });
    const memories = await api<MemoryListResponse>(harness, "/api/memories");
    expect(
      memories.memories.some((memory) => memory.content.includes("quiet room")),
    ).toBe(true);
  });

  it("creates, lists and updates goals and broadcasts goal update events", async () => {
    harness = await createHarness(temp);
    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      socket.events.length = 0;
      const created = await runTools(harness, [
        {
          id: "call-create-goal",
          name: "create_goal",
          input: {
            title: "Train for a half marathon",
            description: "Run three times a week",
            category: "health",
          },
        },
      ]);
      const goalStep = created.mainSteps.find(
        (step) => step.toolName === "create_goal",
      );
      expect(goalStep?.status).toBe("completed");
      expect(goalStep?.detail).toContain("创建目标");
      const event = await socket.waitFor(
        (candidate) =>
          candidate.type === "goal.created" || candidate.type === "goal.updated",
      );
      expect(event.type).toMatch(/^goal\./);

      const goals = await api<GoalListResponse>(harness, "/api/goals");
      expect(goals.goals).toHaveLength(1);
      const goal = goals.goals[0]!;
      expect(goal.title).toBe("Train for a half marathon");

      const updated = await runTools(harness, [
        {
          id: "call-list-goals",
          name: "list_goals",
          input: {},
        },
        {
          id: "call-update-goal",
          name: "update_goal",
          input: { goalId: goal.id, status: "completed" },
        },
      ]);
      expect(
        updated.mainSteps.find((step) => step.toolName === "list_goals")
          ?.detail,
      ).toContain("目标");
      const afterGoal = await api<GoalListResponse>(harness, "/api/goals");
      expect(afterGoal.goals[0]?.status).toBe("completed");
    } finally {
      await socket.close();
    }
  });

  it("publishes feed posts, creates spaces and documents as artifacts, lists/reads/deletes artifacts", async () => {
    harness = await createHarness(temp);
    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      socket.events.length = 0;
      const html = "<!doctype html><html><body><h1>My Space</h1></body></html>";
      const markdown = "# Weekly Notes\n\n- Item one\n";
      const run = await runTools(harness, [
        {
          id: "call-feed",
          name: "publish_feed_post",
          input: {
            title: "Morning Briefing",
            content: "Three useful updates for today.",
            source: "Daily Routine",
          },
        },
        {
          id: "call-space",
          name: "create_space",
          input: { title: "Habit Tracker", html, fileName: "habit-tracker.html" },
        },
        {
          id: "call-document",
          name: "create_document",
          input: { title: "Weekly Notes", content: markdown, fileName: "notes.md" },
        },
      ]);

      const feedEvent = await socket.waitFor(
        (event) => event.type === "feed.created" || event.type === "feed.updated",
      );
      expect(feedEvent.type).toMatch(/^feed\./);
      const feed = await api<FeedPostListResponse>(harness, "/api/feed");
      expect(feed.posts).toHaveLength(1);
      expect(feed.posts[0]).toMatchObject({
        title: "Morning Briefing",
        content: "Three useful updates for today.",
      });
      const manualPost = await api<{ post: { id: string } }>(
        harness,
        "/api/feed",
        {
          method: "POST",
          body: JSON.stringify({ title: "Manual Post", body: "Manual body" }),
        },
      );
      expect(
        (await api<FeedPostListResponse>(harness, "/api/feed")).posts,
      ).toHaveLength(2);
      await api(harness, `/api/feed/${manualPost.post.id}`, {
        method: "DELETE",
      });
      expect(
        (await api<FeedPostListResponse>(harness, "/api/feed")).posts,
      ).toHaveLength(1);

      const artifacts = await api<ArtifactListResponse>(harness, "/api/artifacts");
      expect(artifacts.artifacts).toHaveLength(2);
      const space = artifacts.artifacts.find((item) => item.title === "Habit Tracker");
      const document = artifacts.artifacts.find((item) => item.title === "Weekly Notes");
      expect(space).toMatchObject({
        fileName: "habit-tracker.html",
        mimeType: "text/html",
        kind: "code",
      });
      expect(document).toMatchObject({
        fileName: "notes.md",
        mimeType: "text/markdown",
        kind: "markdown",
      });
      const spaceContent = await fetch(
        `${harness.server.url}/api/artifacts/${space!.id}/content`,
        { headers: { cookie: harness.cookie } },
      );
      expect(await spaceContent.text()).toBe(html);
      const docContent = await fetch(
        `${harness.server.url}/api/artifacts/${document!.id}/content`,
        { headers: { cookie: harness.cookie } },
      );
      expect(await docContent.text()).toBe(markdown);
      const spaceStep = run.mainSteps.find((step) => step.toolName === "create_space");
      const docStep = run.mainSteps.find((step) => step.toolName === "create_document");
      expect(spaceStep?.status).toBe("completed");
      expect(spaceStep?.detail).toContain("创建空间");
      expect(docStep?.status).toBe("completed");
      expect(docStep?.detail).toContain("创建文档");

      harness.gateway.enqueue(
        streamToolCalls([
          { id: "call-list-artifacts", name: "list_artifacts", input: {} },
          {
            id: "call-read-artifact",
            name: "read_artifact",
            input: { artifactId: document!.id },
          },
          {
            id: "call-delete-artifact",
            name: "delete_artifact",
            input: { artifactId: space!.id },
          },
        ]),
      );
      harness.gateway.enqueue(streamText(["Done."]));
      const librarySent = await sendMessage(harness, "Run the requested tools");
      await waitForRunStatus(harness, librarySent.run.id, "waiting_approval");
      const libraryApprovals = await api<ApprovalListResponse>(
        harness,
        "/api/approvals?status=pending",
      );
      const deleteApproval = libraryApprovals.approvals.find(
        (item) =>
          item.runId === librarySent.run.id &&
          item.toolName === "delete_artifact",
      );
      expect(deleteApproval?.riskLevel).toBe("sensitive_write");
      expect(deleteApproval?.riskCategory).toBe("destructive_delete");
      expect(deleteApproval?.canAlwaysAllow).toBe(false);
      await api(harness, `/api/approvals/${deleteApproval!.id}/decision`, {
        method: "POST",
        body: JSON.stringify({ action: "approve", scope: "once" }),
      });
      await waitForRunStatus(harness, librarySent.run.id, "completed");
      const libraryRun = await api<RunDetailResponse>(
        harness,
        `/api/runs/${librarySent.run.id}/detail`,
      );
      const librarySteps = libraryRun.mainSteps.filter(
        (step) => step.kind === "tool" && step.status === "completed",
      );
      expect(librarySteps.map((step) => step.toolName)).toEqual(
        expect.arrayContaining([
          "list_artifacts",
          "read_artifact",
          "delete_artifact",
        ]),
      );
      const afterLibrary = await api<ArtifactListResponse>(
        harness,
        "/api/artifacts",
      );
      expect(afterLibrary.artifacts.map((item) => item.id)).toEqual([document!.id]);
    } finally {
      await socket.close();
    }
  });

  it("broadcasts system_file.updated when update_system_file runs", async () => {
    harness = await createHarness(temp);
    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      socket.events.length = 0;
      await runTools(harness, [
        {
          id: "call-update-heartbeat-realtime",
          name: "update_system_file",
          input: {
            path: "HEARTBEAT.md",
            content: "- [ ] Check inbox\n",
            mode: "replace",
          },
        },
      ]);
      const event = await socket.waitFor(
        (item) =>
          item.type === "system_file.updated" &&
          item.path === "HEARTBEAT.md",
      );
      expect(event).toMatchObject({
        type: "system_file.updated",
        path: "HEARTBEAT.md",
        name: "HEARTBEAT.md",
        isCore: true,
      });
    } finally {
      await socket.close();
    }
  });

  it("applies tiered Sentinel policy to System File writes: HEARTBEAT allowed and audited, SOUL requires approval", async () => {
    harness = await createHarness(temp);
    const allowed = await runTools(harness, [
      {
        id: "call-update-heartbeat",
        name: "update_system_file",
        input: {
          path: "HEARTBEAT.md",
          content: "- Check inbox\n",
          mode: "replace",
        },
      },
      {
        id: "call-list-system-files",
        name: "list_system_files",
        input: {},
      },
      {
        id: "call-read-system-file",
        name: "read_system_file",
        input: { name: "HEARTBEAT.md" },
      },
    ]);
    expect(
      allowed.mainSteps.find((step) => step.toolName === "update_system_file")
        ?.status,
    ).toBe("completed");
    const heartbeat = await api<SystemFileContentResponse>(
      harness,
      "/api/system-files/content?path=HEARTBEAT.md",
    );
    expect(heartbeat.content).toBe("- Check inbox\n");
    expect(
      allowed.mainSteps.find((step) => step.toolName === "list_system_files")
        ?.detail,
    ).toContain("系统文件");
    const listAudit = await api<AuditLogListResponse>(
      harness,
      "/api/sentinel/audit",
    );
    const heartbeatAudit = listAudit.entries.find(
      (entry) => entry.method === "update_system_file",
    );
    expect(heartbeatAudit).toMatchObject({
      actionKind: "tool",
      decision: "allow",
      toolName: "update_system_file",
    });

    harness.gateway.enqueue(
      streamToolCalls([
        {
          id: "call-update-soul",
          name: "update_system_file",
          input: {
            path: "SOUL.md",
            content: "# SOUL\n\nAlways be terse.\n",
            mode: "append",
          },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Waiting for approval."]));
    const soulSent = await sendMessage(harness, "Update my SOUL file");
    await waitForRunStatus(harness, soulSent.run.id, "waiting_approval");
    const approvals = await api<ApprovalListResponse>(
      harness,
      "/api/approvals?status=pending",
    );
    const approval = approvals.approvals.find(
      (item) => item.toolName === "update_system_file",
    );
    expect(approval).toBeDefined();
    expect(approval?.humanTitle).toContain("SOUL.md");
    expect(approval?.humanDescription).toContain("SOUL.md");
    expect(
      (
        await api<SystemFileContentResponse>(
          harness,
          "/api/system-files/content?path=SOUL.md",
        )
      ).content,
    ).not.toContain("Always be terse.");

    await api(harness, `/api/approvals/${approval!.id}/decision`, {
      method: "POST",
      body: JSON.stringify({ action: "approve" }),
    });
    await waitForRunStatus(harness, soulSent.run.id, "completed");
    expect(
      (
        await api<SystemFileContentResponse>(
          harness,
          "/api/system-files/content?path=SOUL.md",
        )
      ).content,
    ).toContain("Always be terse.");
    const auditAfter = await api<AuditLogListResponse>(
      harness,
      "/api/sentinel/audit",
    );
    expect(
      auditAfter.entries.some(
        (entry) =>
          entry.method === "update_system_file" &&
          entry.decision === "ask" &&
          entry.approvalId === approval!.id,
      ),
    ).toBe(true);
  });

  it("fetches web pages with Sentinel audit and SSRF protection, and searches via keyless DuckDuckGo plus optional providers", async () => {
    harness = await createHarness(temp);
    const realFetch = globalThis.fetch.bind(globalThis);
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith(harness!.server.url)) {
        return realFetch(input, init);
      }
      if (url.includes("duckduckgo.com")) {
        return new Response(
          `<html><body>
            <a class="result__a" href="https://example.com/result-a">Result A</a>
            <a class="result__snippet" href="#">Snippet A</a>
            <a class="result__a" href="https://example.com/result-b">Result B</a>
            <a class="result__snippet" href="#">Snippet B</a>
          </body></html>`,
          { status: 200, headers: { "content-type": "text/html" } },
        );
      }
      if (url.includes("api.tavily.com")) {
        return new Response(
          JSON.stringify({
            results: [
              {
                title: "Tavily Result",
                url: "https://example.com/tavily",
                content: "Tavily snippet",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("example.com/article")) {
        return new Response(
          `<html><head><title>Example Article</title></head><body>
            <h1>Main Heading</h1>
            <p>Hello <strong>world</strong> from the page.</p>
            <script>window.bad = true;</script>
          </body></html>`,
          { status: 200, headers: { "content-type": "text/html" } },
        );
      }
      return new Response("not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const settings = await api<SearchSettingsResponse>(
      harness,
      "/api/settings/search",
    );
    expect(settings).toMatchObject({
      provider: "duckduckgo",
      configured: true,
    });
    const updatedSettings = await api<SearchSettingsResponse>(
      harness,
      "/api/settings/search",
      {
        method: "PUT",
        body: JSON.stringify({
          provider: "tavily",
          apiKey: "tvly-super-secret-1234",
        }),
      },
    );
    expect(updatedSettings.provider).toBe("tavily");
    expect(updatedSettings.configured).toBe(true);
    expect(updatedSettings.apiKeyMasked).toMatch(/1234$/);
    const rawSettings = await fetch(`${harness.server.url}/api/settings/search`, {
      headers: { cookie: harness.cookie },
    });
    expect(await rawSettings.text()).not.toContain("tvly-super-secret-1234");
    expect(harness.cp.vault.getSecret("search", "tavily")).toBe(
      "tvly-super-secret-1234",
    );

    const tested = await api<SearchTestResponse>(
      harness,
      "/api/settings/search/test",
      { method: "POST", body: JSON.stringify({ query: "muse" }) },
    );
    expect(tested.ok).toBe(true);
    expect(tested.resultCount).toBe(1);

    const searchRun = await runTools(harness, [
      {
        id: "call-web-search",
        name: "web_search",
        input: { query: "meta muse", maxResults: 1 },
      },
    ]);
    const searchStep = searchRun.mainSteps.find(
      (step) => step.toolName === "web_search",
    );
    expect(searchStep?.status).toBe("completed");
    expect(searchStep?.detail).toContain("找到 1 个网页结果");
    expect(searchStep?.detail).toContain("Tavily Result");
    expect(searchStep?.iconKind).toBe("search");

    await api(harness, "/api/settings/search", {
      method: "PUT",
      body: JSON.stringify({ provider: "duckduckgo" }),
    });
    const ddgRun = await runTools(harness, [
      {
        id: "call-web-search-ddg",
        name: "web_search",
        input: { query: "open source", maxResults: 5 },
      },
    ]);
    const ddgStep = ddgRun.mainSteps.find(
      (step) => step.toolName === "web_search",
    );
    expect(ddgStep?.status).toBe("completed");
    expect(ddgStep?.detail).toContain("找到 2 个网页结果");
    expect(ddgStep?.detail).toContain("Result A");

    const fetchRun = await runTools(harness, [
      {
        id: "call-web-fetch",
        name: "web_fetch",
        input: { url: "https://example.com/article" },
      },
    ]);
    const fetchStep = fetchRun.mainSteps.find(
      (step) => step.toolName === "web_fetch",
    );
    expect(fetchStep?.status).toBe("completed");
    expect(fetchStep?.output).toContain("Example Article");
    expect(fetchStep?.output).toContain("Main Heading");
    expect(fetchStep?.output).not.toContain("window.bad");

    const audit = await api<AuditLogListResponse>(
      harness,
      "/api/sentinel/audit",
    );
    expect(
      audit.entries.some(
        (entry) =>
          entry.actionKind === "http" &&
          entry.target === "example.com" &&
          entry.method === "GET",
      ),
    ).toBe(true);

    const ssrfRun = await runTools(harness, [
      {
        id: "call-web-fetch-ssrf",
        name: "web_fetch",
        input: { url: "http://127.0.0.1/secret" },
      },
    ]);
    const ssrfStep = ssrfRun.mainSteps.find(
      (step) => step.toolName === "web_fetch",
    );
    expect(ssrfStep?.status).toBe("failed");
    expect(ssrfStep?.error ?? "").toMatch(/SSRF|private|loopback/i);

    await api(harness, "/api/sentinel/policies", {
      method: "POST",
      body: JSON.stringify({
        name: "Deny example.com",
        effect: "deny",
        host: "example.com",
      }),
    });
    const deniedRun = await runTools(harness, [
      {
        id: "call-web-fetch-denied",
        name: "web_fetch",
        input: { url: "https://example.com/article" },
      },
    ]);
    const deniedStep = deniedRun.mainSteps.find(
      (step) => step.toolName === "web_fetch",
    );
    expect(deniedStep?.status).toBe("denied");
  });
});
