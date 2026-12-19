import http from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  HeartbeatSettingsDto,
  NotificationSettingsResponse,
  RoutineListResponse,
  RoutineResponse,
  RunDto,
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
  toolCallStream,
} from "./scripted-gateway.js";
import { createFakeClock, type FakeClock } from "./sentinel-helpers.js";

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

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  gateway: ScriptedLlmGateway;
  clock: FakeClock;
}

async function createHarness(
  temp: TempDir,
  options: {
    start?: string;
    gateway?: ScriptedLlmGateway;
    clock?: FakeClock;
    configureModel?: boolean;
    heartbeatIntervalMs?: number;
  } = {},
): Promise<Harness> {
  const clock =
    options.clock ?? createFakeClock(options.start ?? "2026-03-15T00:30:00.000Z");
  const gateway = options.gateway ?? new ScriptedLlmGateway();
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    clock: clock.clock,
    llmGateway: gateway,
    approvalSweepIntervalMs: 0,
    routineSweepIntervalMs: 0,
    heartbeatSweepIntervalMs: 0,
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
      body: { apiKey: "sk-ant-ticket33-4321" },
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

function webhookEvents(receiver: WebhookReceiver): Array<Record<string, unknown>> {
  return receiver.requests.flatMap((request) => {
    try {
      const parsed = JSON.parse(request.body) as unknown;
      return parsed && typeof parsed === "object"
        ? [parsed as Record<string, unknown>]
        : [];
    } catch {
      return [];
    }
  });
}

describe("Ticket 33 proactive reminders, Owner timezone and Heartbeat persistence", () => {
  let temp: TempDir;
  let harness: Harness | null = null;
  const receivers: WebhookReceiver[] = [];

  beforeEach(async () => {
    temp = await createTempDir("ticket33");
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

  it("stores Owner timezone settings and evaluates Routine Cron in the configured timezone", async () => {
    harness = await createHarness(temp, {
      start: "2026-03-15T00:30:00.000Z",
    });
    const initial = await apiJson<{ timezone: string }>(
      harness.server.url,
      harness.cookie,
      "/api/settings/owner",
    );
    expect(initial.status).toBe(200);
    expect(initial.body.timezone).toBe("Asia/Shanghai");

    // 00:30Z is 08:30 in Asia/Shanghai, so 09:00 local is 01:00Z the same day.
    const created = await apiJson<RoutineResponse>(
      harness.server.url,
      harness.cookie,
      "/api/routines",
      {
        method: "POST",
        body: {
          name: "Morning brief",
          cronExpression: "0 9 * * *",
          instruction: "Brief me.",
        },
      },
    );
    expect(created.status).toBe(201);
    expect(created.body.routine.nextRunAt).toBe(
      "2026-03-15T01:00:00.000Z",
    );

    const invalid = await apiJson<unknown>(
      harness.server.url,
      harness.cookie,
      "/api/settings/owner",
      { method: "PUT", body: { timezone: "Not/A_Zone" } },
    );
    expect(invalid.status).toBe(400);

    const updated = await apiJson<{ timezone: string }>(
      harness.server.url,
      harness.cookie,
      "/api/settings/owner",
      { method: "PUT", body: { timezone: "America/New_York" } },
    );
    expect(updated.status).toBe(200);
    expect(updated.body.timezone).toBe("America/New_York");

    // Changing Owner timezone reschedules enabled Cron Routines: 09:00 EDT is
    // 13:00Z on 2026-03-15.
    const rescheduled = await apiJson<RoutineResponse>(
      harness.server.url,
      harness.cookie,
      `/api/routines/${created.body.routine.id}`,
    );
    expect(rescheduled.body.routine.nextRunAt).toBe(
      "2026-03-15T13:00:00.000Z",
    );

    const explicitZone = await apiJson<RoutineResponse>(
      harness.server.url,
      harness.cookie,
      "/api/routines",
      {
        method: "POST",
        body: {
          name: "Tokyo sync",
          cronExpression: "0 9 * * *",
          instruction: "Sync notes.",
          timezone: "Asia/Tokyo",
        },
      },
    );
    expect(explicitZone.status).toBe(201);
    // 00:30Z is 09:30 JST; next 09:00 JST is on March 16 at 00:00Z.
    expect(explicitZone.body.routine).toMatchObject({
      timezone: "Asia/Tokyo",
      nextRunAt: "2026-03-16T00:00:00.000Z",
    });

    // Timezone-less local wall times are resolved in the Owner timezone.
    const localReminder = await apiJson<RoutineResponse>(
      harness.server.url,
      harness.cookie,
      "/api/routines",
      {
        method: "POST",
        body: {
          name: "Local wall time reminder",
          runAt: "2026-03-16T08:30",
          instruction: "Remind me at 08:30 New York time.",
        },
      },
    );
    expect(localReminder.status).toBe(201);
    expect(localReminder.body.routine.runAt).toBe(
      "2026-03-16T12:30:00.000Z",
    );
  });

  it("creates one-shot Reminders via REST and the create_reminder tool, fires once and marks them completed", async () => {
    harness = await createHarness(temp, {
      start: "2026-03-15T07:00:00.000Z",
    });
    const created = await apiJson<RoutineResponse>(
      harness.server.url,
      harness.cookie,
      "/api/routines",
      {
        method: "POST",
        body: {
          name: "Call dentist",
          runAt: "2026-03-15T08:00:00.000Z",
          instruction: "Remind the Owner to call the dentist.",
        },
      },
    );
    expect(created.status).toBe(201);
    expect(created.body.routine).toMatchObject({
      scheduleType: "once",
      runAt: "2026-03-15T08:00:00.000Z",
      cronExpression: null,
      completedAt: null,
      nextRunAt: "2026-03-15T08:00:00.000Z",
      enabled: true,
    });

    // create_reminder is a first-class built-in tool accepting runAt.
    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "call-create-reminder",
          name: "create_reminder",
          arguments: {
            name: "Water plants",
            runAt: "2026-03-15T09:30:00.000Z",
            instruction: "Remind the Owner to water the plants.",
          },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Reminder scheduled."]));
    const send = await apiJson<SendMessageResponse>(
      harness.server.url,
      harness.cookie,
      "/api/threads/main/messages",
      {
        method: "POST",
        body: { content: "Remind me to water the plants at 9:30." },
      },
    );
    expect(send.status).toBe(201);
    await waitForRun(harness, send.body.run.id, "completed");
    const systemPrompt = harness.gateway.requests
      .flatMap((request) => request.messages)
      .filter((message) => message.role === "system")
      .map((message) => message.content)
      .join("\n");
    expect(systemPrompt).toContain("create_reminder");
    expect(systemPrompt).toContain("Asia/Shanghai");
    const listAfterTool = await apiJson<RoutineListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/routines",
    );
    expect(
      listAfterTool.body.routines.find((routine) => routine.name === "Water plants"),
    ).toMatchObject({
      scheduleType: "once",
      runAt: "2026-03-15T09:30:00.000Z",
    });

    expect(harness.cp.routines.tick()).toEqual([]);
    harness.clock.set("2026-03-15T08:00:00.000Z");
    harness.gateway.enqueue(streamText(["Reminder: call the dentist today."]));
    const triggered = harness.cp.routines.tick();
    expect(triggered).toHaveLength(1);
    expect(triggered[0]).toMatchObject({
      id: created.body.routine.id,
      enabled: false,
      completedAt: "2026-03-15T08:00:00.000Z",
      nextRunAt: null,
    });
    const run = await waitForRun(
      harness,
      triggered[0]!.lastRunId!,
      "completed",
    );
    expect(run.runKind).toBe("routine");

    // A completed one-shot reminder never fires again.
    harness.clock.set("2026-03-15T08:30:00.000Z");
    expect(harness.cp.routines.tick()).toEqual([]);
    const after = await apiJson<RoutineResponse>(
      harness.server.url,
      harness.cookie,
      `/api/routines/${created.body.routine.id}`,
    );
    expect(after.body.routine).toMatchObject({
      enabled: false,
      completedAt: "2026-03-15T08:00:00.000Z",
      nextRunAt: null,
      lastStatus: "completed",
    });
  });

  it("persists Heartbeat enabled/interval/nextCheckAt/lastCheckedAt across restarts, ignores prose and tags Heartbeat runs", async () => {
    harness = await createHarness(temp, {
      start: "2026-06-01T00:00:00.000Z",
      heartbeatIntervalMs: 30 * 60 * 1000,
    });
    const initial = await apiJson<HeartbeatSettingsDto>(
      harness.server.url,
      harness.cookie,
      "/api/heartbeat/settings",
    );
    expect(initial.status).toBe(200);
    expect(initial.body).toMatchObject({
      enabled: true,
      intervalMinutes: 30,
      nextCheckAt: "2026-06-01T00:30:00.000Z",
      lastCheckedAt: null,
    });

    await apiJson(harness.server.url, harness.cookie, "/api/system-files/content", {
      method: "PUT",
      body: {
        path: "HEARTBEAT.md",
        content:
          "# Heartbeat\n\nThis prose is documentation only.\n- [x] Already handled\n- [ ] Check today's inbox\n",
      },
    });
    harness.gateway.enqueue(streamText(["Inbox clear; one item needs review."]));
    harness.clock.advance(31 * 60 * 1000);
    const triggered = harness.cp.heartbeat.tick();
    expect(triggered.triggered).toBe(true);
    expect(triggered.runId).toEqual(expect.any(String));
    const heartbeatRun = await waitForRun(
      harness,
      triggered.runId!,
      "completed",
    );
    expect(heartbeatRun.runKind).toBe("heartbeat");
    const afterRun = await apiJson<HeartbeatSettingsDto>(
      harness.server.url,
      harness.cookie,
      "/api/heartbeat/settings",
    );
    expect(afterRun.body).toMatchObject({
      lastCheckedAt: "2026-06-01T00:31:00.000Z",
      nextCheckAt: "2026-06-01T01:01:00.000Z",
    });

    await apiJson(harness.server.url, harness.cookie, "/api/system-files/content", {
      method: "PUT",
      body: {
        path: "HEARTBEAT.md",
        content:
          "# Heartbeat\n\nOnly explanatory prose.\n<!-- - [ ] hidden -->\n- [x] Done\n",
      },
    });
    harness.clock.advance(31 * 60 * 1000);
    const empty = harness.cp.heartbeat.tick();
    expect(empty).toMatchObject({
      checked: true,
      triggered: false,
      skipped: true,
      reason: "empty",
      runId: null,
    });
    expect(harness.gateway.requests).toHaveLength(1);

    const disabled = await apiJson<HeartbeatSettingsDto>(
      harness.server.url,
      harness.cookie,
      "/api/heartbeat/settings",
      { method: "PUT", body: { enabled: false, intervalMinutes: 60 } },
    );
    expect(disabled.status).toBe(200);
    expect(disabled.body).toMatchObject({
      enabled: false,
      intervalMinutes: 60,
      nextCheckAt: null,
    });
    harness.clock.advance(3 * 60 * 60 * 1000);
    expect(harness.cp.heartbeat.tick()).toMatchObject({
      checked: false,
      triggered: false,
      reason: "disabled",
    });

    const clock = harness.clock;
    await harness.server.close();
    harness.cp.close();
    harness = null;

    harness = await createHarness(temp, {
      clock,
      configureModel: false,
    });
    const restored = await apiJson<HeartbeatSettingsDto>(
      harness.server.url,
      harness.cookie,
      "/api/heartbeat/settings",
    );
    expect(restored.body).toMatchObject({
      enabled: false,
      intervalMinutes: 60,
      nextCheckAt: null,
    });
    expect(restored.body.lastCheckedAt).toBeTruthy();

    const enabled = await apiJson<HeartbeatSettingsDto>(
      harness.server.url,
      harness.cookie,
      "/api/heartbeat/settings",
      { method: "PUT", body: { enabled: true, intervalMinutes: 45 } },
    );
    expect(enabled.body).toMatchObject({
      enabled: true,
      intervalMinutes: 45,
      nextCheckAt: new Date(clock.nowMs() + 45 * 60_000).toISOString(),
    });
  });

  it("suppresses quiet-hours dispatch except urgent approvals, dedups repeated notifications and drops no-action background runs", async () => {
    const receiver = await startWebhookReceiver();
    receivers.push(receiver);
    // 2026-03-15T16:00Z is 00:00 in Asia/Shanghai, inside 23:00-08:00.
    harness = await createHarness(temp, {
      start: "2026-03-15T16:00:00.000Z",
    });
    await apiJson(harness.server.url, harness.cookie, "/api/notifications/webhooks", {
      method: "POST",
      body: { name: "Receiver", url: `${receiver.url}/events` },
    });
    const settings = await apiJson<NotificationSettingsResponse>(
      harness.server.url,
      harness.cookie,
      "/api/notifications/settings",
      {
        method: "PUT",
        body: {
          quietHoursEnabled: true,
          quietStart: "23:00",
          quietEnd: "08:00",
          dedupWindowMinutes: 5,
        },
      },
    );
    expect(settings.status).toBe(200);
    expect(settings.body.settings).toMatchObject({
      quietHoursEnabled: true,
      quietStart: "23:00",
      quietEnd: "08:00",
      dedupWindowMinutes: 5,
    });
    const invalidTime = await apiJson<unknown>(
      harness.server.url,
      harness.cookie,
      "/api/notifications/settings",
      { method: "PUT", body: { quietStart: "25:99" } },
    );
    expect(invalidTime.status).toBe(400);

    await harness.cp.notifications.notifyRunCompleted({
      runId: "run-quiet",
      threadId: "main",
      summary: "Quiet hour summary should not wake the Owner.",
    });
    await harness.cp.notifications.flush();
    expect(
      webhookEvents(receiver).filter((event) => event.event === "run_completed"),
    ).toHaveLength(0);

    const urgent = await harness.cp.notifications.dispatch({
      event: "approval_created",
      title: "Approval needed",
      body: "Approval bypasses quiet hours.",
      threadId: "main",
      runId: "run-approval",
      approvalId: "approval-quiet",
    });
    expect(urgent.sent).toBe(1);
    expect(
      webhookEvents(receiver).some((event) => event.event === "approval_created"),
    ).toBe(true);

    await apiJson(harness.server.url, harness.cookie, "/api/notifications/settings", {
      method: "PUT",
      body: { quietHoursEnabled: false, dedupWindowMinutes: 5 },
    });
    harness.clock.set("2026-03-16T01:00:00.000Z");
    await harness.cp.notifications.notifyRunCompleted({
      runId: "run-dedup-1",
      threadId: "main",
      summary: "Substantive update one.",
    });
    await harness.cp.notifications.notifyRunCompleted({
      runId: "run-dedup-2",
      threadId: "main",
      summary: "Substantive update one.",
    });
    await harness.cp.notifications.flush();
    expect(
      webhookEvents(receiver).filter(
        (event) =>
          event.event === "run_completed" &&
          String(event.body).includes("Substantive update one."),
      ),
    ).toHaveLength(1);

    harness.clock.advance(6 * 60 * 1000);
    await harness.cp.notifications.notifyRunCompleted({
      runId: "run-dedup-3",
      threadId: "main",
      summary: "Substantive update one.",
    });
    await harness.cp.notifications.flush();
    expect(
      webhookEvents(receiver).filter(
        (event) =>
          event.event === "run_completed" &&
          String(event.body).includes("Substantive update one."),
      ),
    ).toHaveLength(2);

    const beforeNoise = webhookEvents(receiver).length;
    await harness.cp.notifications.notifyRunCompleted({
      runId: "run-noop-routine",
      threadId: "main",
      summary: "[NO_ACTION]",
      routineId: "routine-1",
      routineName: "Periodic watch",
      runKind: "routine",
    });
    await harness.cp.notifications.notifyRunCompleted({
      runId: "run-noop-heartbeat",
      threadId: "main",
      summary: "   ",
      runKind: "heartbeat",
    });
    await harness.cp.notifications.notifyRunCompleted({
      runId: "run-noop-findings",
      threadId: "main",
      summary: "No actionable findings.",
      routineId: "routine-2",
      routineName: "Watch B",
      runKind: "routine",
    });
    await harness.cp.notifications.flush();
    expect(webhookEvents(receiver).length).toBe(beforeNoise);

    await harness.cp.notifications.notifyRunCompleted({
      runId: "run-substantive-routine",
      threadId: "main",
      summary: "Found two bills due tomorrow.",
      routineId: "routine-3",
      routineName: "Bills",
      runKind: "routine",
    });
    await harness.cp.notifications.flush();
    expect(webhookEvents(receiver).length).toBe(beforeNoise + 1);
  });
});
