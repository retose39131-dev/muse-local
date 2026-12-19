import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type {
  ActivitiesResponse,
  ApprovalListResponse,
  AuditLogListResponse,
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
  streamText,
  toolCallStream,
} from "./scripted-gateway.js";
import {
  createFakeClock,
  createGmailTool,
  type EmailToolRecorder,
  type FakeClock,
} from "./sentinel-helpers.js";
import { connectRealtime } from "./ws-helpers.js";

interface SearchRecorder {
  calls: Array<Record<string, unknown>>;
}

function createSearchTool(recorder: SearchRecorder): AgentTool {
  return {
    name: "vps_search",
    description: "Search VPS offers",
    paramsSchema: z.object({ query: z.string().min(1) }),
    buildAction(params) {
      return {
        kind: "tool",
        target: "sandbox",
        method: "vps_search",
        access: "read",
        params,
      };
    },
    async execute(params) {
      recorder.calls.push(params);
      return {
        offers: [
          { name: "RackNerd", price: "$21.99/year" },
          { name: "CloudCone", price: "$23.99/year" },
        ],
      };
    },
  };
}

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  gateway: ScriptedLlmGateway;
  clock: FakeClock;
  search: SearchRecorder;
  email: EmailToolRecorder;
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
  options: { start?: string } = {},
): Promise<Harness> {
  const clock = createFakeClock(options.start ?? "2026-05-20T08:30:00.000Z");
  const gateway = new ScriptedLlmGateway();
  const search: SearchRecorder = { calls: [] };
  const email: EmailToolRecorder = { calls: [] };
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    llmGateway: gateway,
    approvalSweepIntervalMs: 0,
    tools: [createSearchTool(search), createGmailTool(email)],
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
  return { cp, server, cookie, gateway, clock, search, email };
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

async function getState(harness: Harness): Promise<MainChatStateResponse> {
  const response = await fetch(`${harness.server.url}/api/threads/main`, {
    headers: { cookie: harness.cookie },
  });
  expect(response.status).toBe(200);
  return readJson<MainChatStateResponse>(response);
}

async function getRun(harness: Harness, runId: string): Promise<RunDto> {
  const response = await fetch(
    `${harness.server.url}/api/runs/${runId}`,
    { headers: { cookie: harness.cookie } },
  );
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
  query = "",
): Promise<ActivitiesResponse> {
  const response = await fetch(
    `${harness.server.url}/api/activities${query}`,
    { headers: { cookie: harness.cookie } },
  );
  expect(response.status).toBe(200);
  return readJson<ActivitiesResponse>(response);
}

async function waitUntil<T>(
  check: () => Promise<T | null | undefined | false> | T | null | undefined | false,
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

async function waitForRunStatus(
  harness: Harness,
  runId: string,
  status: RunDto["status"],
): Promise<RunDto> {
  return waitUntil(async () => {
    const run = await getRun(harness, runId);
    return run.status === status ? run : null;
  });
}

describe("Ticket 17 Sub-agents, present_options, token timeline and activities", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("subagents-activities");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("spawns a sub-agent, groups persisted steps with labels and icons, streams restarts, and exposes activity/detail APIs", async () => {
    harness = await createHarness(temp);
    harness.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "spawn-1",
            name: "spawn_subagent",
            arguments: { task: "Compare budget VPS providers" },
          },
        ],
        {
          chunks: ["Checking VPS providers…"],
          usage: { inputTokens: 100, outputTokens: 20 },
        },
      ),
    );
    harness.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "lookup-1",
            name: "vps_search",
            arguments: { query: "cheap vps" },
          },
        ],
        { usage: { inputTokens: 200, outputTokens: 30 } },
      ),
    );
    harness.gateway.enqueue(
      streamText(["Found RackNerd $21.99/year and CloudCone $23.99/year."], {
        usage: { inputTokens: 50, outputTokens: 15 },
      }),
    );
    harness.gateway.enqueue(
      streamText(["Here are the two best VPS options."], {
        usage: { inputTokens: 80, outputTokens: 10 },
      }),
    );

    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      const sent = await sendMessage(harness, "查找更稳便宜的 VPS");
      expect(sent.run.status).toBe("queued");

      await socket.waitFor(
        (event) =>
          event.type === "run.updated" &&
          event.run.id === sent.run.id &&
          event.run.status === "completed",
      );

      expect(harness.gateway.requests).toHaveLength(4);
      const subagentRequest = harness.gateway.requests[1]!;
      expect(subagentRequest.messages[0]?.role).toBe("system");
      expect(subagentRequest.messages[1]).toEqual({
        role: "user",
        content: "Compare budget VPS providers",
      });
      const subagentToolNames = (subagentRequest.tools ?? []).map(
        (tool) => tool.name,
      );
      expect(subagentToolNames).toContain("vps_search");
      expect(subagentToolNames).not.toContain("spawn_subagent");
      expect(subagentToolNames).not.toContain("present_options");

      const resumedMainRequest = harness.gateway.requests[3]!;
      const spawnResult = resumedMainRequest.messages.find(
        (message) =>
          message.role === "tool" && message.toolCallId === "spawn-1",
      );
      expect(spawnResult?.content).toContain(
        "Found RackNerd $21.99/year and CloudCone $23.99/year.",
      );
      expect(spawnResult?.content).toContain('"number":"01"');
      expect(spawnResult?.content).toContain('"subagentIndex":1');

      expect(harness.search.calls).toEqual([{ query: "cheap vps" }]);

      const completed = await waitForRunStatus(harness, sent.run.id, "completed");
      expect(completed).toMatchObject({
        title: "处理：查找更稳便宜的 VPS",
        summary: "Here are the two best VPS options.",
        inputTokens: 430,
        outputTokens: 75,
      });

      const state = await getState(harness);
      expect(state.messages).toHaveLength(3);
      expect(state.messages[1]).toMatchObject({
        role: "assistant",
        content: "Checking VPS providers…",
        inputTokens: 100,
        outputTokens: 20,
        options: [],
      });
      expect(state.messages[2]).toMatchObject({
        role: "assistant",
        content: "Here are the two best VPS options.",
        inputTokens: 430,
        outputTokens: 75,
        options: [],
      });

      const subagentSteps = completed.steps.filter(
        (step) => step.subagentIndex === 1,
      );
      expect(subagentSteps).toHaveLength(3);
      expect(
        subagentSteps.map((step) => ({
          kind: step.kind,
          toolName: step.toolName,
          label: step.subagentLabel,
          iconKind: step.iconKind,
        })),
      ).toEqual([
        {
          kind: "model",
          toolName: null,
          label: "子智能体 01",
          iconKind: "model",
        },
        {
          kind: "tool",
          toolName: "vps_search",
          label: "子智能体 01",
          iconKind: "search",
        },
        {
          kind: "model",
          toolName: null,
          label: "子智能体 01",
          iconKind: "model",
        },
      ]);
      const spawnStep = completed.steps.find(
        (step) => step.toolName === "spawn_subagent",
      );
      expect(spawnStep).toMatchObject({
        subagentIndex: null,
        subagentLabel: null,
        iconKind: "subagent",
        status: "completed",
      });

      const realtimeStep = socket.events.find(
        (event): event is Extract<
          (typeof socket.events)[number],
          { type: "run.step" }
        > =>
          event.type === "run.step" &&
          event.runId === sent.run.id &&
          event.step.subagentIndex === 1 &&
          event.step.toolName === "vps_search",
      );
      expect(realtimeStep?.step).toMatchObject({
        subagentIndex: 1,
        subagentLabel: "子智能体 01",
        iconKind: "search",
      });
      const realtimeSubagent = socket.events.find(
        (event) =>
          event.type === "run.subagent" &&
          event.runId === sent.run.id &&
          event.subagent.status === "completed",
      );
      expect(realtimeSubagent).toBeDefined();
      if (realtimeSubagent?.type === "run.subagent") {
        expect(realtimeSubagent.subagent).toMatchObject({
          index: 1,
          number: "01",
          label: "子智能体 01",
          summary: "Found RackNerd $21.99/year and CloudCone $23.99/year.",
          inputTokens: 250,
          outputTokens: 45,
        });
      }

      const detail = await getDetail(harness, sent.run.id);
      expect(detail).toMatchObject({
        runId: sent.run.id,
        title: "处理：查找更稳便宜的 VPS",
        summary: "Here are the two best VPS options.",
        status: "completed",
        inputTokens: 430,
        outputTokens: 75,
      });
      expect(detail.mainSteps.map((step) => step.toolName)).toEqual([
        null,
        "spawn_subagent",
        null,
      ]);
      expect(detail.mainSteps.every((step) => step.subagentIndex === null)).toBe(
        true,
      );
      expect(detail.mainSteps[1]?.iconKind).toBe("subagent");
      expect(detail.subagents).toHaveLength(1);
      expect(detail.subagents[0]).toMatchObject({
        index: 1,
        number: "01",
        label: "子智能体 01",
        task: "Compare budget VPS providers",
        status: "completed",
        summary: "Found RackNerd $21.99/year and CloudCone $23.99/year.",
        inputTokens: 250,
        outputTokens: 45,
      });
      expect(detail.subagents[0]?.steps).toHaveLength(3);
      expect(detail.subagents[0]?.steps[1]?.toolName).toBe("vps_search");
      expect(detail.subagents[0]?.steps[1]?.iconKind).toBe("search");
      expect(detail.artifacts).toEqual([]);
      expect(detail.browser).not.toBeNull();

      const activities = await getActivities(harness);
      expect(activities.groups).toHaveLength(1);
      expect(activities.groups[0]?.date).toBe("2026-05-20");
      expect(activities.groups[0]?.activities).toHaveLength(1);
      expect(activities.groups[0]?.activities[0]).toMatchObject({
        runId: sent.run.id,
        threadId: "main",
        title: "处理：查找更稳便宜的 VPS",
        summary: "Here are the two best VPS options.",
        status: "completed",
        inputTokens: 430,
        outputTokens: 75,
      });
    } finally {
      await socket.close();
    }
  });

  it("auto-numbers sub-agents 01 and 02 sequentially", async () => {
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
        { usage: { inputTokens: 100, outputTokens: 10 } },
      ),
    );
    harness.gateway.enqueue(
      streamText(["Provider A is reliable."], {
        usage: { inputTokens: 20, outputTokens: 5 },
      }),
    );
    harness.gateway.enqueue(
      streamText(["Provider B is cheap."], {
        usage: { inputTokens: 30, outputTokens: 7 },
      }),
    );
    harness.gateway.enqueue(
      streamText(["Both providers checked."], {
        usage: { inputTokens: 40, outputTokens: 6 },
      }),
    );

    const sent = await sendMessage(harness, "Compare two providers");
    const completed = await waitForRunStatus(harness, sent.run.id, "completed");
    expect(harness.gateway.requests).toHaveLength(4);
    expect(completed.inputTokens).toBe(190);
    expect(completed.outputTokens).toBe(28);

    const detail = await getDetail(harness, sent.run.id);
    expect(
      detail.subagents.map((subagent) => ({
        index: subagent.index,
        number: subagent.number,
        label: subagent.label,
        task: subagent.task,
        summary: subagent.summary,
      })),
    ).toEqual([
      {
        index: 1,
        number: "01",
        label: "子智能体 01",
        task: "Research provider A",
        summary: "Provider A is reliable.",
      },
      {
        index: 2,
        number: "02",
        label: "子智能体 02",
        task: "Research provider B",
        summary: "Provider B is cheap.",
      },
    ]);
    const labels = new Set(
      completed.steps
        .filter((step) => step.subagentIndex !== null)
        .map((step) => `${step.subagentIndex}:${step.subagentLabel}`),
    );
    expect(labels).toEqual(
      new Set(["1:子智能体 01", "2:子智能体 02"]),
    );
  });

  it("enforces sub-agent max depth 1 when a sub-agent tries to spawn another", async () => {
    harness = await createHarness(temp);
    harness.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "spawn-1",
            name: "spawn_subagent",
            arguments: { task: "Investigate deeply" },
          },
        ],
        { usage: { inputTokens: 10, outputTokens: 2 } },
      ),
    );
    harness.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "nested-spawn",
            name: "spawn_subagent",
            arguments: { task: "Nested work should be rejected" },
          },
        ],
        { usage: { inputTokens: 20, outputTokens: 4 } },
      ),
    );
    harness.gateway.enqueue(
      streamText(["Could not delegate further."], {
        usage: { inputTokens: 30, outputTokens: 5 },
      }),
    );
    harness.gateway.enqueue(
      streamText(["Done with depth limit."], {
        usage: { inputTokens: 40, outputTokens: 6 },
      }),
    );

    const sent = await sendMessage(harness, "Try nested sub-agents");
    await waitForRunStatus(harness, sent.run.id, "completed");
    expect(harness.gateway.requests).toHaveLength(4);

    const detail = await getDetail(harness, sent.run.id);
    expect(detail.subagents).toHaveLength(1);
    expect(detail.subagents[0]?.number).toBe("01");
    const rejected = detail.subagents[0]?.steps.find(
      (step) => step.toolName === "spawn_subagent",
    );
    expect(rejected).toMatchObject({
      subagentIndex: 1,
      subagentLabel: "子智能体 01",
      iconKind: "subagent",
      status: "failed",
    });
    expect(rejected?.error).toMatch(/depth limit/i);
  });

  it("persists present_options on the corresponding assistant message and returns it over REST", async () => {
    harness = await createHarness(temp);
    harness.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "options-1",
            name: "present_options",
            arguments: {
              options: [
                {
                  label: "买 RackNerd",
                  sendText: "买 RackNerd 1GB",
                  subtitle: "$21.99/年",
                },
                { label: "等补货", sendText: "等 GreenCloud 补货" },
              ],
            },
          },
        ],
        {
          chunks: ["你选哪个？"],
          usage: { inputTokens: 120, outputTokens: 30 },
        },
      ),
    );
    harness.gateway.enqueue(
      streamText(["等待你的选择。"], {
        usage: { inputTokens: 40, outputTokens: 8 },
      }),
    );

    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      const sent = await sendMessage(harness, "推荐便宜 VPS");
      await waitForRunStatus(harness, sent.run.id, "completed");

      const optionsUpdate = socket.events.find(
        (event) =>
          event.type === "thread.message.updated" &&
          event.message.role === "assistant" &&
          event.message.content === "你选哪个？" &&
          event.message.options.length === 2,
      );
      expect(optionsUpdate).toBeDefined();

      const state = await getState(harness);
      const assistantMessages = state.messages.filter(
        (message) => message.role === "assistant",
      );
      expect(assistantMessages).toHaveLength(2);
      expect(assistantMessages[0]).toMatchObject({
        content: "你选哪个？",
        inputTokens: 120,
        outputTokens: 30,
        options: [
          {
            label: "买 RackNerd",
            sendText: "买 RackNerd 1GB",
            subtitle: "$21.99/年",
          },
          { label: "等补货", sendText: "等 GreenCloud 补货" },
        ],
      });
      expect(assistantMessages[1]).toMatchObject({
        content: "等待你的选择。",
        inputTokens: 160,
        outputTokens: 38,
        options: [],
      });

      const secondRequest = harness.gateway.requests[1]!;
      const toolResult = secondRequest.messages.find(
        (message) =>
          message.role === "tool" && message.toolCallId === "options-1",
      );
      expect(toolResult?.content).toContain("买 RackNerd 1GB");

      harness.gateway.enqueue(
        streamText(["好的，开始下单。"], {
          usage: { inputTokens: 50, outputTokens: 10 },
        }),
      );
      const clicked = await sendMessage(harness, "买 RackNerd 1GB");
      expect(clicked.steering).toBe(false);
      await waitForRunStatus(harness, clicked.run.id, "completed");
      const afterClick = await getState(harness);
      expect(
        afterClick.messages.some(
          (message) =>
            message.role === "owner" && message.content === "买 RackNerd 1GB",
        ),
      ).toBe(true);
    } finally {
      await socket.close();
    }
  });

  it("keeps sub-agent tools under Sentinel Approval and Deny control", async () => {
    harness = await createHarness(temp);
    const emailCall = {
      id: "sub-email-1",
      name: "gmail_send_email",
      arguments: {
        to: "owner@example.com",
        subject: "VPS summary",
        body: "RackNerd is cheapest.",
      },
    };
    harness.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "spawn-mail",
            name: "spawn_subagent",
            arguments: { task: "Email the VPS summary" },
          },
        ],
        { usage: { inputTokens: 10, outputTokens: 2 } },
      ),
    );
    harness.gateway.enqueue(
      toolCallStream([emailCall], {
        usage: { inputTokens: 20, outputTokens: 4 },
      }),
    );
    harness.gateway.enqueue(
      streamText(["Email sent successfully."], {
        usage: { inputTokens: 30, outputTokens: 5 },
      }),
    );
    harness.gateway.enqueue(
      streamText(["All done."], { usage: { inputTokens: 40, outputTokens: 6 } }),
    );

    const sent = await sendMessage(harness, "Send me the VPS summary");
    const waiting = await waitUntil(async () => {
      const state = await getState(harness!);
      const run = await getRun(harness!, sent.run.id);
      return run.status === "waiting_approval" &&
        state.approvals.some((approval) => approval.status === "pending")
        ? { state, run }
        : null;
    });
    expect(harness.email.calls).toHaveLength(0);
    const approval = waiting.state.approvals[0]!;
    expect(approval).toMatchObject({
      runId: sent.run.id,
      toolName: "gmail_send_email",
      status: "pending",
    });
    const waitingSteps = waiting.run.steps.filter(
      (step) => step.subagentIndex === 1,
    );
    expect(
      waitingSteps.some(
        (step) =>
          step.toolName === "gmail_send_email" &&
          step.subagentLabel === "子智能体 01" &&
          step.status === "waiting_approval",
      ),
    ).toBe(true);

    const approvalResponse = await fetch(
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
    expect(approvalResponse.status).toBe(200);
    await waitForRunStatus(harness, sent.run.id, "completed");
    expect(harness.email.calls).toEqual([emailCall.arguments]);

    const detail = await getDetail(harness, sent.run.id);
    expect(detail.subagents[0]?.status).toBe("completed");
    const emailStep = detail.subagents[0]?.steps.find(
      (step) => step.toolName === "gmail_send_email",
    );
    expect(emailStep).toMatchObject({
      status: "completed",
      iconKind: "connector",
      subagentIndex: 1,
      subagentLabel: "子智能体 01",
    });

    const auditResponse = await fetch(
      `${harness.server.url}/api/sentinel/audit`,
      { headers: { cookie: harness.cookie } },
    );
    const audit = await readJson<AuditLogListResponse>(auditResponse);
    expect(audit.entries[0]).toMatchObject({
      runId: sent.run.id,
      toolName: "gmail_send_email",
      decision: "ask",
      approvalId: approval.id,
    });

    const approvalsResponse = await fetch(
      `${harness.server.url}/api/approvals?status=approved`,
      { headers: { cookie: harness.cookie } },
    );
    const approvals = await readJson<ApprovalListResponse>(approvalsResponse);
    expect(approvals.approvals).toHaveLength(1);
  });

  it("stops a sub-agent at the total budget breaker", async () => {
    harness = await createHarness(temp);
    await putJson(
      harness.server.url,
      harness.cookie,
      "/api/usage/budgets",
      { maxStepsPerRun: 1 },
    );
    harness.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "spawn-budget",
            name: "spawn_subagent",
            arguments: { task: "This should exceed budget" },
          },
        ],
        { usage: { inputTokens: 1000, outputTokens: 1000 } },
      ),
    );
    harness.gateway.enqueue(streamText(["Sub-agent should not run"]));

    const sent = await sendMessage(harness, "Run over budget");
    const run = await waitForRunStatus(harness, sent.run.id, "budget_exceeded");
    expect(run.status).toBe("budget_exceeded");
    expect(harness.gateway.requests).toHaveLength(1);

    const detail = await getDetail(harness, sent.run.id);
    expect(detail.subagents).toHaveLength(1);
    expect(detail.subagents[0]?.status).toBe("failed");
    expect(detail.subagents[0]?.summary).toMatch(/step limit/i);
    expect(detail.subagents[0]?.steps).toEqual([]);
  });

  it("groups activities by day newest first using the Clock seam", async () => {
    harness = await createHarness(temp, {
      start: "2026-05-20T23:30:00.000Z",
    });
    harness.gateway.enqueue(
      streamText(["First day answer."], {
        usage: { inputTokens: 10, outputTokens: 3 },
      }),
    );
    harness.gateway.enqueue(
      streamText(["Second day answer."], {
        usage: { inputTokens: 20, outputTokens: 4 },
      }),
    );

    const first = await sendMessage(harness, "First day task");
    await waitForRunStatus(harness, first.run.id, "completed");

    harness.clock.set("2026-05-21T09:00:00.000Z");
    const second = await sendMessage(harness, "Second day task");
    await waitForRunStatus(harness, second.run.id, "completed");

    const activities = await getActivities(harness);
    expect(activities.groups.map((group) => group.date)).toEqual([
      "2026-05-21",
      "2026-05-20",
    ]);
    expect(activities.groups[0]?.activities[0]).toMatchObject({
      runId: second.run.id,
      title: "处理：Second day task",
      summary: "Second day answer.",
    });
    expect(activities.groups[1]?.activities[0]).toMatchObject({
      runId: first.run.id,
      title: "处理：First day task",
      summary: "First day answer.",
    });
  });
});
