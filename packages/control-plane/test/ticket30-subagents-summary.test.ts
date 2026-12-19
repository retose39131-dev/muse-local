import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type {
  ActivitiesResponse,
  MainChatStateResponse,
  RunDetailResponse,
  RunDto,
  SendMessageResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type { AgentTool } from "../src/agent/tools.js";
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
  hangingStream,
  streamText,
  toolCallStream,
  waitWithAbort,
} from "./scripted-gateway.js";
import {
  createFakeClock,
  createGmailTool,
  type EmailToolRecorder,
  type FakeClock,
} from "./sentinel-helpers.js";
import { connectRealtime } from "./ws-helpers.js";

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  gateway: ScriptedLlmGateway;
  clock: FakeClock;
}

function createCustomTool(input: {
  name: string;
  target: string;
  access?: "read" | "write";
  execute?: AgentTool["execute"];
}): AgentTool {
  return {
    name: input.name,
    description: `Test tool ${input.name}`,
    paramsSchema: z.object({}).passthrough(),
    buildAction(params) {
      return {
        kind: "tool",
        target: input.target,
        method: input.name,
        access: input.access ?? "read",
        params,
      };
    },
    async execute(params, context) {
      if (input.execute) return input.execute(params, context);
      return { ok: true, params };
    },
  };
}

async function putJson(
  baseUrl: string,
  cookie: string,
  path: string,
  body: unknown,
): Promise<Response> {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(200);
  return response;
}

