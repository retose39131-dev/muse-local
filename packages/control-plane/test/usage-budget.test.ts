import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type {
  BudgetSettingsResponse,
  MainChatStateResponse,
  MemorySettingsResponse,
  RunDto,
  SendMessageResponse,
  UsageOverviewResponse,
  UsageRecordListResponse,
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
import { ScriptedLlmGateway, streamText, toolCallStream } from "./scripted-gateway.js";
import { createFakeClock } from "./sentinel-helpers.js";

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  gateway: ScriptedLlmGateway;
  clock: ReturnType<typeof createFakeClock>;
}

function createEchoTool(): AgentTool {
  return {
    name: "custom_echo",
    description: "Echo text for budget tests",
    paramsSchema: z.object({ text: z.string().min(1) }),
    buildAction(params) {
      return {
        kind: "tool",
        target: "sandbox",
        method: "echo",
        params,
      };
    },
    async execute(params) {
      return { echoed: params.text };
    },
  };
}

async function createHarness(
  temp: TempDir,
  options: {
    start?: string;
    autoExtract?: boolean;
    tools?: AgentTool[];
  } = {},
): Promise<Harness> {
  const clock = createFakeClock(options.start ?? "2026-03-15T10:00:00.000Z");
  const gateway = new ScriptedLlmGateway();
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    llmGateway: gateway,
    approvalSweepIntervalMs: 0,
    tools: options.tools,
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
    autoExtract: options.autoExtract ?? false,
  });

  return { cp, server, cookie, gateway, clock };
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

async function updateBudgets(
  harness: Harness,
  body: Record<string, number>,
): Promise<BudgetSettingsResponse> {
  const response = await putJson(
    harness.server.url,
    harness.cookie,
    "/api/usage/budgets",
    body,
  );
  return readJson<BudgetSettingsResponse>(response);
}

async function getOverview(harness: Harness): Promise<UsageOverviewResponse> {
  const response = await fetch(`${harness.server.url}/api/usage/overview`, {
    headers: { cookie: harness.cookie },
  });
  expect(response.status).toBe(200);
  return readJson<UsageOverviewResponse>(response);
}

async function listUsageRecords(
  harness: Harness,
  query = "",
): Promise<UsageRecordListResponse["records"]> {
  const response = await fetch(
    `${harness.server.url}/api/usage/records${query}`,
    { headers: { cookie: harness.cookie } },
  );
  expect(response.status).toBe(200);
  return (await readJson<UsageRecordListResponse>(response)).records;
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

async function getLatestRun(harness: Harness, runId: string): Promise<RunDto | null> {
  const response = await fetch(
    `${harness.server.url}/api/runs/${runId}`,
    { headers: { cookie: harness.cookie } },
  );
  if (!response.ok) return null;
  return readJson<RunDto>(response);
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
    const run = await getLatestRun(harness, runId);
    return run?.status === status ? run : null;
  });
}

async function sendAndComplete(
  harness: Harness,
  content: string,
): Promise<SendMessageResponse> {
  const response = await sendMessage(harness, content);
  await waitForRunStatus(harness, response.run.id, "completed");
  return response;
}

