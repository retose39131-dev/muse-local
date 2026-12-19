import http from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  RoutineListResponse,
  RoutineResponse,
  RoutineRunResponse,
  RunDto,
  SendMessageResponse,
  UsageRecordListResponse,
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
  streamText,
  toolCallStream,
} from "./scripted-gateway.js";
import { createFakeClock, type FakeClock } from "./sentinel-helpers.js";

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  gateway: ScriptedLlmGateway;
  clock: FakeClock;
}

interface WebhookReceiver {
  url: string;
  requests: Array<{ path: string; body: string }>;
  close: () => Promise<void>;
}

async function startWebhookReceiver(): Promise<WebhookReceiver> {
  const requests: Array<{ path: string; body: string }> = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      requests.push({
        path: req.url ?? "/",
        body: Buffer.concat(chunks).toString("utf8"),
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  const port = await new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Receiver has no port"));
        return;
      }
      resolve(address.port);
    });
  });
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

async function createHarness(
  temp: TempDir,
  options: {
    start?: string;
    gateway?: ScriptedLlmGateway;
    clock?: FakeClock;
    configureModel?: boolean;
    routineSweepIntervalMs?: number;
  } = {},
): Promise<Harness> {
  const clock = options.clock ?? createFakeClock(options.start ?? "2026-03-15T07:30:00.000Z");
  const gateway = options.gateway ?? new ScriptedLlmGateway();
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    llmGateway: gateway,
    approvalSweepIntervalMs: 0,
    routineSweepIntervalMs: options.routineSweepIntervalMs ?? 0,
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  let cookie: string;
  if (setup.status === 201) {
    cookie = sessionCookieFrom(setup);
  } else {
    const login = await fetch(`${server.url}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    expect(login.status).toBe(200);
    cookie = sessionCookieFrom(login);
  }
  if (options.configureModel !== false) {
    await apiJson(server.url, cookie, "/api/settings/models/providers/anthropic", {
      method: "PUT",
      body: { apiKey: "sk-ant-routine-test-4321" },
    });
    await apiJson(server.url, cookie, "/api/settings/models/routes/reasoning", {
      method: "PUT",
      body: { provider: "anthropic", model: "claude-sonnet-4-5" },
    });
  }
  return { cp, server, cookie, gateway, clock };
}

async function apiJson<T>(
  baseUrl: string,
  cookie: string,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<{ status: number; body: T }> {
  const response = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? "GET",
    headers: {
      cookie,
      ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: (text ? JSON.parse(text) : null) as T,
  };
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

async function waitForRun(
  harness: Harness,
  runId: string,
  status: RunDto["status"],
): Promise<RunDto> {
  return waitUntil(async () => {
    const result = await apiJson<RunDto>(
      harness.server.url,
      harness.cookie,
      `/api/runs/${runId}`,
    );
    return result.status === 200 && result.body.status === status
      ? result.body
      : null;
  });
}

async function createRoutine(
  harness: Harness,
  body: Record<string, unknown>,
): Promise<RoutineResponse> {
  const response = await apiJson<RoutineResponse>(
    harness.server.url,
    harness.cookie,
    "/api/routines",
    { method: "POST", body },
  );
  expect(response.status).toBe(201);
  return response.body;
}

async function getRoutine(
  harness: Harness,
  routineId: string,
): Promise<RoutineResponse["routine"]> {
  const response = await apiJson<RoutineResponse>(
    harness.server.url,
    harness.cookie,
    `/api/routines/${routineId}`,
  );
  expect(response.status).toBe(200);
  return response.body.routine;
}

function failingStream(message: string) {
  return async function* (): AsyncIterable<never> {
    throw new Error(message);
  };
}

describe("Routines scheduler, recovery and automatic pause", () => {
  let temp: TempDir;
  let harness: Harness | null = null;
  const receivers: WebhookReceiver[] = [];

  beforeEach(async () => {
    temp = await createTempDir("routines");
  });

  afterEach(async () => {
    await harness?.cp.notifications.flush();
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    while (receivers.length > 0) {
      await receivers.pop()?.close();
    }
    await temp.cleanup();
  });

  it("creates, updates, pauses, resumes and deletes Routines with validated Cron semantics", async () => {
    harness = await createHarness(temp);
    const created = await createRoutine(harness, {
      name: "Morning briefing",
      cronExpression: "0 8 * * *",
      instruction: "Summarize important email and today's calendar.",
      threadId: "main",
      failureThreshold: 2,
    });
    expect(created.routine).toMatchObject({
      name: "Morning briefing",
      cronExpression: "0 8 * * *",
      instruction: "Summarize important email and today's calendar.",
      threadId: "main",
      enabled: true,
      consecutiveFailures: 0,
      failureThreshold: 2,
      pausedReason: null,
      nextRunAt: "2026-03-16T00:00:00.000Z",
    });

    const list = await apiJson<RoutineListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/routines",
    );
    expect(list.body.routines).toHaveLength(1);

    const invalid = await apiJson<unknown>(
      harness.server.url,
      harness.cookie,
      "/api/routines",
      {
        method: "POST",
        body: {
          name: "Bad cron",
          cronExpression: "not a cron",
          instruction: "Do something",
        },
      },
    );
    expect(invalid.status).toBe(400);

    const paused = await apiJson<RoutineResponse>(
      harness.server.url,
      harness.cookie,
      `/api/routines/${created.routine.id}/pause`,
      { method: "POST" },
    );
    expect(paused.body.routine).toMatchObject({
      enabled: false,
      pausedReason: "owner",
    });

    const updated = await apiJson<RoutineResponse>(
      harness.server.url,
      harness.cookie,
      `/api/routines/${created.routine.id}`,
      {
        method: "PUT",
        body: { name: "Evening briefing", cronExpression: "30 19 * * *" },
      },
    );
    expect(updated.body.routine).toMatchObject({
      name: "Evening briefing",
      cronExpression: "30 19 * * *",
      enabled: false,
    });

    const resumed = await apiJson<RoutineResponse>(
      harness.server.url,
      harness.cookie,
      `/api/routines/${created.routine.id}/enable`,
      { method: "POST" },
    );
    expect(resumed.body.routine).toMatchObject({
      enabled: true,
      pausedReason: null,
      nextRunAt: "2026-03-15T11:30:00.000Z",
    });

    const deleted = await apiJson<null>(
      harness.server.url,
      harness.cookie,
      `/api/routines/${created.routine.id}`,
      { method: "DELETE" },
    );
    expect(deleted.status).toBe(204);
    const after = await apiJson<RoutineListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/routines",
    );
    expect(after.body.routines).toEqual([]);
  });

  it("fires a due Routine via the Clock seam, records an attributed Run and reports results and completion notifications back to the target Thread", async () => {
    const receiver = await startWebhookReceiver();
    receivers.push(receiver);
    harness = await createHarness(temp, {
      start: "2026-03-15T23:59:00.000Z",
    });
    await apiJson(harness.server.url, harness.cookie, "/api/notifications/webhooks", {
      method: "POST",
      body: { name: "Receiver", url: `${receiver.url}/events` },
    });
    const side = await apiJson<{ thread: { id: string } }>(
      harness.server.url,
      harness.cookie,
      "/api/threads",
      { method: "POST", body: { title: "Routine target" } },
    );
    const targetThreadId = side.body.thread.id;
    const { routine } = await createRoutine(harness, {
      name: "Inbox summary",
      cronExpression: "0 8 * * *",
      instruction: "Summarize the unread inbox and calendar.",
      threadId: targetThreadId,
    });
    harness.gateway.enqueue(
      streamText(["Today: ", "two important messages."], {
        usage: { inputTokens: 120, outputTokens: 30 },
      }),
    );

    expect(harness.cp.routines.tick()).toEqual([]);
    harness.clock.advance(60_000);
    const triggered = harness.cp.routines.tick();
    expect(triggered).toHaveLength(1);
    expect(triggered[0]?.lastRunId).toBeTruthy();
    const runId = triggered[0]!.lastRunId!;

    const run = await waitForRun(harness, runId, "completed");
    expect(run.routineId).toBe(routine.id);
    expect(run.threadId).toBe(targetThreadId);

    const state = await apiJson<{
      messages: Array<{ role: string; content: string }>;
      latestRun: RunDto;
    }>(
      harness.server.url,
      harness.cookie,
      `/api/threads/${targetThreadId}`,
    );
    expect(state.body.messages.some((m) => m.role === "owner" && m.content.includes("[Routine: Inbox summary]"))).toBe(true);
    expect(state.body.messages.some((m) => m.role === "assistant" && m.content.includes("two important messages"))).toBe(true);
    expect(state.body.latestRun.routineId).toBe(routine.id);

    const usage = await apiJson<UsageRecordListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/usage/records?role=reasoning&runId=" + runId,
    );
    expect(usage.body.records).toHaveLength(1);
    expect(usage.body.records[0]).toMatchObject({
      routineId: routine.id,
      threadId: targetThreadId,
      runId,
      inputTokens: 120,
      outputTokens: 30,
    });

    const afterRun = await getRoutine(harness, routine.id);
    expect(afterRun).toMatchObject({
      enabled: true,
      consecutiveFailures: 0,
      lastStatus: "completed",
      nextRunAt: "2026-03-17T00:00:00.000Z",
    });

    await waitUntil(() => {
      return receiver.requests.some((request) => {
        try {
          const payload = JSON.parse(request.body) as Record<string, unknown>;
          return (
            payload.event === "run_completed" &&
            payload.runId === runId &&
            payload.threadId === targetThreadId &&
            String(payload.body).includes("two important messages")
          );
        } catch {
          return false;
        }
      });
    });

    // "Run now" executes immediately without disturbing nextRunAt.
    harness.gateway.enqueue(streamText(["Manual routine trial."]));
    const manual = await apiJson<RoutineRunResponse>(
      harness.server.url,
      harness.cookie,
      `/api/routines/${routine.id}/run`,
      { method: "POST" },
    );
    expect(manual.status).toBe(201);
    expect(manual.body.runId).toBeTruthy();
    await waitForRun(harness, manual.body.runId, "completed");
    expect((await getRoutine(harness, routine.id)).nextRunAt).toBe(
      "2026-03-17T00:00:00.000Z",
    );
  });

  it("lets the agent create and manage Routines through dialog tools under Sentinel audit", async () => {
    harness = await createHarness(temp);
    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-routine-create",
          name: "routine_create",
          arguments: {
            name: "Weekly price watch",
            cronExpression: "0 9 * * 1",
            instruction: "Check the tracked product price and report changes.",
          },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Routine created."]));
    const send = await apiJson<SendMessageResponse>(
      harness.server.url,
      harness.cookie,
      "/api/threads/main/messages",
      {
        method: "POST",
        body: { content: "Watch the product price every Monday at 9" },
      },
    );
    expect(send.status).toBe(201);
    await waitForRun(harness, send.body.run.id, "completed");
    const list = await apiJson<RoutineListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/routines",
    );
    expect(list.body.routines).toHaveLength(1);
    expect(list.body.routines[0]).toMatchObject({
      name: "Weekly price watch",
      cronExpression: "0 9 * * 1",
      threadId: "main",
    });
  });

  it("recovers enabled schedules after restart without replaying stale triggers or losing the next occurrence", async () => {
    const clock = createFakeClock("2026-03-15T08:00:00.000Z");
    const gateway = new ScriptedLlmGateway();
    harness = await createHarness(temp, { clock, gateway });
    const { routine } = await createRoutine(harness, {
      name: "Daily standup",
      cronExpression: "0 9 * * *",
      instruction: "Prepare standup notes.",
    });
    expect(routine.nextRunAt).toBe("2026-03-16T01:00:00.000Z");

    await harness.server.close();
    harness.cp.close();
    harness = null;

    // Control Plane is down across the 09:00 Asia/Shanghai trigger (01:00Z).
    clock.set("2026-03-16T02:15:00.000Z");
    harness = await createHarness(temp, {
      clock,
      gateway,
      configureModel: false,
    });
    const recovered = await getRoutine(harness, routine.id);
    expect(recovered.enabled).toBe(true);
    expect(recovered.nextRunAt).toBe("2026-03-17T01:00:00.000Z");
    expect(harness.cp.routines.tick()).toEqual([]);
    const listAfterRestart = await apiJson<RoutineListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/routines",
    );
    expect(listAfterRestart.body.routines[0]?.lastRunId).toBeNull();

    gateway.enqueue(streamText(["Standup notes ready."]));
    clock.set("2026-03-17T01:00:00.000Z");
    const triggered = harness.cp.routines.tick();
    expect(triggered).toHaveLength(1);
    expect(triggered[0]?.id).toBe(routine.id);
    await waitForRun(harness, triggered[0]!.lastRunId!, "completed");
  });

  it("auto-pauses a Routine after consecutive failures and pushes an alert notification", async () => {
    const receiver = await startWebhookReceiver();
    receivers.push(receiver);
    harness = await createHarness(temp, {
      start: "2026-03-15T10:00:00.000Z",
    });
    await apiJson(harness.server.url, harness.cookie, "/api/notifications/webhooks", {
      method: "POST",
      body: { name: "Receiver", url: `${receiver.url}/events` },
    });
    const { routine } = await createRoutine(harness, {
      name: "Flaky job",
      cronExpression: "* * * * *",
      instruction: "Try the flaky task.",
      failureThreshold: 2,
    });

    harness.gateway.enqueue(failingStream("provider outage"));
    harness.clock.advance(60_000);
    const first = harness.cp.routines.tick();
    expect(first).toHaveLength(1);
    await waitForRun(harness, first[0]!.lastRunId!, "failed");
    await waitUntil(async () => {
      const current = await getRoutine(harness, routine.id);
      return current.consecutiveFailures === 1 ? current : null;
    });
    let current = await getRoutine(harness, routine.id);
    expect(current.enabled).toBe(true);

    harness.gateway.enqueue(failingStream("provider outage again"));
    harness.clock.advance(60_000);
    const second = harness.cp.routines.tick();
    expect(second).toHaveLength(1);
    await waitForRun(harness, second[0]!.lastRunId!, "failed");
    current = await waitUntil(async () => {
      const next = await getRoutine(harness, routine.id);
      return next.enabled === false ? next : null;
    });
    expect(current).toMatchObject({
      enabled: false,
      consecutiveFailures: 2,
      pausedReason: "consecutive_failures",
      lastStatus: "failed",
    });

    // Paused routines do not trigger on later ticks.
    harness.clock.advance(60_000);
    expect(harness.cp.routines.tick()).toEqual([]);

    await waitUntil(() => {
      return receiver.requests.some((request) => {
        try {
          const payload = JSON.parse(request.body) as Record<string, unknown>;
          return (
            payload.event === "routine_paused" &&
            String(payload.title).includes("Routine paused") &&
            String(payload.body).includes("Flaky job") &&
            String(payload.body).includes("consecutive")
          );
        } catch {
          return false;
        }
      });
    });
  });

  it("pauses every enabled Routine and alerts the Owner when the daily budget hard ceiling is hit", async () => {
    const receiver = await startWebhookReceiver();
    receivers.push(receiver);
    harness = await createHarness(temp, {
      start: "2026-03-15T10:00:00.000Z",
    });
    await apiJson(harness.server.url, harness.cookie, "/api/notifications/webhooks", {
      method: "POST",
      body: { name: "Receiver", url: `${receiver.url}/events` },
    });
    await apiJson(harness.server.url, harness.cookie, "/api/usage/budgets", {
      method: "PUT",
      body: { dailyBudgetUsd: 0 },
    });
    const first = await createRoutine(harness, {
      name: "Budget routine A",
      cronExpression: "* * * * *",
      instruction: "Do budgeted work A.",
    });
    const second = await createRoutine(harness, {
      name: "Budget routine B",
      cronExpression: "0 11 * * *",
      instruction: "Do budgeted work B.",
    });

    harness.clock.advance(60_000);
    const triggered = harness.cp.routines.tick();
    expect(triggered).toHaveLength(1);
    const run = await waitForRun(harness, triggered[0]!.lastRunId!, "budget_exceeded");
    expect(run.routineId).toBe(first.routine.id);

    const pausedA = await waitUntil(async () => {
      const next = await getRoutine(harness, first.routine.id);
      return next.enabled === false ? next : null;
    });
    expect(pausedA).toMatchObject({
      enabled: false,
      pausedReason: "budget_limit",
      lastStatus: "budget_exceeded",
    });
    const pausedB = await waitUntil(async () => {
      const next = await getRoutine(harness, second.routine.id);
      return next.enabled === false ? next : null;
    });
    expect(pausedB).toMatchObject({
      enabled: false,
      pausedReason: "budget_limit",
    });

    await waitUntil(() => {
      return receiver.requests
        .map((request) => {
          try {
            return JSON.parse(request.body) as Record<string, unknown>;
          } catch {
            return null;
          }
        })
        .filter(
          (payload): payload is Record<string, unknown> =>
            payload !== null &&
            payload.event === "routine_paused" &&
            String(payload.body).includes("budget"),
        ).length >= 2;
    });
  });
});