async function createHarness(
  temp: TempDir,
  options: { start?: string; tools?: AgentTool[] } = {},
): Promise<Harness> {
  const clock = createFakeClock(options.start ?? "2026-05-20T08:30:00.000Z");
  const gateway = new ScriptedLlmGateway();
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    llmGateway: gateway,
    approvalSweepIntervalMs: 0,
    tools: options.tools ?? [],
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const cookie = sessionCookieFrom(setup);
  await putJson(server.url, cookie, "/api/settings/models/providers/anthropic", {
    apiKey: "sk-ant-test-key-4321",
  });
  await putJson(server.url, cookie, "/api/settings/models/routes/reasoning", {
    provider: "anthropic",
    model: "claude-sonnet-4-5",
  });
  await putJson(server.url, cookie, "/api/settings/memory", {
    autoExtract: false,
  });
  return { cp, server, cookie, gateway, clock };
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

async function getRun(harness: Harness, runId: string): Promise<RunDto> {
  const response = await fetch(`${harness.server.url}/api/runs/${runId}`, {
    headers: { cookie: harness.cookie },
  });
  expect(response.status).toBe(200);
  return readJson<RunDto>(response);
}

async function getDetail(
  harness: Harness,
  runId: string,
): Promise<RunDetailResponse> {
  const response = await fetch(
    `${harness.server.url}/api/runs/${runId}/detail`,
    { headers: { cookie: harness.cookie } },
  );
  expect(response.status).toBe(200);
  return readJson<RunDetailResponse>(response);
}

async function getActivities(
  harness: Harness,
): Promise<ActivitiesResponse> {
  const response = await fetch(`${harness.server.url}/api/activities`, {
    headers: { cookie: harness.cookie },
  });
  expect(response.status).toBe(200);
  return readJson<ActivitiesResponse>(response);
}

async function getState(harness: Harness): Promise<MainChatStateResponse> {
  const response = await fetch(`${harness.server.url}/api/threads/main`, {
    headers: { cookie: harness.cookie },
  });
  expect(response.status).toBe(200);
  return readJson<MainChatStateResponse>(response);
}

async function waitUntil<T>(
  check: () =>
    | Promise<T | null | undefined | false>
    | T
    | null
    | undefined
    | false,
  timeoutMs = 5_000,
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
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(`Timed out waiting for condition: ${String(last ?? "")}`);
}

async function waitForStatus(
  harness: Harness,
  runId: string,
  status: RunDto["status"],
): Promise<RunDto> {
  return waitUntil(async () => {
    const run = await getRun(harness, runId);
    return run.status === status ? run : null;
  });
}

describe("Ticket 30 AI activity summaries, live status phrases and parallel sub-agents", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket30-subagents");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("never copies raw Owner messages as Activity titles and persists non-verbatim fallback summaries", async () => {
    harness = await createHarness(temp);
    harness.gateway.enqueue(
      streamText(["已经为你整理好清单并发布到资源库。"], {
        usage: { inputTokens: 12, outputTokens: 6 },
      }),
    );
    const raw = "帮我整理 Apple Pay 买礼品卡清单，顺便核对补货链接";
    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      const sent = await sendMessage(harness, raw);
      const completed = await waitForStatus(harness, sent.run.id, "completed");
      expect(completed.title).not.toBe(raw);
      expect(completed.title.length).toBeGreaterThan(0);
      expect(completed.title).toContain("整理");
      expect(completed.activitySummary).toBeTruthy();
      expect(completed.activitySummary).not.toBe(raw);
      expect(completed.activitySummary?.includes("\n")).toBe(false);

      const activities = await getActivities(harness);
      const activity = activities.groups[0]?.activities[0];
      expect(activity).toMatchObject({
        runId: sent.run.id,
        title: completed.title,
        activitySummary: completed.activitySummary,
        status: "completed",
      });
      expect(activity?.title).not.toBe(raw);
      expect(activity?.activitySummary).not.toBe(raw);

      await socket.waitFor(
        (event) =>
          event.type === "activity.updated" &&
          event.activity.runId === sent.run.id &&
          event.activity.activitySummary === completed.activitySummary,
      );
    } finally {
      await socket.close();
    }

    // A terse message that would otherwise equal the derived title is framed
    // rather than copied verbatim.
    harness.gateway.enqueue(streamText(["完成。"]));
    const terse = await sendMessage(harness, "查找更稳便宜的 VPS");
    const terseDone = await waitForStatus(
      harness,
      terse.run.id,
      "completed",
    );
    expect(terseDone.title).not.toBe("查找更稳便宜的 VPS");
    expect(terseDone.title).toContain("查找更稳便宜的 VPS");

    // A long raw prompt without polite wrappers must not become a verbatim
    // truncated excerpt of the Owner message either.
    const longRaw =
      "整理 Apple Pay 礼品卡清单并顺便核对所有补货链接和优惠码";
    harness.gateway.enqueue(streamText(["已整理并核对完成。"]));
    const longSent = await sendMessage(harness, longRaw);
    const longDone = await waitForStatus(harness, longSent.run.id, "completed");
    expect(longDone.title).not.toBe(longRaw);
    expect(longRaw.includes(longDone.title)).toBe(false);
    expect(longDone.activitySummary).toBeTruthy();
    expect(longRaw.includes(longDone.activitySummary ?? "")).toBe(false);
  });

  it("refines the Activity title and one-line outcome summary through the configured memory LLM route", async () => {
    harness = await createHarness(temp);
    harness.gateway.enqueue(
      streamText(["已创建 Pockyt Shop 补货链接和 Apple Pay $25 礼品卡清单。"], {
        usage: { inputTokens: 30, outputTokens: 12 },
      }),
    );
    harness.gateway.enqueueSummary(
      streamText(
        [
          JSON.stringify({
            title: "整理 Apple Pay 买礼品卡清单",
            summary: "创建了 Pockyt Shop 补货和 Apple Pay $25 礼品卡清单",
          }),
        ],
        { usage: { inputTokens: 40, outputTokens: 18 } },
      ),
    );
    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      const sent = await sendMessage(
        harness,
        "帮我整理一下 Apple Pay 买礼品卡的清单",
      );
      await waitForStatus(harness, sent.run.id, "completed");
      await harness.cp.chat.waitForActivitySummaries();

      expect(harness.gateway.summaryRequests).toHaveLength(1);
      expect(harness.gateway.summaryRequests[0]?.role).toBe("memory");
      expect(
        harness.gateway.summaryRequests[0]?.messages[0]?.content,
      ).toContain("Activity summary");

      const detail = await getDetail(harness, sent.run.id);
      expect(detail.title).toBe("整理 Apple Pay 买礼品卡清单");
      expect(detail.activitySummary).toBe(
        "创建了 Pockyt Shop 补货和 Apple Pay $25 礼品卡清单",
      );
      expect(detail.run.title).toBe("整理 Apple Pay 买礼品卡清单");
      expect(detail.run.activitySummary).toBe(
        "创建了 Pockyt Shop 补货和 Apple Pay $25 礼品卡清单",
      );

      const activities = await getActivities(harness);
      expect(activities.groups[0]?.activities[0]).toMatchObject({
        title: "整理 Apple Pay 买礼品卡清单",
        activitySummary: "创建了 Pockyt Shop 补货和 Apple Pay $25 礼品卡清单",
      });
      await socket.waitFor(
        (event) =>
          event.type === "run.updated" &&
          event.run.id === sent.run.id &&
          event.run.title === "整理 Apple Pay 买礼品卡清单",
      );
      await socket.waitFor(
        (event) =>
          event.type === "activity.updated" &&
          event.activity.runId === sent.run.id &&
          event.activity.title === "整理 Apple Pay 买礼品卡清单",
      );
    } finally {
      await socket.close();
    }
  });

  it("emits live Chinese status phrases for model turns and tool calls", async () => {
    const gate = deferred();
    harness = await createHarness(temp, {
      tools: [
        createCustomTool({
          name: "web_search",
          target: "sandbox",
          execute: async (_params, context) => {
            await waitWithAbort(gate.promise, context.signal);
            return { results: ["Example"] };
          },
        }),
      ],
    });
    harness.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "search-1",
            name: "web_search",
            arguments: { query: "Apple Pay gifts" },
          },
        ],
        { usage: { inputTokens: 10, outputTokens: 4 } },
      ),
    );
    harness.gateway.enqueue(streamText(["检索完成。"]));
    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      const sent = await sendMessage(harness, "检索礼品卡信息");
      const running = await waitUntil(async () => {
        const run = await getRun(harness!, sent.run.id);
        return run.statusPhrase === "正在检索网页…" ? run : null;
      });
      expect(running.statusPhrase).toBe("正在检索网页…");
      await socket.waitFor(
        (event) =>
          event.type === "run.updated" &&
          event.run.id === sent.run.id &&
          event.run.statusPhrase === "正在检索网页…",
      );
      await socket.waitFor(
        (event) =>
          event.type === "run.step" &&
          event.runId === sent.run.id &&
          event.step.toolName === "web_search" &&
          event.step.status === "running",
      );
      const activity = (await getActivities(harness)).groups
        .flatMap((group) => group.activities)
        .find((item) => item.runId === sent.run.id);
      expect(activity?.statusPhrase).toBe("正在检索网页…");

      gate.resolve();
      await waitForStatus(harness, sent.run.id, "completed");
    } finally {
      await socket.close();
    }
  });

  it("executes multiple spawn_subagent calls from one turn concurrently with bounded monotonic step indexes", async () => {
    const gateA = deferred();
    const gateB = deferred();
    const started: string[] = [];
    harness = await createHarness(temp);
    harness.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "spawn-a",
            name: "spawn_subagent",
            arguments: { task: "Research provider A" },
          },
          {
            id: "spawn-b",
            name: "spawn_subagent",
            arguments: { task: "Research provider B" },
          },
        ],
        { usage: { inputTokens: 10, outputTokens: 2 } },
      ),
    );
    const makeSubagentStream = (name: string, gate: ReturnType<typeof deferred>) =>
      async function* (request: Parameters<Parameters<ScriptedLlmGateway["enqueue"]>[0]>[0]) {
        started.push(name);
        await waitWithAbort(gate.promise, request.signal);
        yield { type: "text-delta" as const, text: `${name} complete.` };
        yield {
          type: "done" as const,
          usage: { inputTokens: 20, outputTokens: 5 },
          finishReason: "stop",
        };
      };
    harness.gateway.enqueue(makeSubagentStream("A", gateA));
    harness.gateway.enqueue(makeSubagentStream("B", gateB));
    harness.gateway.enqueue(streamText(["Both sub-agents finished."]));

    const sent = await sendMessage(harness, "Compare two providers");
    await waitUntil(() => (started.length === 2 ? started : null));
    // Both sub-agent streams are actively blocked at the same time; a serial
    // loop would never reach B while A is gated.
    expect(new Set(started)).toEqual(new Set(["A", "B"]));
    expect(harness.gateway.requests).toHaveLength(3);

    gateA.resolve();
    gateB.resolve();
    const completed = await waitForStatus(harness, sent.run.id, "completed");
    const detail = await getDetail(harness, sent.run.id);
    expect(detail.subagents.map((agent) => agent.index)).toEqual([1, 2]);
    const stepIndexes = completed.steps.map((step) => step.stepIndex);
    expect(new Set(stepIndexes).size).toBe(stepIndexes.length);
    expect([...stepIndexes].sort((a, b) => a - b)).toEqual(stepIndexes);
    expect(
      completed.steps
        .filter((step) => step.subagentIndex !== null)
        .map((step) => step.subagentIndex),
    ).toEqual(expect.arrayContaining([1, 2]));
  });

  it("propagates Run cancellation to every concurrently running Sub-agent", async () => {
    let started = 0;
    const signals: AbortSignal[] = [];
    harness = await createHarness(temp);
    harness.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "spawn-cancel-a",
            name: "spawn_subagent",
            arguments: { task: "Long work A" },
          },
          {
            id: "spawn-cancel-b",
            name: "spawn_subagent",
            arguments: { task: "Long work B" },
          },
        ],
        { usage: { inputTokens: 10, outputTokens: 2 } },
      ),
    );
    const hanging = () =>
      hangingStream(["working"], () => {
        started += 1;
      });
    harness.gateway.enqueue(async function* (request) {
      signals.push(request.signal!);
      yield* hanging()(request);
    });
    harness.gateway.enqueue(async function* (request) {
      signals.push(request.signal!);
      yield* hanging()(request);
    });

    const sent = await sendMessage(harness, "Cancel both sub-agents");
    await waitUntil(() => (started === 2 ? started : null));

    const cancel = await fetch(
      `${harness.server.url}/api/runs/${sent.run.id}/cancel`,
      { method: "POST", headers: { cookie: harness.cookie } },
    );
    expect(cancel.status).toBe(200);
    await waitForStatus(harness, sent.run.id, "cancelled");
    await waitUntil(async () => {
      const detail = await getDetail(harness!, sent.run.id);
      return detail.subagents.length === 2 &&
        detail.subagents.every((agent) => agent.status === "cancelled")
        ? detail
        : null;
    });
    expect(signals).toHaveLength(2);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    const state = await getState(harness);
    expect(state.activeRun).toBeNull();
  });

  it("keeps a parallel sibling waiting through another sub-agent's approval instead of dropping its pending tool call", async () => {
    const email: EmailToolRecorder = { calls: [] };
    const probe = { calls: [] as Array<Record<string, unknown>> };
    const probeDeferred = deferred();
    harness = await createHarness(temp, {
      tools: [
        createGmailTool(email),
        createCustomTool({
          name: "probe_workspace",
          target: "sandbox",
          execute: async (params) => {
            probe.calls.push(params);
            return { ok: true };
          },
        }),
      ],
    });
    harness.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "spawn-approval-a",
            name: "spawn_subagent",
            arguments: { task: "Send the summary email" },
          },
          {
            id: "spawn-approval-b",
            name: "spawn_subagent",
            arguments: { task: "Probe the workspace" },
          },
        ],
        { usage: { inputTokens: 10, outputTokens: 2 } },
      ),
    );
    harness.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "sub-email",
            name: "gmail_send_email",
            arguments: {
              to: "owner@example.com",
              subject: "Summary",
              body: "All good.",
            },
          },
        ],
        { usage: { inputTokens: 20, outputTokens: 4 } },
      ),
    );
    harness.gateway.enqueue(async function* (request) {
      await waitWithAbort(probeDeferred.promise, request.signal);
      yield {
        type: "tool-call" as const,
        toolCallId: "sub-probe",
        toolName: "probe_workspace",
        input: { path: "notes" },
      };
      yield {
        type: "done" as const,
        usage: { inputTokens: 20, outputTokens: 4 },
        finishReason: "tool-calls",
      };
    });
    harness.gateway.enqueue(streamText(["Sub-agent finished."]));
    harness.gateway.enqueue(streamText(["Sub-agent finished."]));
    harness.gateway.enqueue(streamText(["All sub-agents done."]));

    const sent = await sendMessage(harness, "Run two sub-agents with approval");
    const waiting = await waitUntil(async () => {
      const run = await getRun(harness!, sent.run.id);
      const state = await getState(harness!);
      return run.status === "waiting_approval" &&
        state.approvals.some((approval) => approval.status === "pending")
        ? { run, state }
        : null;
    });
    expect(harness.gateway.requests).toHaveLength(3);
    probeDeferred.resolve();
    // Give the sibling sub-agent time to attempt its tool call while the run
    // is waiting_approval; it must wait rather than drop the pending call.
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(probe.calls).toHaveLength(0);
    expect(harness.gateway.requests).toHaveLength(3);
    expect(email.calls).toHaveLength(0);

    const approval = waiting.state.approvals[0]!;
    const decision = await fetch(
      `${harness.server.url}/api/approvals/${approval.id}/decision`,
      {
        method: "POST",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "approve" }),
      },
    );
    expect(decision.status).toBe(200);
    await waitForStatus(harness, sent.run.id, "completed");
    expect(email.calls).toHaveLength(1);
    expect(probe.calls).toHaveLength(1);
    const detail = await getDetail(harness, sent.run.id);
    expect(detail.subagents.map((agent) => agent.status)).toEqual([
      "completed",
      "completed",
    ]);
    const probeStep = detail.subagents[1]?.steps.find(
      (step) => step.toolName === "probe_workspace",
    );
    expect(probeStep?.status).toBe("completed");
  });

  it("scopes Sub-agent tools to a focused execution subset and excludes top-level mutations", async () => {
    harness = await createHarness(temp, {
      tools: [
        createCustomTool({ name: "custom_sandbox_probe", target: "sandbox" }),
        createCustomTool({
          name: "custom_system_mutator",
          target: "system_file",
          access: "write",
        }),
      ],
    });
    harness.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "spawn-scope",
            name: "spawn_subagent",
            arguments: { task: "Inspect workspace" },
          },
        ],
        { usage: { inputTokens: 10, outputTokens: 2 } },
      ),
    );
    harness.gateway.enqueue(streamText(["Inspected."]));
    harness.gateway.enqueue(streamText(["Done."]));

    const sent = await sendMessage(harness, "Inspect with a sub-agent");
    await waitForStatus(harness, sent.run.id, "completed");
    expect(harness.gateway.requests).toHaveLength(3);
    const subagentRequest = harness.gateway.requests[1]!;
    const names = new Set(
      (subagentRequest.tools ?? []).map((tool) => tool.name),
    );
    for (const allowed of [
      "sandbox_read_file",
      "sandbox_run_command",
      "web_search",
      "web_fetch",
      "gmail_list_messages",
      "memory_search",
      "list_system_files",
      "read_system_file",
      "list_threads",
      "list_goals",
      "list_artifacts",
      "read_artifact",
      "publish_artifact",
      "custom_sandbox_probe",
    ]) {
      expect(names.has(allowed)).toBe(true);
    }
    for (const denied of [
      "spawn_subagent",
      "present_options",
      "memory_save",
      "memory_forget",
      "update_system_file",
      "create_goal",
      "update_goal",
      "delete_goal",
      "create_side_chat",
      "post_to_thread",
      "update_thread",
      "publish_feed_post",
      "create_idea",
      "routine_create",
      "create_reminder",
      "custom_system_mutator",
    ]) {
      expect(names.has(denied)).toBe(false);
    }
  });
});