async function relaxBudget(
  harness: Harness,
  runId: string,
  body: Record<string, number> = {},
): Promise<Response> {
  return fetch(
    `${harness.server.url}/api/runs/${runId}/budget/relax`,
    {
      method: "POST",
      headers: { cookie: harness.cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
}

describe("Token usage accounting and budget hard limits", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("usage-budget");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("records reasoning, embedding and memory calls with attribution and aggregates by day, model, role and Thread", async () => {
    harness = await createHarness(temp, { autoExtract: true });
    await putJson(
      harness.server.url,
      harness.cookie,
      "/api/settings/models/providers/openai",
      { apiKey: "sk-openai-test-key-9876" },
    );
    await putJson(
      harness.server.url,
      harness.cookie,
      "/api/settings/models/routes/memory",
      { provider: "anthropic", model: "claude-haiku-4-5" },
    );
    const memorySettings = await putJson(
      harness.server.url,
      harness.cookie,
      "/api/settings/memory",
      {
        autoExtract: true,
        embeddingProvider: "openai",
        embeddingModel: "text-embedding-3-small",
      },
    );
    expect(
      (await readJson<MemorySettingsResponse>(memorySettings)).embedding.configured,
    ).toBe(true);
    harness.gateway.setEmbedHandler(() => ({
      embedding: [1, 0],
      usage: { inputTokens: 100, outputTokens: 0 },
    }));
    harness.gateway.enqueue(
      streamText(["Done."], { usage: { inputTokens: 100, outputTokens: 50 } }),
    );
    harness.gateway.enqueueMemory(
      streamText(["[]"], { usage: { inputTokens: 30, outputTokens: 7 } }),
    );

    const sent = await sendAndComplete(harness, "Plan my reading list");
    await harness.cp.memory.waitForIdle();

    const records = await listUsageRecords(harness);
    expect(records).toHaveLength(3);
    const reasoning = records.find((record) => record.role === "reasoning");
    expect(reasoning).toMatchObject({
      provider: "anthropic",
      model: "claude-sonnet-4-5",
      threadId: "main",
      runId: sent.run.id,
      routineId: null,
      inputTokens: 100,
      outputTokens: 50,
    });
    expect(reasoning?.costUsd).toBeCloseTo(0.00105, 9);

    const embedding = records.find((record) => record.role === "embedding");
    expect(embedding).toMatchObject({
      provider: "openai",
      model: "text-embedding-3-small",
      threadId: "main",
      runId: sent.run.id,
      inputTokens: 100,
      outputTokens: 0,
    });
    expect(embedding?.costUsd).toBeCloseTo(0.000002, 9);

    const memory = records.find((record) => record.role === "memory");
    expect(memory).toMatchObject({
      provider: "anthropic",
      model: "claude-haiku-4-5",
      threadId: "main",
      runId: sent.run.id,
      inputTokens: 30,
      outputTokens: 7,
    });
    expect(memory?.costUsd).toBeCloseTo(0.000065, 9);

    const filtered = await listUsageRecords(harness, "?role=memory");
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.role).toBe("memory");

    const overview = await getOverview(harness);
    expect(overview.totals).toMatchObject({
      inputTokens: 230,
      outputTokens: 57,
      calls: 3,
    });
    expect(overview.totals.costUsd).toBeCloseTo(0.001117, 9);
    expect(overview.today.date).toBe("2026-03-15");
    expect(overview.today.calls).toBe(3);
    expect(overview.today.costUsd).toBeCloseTo(0.001117, 9);
    expect(overview.month.month).toBe("2026-03");
    expect(overview.month.costUsd).toBeCloseTo(0.001117, 9);
    expect(overview.today.limitUsd).toBe(25);
    expect(overview.today.exceeded).toBe(false);

    expect(overview.byDay).toEqual([
      expect.objectContaining({
        date: "2026-03-15",
        inputTokens: 230,
        outputTokens: 57,
        calls: 3,
      }),
    ]);
    expect(overview.byRole.map((row) => row.role).sort()).toEqual([
      "embedding",
      "memory",
      "reasoning",
    ]);
    expect(overview.byModel).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          provider: "anthropic",
          model: "claude-sonnet-4-5",
          inputTokens: 100,
          outputTokens: 50,
          calls: 1,
        }),
        expect.objectContaining({
          provider: "openai",
          model: "text-embedding-3-small",
          inputTokens: 100,
          outputTokens: 0,
          calls: 1,
        }),
      ]),
    );
    expect(overview.byThread).toEqual([
      expect.objectContaining({
        threadId: "main",
        threadTitle: "Main Chat",
        inputTokens: 230,
        outputTokens: 57,
        calls: 3,
      }),
    ]);
    expect(overview.byRoutine).toEqual([]);
  });

  it("stops the next model call at the per-Run step ceiling with budget_exceeded and resumes after an Owner relax", async () => {
    harness = await createHarness(temp, { tools: [createEchoTool()] });
    await updateBudgets(harness, { maxStepsPerRun: 1 });
    harness.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "call-1",
            name: "custom_echo",
            arguments: { text: "hello" },
          },
        ],
        { usage: { inputTokens: 10, outputTokens: 5 } },
      ),
    );
    harness.gateway.enqueue(
      streamText(["All done."], { usage: { inputTokens: 10, outputTokens: 5 } }),
    );

    const sent = await sendMessage(harness, "Use the echo tool");
    const exceeded = await waitForRunStatus(harness, sent.run.id, "budget_exceeded");
    expect(exceeded.error).toMatch(/step/i);
    expect(harness.gateway.requests).toHaveLength(1);

    const response = await relaxBudget(harness, sent.run.id);
    expect(response.status).toBe(200);
    const relaxed = await readJson<RunDto>(response);
    expect(relaxed.status).not.toBe("budget_exceeded");

    const completed = await waitForRunStatus(harness, sent.run.id, "completed");
    expect(completed.inputTokens).toBe(20);
    expect(completed.outputTokens).toBe(10);
    expect(harness.gateway.requests).toHaveLength(2);
    expect(
      harness.gateway.requests[1]?.messages.some(
        (message) => message.role === "tool" && message.content.includes("hello"),
      ),
    ).toBe(true);
    expect(
      completed.steps.filter((step) => step.kind === "model"),
    ).toHaveLength(2);
  });

  it("enforces the per-Run cost ceiling and allows an explicit temporary override to finish", async () => {
    harness = await createHarness(temp, { tools: [createEchoTool()] });
    await updateBudgets(harness, {
      maxCostPerRunUsd: 0.001,
      dailyBudgetUsd: 100,
      monthlyBudgetUsd: 100,
    });
    harness.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "call-cost-1",
            name: "custom_echo",
            arguments: { text: "cost" },
          },
        ],
        { usage: { inputTokens: 100, outputTokens: 50 } },
      ),
    );
    harness.gateway.enqueue(
      streamText(["Finished."], { usage: { inputTokens: 10, outputTokens: 5 } }),
    );

    const sent = await sendMessage(harness, "Run a costly tool");
    const exceeded = await waitForRunStatus(harness, sent.run.id, "budget_exceeded");
    expect(exceeded.error).toMatch(/cost/i);
    expect(harness.gateway.requests).toHaveLength(1);

    const response = await relaxBudget(harness, sent.run.id, {
      maxCostPerRunUsd: 0.002,
    });
    expect(response.status).toBe(200);
    const completed = await waitForRunStatus(harness, sent.run.id, "completed");
    expect(completed.status).toBe("completed");
    expect(harness.gateway.requests).toHaveLength(2);
    expect(harness.gateway.requests[1]?.messages.at(-1)).toMatchObject({
      role: "tool",
    });
  });

  it("halts model calls at the daily ceiling, resumes the Run with a temporary override, keeps enforcing the global ceiling and resets on the next UTC day", async () => {
    harness = await createHarness(temp);
    await updateBudgets(harness, {
      dailyBudgetUsd: 0.002,
      monthlyBudgetUsd: 100,
      maxCostPerRunUsd: 100,
    });
    harness.gateway.enqueue(
      streamText(["Day one A"], { usage: { inputTokens: 100, outputTokens: 50 } }),
    );
    harness.gateway.enqueue(
      streamText(["Day one B"], { usage: { inputTokens: 100, outputTokens: 50 } }),
    );

    await sendAndComplete(harness, "First spend");
    await sendAndComplete(harness, "Second spend");
    expect(harness.gateway.requests).toHaveLength(2);

    const blocked = await sendMessage(harness, "Should be blocked");
    const exceeded = await waitForRunStatus(harness, blocked.run.id, "budget_exceeded");
    expect(exceeded.error).toMatch(/daily/i);
    expect(harness.gateway.requests).toHaveLength(2);

    const relaxResponse = await relaxBudget(harness, blocked.run.id);
    expect(relaxResponse.status).toBe(200);
    await waitForRunStatus(harness, blocked.run.id, "completed");
    expect(harness.gateway.requests).toHaveLength(3);

    const blockedAgain = await sendMessage(harness, "Still over global daily");
    const exceededAgain = await waitForRunStatus(
      harness,
      blockedAgain.run.id,
      "budget_exceeded",
    );
    expect(exceededAgain.error).toMatch(/daily/i);
    expect(harness.gateway.requests).toHaveLength(3);

    const dayOneOverview = await getOverview(harness);
    expect(dayOneOverview.today.exceeded).toBe(true);
    expect(dayOneOverview.today.costUsd).toBeGreaterThan(0.002);

    harness.clock.set("2026-03-16T00:00:01.000Z");
    harness.gateway.enqueue(
      streamText(["Fresh day"], { usage: { inputTokens: 10, outputTokens: 5 } }),
    );
    await sendAndComplete(harness, "New day request");
    expect(harness.gateway.requests).toHaveLength(4);

    const dayTwoOverview = await getOverview(harness);
    expect(dayTwoOverview.today.date).toBe("2026-03-16");
    expect(dayTwoOverview.today.costUsd).toBeCloseTo(0.000105, 9);
    expect(dayTwoOverview.today.calls).toBe(1);
    expect(dayTwoOverview.today.exceeded).toBe(false);
    expect(dayTwoOverview.byDay.map((row) => row.date)).toEqual([
      "2026-03-16",
      "2026-03-15",
    ]);
  });

  it("tracks monthly spend across a Clock month boundary and resumes once the month rolls over", async () => {
    harness = await createHarness(temp, { start: "2026-01-31T23:50:00.000Z" });
    await updateBudgets(harness, {
      monthlyBudgetUsd: 0.002,
      dailyBudgetUsd: 100,
      maxCostPerRunUsd: 100,
    });
    harness.gateway.enqueue(
      streamText(["January A"], { usage: { inputTokens: 100, outputTokens: 50 } }),
    );
    harness.gateway.enqueue(
      streamText(["January B"], { usage: { inputTokens: 100, outputTokens: 50 } }),
    );

    await sendAndComplete(harness, "January spend one");
    await sendAndComplete(harness, "January spend two");
    expect(harness.gateway.requests).toHaveLength(2);

    const blocked = await sendMessage(harness, "Monthly ceiling");
    const exceeded = await waitForRunStatus(harness, blocked.run.id, "budget_exceeded");
    expect(exceeded.error).toMatch(/monthly/i);
    expect(harness.gateway.requests).toHaveLength(2);

    const januaryOverview = await getOverview(harness);
    expect(januaryOverview.month.month).toBe("2026-01");
    expect(januaryOverview.month.exceeded).toBe(true);
    expect(januaryOverview.month.costUsd).toBeCloseTo(0.0021, 9);

    harness.clock.set("2026-02-01T00:05:00.000Z");
    harness.gateway.enqueue(
      streamText(["February"], { usage: { inputTokens: 10, outputTokens: 5 } }),
    );
    await sendAndComplete(harness, "February request");
    expect(harness.gateway.requests).toHaveLength(3);

    const februaryOverview = await getOverview(harness);
    expect(februaryOverview.month.month).toBe("2026-02");
    expect(februaryOverview.month.costUsd).toBeCloseTo(0.000105, 9);
    expect(februaryOverview.month.calls).toBe(1);
    expect(februaryOverview.month.exceeded).toBe(false);
    expect(februaryOverview.byDay.map((row) => row.date)).toEqual([
      "2026-02-01",
      "2026-01-31",
    ]);
  });
});
