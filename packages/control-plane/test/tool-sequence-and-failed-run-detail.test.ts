import path from "node:path";
import { streamText } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  MAIN_THREAD_ID,
  type RunDetailResponse,
  type SendMessageResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { buildConversationMessages } from "../src/chat/context-compactor-helpers.js";
import type { MessageRow } from "../src/chat/run-model.js";
import { toModelMessages } from "../src/llm/llm-message-adapter.js";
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
  deferred,
  ScriptedLlmGateway,
  streamText as scriptedText,
  toolCallStream,
} from "./scripted-gateway.js";

function makeMessageRow(overrides: Partial<MessageRow>): MessageRow {
  return {
    id: 1,
    threadId: MAIN_THREAD_ID,
    role: "owner",
    content: "",
    status: "complete",
    runId: "run-1",
    toolCallId: null,
    toolName: null,
    toolCalls: null,
    inputTokens: 0,
    outputTokens: 0,
    options: null,
    selectedOption: null,
    selectedOptionAt: null,
    replyToMessageId: null,
    command: null,
    createdAt: 1_797_688_950_000,
    updatedAt: 1_797_688_950_000,
    ...overrides,
  };
}

async function assertAcceptedByAiSdk(
  messages: ReturnType<typeof toModelMessages>,
): Promise<string> {
  const model = new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start", id: "t1" },
          { type: "text-delta", id: "t1", delta: "ok" },
          { type: "text-end", id: "t1" },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: "stop" },
            usage: {
              inputTokens: { total: 4, noCache: 4, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 2, text: 2, reasoning: 0 },
            },
          },
        ],
      }),
    }),
  });
  const result = streamText({ model, messages });
  let text = "";
  for await (const part of result.fullStream) {
    if (part.type === "text-delta") text += part.text;
    if (part.type === "error") throw part.error;
  }
  return text;
}

