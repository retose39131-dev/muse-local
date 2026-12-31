import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  ApprovalListResponse,
  FeedPostListResponse,
  FeedPostProvenanceResponse,
  FeedPostResponse,
  FeedSettingsResponse,
  GoalListResponse,
  GoalResponse,
  IdeaGenerateResponse,
  IdeaListResponse,
  IdeaResponse,
  MainChatStateResponse,
  RoutineListResponse,
  RoutineResponse,
  RoutineRunResponse,
  RunDetailResponse,
  SendMessageResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import {
  createTempDir,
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

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  gateway: ScriptedLlmGateway;
}

async function api<T>(
  harness: Harness,
  pathName: string,
  init: { method?: string; body?: unknown; rawBody?: string } = {},
): Promise<{ status: number; body: T }> {
  const response = await fetch(`${harness.server.url}${pathName}`, {
    method: init.method ?? "GET",
    headers: {
      cookie: harness.cookie,
      ...(init.body !== undefined || init.rawBody !== undefined
        ? { "content-type": "application/json" }
        : {}),
    },
    ...(init.body !== undefined
      ? { body: JSON.stringify(init.body) }
      : init.rawBody !== undefined
        ? { body: init.rawBody }
        : {}),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: (text ? JSON.parse(text) : null) as T,
  };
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

async function createHarness(temp: TempDir): Promise<Harness> {
  const gateway = new ScriptedLlmGateway();
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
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
  const harness: Harness = { cp, server, cookie, gateway };
  await api(harness, "/api/settings/models/providers/anthropic", {
    method: "PUT",
    body: { apiKey: "sk-ant-ticket32-4321" },
  });
  await api(harness, "/api/settings/models/routes/reasoning", {
    method: "PUT",
    body: { provider: "anthropic", model: "claude-sonnet-4-5" },
  });
  await api(harness, "/api/settings/memory", {
    method: "PUT",
    body: { autoExtract: false },
  });
  return harness;
}

async function runTools(
  harness: Harness,
  calls: Array<{ id: string; name: string; input: Record<string, unknown> }>,
  finalText = "Done.",
): Promise<RunDetailResponse> {
  harness.gateway.enqueue(streamToolCalls(calls));
  harness.gateway.enqueue(streamText([finalText]));
  const sent = await api<SendMessageResponse>(
    harness,
    "/api/threads/main/messages",
    { method: "POST", body: { content: "Run the requested tools" } },
  );
  expect(sent.status).toBe(201);
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    const state = await api<MainChatStateResponse>(
      harness,
      "/api/threads/main",
    );
    const run = state.body.latestRun;
    if (run && run.id === sent.body.run.id && run.status === "waiting_approval") {
      const pending = await api<ApprovalListResponse>(
        harness,
        "/api/approvals?status=pending",
      );
      for (const approval of pending.body.approvals.filter(
        (item) => item.runId === run.id,
      )) {
        await api(harness, `/api/approvals/${approval.id}/decision`, {
          method: "POST",
          body: { action: "approve", scope: "once" },
        });
      }
    }
    if (
      run &&
      run.id === sent.body.run.id &&
      (run.status === "completed" || run.status === "failed" || run.status === "cancelled")
    ) {
      const detail = (
        await api<RunDetailResponse>(
          harness,
          `/api/runs/${sent.body.run.id}/detail`,
        )
      ).body;
      if (run.status !== "completed") {
        throw new Error(
          `Run ${sent.body.run.id} ended with ${run.status}: ${run.error} steps=${JSON.stringify(detail.mainSteps.map((s) => ({ tool: s.toolName, status: s.status, error: s.error })))}`,
        );
      }
      return detail;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("Timed out waiting for tool run to complete");
}

describe("Ticket 32 Feed persistence, guidance injection and provenance", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket32-feed");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("persists Feed guidance, injects it into Agent/Routine prompts, and tracks likes, deletes and provenance", async () => {
    harness = await createHarness(temp);
    const initial = await api<FeedSettingsResponse>(
      harness,
      "/api/feed/settings",
    );
    expect(initial.status).toBe(200);
    expect(initial.body.settings.guidance).toContain("动态");
    expect(initial.body.settings.guidance).not.toContain("Make me a feed");

    const customGuidance = "只关注本地优先的人工智能工具与开源项目，并给出可执行建议。";
    const saved = await api<FeedSettingsResponse>(
      harness,
      "/api/feed/settings",
      { method: "PUT", body: { guidance: customGuidance } },
    );
    expect(saved.status).toBe(200);
    expect(saved.body.settings.guidance).toBe(customGuidance);
    expect(saved.body.settings.updatedAt).toBeTruthy();

    // Injected into normal Agent conversations.
    harness.gateway.enqueue(streamText(["收到"]));
    const sent = await api<SendMessageResponse>(
      harness,
      "/api/threads/main/messages",
      { method: "POST", body: { content: "帮我看看动态" } },
    );
    expect(sent.status).toBe(201);
    await waitUntil(async () => {
      const state = await api<MainChatStateResponse>(
        harness,
        "/api/threads/main",
      );
      return state.body.latestRun?.status === "completed" ? state.body : null;
    });
    const agentSystemMessages = harness.gateway.requests[0]?.messages.filter(
      (message) => message.role === "system",
    );
    expect(
      agentSystemMessages?.some((message) =>
        message.content.includes(customGuidance),
      ),
    ).toBe(true);

    // Injected into Routine runs as well.
    const routine = await api<RoutineResponse>(harness, "/api/routines", {
      method: "POST",
      body: {
        name: "每日动态",
        cronExpression: "0 9 * * *",
        instruction: "根据版块说明生成一条动态",
        threadId: "main",
      },
    });
    expect(routine.status).toBe(201);
    harness.gateway.enqueue(streamText(["已生成动态"]));
    const run = await api<RoutineRunResponse>(
      harness,
      `/api/routines/${routine.body.routine.id}/run`,
      { method: "POST" },
    );
    expect(run.status).toBe(201);
    await waitUntil(async () => {
      const state = await api<{ status: string }>(
        harness!,
        `/api/runs/${run.body.runId}`,
      );
      return state.body.status === "completed";
    });
    const routineRequest = harness.gateway.requests.at(-1);
    expect(
      routineRequest?.messages.some(
        (message) =>
          message.role === "system" &&
          message.content.includes(customGuidance),
      ),
    ).toBe(true);

    // Structured Feed posts with markdown, tags, source, url and category.
    const created = await api<FeedPostResponse>(harness, "/api/feed", {
      method: "POST",
      body: {
        title: "本周 AI 工具观察",
        content: "**重点**：本地推理与自动化。\n\n| 工具 | 亮点 |\n| --- | --- |\n| Muse | 本地持久化 |",
        source: "每日简报",
        category: "人工智能",
        tags: ["本地优先", "开源"],
        url: "https://example.com/ai",
        threadId: "main",
      },
    });
    expect(created.status).toBe(201);
    const post = created.body.post;
    expect(post.liked).toBe(false);
    expect(post.tags).toEqual(["本地优先", "开源"]);

    const liked = await api<FeedPostResponse>(
      harness,
      `/api/feed/${post.id}/like`,
      { method: "PATCH", body: { liked: true } },
    );
    expect(liked.status).toBe(200);
    expect(liked.body.post.liked).toBe(true);
    const listAfterLike = await api<FeedPostListResponse>(harness, "/api/feed");
    expect(listAfterLike.body.posts.find((item) => item.id === post.id)?.liked).toBe(
      true,
    );

    const provenance = await api<FeedPostProvenanceResponse>(
      harness,
      `/api/feed/${post.id}/provenance`,
    );
    expect(provenance.status).toBe(200);
    expect(provenance.body.provenance).toMatchObject({
      postId: post.id,
      source: "每日简报",
      category: "人工智能",
      tags: ["本地优先", "开源"],
      threadId: "main",
    });
    expect(provenance.body.provenance.explanation).toContain("每日简报");

    // Thread association for docked discussion reuse.
    const thread = await api<{ thread: { id: string } }>(
      harness,
      "/api/threads",
      { method: "POST", body: { title: "讨论：本周 AI 工具观察" } },
    );
    const attached = await api<FeedPostResponse>(
      harness,
      `/api/feed/${post.id}`,
      { method: "PATCH", body: { threadId: thread.body.thread.id } },
    );
    expect(attached.body.post.threadId).toBe(thread.body.thread.id);

    // Tool coverage: list_feed_posts and delete_feed_post.
    const detail = await runTools(harness, [
      { id: "call-list-feed", name: "list_feed_posts", input: { limit: 10 } },
      {
        id: "call-delete-feed",
        name: "delete_feed_post",
        input: { postId: post.id },
      },
    ]);
    expect(
      detail.mainSteps.find((step) => step.toolName === "list_feed_posts")
        ?.status,
    ).toBe("completed");
    expect(
      detail.mainSteps.find((step) => step.toolName === "delete_feed_post")
        ?.status,
    ).toBe("completed");
    const afterDelete = await api<FeedPostListResponse>(harness, "/api/feed");
    expect(afterDelete.body.posts).toHaveLength(0);
  });

  it("persists Feed guidance and likes across a Control Plane restart", async () => {
    harness = await createHarness(temp);
    await api(harness, "/api/feed/settings", {
      method: "PUT",
      body: { guidance: "只保留值得快速扫读的进展。" },
    });
    const created = await api<FeedPostResponse>(harness, "/api/feed", {
      method: "POST",
      body: { title: "重启前动态", content: "正文" },
    });
    await api(harness, `/api/feed/${created.body.post.id}/like`, {
      method: "PATCH",
      body: { liked: true },
    });
    await harness.server.close();
    harness.cp.close();
    harness = null;

    const restarted = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      llmGateway: new ScriptedLlmGateway(),
      approvalSweepIntervalMs: 0,
      routineSweepIntervalMs: 0,
    });
    const server = await startHttpServer(restarted.app);
    const login = await fetch(`${server.url}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    expect(login.status).toBe(200);
    harness = {
      cp: restarted,
      server,
      cookie: sessionCookieFrom(login),
      gateway: new ScriptedLlmGateway(),
    };
    const settings = await api<FeedSettingsResponse>(
      harness,
      "/api/feed/settings",
    );
    expect(settings.body.settings.guidance).toBe("只保留值得快速扫读的进展。");
    const posts = await api<FeedPostListResponse>(harness, "/api/feed");
    expect(posts.body.posts[0]?.liked).toBe(true);
  });
});

describe("Ticket 32 persistent Ideas, LLM generation and tools", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket32-ideas");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("seeds Chinese starter ideas, persists dismissals, generates personalized ideas from Memory/Goals and exposes tools", async () => {
    harness = await createHarness(temp);
    const initial = await api<IdeaListResponse>(harness, "/api/ideas");
    expect(initial.status).toBe(200);
    expect(initial.body.ideas.length).toBeGreaterThanOrEqual(6);
    for (const idea of initial.body.ideas) {
      expect(/[\u4e00-\u9fff]/.test(idea.title)).toBe(true);
      expect(idea.source).toBe("default");
      expect(idea.status).toBe("active");
    }

    const target = initial.body.ideas[0]!;
    const dismissed = await api<IdeaResponse>(
      harness,
      `/api/ideas/${target.id}`,
      { method: "PATCH", body: { status: "dismissed" } },
    );
    expect(dismissed.status).toBe(200);
    expect(dismissed.body.idea.status).toBe("dismissed");
    const afterDismiss = await api<IdeaListResponse>(harness, "/api/ideas");
    expect(afterDismiss.body.ideas.some((idea) => idea.id === target.id)).toBe(
      false,
    );
    const all = await api<IdeaListResponse>(harness, "/api/ideas?status=all");
    expect(all.body.ideas.find((idea) => idea.id === target.id)?.status).toBe(
      "dismissed",
    );

    // Generate personalized ideas using Memory + Goals context.
    await api(harness, "/api/memories", {
      method: "POST",
      body: { content: "主人喜欢本地优先的笔记工具", category: "preference" },
    });
    await api(harness, "/api/goals", {
      method: "POST",
      body: { title: "每周写一篇技术复盘", category: "career" },
    });
    harness.gateway.enqueue(
      streamText([
        JSON.stringify([
          {
            category: "内容创作",
            title: "把本地笔记整理成每周技术复盘",
            description: "从本地笔记中提炼本周收获，生成复盘草稿。",
            prompt: "帮我从本地笔记中提炼本周收获并生成技术复盘草稿。",
          },
        ]),
      ]),
    );
    const generated = await api<IdeaGenerateResponse>(
      harness,
      "/api/ideas/generate",
      { method: "POST", body: { count: 1 } },
    );
    expect(generated.status).toBe(201);
    expect(generated.body.generated).toBe(1);
    expect(generated.body.ideas[0]).toMatchObject({
      title: "把本地笔记整理成每周技术复盘",
      source: "agent",
      status: "active",
    });
    const request = harness.gateway.requests.at(-1);
    const promptText = request?.messages.map((message) => message.content).join("\n");
    expect(promptText).toContain("主人喜欢本地优先的笔记工具");
    expect(promptText).toContain("每周写一篇技术复盘");

    // Agent tools.
    const detail = await runTools(harness, [
      { id: "call-list-ideas", name: "list_ideas", input: {} },
      {
        id: "call-create-idea",
        name: "create_idea",
        input: {
          category: "效率提升",
          title: "自动整理会议纪要",
          description: "把会议记录变成待办",
          prompt: "帮我把会议纪要整理成待办清单",
        },
      },
      {
        id: "call-dismiss-idea",
        name: "dismiss_idea",
        input: { ideaId: target.id },
      },
    ]);
    expect(
      detail.mainSteps.find((step) => step.toolName === "list_ideas")?.status,
    ).toBe("completed");
    expect(
      detail.mainSteps.find((step) => step.toolName === "create_idea")?.status,
    ).toBe("completed");
    expect(
      detail.mainSteps.find((step) => step.toolName === "dismiss_idea")?.status,
    ).toBe("completed");
    const ideas = await api<IdeaListResponse>(harness, "/api/ideas?status=all");
    expect(ideas.body.ideas.some((idea) => idea.title === "自动整理会议纪要")).toBe(
      true,
    );
  });
});

describe("Ticket 32 Goal check-in Routine scheduling, progress and delete tool", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket32-goals");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("auto creates, syncs, pauses and cleans up check-in Routines and updates progress on completion", async () => {
    harness = await createHarness(temp);
    const created = await api<GoalResponse>(harness, "/api/goals", {
      method: "POST",
      body: {
        title: "每周跑步三次",
        description: "循序渐进",
        kind: "tracking",
        category: "health",
        checkInCron: "0 9 * * 1",
      },
    });
    expect(created.status).toBe(201);
    expect(created.body.goal.routineId).toBeTruthy();
    const routineId = created.body.goal.routineId!;
    const routines = await api<RoutineListResponse>(harness, "/api/routines");
    const linked = routines.body.routines.find((item) => item.id === routineId);
    expect(linked).toMatchObject({
      cronExpression: "0 9 * * 1",
      enabled: true,
    });
    expect(linked?.name).toContain("每周跑步三次");

    // Completing the Goal pauses the linked Routine.
    const completed = await api<GoalResponse>(
      harness,
      `/api/goals/${created.body.goal.id}`,
      { method: "PATCH", body: { status: "completed" } },
    );
    expect(completed.status).toBe(200);
    let refreshed = await api<RoutineListResponse>(harness, "/api/routines");
    expect(
      refreshed.body.routines.find((item) => item.id === routineId)?.enabled,
    ).toBe(false);

    // Re-activating and changing cron syncs and re-enables the Routine.
    const reactivated = await api<GoalResponse>(
      harness,
      `/api/goals/${created.body.goal.id}`,
      {
        method: "PATCH",
        body: { status: "active", checkInCron: "30 10 * * 2" },
      },
    );
    expect(reactivated.status).toBe(200);
    refreshed = await api<RoutineListResponse>(harness, "/api/routines");
    expect(
      refreshed.body.routines.find((item) => item.id === routineId),
    ).toMatchObject({ enabled: true, cronExpression: "30 10 * * 2" });

    // Renaming the Goal keeps the managed check-in Routine in sync.
    await api<GoalResponse>(harness, `/api/goals/${created.body.goal.id}`, {
      method: "PATCH",
      body: { title: "每周跑步四次" },
    });
    refreshed = await api<RoutineListResponse>(harness, "/api/routines");
    const renamedRoutine = refreshed.body.routines.find(
      (item) => item.id === routineId,
    );
    expect(renamedRoutine?.name).toContain("每周跑步四次");
    expect(renamedRoutine?.instruction).toContain("每周跑步四次");

    // Running the check-in Routine completes and updates goal progress.
    harness.gateway.enqueue(streamText(["已完成本周巡检：跑步 3 次。"]));
    const run = await api<RoutineRunResponse>(
      harness,
      `/api/routines/${routineId}/run`,
      { method: "POST" },
    );
    expect(run.status).toBe(201);
    await waitUntil(async () => {
      const state = await api<{ status: string }>(
        harness!,
        `/api/runs/${run.body.runId}`,
      );
      return state.body.status === "completed";
    });
    await waitUntil(async () => {
      const goals = await api<GoalListResponse>(harness!, "/api/goals");
      const goal = goals.body.goals.find(
        (item) => item.id === created.body.goal.id,
      );
      return goal?.lastCheckInAt ? goal : null;
    });
    const goalsAfterRun = await api<GoalListResponse>(harness, "/api/goals");
    const goalAfterRun = goalsAfterRun.body.goals.find(
      (item) => item.id === created.body.goal.id,
    );
    expect(goalAfterRun?.progress).toBe(0);
    expect(goalAfterRun?.lastCheckInAt).toBeTruthy();
    const progressAfterRun = await api<{ entries: Array<{ source: string }> }>(
      harness,
      `/api/goals/${created.body.goal.id}/progress`,
    );
    expect(progressAfterRun.status).toBe(200);
    expect(progressAfterRun.body.entries.some((e) => e.source === "routine")).toBe(true);

    // Deleting the Goal cleans up the linked Routine.
    const deleted = await api(harness, `/api/goals/${created.body.goal.id}`, {
      method: "DELETE",
    });
    expect(deleted.status).toBe(204);
    const afterDelete = await api<RoutineListResponse>(harness, "/api/routines");
    expect(
      afterDelete.body.routines.some((item) => item.id === routineId),
    ).toBe(false);
  });

  it("exposes delete_goal to the Agent", async () => {
    harness = await createHarness(temp);
    const quick = await api<GoalResponse>(harness, "/api/goals", {
      method: "POST",
      body: { title: "临时目标" },
    });
    expect(quick.status).toBe(201);
    const detail = await runTools(harness, [
      {
        id: "call-delete-goal",
        name: "delete_goal",
        input: { goalId: quick.body.goal.id },
      },
    ]);
    expect(
      detail.mainSteps.find((step) => step.toolName === "delete_goal")?.status,
    ).toBe("completed");
    const goals = await api<GoalListResponse>(harness, "/api/goals");
    expect(goals.body.goals).toHaveLength(0);
  });
});
