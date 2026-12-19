import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  ActivitiesResponse,
  MainChatStateResponse,
  SendMessageResponse,
  ThreadCommandResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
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
    expect(statusText).toContain("total_tokens=16");
    expect(statusText).toContain("session_tokens=16");
    expect(statusText).toContain("subagent_tokens=0");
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

  it("/clear keeps the visible transcript but starts future LLM context fresh", async () => {
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(
      streamText(["Got it"], { usage: { inputTokens: 10, outputTokens: 2 } }),
    );
    gateway.enqueue(
      streamText(["Fresh answer"], {
        usage: { inputTokens: 8, outputTokens: 3 },
      }),
    );
    harness = await createHarness(temp, gateway);
    await sendAndWait(harness, "Remember alpha");

    const cleared = await command(harness, { command: "/clear" });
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

    const visible = await getState(harness);
    expect(visible.messages.map((message) => message.content)).toEqual([
      "Remember alpha",
      "Got it",
      "/clear",
      "对话已清除。",
    ]);

    await sendAndWait(harness, "New topic");
    expect(nonSystemMessages(gateway.requests[1])).toEqual([
      { role: "user", content: "New topic" },
    ]);
    expect(
      gateway.requests[1]?.messages.some(
        (message) => message.role === "system" && message.content.includes("对话已清除"),
      ),
    ).toBe(false);
  });

  it("/compact summarizes effective context and future Runs inject the summary instead of old messages", async () => {
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(
      streamText(["Answer one"], {
        usage: { inputTokens: 12, outputTokens: 4 },
      }),
    );
    gateway.enqueue(streamText(["Summary of ", "first topic"]));
    gateway.enqueue(
      streamText(["Answer two"], {
        usage: { inputTokens: 16, outputTokens: 5 },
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
});