describe("Conversation tool-call/result sequence healing (AI SDK compatibility)", () => {
  it("reorders interleaved Owner steering messages after matching tool results so AI SDK accepts the prompt", async () => {
    // Exact production sequence captured from /data/muse.sqlite3 (ids 364..373):
    // Owner sent a steering message while browser_click was still executing.
    const rows: MessageRow[] = [
      makeMessageRow({
        id: 364,
        role: "assistant",
        content: "",
        toolCalls: JSON.stringify([
          {
            id: "call_ad1203eb0e244e9f9d36753c",
            name: "browser_click",
            arguments: { selector: "#login", timeoutMs: 30000 },
          },
        ]),
      }),
      makeMessageRow({
        id: 365,
        role: "owner",
        content: "我手点一下就出来了，确定不是你的问题？",
      }),
      makeMessageRow({
        id: 366,
        role: "tool",
        toolCallId: "call_ad1203eb0e244e9f9d36753c",
        toolName: "browser_click",
        content: JSON.stringify({ error: "INTERNAL_ERROR: Sandbox RPC failed" }),
      }),
      makeMessageRow({
        id: 373,
        role: "owner",
        content: "ni shi shiu",
        runId: "run-2",
      }),
    ];

    const conversation = await buildConversationMessages({
      boundary: 0,
      summary: null,
      messages: rows,
    });

    expect(conversation.map((item) => item.role)).toEqual([
      "assistant",
      "tool",
      "user",
      "user",
    ]);
    expect(conversation[1]).toMatchObject({
      role: "tool",
      toolCallId: "call_ad1203eb0e244e9f9d36753c",
      toolName: "browser_click",
    });
    expect(conversation[2]?.content).toBe("我手点一下就出来了，确定不是你的问题？");
    expect(conversation[3]?.content).toBe("ni shi shiu");

    const modelMessages = toModelMessages(conversation);
    await expect(assertAcceptedByAiSdk(modelMessages)).resolves.toBe("ok");
  });

  it("synthesizes interrupted tool results for cancelled/crashed calls and drops orphan or duplicate tool rows", async () => {
    const rows: MessageRow[] = [
      makeMessageRow({
        id: 10,
        role: "tool",
        toolCallId: "call_orphan_before_boundary",
        toolName: "web_search",
        content: "stale result",
      }),
      makeMessageRow({
        id: 11,
        role: "owner",
        content: "检查两个页面",
      }),
      makeMessageRow({
        id: 12,
        role: "assistant",
        content: "正在检查",
        toolCalls: JSON.stringify([
          { id: "call_1", name: "browser_read", arguments: {} },
          { id: "call_2", name: "browser_click", arguments: { selector: "#go" } },
        ]),
      }),
      makeMessageRow({
        id: 13,
        role: "tool",
        toolCallId: "call_1",
        toolName: "browser_read",
        content: '{"ok":true}',
      }),
      makeMessageRow({
        id: 14,
        role: "tool",
        toolCallId: "call_1",
        toolName: "browser_read",
        content: '{"duplicate":true}',
      }),
      makeMessageRow({
        id: 15,
        role: "owner",
        content: "算了直接回答我",
      }),
    ];

    const conversation = await buildConversationMessages({
      boundary: 0,
      summary: null,
      messages: rows,
    });

    expect(conversation.map((item) => item.role)).toEqual([
      "user",
      "assistant",
      "tool",
      "tool",
      "user",
    ]);
    expect(conversation[2]).toMatchObject({
      role: "tool",
      toolCallId: "call_1",
      content: '{"ok":true}',
    });
    expect(conversation[3]).toMatchObject({
      role: "tool",
      toolCallId: "call_2",
      toolName: "browser_click",
    });
    expect(String(conversation[3]?.content)).toContain("interrupted");

    await expect(
      assertAcceptedByAiSdk(toModelMessages(conversation)),
    ).resolves.toBe("ok");
  });

  it("also heals raw LlmConversationMessage arrays passed directly to toModelMessages()", async () => {
    const modelMessages = toModelMessages([
      {
        role: "assistant",
        content: "",
        toolCalls: [{ id: "tc-raw", name: "slow_tool", arguments: {} }],
      },
      { role: "user", content: "mid-tool steering" },
      {
        role: "tool",
        toolCallId: "tc-raw",
        toolName: "slow_tool",
        content: '{"done":true}',
      },
    ]);
    expect(modelMessages.map((msg) => msg.role)).toEqual([
      "assistant",
      "tool",
      "user",
    ]);
    await expect(assertAcceptedByAiSdk(modelMessages)).resolves.toBe("ok");
  });

  it("preserves synthetic browser_takeover_sync tool messages while healing surrounding tool sequences", async () => {
    const rows: MessageRow[] = [
      makeMessageRow({
        id: 20,
        role: "assistant",
        content: "",
        toolCalls: JSON.stringify([
          { id: "call_nav", name: "browser_navigate", arguments: { url: "https://example.com" } },
        ]),
      }),
      makeMessageRow({
        id: 21,
        role: "owner",
        content: "我来接管登录",
      }),
      makeMessageRow({
        id: 22,
        role: "tool",
        toolCallId: "call_nav",
        toolName: "browser_navigate",
        content: '{"url":"https://example.com"}',
      }),
      makeMessageRow({
        id: 23,
        role: "tool",
        toolCallId: "takeover-sync-uuid-1",
        toolName: "browser_takeover_sync",
        content: '{"url":"https://example.com/logged-in","title":"Home"}',
      }),
    ];

    const conversation = await buildConversationMessages({
      boundary: 0,
      summary: null,
      messages: rows,
    });

    expect(conversation.map((item) => item.role)).toEqual([
      "assistant",
      "tool",
      "user",
      "tool",
    ]);
    expect(conversation[3]).toMatchObject({
      role: "tool",
      toolName: "browser_takeover_sync",
      toolCallId: "takeover-sync-uuid-1",
    });

    // At the provider wire boundary (toModelMessages), orphan synthetic sync
    // messages are converted to user context so OpenAI/DeepSeek/Anthropic never
    // receive an unmatched role="tool" turn.
    const modelMessages = toModelMessages(conversation);
    expect(modelMessages.map((item) => item.role)).toEqual([
      "assistant",
      "tool",
      "user",
      "user",
    ]);
    expect(String(modelMessages[3]?.content)).toContain("browser_takeover_sync");
    expect(String(modelMessages[3]?.content)).toContain(
      "https://example.com/logged-in",
    );
    await expect(assertAcceptedByAiSdk(modelMessages)).resolves.toBe("ok");
  });

  it("does not steal tool results across later assistant turns when sequential tool call IDs repeat", async () => {
    const rows: MessageRow[] = [
      makeMessageRow({
        id: 30,
        role: "assistant",
        content: "",
        toolCalls: JSON.stringify([
          { id: "call_0", name: "web_search", arguments: { q: "first" } },
        ]),
      }),
      makeMessageRow({ id: 31, role: "owner", content: "换个查法" }),
      makeMessageRow({
        id: 32,
        role: "assistant",
        content: "",
        toolCalls: JSON.stringify([
          { id: "call_0", name: "browser_read", arguments: {} },
        ]),
      }),
      makeMessageRow({
        id: 33,
        role: "tool",
        toolCallId: "call_0",
        toolName: "browser_read",
        content: '{"page":"later-turn"}',
      }),
    ];

    const conversation = await buildConversationMessages({
      boundary: 0,
      summary: null,
      messages: rows,
    });

    expect(conversation.map((item) => item.role)).toEqual([
      "assistant",
      "tool",
      "user",
      "assistant",
      "tool",
    ]);
    // Earlier crashed turn gets synthesized interruption, not the later turn's output.
    expect(conversation[1]).toMatchObject({
      role: "tool",
      toolCallId: "call_0",
      toolName: "web_search",
    });
    expect(String(conversation[1]?.content)).toContain("interrupted");
    // Later turn retains its real tool output.
    expect(conversation[4]).toMatchObject({
      role: "tool",
      toolCallId: "call_0",
      toolName: "browser_read",
      content: '{"page":"later-turn"}',
    });
    await expect(
      assertAcceptedByAiSdk(toModelMessages(conversation)),
    ).resolves.toBe("ok");
  });
});

