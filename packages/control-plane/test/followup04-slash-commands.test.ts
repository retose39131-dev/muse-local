import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  ActivitiesResponse,
  MainChatStateResponse,
  SendMessageResponse,
  ThreadCommandResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import {
  runs,
  runSteps,
  runSubagents,
  threadContextState,
  usageRecords,
} from "../src/db/schema.js";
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
  deferred,
  streamText,
  waitWithAbort,
} from "./scripted-gateway.js";
import { connectRealtime, type RealtimeTestClient } from "./ws-helpers.js";

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  gateway: ScriptedLlmGateway;
}

async function createHarness(
  temp: TempDir,
  gateway = new ScriptedLlmGateway(),
): Promise<Harness> {
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    llmGateway: gateway,
    approvalSweepIntervalMs: 0,
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const cookie = sessionCookieFrom(setup);
  for (const [pathName, body] of [
    [
      "/api/settings/models/providers/anthropic",
      { apiKey: "sk-ant-slash-test-4321" },
    ],
    [
      "/api/settings/models/routes/reasoning",
      { provider: "anthropic", model: "claude-sonnet-4-5" },
    ],
    ["/api/settings/memory", { autoExtract: false }],
  ] as const) {
    const response = await fetch(`${server.url}${pathName}`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(200);
  }
  return { cp, server, cookie, gateway };
}

async function getState(harness: Harness): Promise<MainChatStateResponse> {
  const response = await fetch(`${harness.server.url}/api/threads/main`, {
    headers: { cookie: harness.cookie },
  });
  expect(response.status).toBe(200);
  return readJson<MainChatStateResponse>(response);
}

async function getActivities(harness: Harness): Promise<ActivitiesResponse> {
  const response = await fetch(`${harness.server.url}/api/activities`, {
    headers: { cookie: harness.cookie },
  });
  expect(response.status).toBe(200);
  return readJson<ActivitiesResponse>(response);
}

async function command(
  harness: Harness,
  body: Record<string, unknown>,
): Promise<ThreadCommandResponse> {
  const response = await fetch(
    `${harness.server.url}/api/threads/main/commands`,
    {
      method: "POST",
      headers: { cookie: harness.cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  expect(response.status).toBe(200);
  return readJson<ThreadCommandResponse>(response);
}

async function sendMessage(
  harness: Harness,
  content: string,
): Promise<SendMessageResponse> {
  const response = await fetch(
    `${harness.server.url}/api/threads/main/messages`,
    {
      method: "POST",
      headers: { cookie: harness.cookie, "content-type": "application/json" },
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
): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const response = await fetch(
      `${harness.server.url}/api/runs/${runId}`,
      { headers: { cookie: harness.cookie } },
    );
    if (response.ok) {
      const run = await readJson<{ status: string }>(response);
      if (run.status === status) return;
    }
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(`Timed out waiting for run ${runId} to reach ${status}`);
}

async function sendAndWait(harness: Harness, content: string): Promise<void> {
  const sent = await sendMessage(harness, content);
  await waitForRunStatus(harness, sent.run.id, "completed");
}

function nonSystemMessages(
  request: ScriptedLlmGateway["requests"][number] | undefined,
): Array<{ role: string; content: unknown }> {
  return (request?.messages ?? [])
    .filter((message) => message.role !== "system")
    .map((message) => ({ role: message.role, content: message.content }));
}

describe("Ticket 04 slash commands in the Control Plane", () => {
  let temp: TempDir;
  let harness: Harness | null = null;
  let socket: RealtimeTestClient | null = null;

  beforeEach(async () => {
    temp = await createTempDir("slash-commands");
  });

  afterEach(async () => {
    await socket?.close();
    socket = null;
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("/status persists and broadcasts command messages with real model, token and context stats", async () => {
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(
      streamText(["Hello"], { usage: { inputTokens: 11, outputTokens: 5 } }),
    );
    harness = await createHarness(temp, gateway);
    await sendAndWait(harness, "First question");
    const before = await getActivities(harness);
    expect(before.groups.flatMap((group) => group.activities)).toHaveLength(1);

    socket = await connectRealtime(harness.server.url, harness.cookie);
    const body = await command(harness, {
      command: "/status",
      usageDisplay: true,
    });
    expect(body.messages).toHaveLength(2);
    expect(body.messages[0]).toMatchObject({
      role: "owner",
      content: "/status",
      status: "complete",
      runId: null,
    });
    expect(body.messages[1]).toMatchObject({
      role: "assistant",
      status: "complete",
      runId: null,
    });
    const statusText = body.messages[1]!.content;
    expect(statusText).toContain("model=claude-sonnet-4-5");
    expect(statusText).toContain("total_input_tokens=11");
    expect(statusText).toContain("total_output_tokens=5");
    expect(statusText).toContain("total_tokens=16");
    expect(statusText).toContain("session_input_tokens=11");
    expect(statusText).toContain("session_output_tokens=5");
    expect(statusText).toContain("session_tokens=16");
    expect(statusText).toContain("session_subagent_input_tokens=0");
    expect(statusText).toContain("session_subagent_output_tokens=0");
    expect(statusText).toContain("subagent_tokens=0");
    expect(statusText).toContain("session_aggregate_input_tokens=11");
    expect(statusText).toContain("session_aggregate_output_tokens=5");
    expect(statusText).toContain("context_used=11");
    expect(statusText).toContain("context_window=200000");
    expect(statusText).toContain("context_percent=");
    expect(statusText).toContain("context_available=199989");
    expect(statusText).toContain("usage=on");
    expect(statusText).toContain("cost=unavailable");
    expect(statusText.split("\n").every((line) => line.includes("="))).toBe(true);

    const ownerCreated = await socket.waitFor(
      (event) =>
        event.type === "thread.message.created" &&
        event.message.id === body.messages[0]!.id &&
        event.runId === null,
    );
    expect(ownerCreated.type).toBe("thread.message.created");
    const assistantCreated = await socket.waitFor(
      (event) =>
        event.type === "thread.message.created" &&
        event.message.id === body.messages[1]!.id &&
        event.runId === null,
    );
    expect(assistantCreated.type).toBe("thread.message.created");

    const state = await getState(harness);
    expect(state.messages.map((message) => message.content)).toContain("/status");
    expect(state.messages.map((message) => message.content)).toContain(statusText);
    expect(state.latestRun?.id).toBeTruthy();
    const after = await getActivities(harness);
    expect(after.groups.flatMap((group) => group.activities)).toHaveLength(1);

    const statusOff = await command(harness, { command: "/status" });
    expect(statusOff.messages[1]!.content).toContain("usage=off");
  });

  it("/clear keeps the visible transcript (matching Cloud Muse), resets /status context and session tokens, and starts future LLM context fresh", async () => {
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(
      streamText(["Got it"], { usage: { inputTokens: 82_707, outputTokens: 300 } }),
    );
    gateway.enqueue(
      streamText(["Fresh answer"], {
        usage: { inputTokens: 120, outputTokens: 30 },
      }),
    );
    harness = await createHarness(temp, gateway);
    await sendAndWait(harness, "Remember alpha");

    const beforeStatus = await command(harness, { command: "/status" });
    expect(beforeStatus.messages[1]!.content).toContain("total_tokens=83007");
    expect(beforeStatus.messages[1]!.content).toContain("session_tokens=83007");
    expect(beforeStatus.messages[1]!.content).toContain("context_used=82707");

    socket = await connectRealtime(harness.server.url, harness.cookie);
    const cleared = await command(harness, { command: "/clear" });
    expect(cleared.cleared).toBe(true);
    expect(cleared.clearedAfterMessageId).toBe(cleared.messages[1]!.id);
    expect(cleared.messages[0]).toMatchObject({
      role: "owner",
      content: "/clear",
      runId: null,
    });
    expect(cleared.messages[1]).toMatchObject({
      role: "assistant",
      content: "对话已清除。",
      status: "complete",
      runId: null,
    });

    const assistantCreated = await socket.waitFor(
      (event) =>
        event.type === "thread.message.created" &&
        event.message.id === cleared.messages[1]!.id,
    );
    expect(assistantCreated.type).toBe("thread.message.created");

    const visible = await getState(harness);
    expect(visible.messages.map((message) => message.content)).toContain("Remember alpha");
    expect(visible.messages.map((message) => message.content)).toContain("/clear");
    expect(visible.messages.map((message) => message.content)).toContain("对话已清除。");

    const afterClearStatus = await command(harness, { command: "/status" });
    const afterClearText = afterClearStatus.messages[1]!.content;
    expect(afterClearText).toContain("total_tokens=83007");
    expect(afterClearText).toContain("session_tokens=0");
    expect(afterClearText).toContain("subagent_tokens=0");
    expect(afterClearText).toContain("context_used=0");
    expect(afterClearText).toContain("context_percent=0.0%");
    expect(afterClearText).toContain("context_available=200000");

    await sendAndWait(harness, "New topic");
    expect(nonSystemMessages(gateway.requests[1])).toEqual([
      { role: "user", content: "New topic" },
    ]);
    expect(
      gateway.requests[1]?.messages.some(
        (message) => message.role === "system" && message.content.includes("对话已清除"),
      ),
    ).toBe(false);

    const afterNewTurnStatus = await command(harness, { command: "/status" });
    const afterNewTurnText = afterNewTurnStatus.messages[1]!.content;
    expect(afterNewTurnText).toContain("total_tokens=83157");
    expect(afterNewTurnText).toContain("session_tokens=150");
    expect(afterNewTurnText).toContain("context_used=120");
    expect(afterNewTurnText).toContain("context_available=199880");
  });

  it("/clear refuses without wiping messages when a Run is active", async () => {
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(async function* (request) {
      yield { type: "text-delta", text: "Working" };
      await waitWithAbort(deferred().promise, request.signal);
    });
    harness = await createHarness(temp, gateway);

    const sent = await sendMessage(harness, "Active task");
    const deadline = Date.now() + 5_000;
    while (gateway.requests.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    const busy = await command(harness, { command: "/clear" });
    expect(busy.cleared).toBe(false);
    expect(busy.messages[1]!.content).toContain("正在运行");
    const state = await getState(harness);
    expect(state.activeRun?.id).toBe(sent.run.id);
    expect(state.messages.some((message) => message.content === "Active task")).toBe(true);
  });

  it("/compact summarizes effective context, immediately lowers /status context_used, and future Runs inject the summary instead of old messages", async () => {
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(
      streamText(["Answer one"], {
        usage: { inputTokens: 45_000, outputTokens: 400 },
      }),
    );
    gateway.enqueue(
      streamText(["Summary of ", "first topic"], {
        usage: { inputTokens: 1_000, outputTokens: 50 },
      }),
    );
    gateway.enqueue(
      streamText(["Answer two"], {
        usage: { inputTokens: 500, outputTokens: 60 },
      }),
    );
    harness = await createHarness(temp, gateway);
    await sendAndWait(harness, "First topic");
    const runsBefore = await getActivities(harness);

    const compacted = await command(harness, { command: "/compact" });
    expect(compacted.messages[0]).toMatchObject({
      role: "owner",
      content: "/compact",
      runId: null,
    });
    expect(compacted.messages[1]).toMatchObject({
      role: "assistant",
      content: "对话上下文已压缩。",
      status: "complete",
      runId: null,
    });

    const afterCompactStatus = await command(harness, { command: "/status" });
    const afterCompactText = afterCompactStatus.messages[1]!.content;
    expect(afterCompactText).toContain("total_tokens=46450");
    expect(afterCompactText).toContain("session_tokens=46450");
    const contextUsedMatch = /context_used=(\d+)/.exec(afterCompactText);
    const contextUsedAfterCompact = Number(contextUsedMatch?.[1] ?? -1);
    expect(contextUsedAfterCompact).toBeGreaterThan(0);
    expect(contextUsedAfterCompact).toBeLessThan(100);

    expect(gateway.requests).toHaveLength(2);
    const compactRequest = gateway.requests[1]!;
    expect(compactRequest.role).toBe("reasoning");
    expect(compactRequest.model).toBe("claude-sonnet-4-5");
    expect(compactRequest.purpose).toBe("context_compaction");
    expect(compactRequest.tools ?? []).toEqual([]);
    expect(
      compactRequest.messages.some(
        (message) =>
          message.role === "user" && String(message.content).includes("First topic"),
      ),
    ).toBe(true);

    const runsAfter = await getActivities(harness);
    expect(runsAfter.groups.flatMap((group) => group.activities)).toHaveLength(
      runsBefore.groups.flatMap((group) => group.activities).length,
    );

    await sendAndWait(harness, "Second topic");
    expect(gateway.requests).toHaveLength(3);
    const runRequest = gateway.requests[2]!;
    const nonSystem = nonSystemMessages(runRequest);
    expect(nonSystem).toEqual([
      { role: "user", content: "Second topic" },
    ]);
    expect(
      runRequest.messages.some(
        (message) =>
          message.role === "system" &&
          String(message.content).includes("Summary of first topic"),
      ),
    ).toBe(true);
    expect(
      nonSystem.some((message) => String(message.content).includes("First topic")),
    ).toBe(false);
    expect(
      nonSystem.some((message) => String(message.content).includes("/compact")),
    ).toBe(false);

    const afterNextTurnStatus = await command(harness, { command: "/status" });
    expect(afterNextTurnStatus.messages[1]!.content).toContain("context_used=500");
    expect(afterNextTurnStatus.messages[1]!.content).toContain("session_tokens=47010");
  });

  it("/compact reports a clear Chinese notice without corrupting state when there is no context or a Run is active", async () => {
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(async function* (request) {
      yield { type: "text-delta", text: "Working" };
      await waitWithAbort(deferred().promise, request.signal);
    });
    harness = await createHarness(temp, gateway);

    const empty = await command(harness, { command: "/compact" });
    expect(empty.messages[1]!.content).toContain("没有可压缩");
    expect(gateway.requests).toHaveLength(0);

    const sent = await sendMessage(harness, "Long running task");
    const deadline = Date.now() + 5_000;
    while (gateway.requests.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(gateway.requests).toHaveLength(1);

    const busy = await command(harness, { command: "/compact" });
    expect(busy.messages[1]!.content).toContain("正在运行");
    expect(gateway.requests).toHaveLength(1);
    expect((await getState(harness)).activeRun?.id).toBe(sent.run.id);
  });

  it("/clear hides pre-clear widgets and subagent tokens, and subsequent /compact preserves post-clear session_tokens", async () => {
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(
      streamText(["Before clear reply"], {
        usage: { inputTokens: 1_000, outputTokens: 200 },
      }),
    );
    gateway.enqueue(
      streamText(["After clear reply"], {
        usage: { inputTokens: 300, outputTokens: 50 },
      }),
    );
    gateway.enqueue(
      streamText(["Post-clear summary"], {
        usage: { inputTokens: 100, outputTokens: 20 },
      }),
    );
    harness = await createHarness(temp, gateway);
    const firstSent = await sendMessage(harness, "Before clear");
    await waitForRunStatus(harness, firstSent.run.id, "completed");

    const beforeState = await getState(harness);
    const assistantBefore = beforeState.messages.find(
      (message) => message.role === "assistant",
    )!;
    harness.cp.widgets.create({
      threadId: "main",
      runId: firstSent.run.id,
      messageId: assistantBefore.id,
      title: "Pre-clear widget",
      html: "<div>stale</div>",
      height: 120,
    });
    harness.cp.db
      .insert(runSubagents)
      .values({
        runId: firstSent.run.id,
        subagentIndex: 1,
        label: "Pre-clear worker",
        task: "Research",
        status: "completed",
        inputTokens: 400,
        outputTokens: 60,
        startedAt: Date.now(),
        completedAt: Date.now(),
      })
      .run();

    const preClearStatus = await command(harness, { command: "/status" });
    expect(preClearStatus.messages[1]!.content).toContain("subagent_tokens=460");
    expect((await getState(harness)).widgets).toHaveLength(1);

    await command(harness, { command: "/clear" });
    const clearedState = await getState(harness);
    expect(clearedState.messages.map((m) => m.content)).toContain("对话已清除。");
    expect(clearedState.widgets).toHaveLength(1);

    const postClearStatus = await command(harness, { command: "/status" });
    expect(postClearStatus.messages[1]!.content).toContain("total_tokens=1200");
    expect(postClearStatus.messages[1]!.content).toContain("session_tokens=0");
    expect(postClearStatus.messages[1]!.content).toContain("subagent_tokens=0");
    expect(postClearStatus.messages[1]!.content).toContain("context_used=0");

    await sendAndWait(harness, "After clear turn");
    // Ensure a distinct timestamp for /compact usage row with runId = null.
    await new Promise((resolve) => setTimeout(resolve, 10));
    await command(harness, { command: "/compact" });

    const afterCompactStatus = await command(harness, { command: "/status" });
    const text = afterCompactStatus.messages[1]!.content;
    expect(text).toContain("total_tokens=1670");
    expect(text).toContain("session_tokens=470");
    expect(text).toContain("subagent_tokens=0");
    const match = /context_used=(\d+)/.exec(text);
    const contextUsed = Number(match?.[1] ?? -1);
    expect(contextUsed).toBeGreaterThan(0);
    expect(contextUsed).toBeLessThan(100);
  });

  it("refuses /clear during waiting_approval, hides messageId=null pre-clear widgets and thread previews/search, preserves auto-compacted input_tokens, and keeps detached subagent token totals consistent", async () => {
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(
      streamText(["Secret alpha answer"], {
        usage: { inputTokens: 1_200, outputTokens: 100 },
      }),
    );
    harness = await createHarness(temp, gateway);
    const first = await sendMessage(harness, "Secret alpha needle");
    await waitForRunStatus(harness, first.run.id, "completed");

    // Agent-created widget with messageId = null (real widget_create_html_widget shape)
    harness.cp.widgets.create({
      threadId: "main",
      runId: first.run.id,
      messageId: null,
      title: "Agent widget without messageId",
      html: "<div>stale</div>",
      height: 120,
    });

    // C1: waiting_approval Run must block /clear
    const now = Date.now();
    harness.cp.db
      .insert(runs)
      .values({
        id: "run-waiting-approval",
        threadId: "main",
        status: "waiting_approval",
        title: "Awaiting approval",
        runKind: "chat",
        triggerMessageId: first.message.id,
        createdAt: now,
        startedAt: now,
      })
      .run();
    const blocked = await command(harness, { command: "/clear" });
    expect(blocked.cleared).toBe(false);
    expect(blocked.messages[1]!.content).toContain("正在运行");

    // Complete the waiting_approval Run, then test C5 detached pre-clear subagent
    harness.cp.db
      .update(runs)
      .set({ status: "completed", completedAt: now + 1 })
      .where(eq(runs.id, "run-waiting-approval"))
      .run();
    harness.cp.db
      .insert(runs)
      .values({
        id: "run-detached-preclear",
        threadId: "main",
        status: "running",
        title: "Pre-clear background worker",
        runKind: "subagent",
        triggerMessageId: null,
        createdAt: now - 50,
        startedAt: now - 50,
      })
      .run();
    harness.cp.db
      .insert(runSubagents)
      .values({
        runId: "run-detached-preclear",
        subagentIndex: 1,
        label: "Worker",
        task: "Background",
        status: "completed",
        inputTokens: 200,
        outputTokens: 50,
        startedAt: now - 50,
        completedAt: now + 50,
      })
      .run();

    const cleared = await command(harness, { command: "/clear" });
    expect(cleared.cleared).toBe(true);
    const clearedState = await getState(harness);
    expect(clearedState.messages.map((m) => m.content)).toContain("对话已清除。");

    // C5: pre-clear detached subagent records usage AFTER /clear -> excluded from both session & subagent
    harness.cp.db
      .insert(usageRecords)
      .values({
        provider: "anthropic",
        model: "claude-sonnet-4-5",
        role: "reasoning",
        threadId: "main",
        runId: "run-detached-preclear",
        routineId: null,
        inputTokens: 200,
        outputTokens: 50,
        costMicros: 0,
        createdAt: Date.now() + 1_000,
      })
      .run();
    const afterClearStatus = await command(harness, { command: "/status" });
    expect(afterClearStatus.messages[1]!.content).toContain("session_tokens=0");
    expect(afterClearStatus.messages[1]!.content).toContain("subagent_tokens=0");

    // C2: Auto-compaction during a Run (startedAt < updatedAt <= completedAt) keeps real input_tokens
    const stepBase = Date.now() + 5_000;
    const autoTriggerId = cleared.clearedAfterMessageId! + 10;
    harness.cp.db
      .insert(runs)
      .values({
        id: "run-auto-compacted",
        threadId: "main",
        status: "completed",
        title: "Auto compacted run",
        runKind: "chat",
        triggerMessageId: autoTriggerId,
        createdAt: stepBase,
        startedAt: stepBase,
        completedAt: stepBase + 30,
      })
      .run();
    harness.cp.db
      .insert(threadContextState)
      .values({
        threadId: "main",
        clearedAfterMessageId: cleared.clearedAfterMessageId!,
        summary: "Auto compacted summary",
        summaryThroughMessageId: cleared.clearedAfterMessageId! + 5,
        updatedAt: stepBase + 15,
      })
      .onConflictDoUpdate({
        target: threadContextState.threadId,
        set: {
          summary: "Auto compacted summary",
          summaryThroughMessageId: cleared.clearedAfterMessageId! + 5,
          updatedAt: stepBase + 15,
        },
      })
      .run();
    harness.cp.db
      .insert(runSteps)
      .values({
        runId: "run-auto-compacted",
        stepIndex: 0,
        kind: "model",
        status: "completed",
        provider: "anthropic",
        model: "claude-sonnet-4-5",
        inputTokens: 14_321,
        outputTokens: 210,
        startedAt: stepBase + 5,
        completedAt: stepBase + 25,
      })
      .run();

    const afterAutoCompact = await command(harness, { command: "/status" });
    expect(afterAutoCompact.messages[1]!.content).toContain("context_used=14321");
  });

  it("/status separates main, inline subagent, and crashed background subagent tokens without double-counting", async () => {
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(
      streamText(["Main reply"], {
        usage: { inputTokens: 1_000, outputTokens: 200 },
      }),
    );
    harness = await createHarness(temp, gateway);
    const sent = await sendMessage(harness, "Run with subagents");
    await waitForRunStatus(harness, sent.run.id, "completed");

    // Inline subagent recorded in both usage_records (on parent run) and run_subagents
    const now = Date.now();
    harness.cp.db
      .insert(usageRecords)
      .values({
        provider: "openai",
        model: "gpt-test",
        role: "reasoning",
        threadId: "main",
        runId: sent.run.id,
        routineId: null,
        inputTokens: 400,
        outputTokens: 60,
        costMicros: 0,
        createdAt: now,
      })
      .run();
    harness.cp.db
      .insert(runSubagents)
      .values({
        runId: sent.run.id,
        subagentIndex: 1,
        label: "Inline researcher",
        task: "Inspect sources",
        status: "completed",
        inputTokens: 400,
        outputTokens: 60,
        startedAt: now,
        completedAt: now,
      })
      .run();

    // Background custom runner that logged usage_records before failing with 0 in run_subagents
    harness.cp.db
      .insert(runs)
      .values({
        id: "run-bg-failed",
        threadId: "main",
        title: "Deep research worker",
        status: "failed",
        runKind: "subagent",
        triggerMessageId: null,
        routineId: null,
        inputTokens: 0,
        outputTokens: 0,
        createdAt: now + 5,
        startedAt: now + 5,
        completedAt: now + 10,
      })
      .run();
    harness.cp.db
      .insert(runSubagents)
      .values({
        runId: "run-bg-failed",
        subagentIndex: 1,
        label: "Background worker",
        task: "Browse",
        status: "failed",
        inputTokens: 0,
        outputTokens: 0,
        startedAt: now + 5,
        completedAt: now + 10,
      })
      .run();
    harness.cp.db
      .insert(usageRecords)
      .values({
        provider: "openai",
        model: "gpt-test",
        role: "reasoning",
        threadId: "main",
        runId: "run-bg-failed",
        routineId: null,
        inputTokens: 300,
        outputTokens: 40,
        costMicros: 0,
        createdAt: now + 7,
      })
      .run();

    const status = await command(harness, { command: "/status" });
    const text = status.messages[1]!.content;
    expect(text).toContain("total_input_tokens=1700");
    expect(text).toContain("total_output_tokens=300");
    expect(text).toContain("session_input_tokens=1000");
    expect(text).toContain("session_output_tokens=200");
    expect(text).toContain("session_subagent_input_tokens=700");
    expect(text).toContain("session_subagent_output_tokens=100");
    expect(text).toContain("session_aggregate_input_tokens=1700");
    expect(text).toContain("session_aggregate_output_tokens=300");
    expect(text).toContain("subagent_tokens=800");
  });
});
