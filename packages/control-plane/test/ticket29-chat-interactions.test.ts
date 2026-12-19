import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  MainChatStateResponse,
  MessageReactionResponse,
  SelectMessageOptionResponse,
  SendMessageResponse,
  ThreadListResponse,
  ThreadResponse,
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
import { connectRealtime } from "./ws-helpers.js";

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  gateway: ScriptedLlmGateway;
}

async function createHarness(temp: TempDir): Promise<Harness> {
  const gateway = new ScriptedLlmGateway();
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
  for (const [pathName, body] of [
    [
      "/api/settings/models/providers/anthropic",
      { apiKey: "sk-ant-test-key-4321" },
    ],
    [
      "/api/settings/models/routes/reasoning",
      { provider: "anthropic", model: "claude-sonnet-4-5" },
    ],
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
  expect(response.ok, `${init.method ?? "GET"} ${pathName}`).toBe(true);
  return readJson<T>(response);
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
      if (value === 0) return value;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out waiting for condition: ${String(last ?? "")}`);
}

async function getThreadState(
  harness: Harness,
  threadId: string,
): Promise<MainChatStateResponse> {
  return api<MainChatStateResponse>(harness, `/api/threads/${threadId}`);
}

async function sendMessage(
  harness: Harness,
  threadId: string,
  content: string,
  extra: Record<string, unknown> = {},
): Promise<SendMessageResponse> {
  return api<SendMessageResponse>(harness, `/api/threads/${threadId}/messages`, {
    method: "POST",
    body: JSON.stringify({ content, ...extra }),
  });
}

async function waitForCompletedRun(
  harness: Harness,
  threadId: string,
  runId: string,
) {
  return waitUntil(async () => {
    const state = await getThreadState(harness, threadId);
    return state.latestRun?.id === runId && state.latestRun.status === "completed"
      ? state.latestRun
      : null;
  });
}

describe("Ticket 29 chat interactions", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket29-chat");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("persists quick option selection, broadcasts updates and rejects duplicate answers", async () => {
    harness = await createHarness(temp);
    harness.gateway.enqueue(
      toolCallStream(
        [
          {
            id: "options-1",
            name: "present_options",
            arguments: {
              options: [
                { label: "买 RackNerd", sendText: "买 RackNerd 1GB" },
                { label: "等补货", sendText: "等 GreenCloud 补货" },
              ],
            },
          },
        ],
        { chunks: ["你选哪个？"], usage: { inputTokens: 10, outputTokens: 2 } },
      ),
    );
    harness.gateway.enqueue(streamText(["好的，已记录选择。"], { usage: { inputTokens: 10, outputTokens: 2 } }));
    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      const sent = await sendMessage(harness, "main", "推荐 VPS");
      await waitForCompletedRun(harness, "main", sent.run.id);
      const state = await getThreadState(harness, "main");
      const optionMessage = state.messages.find(
        (message) => message.options.length === 2,
      );
      expect(optionMessage).toBeDefined();
      expect(optionMessage?.selectedOption).toBeNull();

      const selectionPath = `/api/threads/main/messages/${optionMessage!.id}/selected-option`;
      const selected = await api<SelectMessageOptionResponse>(
        harness,
        selectionPath,
        {
          method: "POST",
          body: JSON.stringify({ option: "买 RackNerd 1GB" }),
        },
      );
      expect(selected.selected).toBe(true);
      expect(selected.message.selectedOption).toBe("买 RackNerd 1GB");
      expect(selected.message.selectedOptionAt).toBeTruthy();
      await socket.waitFor(
        (event) =>
          event.type === "thread.message.updated" &&
          event.message.id === optionMessage!.id &&
          event.message.selectedOption === "买 RackNerd 1GB",
      );

      await sendMessage(harness, "main", "买 RackNerd 1GB");
      const repeated = await api<SelectMessageOptionResponse>(
        harness,
        selectionPath,
        {
          method: "POST",
          body: JSON.stringify({ option: "等 GreenCloud 补货" }),
        },
      );
      expect(repeated.selected).toBe(false);
      expect(repeated.message.selectedOption).toBe("买 RackNerd 1GB");

      const afterReload = await getThreadState(harness, "main");
      const persisted = afterReload.messages.find(
        (message) => message.id === optionMessage!.id,
      );
      expect(persisted?.selectedOption).toBe("买 RackNerd 1GB");
      expect(
        afterReload.messages.filter(
          (message) =>
            message.role === "owner" && message.content === "买 RackNerd 1GB",
        ),
      ).toHaveLength(1);

      const invalid = await fetch(
        `${harness.server.url}/api/threads/main/messages/${optionMessage!.id}/selected-option`,
        {
          method: "POST",
          headers: { cookie: harness.cookie, "content-type": "application/json" },
          body: JSON.stringify({ option: "not offered" }),
        },
      );
      expect(invalid.status).toBe(400);
    } finally {
      await socket.close();
    }
  });

  it("toggles emoji reactions, broadcasts them and removes reactions with a deleted message", async () => {
    harness = await createHarness(temp);
    harness.gateway.enqueue(streamText(["这是回答。"], { usage: { inputTokens: 5, outputTokens: 2 } }));
    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      const sent = await sendMessage(harness, "main", "你好");
      await waitForCompletedRun(harness, "main", sent.run.id);
      const state = await getThreadState(harness, "main");
      const assistant = state.messages.find((message) => message.role === "assistant")!;
      expect(assistant.reactions).toEqual([]);

      const reactionsPath = `/api/threads/main/messages/${assistant.id}/reactions`;
      const added = await api<MessageReactionResponse>(harness, reactionsPath, {
        method: "POST",
        body: JSON.stringify({ emoji: "👍" }),
      });
      expect(added.message.reactions.map((reaction) => reaction.emoji)).toEqual([
        "👍",
      ]);
      await socket.waitFor(
        (event) =>
          event.type === "message.reaction.updated" &&
          event.messageId === assistant.id &&
          event.reactions.some((reaction) => reaction.emoji === "👍"),
      );

      const reloaded = await getThreadState(harness, "main");
      expect(
        reloaded.messages.find((message) => message.id === assistant.id)?.reactions,
      ).toHaveLength(1);

      const removed = await api<MessageReactionResponse>(
        harness,
        `${reactionsPath}?emoji=${encodeURIComponent("👍")}`,
        { method: "DELETE" },
      );
      expect(removed.message.reactions).toEqual([]);
      await socket.waitFor(
        (event) =>
          event.type === "message.reaction.updated" &&
          event.messageId === assistant.id &&
          event.reactions.length === 0,
      );

      await api<MessageReactionResponse>(harness, reactionsPath, {
        method: "POST",
        body: JSON.stringify({ emoji: "❤️" }),
      });
      const deleteResponse = await fetch(
        `${harness.server.url}/api/threads/main/messages/${assistant.id}`,
        { method: "DELETE", headers: { cookie: harness.cookie } },
      );
      expect(deleteResponse.status).toBe(204);
      await socket.waitFor(
        (event) =>
          event.type === "thread.message.deleted" &&
          event.messageId === assistant.id,
      );
      const afterDelete = await getThreadState(harness, "main");
      expect(
        afterDelete.messages.some((message) => message.id === assistant.id),
      ).toBe(false);
    } finally {
      await socket.close();
    }
  });

  it("stores structured reply quotes and hydrates reply previews", async () => {
    harness = await createHarness(temp);
    harness.gateway.enqueue(
      streamText(["这里是品牌分析结论。"], { usage: { inputTokens: 5, outputTokens: 2 } }),
    );
    harness.gateway.enqueue(
      streamText(["收到，我会按结论继续。"], { usage: { inputTokens: 5, outputTokens: 2 } }),
    );
    const sent = await sendMessage(harness, "main", "分析品牌");
    await waitForCompletedRun(harness, "main", sent.run.id);
    const state = await getThreadState(harness, "main");
    const assistant = state.messages.find((message) => message.role === "assistant")!;

    const reply = await sendMessage(harness, "main", "继续推进", {
      replyToMessageId: assistant.id,
    });
    expect(reply.message.replyToMessageId).toBe(assistant.id);
    expect(reply.message.replyTo).toMatchObject({
      id: assistant.id,
      role: "assistant",
      content: "这里是品牌分析结论。",
    });
    await waitForCompletedRun(harness, "main", reply.run.id);

    const reloaded = await getThreadState(harness, "main");
    const hydrated = reloaded.messages.find(
      (message) => message.content === "继续推进",
    );
    expect(hydrated?.replyTo).toMatchObject({
      id: assistant.id,
      role: "assistant",
    });

    const invalid = await fetch(
      `${harness.server.url}/api/threads/main/messages`,
      {
        method: "POST",
        headers: { cookie: harness.cookie, "content-type": "application/json" },
        body: JSON.stringify({ content: "无效引用", replyToMessageId: 999999 }),
      },
    );
    expect(invalid.status).toBe(400);
  });

  it("computes unread counts per thread, supports server message search and broadcasts mark-read", async () => {
    harness = await createHarness(temp);
    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      const side = await api<ThreadResponse>(harness, "/api/threads", {
        method: "POST",
        body: JSON.stringify({ title: "甜点计划" }),
      });
      harness.gateway.enqueue(
        streamText(["可以试试提拉米苏配方。"], { usage: { inputTokens: 5, outputTokens: 2 } }),
      );
      const sent = await sendMessage(harness, side.thread.id, "推荐甜点");
      await waitForCompletedRun(harness, side.thread.id, sent.run.id);

      const list = await api<ThreadListResponse>(harness, "/api/threads?archived=all");
      const listed = list.threads.find((thread) => thread.id === side.thread.id);
      expect(listed?.unreadCount).toBeGreaterThanOrEqual(1);
      expect(listed?.lastReadAt).toBeNull();

      await socket.waitFor(
        (event) =>
          event.type === "thread.updated" &&
          event.thread.id === side.thread.id &&
          event.thread.unreadCount >= 1,
      );

      const search = await api<ThreadListResponse>(
        harness,
        "/api/threads?archived=all&q=提拉米苏",
      );
      expect(search.threads.map((thread) => thread.id)).toContain(side.thread.id);

      const read = await api<ThreadResponse>(
        harness,
        `/api/threads/${side.thread.id}/read`,
        { method: "POST" },
      );
      expect(read.thread.unreadCount).toBe(0);
      expect(read.thread.lastReadAt).toBeTruthy();
      await socket.waitFor(
        (event) =>
          event.type === "thread.updated" &&
          event.thread.id === side.thread.id &&
          event.thread.unreadCount === 0,
      );
      const afterRead = await api<ThreadListResponse>(harness, "/api/threads?archived=all");
      expect(
        afterRead.threads.find((thread) => thread.id === side.thread.id)?.unreadCount,
      ).toBe(0);
    } finally {
      await socket.close();
    }
  });
});