describe("ControlPlane steering mid-tool recovery & failed Run detail projection", () => {
  let temp: TempDir;
  let cp: ControlPlane | null = null;
  let server: RunningServer | null = null;

  beforeEach(async () => {
    temp = await createTempDir("tool-sequence-failed-run");
  });

  afterEach(async () => {
    await server?.close();
    server = null;
    cp?.close();
    cp = null;
    await temp.cleanup();
  });

  async function bootApp(gateway: ScriptedLlmGateway) {
    cp = createControlPlane({
      dataDir: temp.dir,
      dbPath: path.join(temp.dir, "muse.sqlite3"),
      masterKey: TEST_MASTER_KEY,
      llmGateway: gateway,
    });
    cp.models.setProviderKey("openai", "sk-test-steering-key");
    server = await startHttpServer(cp.app);
    const setupRes = await fetch(`${server.url}/api/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    expect(setupRes.status).toBe(201);
    return sessionCookieFrom(setupRes);
  }

  async function waitForRunStatus(
    url: string,
    cookie: string,
    runId: string,
    expected: string,
  ): Promise<RunDetailResponse> {
    const deadline = Date.now() + 8_000;
    while (Date.now() < deadline) {
      const res = await fetch(`${url}/api/runs/${runId}/detail`, {
        headers: { cookie },
      });
      if (res.ok) {
        const detail = await readJson<RunDetailResponse>(res);
        if (detail.status === expected) return detail;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`Timed out waiting for run ${runId} to reach ${expected}`);
  }

  it("keeps Main Chat healthy after Owner steers mid-tool execution and starts a follow-up Run", async () => {
    const gateway = new ScriptedLlmGateway();
    const cookie = await bootApp(gateway);
    const toolStarted = deferred<void>();
    const releaseTool = deferred<void>();

    cp!.tools.register({
      name: "slow_probe_tool",
      description: "Slow test tool that yields while Owner steers.",
      paramsSchema: z.object({}),
      inputSchema: { type: "object", properties: {} },
      buildAction: (params) => ({
        kind: "tool",
        target: "sandbox",
        method: "slow_probe_tool",
        access: "read",
        params,
      }),
      execute: async () => {
        toolStarted.resolve();
        await releaseTool.promise;
        return { ok: true };
      },
    });

    // Turn 1: call slow tool, then answer after steering is consumed.
    gateway.enqueue(
      toolCallStream([
        { id: "call_mid_steer", name: "slow_probe_tool", arguments: {} },
      ]),
    );
    gateway.enqueue(scriptedText(["已收到中途纠偏。"]));
    // Turn 2: subsequent message in the same Main Chat must succeed with valid AI SDK messages.
    gateway.enqueue(scriptedText(["我是 Muse。"]));

    const firstRes = await fetch(`${server!.url}/api/threads/main/messages`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ content: "开始探测" }),
    });
    expect(firstRes.status).toBe(201);
    const first = await readJson<SendMessageResponse>(firstRes);

    // Wait until slow_probe_tool is actively running, then send a steering message.
    await toolStarted.promise;
    const steerRes = await fetch(`${server!.url}/api/threads/main/messages`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ content: "中途纠偏：我手点一下就出来了" }),
    });
    expect(steerRes.status).toBe(201);

    releaseTool.resolve();
    await waitForRunStatus(server!.url, cookie, first.run!.id, "completed");

    // Verify buildConversationMessages itself already delivered valid role
    // ordering to gateway.stream() before toModelMessages() runs.
    const postSteerRequest = gateway.requests[1];
    expect(postSteerRequest).toBeDefined();
    const postSteerNonSystem = postSteerRequest!.messages.filter(
      (m) => m.role !== "system",
    );
    expect(postSteerNonSystem.map((m) => m.role)).toEqual([
      "user",
      "assistant",
      "tool",
      "user",
    ]);
    await expect(
      assertAcceptedByAiSdk(toModelMessages(postSteerNonSystem)),
    ).resolves.toBe("ok");

    // Follow-up Run on the same thread must also succeed and pass AI SDK validation.
    const secondRes = await fetch(`${server!.url}/api/threads/main/messages`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ content: "ni shi shiu" }),
    });
    expect(secondRes.status).toBe(201);
    const second = await readJson<SendMessageResponse>(secondRes);
    await waitForRunStatus(server!.url, cookie, second.run!.id, "completed");

    const followUpRequest = gateway.requests[2];
    expect(followUpRequest).toBeDefined();
    const followUpNonSystem = followUpRequest!.messages.filter(
      (m) => m.role !== "system",
    );
    expect(followUpNonSystem.map((m) => m.role)).toEqual([
      "user",
      "assistant",
      "tool",
      "user",
      "assistant",
      "user",
    ]);
    await expect(
      assertAcceptedByAiSdk(toModelMessages(followUpNonSystem)),
    ).resolves.toBe("ok");
  });

  it("marks failed model turns as visible (isEmptyModelTurn: false) and preserves run.error in /api/runs/:runId/detail", async () => {
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(async function* () {
      throw new Error("Upstream model rejected prompt");
    });
    const cookie = await bootApp(gateway);

    const res = await fetch(`${server!.url}/api/threads/main/messages`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ content: "trigger model failure" }),
    });
    expect(res.status).toBe(201);
    const sent = await readJson<SendMessageResponse>(res);
    const detail = await waitForRunStatus(
      server!.url,
      cookie,
      sent.run!.id,
      "failed",
    );

    expect(detail.status).toBe("failed");
    expect(detail.run.error).toBe("Upstream model rejected prompt");
    expect(detail.mainSteps).toHaveLength(1);
    expect(detail.mainSteps[0]).toMatchObject({
      kind: "model",
      status: "failed",
      error: "Upstream model rejected prompt",
      isEmptyModelTurn: false,
    });
  });
});
