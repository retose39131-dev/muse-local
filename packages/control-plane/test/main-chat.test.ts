import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  MainChatStateResponse,
  RealtimeServerEvent,
  SendMessageResponse,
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
import { connectRealtime, connectRealtimeUnauthorized } from "./ws-helpers.js";

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  gateway: ScriptedLlmGateway;
}

async function createHarness(
  temp: TempDir,
  gateway: ScriptedLlmGateway,
  options: { configureModel?: boolean } = {},
): Promise<Harness> {
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    llmGateway: gateway,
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
        body: JSON.stringify({ apiKey: "sk-ant-test-key-4321" }),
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
  }
  return { cp, server, cookie, gateway };
}

async function sendMessage(
  serverUrl: string,
  cookie: string,
  content: string,
): Promise<Response> {
  return fetch(`${serverUrl}/api/threads/main/messages`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ content }),
  });
}

async function getState(
  serverUrl: string,
  cookie: string,
): Promise<MainChatStateResponse> {
  const response = await fetch(`${serverUrl}/api/threads/main`, {
    headers: { cookie },
  });
  expect(response.status).toBe(200);
  return readJson<MainChatStateResponse>(response);
}

async function waitUntil<T>(
  check: () => Promise<T | null | undefined | false>,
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
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out waiting for condition: ${String(last ?? "")}`);
}

describe("Main Chat Run loop with WebSocket streaming", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("main-chat");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("rejects unauthenticated WebSocket upgrades", async () => {
    const gateway = new ScriptedLlmGateway();
    harness = await createHarness(temp, gateway, { configureModel: false });
    const status = await connectRealtimeUnauthorized(harness.server.url);
    expect(status).toBe(401);
  });

  it("streams a Run over WebSocket and restores full history after reconnecting", async () => {
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(
      streamText(["Hello", " there"], {
        usage: { inputTokens: 11, outputTokens: 5 },
      }),
    );
    gateway.enqueue(
      streamText(["Second", " reply"], {
        usage: { inputTokens: 14, outputTokens: 6 },
      }),
    );
    harness = await createHarness(temp, gateway);
    const socket = await connectRealtime(harness.server.url, harness.cookie);

    try {
      const response = await sendMessage(
        harness.server.url,
        harness.cookie,
        "First question",
      );
      expect(response.status).toBe(201);
      const body = await readJson<SendMessageResponse>(response);
      expect(body.steering).toBe(false);
      expect(body.message.role).toBe("owner");
      expect(body.message.content).toBe("First question");
      expect(body.run.status).toBe("queued");

      const completed = await socket.waitFor(
        (event) =>
          event.type === "run.updated" &&
          event.run.id === body.run.id &&
          event.run.status === "completed",
      );
      expect(completed.type).toBe("run.updated");

      const deltas = socket.events
        .filter(
          (event): event is Extract<RealtimeServerEvent, { type: "thread.message.delta" }> =>
            event.type === "thread.message.delta" &&
            event.runId === body.run.id,
        )
        .map((event) => event.delta)
        .join("");
      expect(deltas).toBe("Hello there");

      const statuses = socket.events
        .filter(
          (event): event is Extract<RealtimeServerEvent, { type: "run.updated" }> =>
            event.type === "run.updated" && event.run.id === body.run.id,
        )
        .map((event) => event.run.status);
      expect(statuses).toContain("running");
      expect(statuses).toContain("completed");

      expect(gateway.requests).toHaveLength(1);
      expect(gateway.requests[0]).toMatchObject({
        role: "reasoning",
        provider: "anthropic",
        model: "claude-sonnet-4-5",
        threadId: "main",
        runId: body.run.id,
        step: 0,
      });
      const firstPromptConversation = gateway.requests[0]?.messages.filter(
        (message) => message.role !== "system",
      );
      expect(firstPromptConversation).toEqual([
        { role: "user", content: "First question" },
      ]);
      expect(
        gateway.requests[0]?.messages.some(
          (message) =>
            message.role === "system" &&
            message.content.includes("memory_save"),
        ),
      ).toBe(true);

      const firstState = await getState(harness.server.url, harness.cookie);
      expect(firstState.activeRun).toBeNull();
      expect(firstState.messages).toHaveLength(2);
      expect(firstState.messages[0]).toMatchObject({
        role: "owner",
        content: "First question",
      });
      expect(firstState.messages[1]).toMatchObject({
        role: "assistant",
        content: "Hello there",
        status: "complete",
      });
      expect(firstState.latestRun).toMatchObject({
        id: body.run.id,
        status: "completed",
        inputTokens: 11,
        outputTokens: 5,
      });
      expect(firstState.latestRun?.steps).toHaveLength(1);
      expect(firstState.latestRun?.steps[0]).toMatchObject({
        kind: "model",
        status: "completed",
        provider: "anthropic",
        model: "claude-sonnet-4-5",
      });

      await socket.close();

      const restored = await getState(harness.server.url, harness.cookie);
      expect(restored.messages).toHaveLength(2);

      const secondSocket = await connectRealtime(
        harness.server.url,
        harness.cookie,
      );
      try {
        const second = await sendMessage(
          harness.server.url,
          harness.cookie,
          "Second question",
        );
        expect(second.status).toBe(201);
        const secondBody = await readJson<SendMessageResponse>(second);
        expect(secondBody.steering).toBe(false);
        await secondSocket.waitFor(
          (event) =>
            event.type === "run.updated" &&
            event.run.id === secondBody.run.id &&
            event.run.status === "completed",
        );
        expect(gateway.requests).toHaveLength(2);
        expect(
          gateway.requests[1]?.messages.filter(
            (message) => message.role !== "system",
          ),
        ).toEqual([
          { role: "user", content: "First question" },
          { role: "assistant", content: "Hello there" },
          { role: "user", content: "Second question" },
        ]);
        const finalState = await getState(harness.server.url, harness.cookie);
        expect(finalState.messages).toHaveLength(4);
        expect(finalState.messages[3]).toMatchObject({
          role: "assistant",
          content: "Second reply",
        });
      } finally {
        await secondSocket.close();
      }
    } finally {
      await socket.close();
    }
  });

  it("resumes live events and reports an in-progress Run when a client reconnects mid-stream", async () => {
    const gateway = new ScriptedLlmGateway();
    const gate = deferred();
    gateway.enqueue(async function* (request) {
      yield { type: "text-delta", text: "Part one " };
      await waitWithAbort(gate.promise, request.signal);
      yield { type: "text-delta", text: "two." };
      yield {
        type: "done",
        usage: { inputTokens: 9, outputTokens: 4 },
        finishReason: "stop",
      };
    });
    harness = await createHarness(temp, gateway);
    const firstSocket = await connectRealtime(harness.server.url, harness.cookie);

    const response = await sendMessage(
      harness.server.url,
      harness.cookie,
      "Long task",
    );
    const body = await readJson<SendMessageResponse>(response);

    await firstSocket.waitFor(
      (event) =>
        event.type === "thread.message.delta" &&
        event.runId === body.run.id &&
        event.delta === "Part one ",
    );
    await firstSocket.close();

    const midState = await getState(harness.server.url, harness.cookie);
    expect(midState.activeRun).toMatchObject({
      id: body.run.id,
      status: "running",
    });
    expect(midState.messages[1]).toMatchObject({
      role: "assistant",
      content: "Part one ",
      status: "streaming",
    });

    const secondSocket = await connectRealtime(
      harness.server.url,
      harness.cookie,
    );
    try {
      gate.resolve();
      await secondSocket.waitFor(
        (event) =>
          event.type === "thread.message.delta" &&
          event.runId === body.run.id &&
          event.delta === "two.",
      );
      await secondSocket.waitFor(
        (event) =>
          event.type === "run.updated" &&
          event.run.id === body.run.id &&
          event.run.status === "completed",
      );
      const finalState = await getState(harness.server.url, harness.cookie);
      expect(finalState.messages[1]).toMatchObject({
        role: "assistant",
        content: "Part one two.",
        status: "complete",
      });
      expect(finalState.activeRun).toBeNull();
    } finally {
      await secondSocket.close();
    }
  });

  it("injects mid-Run steering into the next reasoning step without losing earlier steps", async () => {
    const gateway = new ScriptedLlmGateway();
    const streamStarted = deferred();
    const gate = deferred();
    gateway.enqueue(async function* (request) {
      yield { type: "text-delta", text: "Initial answer." };
      streamStarted.resolve();
      await waitWithAbort(gate.promise, request.signal);
      yield {
        type: "done",
        usage: { inputTokens: 12, outputTokens: 8 },
        finishReason: "stop",
      };
    });
    gateway.enqueue(
      streamText(["Corrected ", "answer."], {
        usage: { inputTokens: 20, outputTokens: 9 },
      }),
    );

    harness = await createHarness(temp, gateway);
    const socket = await connectRealtime(harness.server.url, harness.cookie);

    try {
      const first = await sendMessage(
        harness.server.url,
        harness.cookie,
        "Plan my week",
      );
      expect(first.status).toBe(201);
      const firstBody = await readJson<SendMessageResponse>(first);
      await streamStarted.promise;

      const steeringResponse = await sendMessage(
        harness.server.url,
        harness.cookie,
        "Actually focus on my budget",
      );
      expect(steeringResponse.status).toBe(201);
      const steeringBody =
        await readJson<SendMessageResponse>(steeringResponse);
      expect(steeringBody.steering).toBe(true);
      expect(steeringBody.run.id).toBe(firstBody.run.id);
      expect(steeringBody.run.status).toBe("running");
      expect(steeringBody.message).toMatchObject({
        role: "owner",
        content: "Actually focus on my budget",
      });

      gate.resolve();
      await socket.waitFor(
        (event) =>
          event.type === "run.updated" &&
          event.run.id === firstBody.run.id &&
          event.run.status === "completed",
      );

      expect(gateway.requests).toHaveLength(2);
      expect(
        gateway.requests[1]?.messages.filter(
          (message) => message.role !== "system",
        ),
      ).toEqual([
        { role: "user", content: "Plan my week" },
        { role: "assistant", content: "Initial answer." },
        { role: "user", content: "Actually focus on my budget" },
      ]);

      const state = await getState(harness.server.url, harness.cookie);
      expect(state.messages.map((message) => message.content)).toEqual([
        "Plan my week",
        "Initial answer.",
        "Actually focus on my budget",
        "Corrected answer.",
      ]);
      expect(state.latestRun).toMatchObject({
        id: firstBody.run.id,
        status: "completed",
        inputTokens: 32,
        outputTokens: 17,
      });
      expect(state.latestRun?.steps.map((step) => step.kind)).toEqual([
        "model",
        "steering",
        "model",
      ]);
      expect(
        state.latestRun?.steps
          .filter((step) => step.kind === "model")
          .map((step) => step.status),
      ).toEqual(["completed", "completed"]);
    } finally {
      await socket.close();
    }
  });

  it.each([
    { action: "pause", expectedStatus: "paused" },
    { action: "cancel", expectedStatus: "cancelled" },
  ] as const)(
    "stops further model calls when the Owner chooses $action",
    async ({ action, expectedStatus }) => {
      const gateway = new ScriptedLlmGateway();
      const streamStarted = deferred();
      gateway.enqueue(async function* (request) {
        yield { type: "text-delta", text: "Partial " };
        yield { type: "text-delta", text: "text" };
        streamStarted.resolve();
        await new Promise<void>((_, reject) => {
          if (request.signal?.aborted) {
            reject(new Error("The operation was aborted"));
            return;
          }
          request.signal?.addEventListener(
            "abort",
            () => reject(new Error("The operation was aborted")),
            { once: true },
          );
        });
      });
      gateway.enqueue(streamText(["Should not be called"]));

      harness = await createHarness(temp, gateway);
      const socket = await connectRealtime(harness.server.url, harness.cookie);

      try {
        const response = await sendMessage(
          harness.server.url,
          harness.cookie,
          "Slow task",
        );
        const body = await readJson<SendMessageResponse>(response);
        await streamStarted.promise;

        const stop = await fetch(
          `${harness.server.url}/api/runs/${body.run.id}/${action}`,
          { method: "POST", headers: { cookie: harness.cookie } },
        );
        expect(stop.status).toBe(200);
        const stoppedRun = await readJson<{ status: string }>(stop);
        expect(stoppedRun.status).toBe(expectedStatus);

        await socket.waitFor(
          (event) =>
            event.type === "run.updated" &&
            event.run.id === body.run.id &&
            event.run.status === expectedStatus,
        );
        await socket.waitFor(
          (event) =>
            event.type === "run.step" &&
            event.runId === body.run.id &&
            event.step.kind === "model" &&
            event.step.status === expectedStatus,
        );
        expect(gateway.requests[0]?.signal?.aborted).toBe(true);

        await new Promise((resolve) => setTimeout(resolve, 80));
        expect(gateway.requests).toHaveLength(1);

        const state = await getState(harness.server.url, harness.cookie);
        expect(state.activeRun).toBeNull();
        expect(state.latestRun).toMatchObject({
          id: body.run.id,
          status: expectedStatus,
        });
        expect(state.messages[1]).toMatchObject({
          role: "assistant",
          content: "Partial text",
        });
      } finally {
        await socket.close();
      }
    },
  );

  it("refuses to start a Run before a reasoning model is configured", async () => {
    const gateway = new ScriptedLlmGateway();
    harness = await createHarness(temp, gateway, { configureModel: false });

    const response = await sendMessage(
      harness.server.url,
      harness.cookie,
      "Hello?",
    );
    expect(response.status).toBe(400);
    const body = await readJson<{ error: { code: string } }>(response);
    expect(body.error.code).toBe("MODEL_NOT_CONFIGURED");

    const state = await getState(harness.server.url, harness.cookie);
    expect(state.messages).toHaveLength(0);
    expect(state.activeRun).toBeNull();
    expect(state.latestRun).toBeNull();
    expect(gateway.requests).toHaveLength(0);
  });

  it("marks a Run failed when the model gateway throws", async () => {
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(async function* () {
      yield { type: "text-delta", text: "Partial" };
      throw new Error("upstream provider exploded");
    });
    harness = await createHarness(temp, gateway);
    const socket = await connectRealtime(harness.server.url, harness.cookie);

    try {
      const response = await sendMessage(
        harness.server.url,
        harness.cookie,
        "Trigger failure",
      );
      const body = await readJson<SendMessageResponse>(response);
      const failed = await socket.waitFor(
        (event) =>
          event.type === "run.updated" &&
          event.run.id === body.run.id &&
          event.run.status === "failed",
      );
      expect(failed.type).toBe("run.updated");
      const state = await waitUntil(async () => {
        const current = await getState(harness.server.url, harness.cookie);
        return current.latestRun?.status === "failed" ? current : null;
      });
      expect(state.latestRun?.error).toContain("upstream provider exploded");
      expect(state.latestRun?.steps[0]).toMatchObject({
        kind: "model",
        status: "failed",
      });
      expect(state.messages[1]).toMatchObject({
        role: "assistant",
        status: "failed",
      });
      expect(state.activeRun).toBeNull();
    } finally {
      await socket.close();
    }
  });
});
