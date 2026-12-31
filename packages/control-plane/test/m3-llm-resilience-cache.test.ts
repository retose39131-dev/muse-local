import path from "node:path";
import type { ModelMessage } from "ai";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import { messages as messagesTable, threads as threadsTable } from "../src/db/schema.js";
import {
  AutoCompactionCoordinator,
  estimateConversationTokens,
  estimateMessageTokens,
  selectAutoCompactionSplit,
  streamModelTurnWithAutoCompaction,
} from "../src/chat/auto-compaction.js";
import { ContextCompactor } from "../src/chat/context-compactor.js";
import type { MessageRow } from "../src/chat/run-model.js";
import {
  DEFAULT_LLM_RETRY_POLICY,
  classifyRetryableLlmError,
  computeRetryDelayMs,
  isContextLengthError,
  sleepWithAbort,
  type LlmRetryPolicy,
} from "../src/llm/retry.js";
import {
  buildPromptCachePayload,
  extractCachedTokenUsage,
} from "../src/llm/prompt-cache.js";
import { streamModelTurn } from "../src/chat/model-stream.js";
import {
  CloudLlmGateway,
  createAbortError,
  type LlmGateway,
  type LlmStreamEvent,
  type LlmStreamRequest,
} from "../src/llm/gateway.js";
import { ModelSettingsService } from "../src/llm/settings.js";
import { UsageService } from "../src/usage/service.js";
import { Vault } from "../src/vault/vault.js";
import {
  createTempDir,
  startHttpServer,
  TEST_MASTER_KEY,
  type RunningServer,
  type TempDir,
} from "./helpers.js";
import { ScriptedLlmGateway, streamText as scriptedStreamText } from "./scripted-gateway.js";

function makeStreamRequest(
  overrides: Partial<LlmStreamRequest> = {},
): LlmStreamRequest {
  return {
    role: "reasoning",
    provider: "anthropic",
    model: "claude-sonnet-4-5",
    threadId: "main",
    runId: "run-retry-1",
    step: 0,
    messages: [{ role: "user", content: "Hello" }],
    ...overrides,
  };
}

describe("M3 Slice 1: LLM retry classification, backoff, and safe pre-output streaming retries", () => {
  it("detects context-length overflow across providers while never misclassifying auth or rate-limit errors", () => {
    expect(
      isContextLengthError(
        Object.assign(new Error("This model's maximum context length is 128000 tokens"), {
          statusCode: 400,
          data: { error: { code: "context_length_exceeded" } },
        }),
      ),
    ).toBe(true);
    expect(
      isContextLengthError(
        Object.assign(new Error("prompt is too long: 210000 tokens > 200000 maximum"), {
          statusCode: 400,
        }),
      ),
    ).toBe(true);
    expect(
      isContextLengthError(
        new Error("The input exceeds the maximum token limit for this model"),
      ),
    ).toBe(true);
    expect(
      isContextLengthError(new Error("request_too_large: too many tokens")),
    ).toBe(true);
    expect(
      isContextLengthError(
        Object.assign(new Error("Payload too large: context exceeds limit"), {
          status: 413,
        }),
      ),
    ).toBe(true);
    expect(
      isContextLengthError(
        Object.assign(new Error("Outer wrapper"), {
          cause: new Error("input exceeds context window"),
        }),
      ),
    ).toBe(true);

    // Must NEVER misclassify auth or rate-limit errors as context overflow
    expect(
      isContextLengthError(
        Object.assign(new Error("401 Invalid API key token"), { statusCode: 401 }),
      ),
    ).toBe(false);
    expect(
      isContextLengthError(
        Object.assign(new Error("403 Forbidden: token limit policy"), { statusCode: 403 }),
      ),
    ).toBe(false);
    expect(
      isContextLengthError(
        Object.assign(
          new Error("429 Rate limit reached for tokens per min (TPM): too many tokens"),
          { statusCode: 429 },
        ),
      ),
    ).toBe(false);
    expect(
      isContextLengthError(
        Object.assign(new Error("Request Entity Too Large"), { statusCode: 413 }),
      ),
    ).toBe(false);
    expect(isContextLengthError(new Error("boom"))).toBe(false);
    expect(isContextLengthError(null)).toBe(false);
  });

  it("classifies transient HTTP/network errors as retryable and permanent/abort/context errors as non-retryable", () => {
    // 429 with numeric Retry-After (seconds) clamped <= 15s
    const rateLimited = Object.assign(new Error("Too Many Requests"), {
      statusCode: 429,
      responseHeaders: { "Retry-After": "45" },
    });
    expect(classifyRetryableLlmError(rateLimited)).toEqual({
      retryable: true,
      reason: "http_429",
      statusCode: 429,
      retryAfterMs: 15_000,
    });

    // 429 with retry-after-ms
    const rateLimitedMs = Object.assign(new Error("Rate limit"), {
      status: 429,
      headers: { "retry-after-ms": "1250" },
    });
    expect(classifyRetryableLlmError(rateLimitedMs)).toEqual({
      retryable: true,
      reason: "http_429",
      statusCode: 429,
      retryAfterMs: 1250,
    });

    // 429 with HTTP-date Retry-After header
    const futureDate = new Date(Date.now() + 4_000).toUTCString();
    const rateLimitedDate = Object.assign(new Error("Rate limit"), {
      response: {
        status: 429,
        headers: new Headers({ "Retry-After": futureDate }),
      },
    });
    const dateClass = classifyRetryableLlmError(rateLimitedDate);
    expect(dateClass.retryable).toBe(true);
    expect(dateClass.statusCode).toBe(429);
    expect(dateClass.retryAfterMs).not.toBeNull();
    expect(dateClass.retryAfterMs!).toBeGreaterThanOrEqual(0);
    expect(dateClass.retryAfterMs!).toBeLessThanOrEqual(15_000);

    // Retryable HTTP codes: 408, 500, 502, 503, 504, 529
    for (const statusCode of [408, 500, 502, 503, 504, 529]) {
      const result = classifyRetryableLlmError(
        Object.assign(new Error(`HTTP ${statusCode}`), { statusCode }),
      );
      expect(result.retryable).toBe(true);
      expect(result.statusCode).toBe(statusCode);
    }

    // Retryable network error codes through cause chain (bounded depth)
    for (const code of [
      "ECONNRESET",
      "ETIMEDOUT",
      "EPIPE",
      "EAI_AGAIN",
      "ENOTFOUND",
      "UND_ERR_SOCKET",
      "UND_ERR_CONNECT_TIMEOUT",
    ]) {
      const wrapped = new Error("fetch failed", {
        cause: Object.assign(new Error("socket error"), { code }),
      });
      expect(classifyRetryableLlmError(wrapped).retryable).toBe(true);
    }

    // Transient message patterns without status/code
    for (const msg of [
      "Provider overloaded, try again",
      "Service unavailable right now",
      "502 Bad Gateway",
      "Gateway Timeout",
      "socket hang up",
      "fetch failed",
      "rate limit exceeded",
    ]) {
      expect(classifyRetryableLlmError(new Error(msg)).retryable).toBe(true);
    }

    // Non-retryable HTTP codes: 400, 401, 403, 404, 422
    for (const statusCode of [400, 401, 403, 404, 422]) {
      const result = classifyRetryableLlmError(
        Object.assign(new Error(`HTTP ${statusCode}`), { statusCode }),
      );
      expect(result.retryable).toBe(false);
      expect(result.statusCode).toBe(statusCode);
    }

    // AbortError, context-length overflow, and generic errors must NEVER retry
    expect(classifyRetryableLlmError(createAbortError()).retryable).toBe(false);
    expect(
      classifyRetryableLlmError(
        Object.assign(new Error("prompt is too long"), { statusCode: 400 }),
      ).retryable,
    ).toBe(false);
    expect(classifyRetryableLlmError(new Error("boom")).retryable).toBe(false);
    expect(
      classifyRetryableLlmError(new Error("Upstream failure")).retryable,
    ).toBe(false);
  });

  it("computes bounded exponential backoff with jitter and supports abortable sleep", async () => {
    const policy: LlmRetryPolicy = { ...DEFAULT_LLM_RETRY_POLICY };
    expect(computeRetryDelayMs(0, policy, null, () => 0.5)).toBe(400);
    expect(computeRetryDelayMs(1, policy, null, () => 0.5)).toBe(800);
    expect(computeRetryDelayMs(2, policy, null, () => 0.5)).toBe(1600);
    expect(computeRetryDelayMs(10, policy, null, () => 0.5)).toBe(8_000);
    // Jitter bounds
    expect(computeRetryDelayMs(0, policy, null, () => 0)).toBe(320);
    expect(computeRetryDelayMs(0, policy, null, () => 1)).toBe(480);
    // Retry-After override clamped to maxRetryAfterMs
    expect(computeRetryDelayMs(0, policy, 2_500, () => 0.5)).toBe(2_500);
    expect(computeRetryDelayMs(0, policy, 99_000, () => 0.5)).toBe(15_000);

    // Abort during sleepWithAbort rejects immediately with AbortError
    const controller = new AbortController();
    const start = Date.now();
    const sleeping = sleepWithAbort(10_000, controller.signal);
    controller.abort();
    await expect(sleeping).rejects.toMatchObject({ name: "AbortError" });
    expect(Date.now() - start).toBeLessThan(200);
  });

  it("retries transient pre-output failures (429 with Retry-After, 502/503/529, ECONNRESET) and succeeds on attempt 3", async () => {
    let calls = 0;
    const sleeps: number[] = [];
    const retries: Array<{ attempt: number; delayMs: number; reason: string }> =
      [];

    const gateway: LlmGateway = {
      async *stream(): AsyncIterable<LlmStreamEvent> {
        calls += 1;
        if (calls === 1) {
          throw Object.assign(new Error("Rate limited"), {
            statusCode: 429,
            responseHeaders: { "retry-after": "30" },
          });
        }
        if (calls === 2) {
          throw Object.assign(new Error("connection reset"), {
            code: "ECONNRESET",
          });
        }
        yield { type: "text-delta", text: "Recovered" };
        yield {
          type: "done",
          usage: {
            inputTokens: 100,
            outputTokens: 20,
            cachedInputTokens: 60,
            cacheWriteTokens: 10,
          },
          finishReason: "stop",
        };
      },
    };

    const controller = new AbortController();
    const turn = await streamModelTurn({
      gateway,
      request: makeStreamRequest(),
      signal: controller.signal,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      onRetry: (info) => retries.push(info),
    });

    expect(calls).toBe(3);
    expect(turn.content).toBe("Recovered");
    expect(turn.inputTokens).toBe(100);
    expect(turn.outputTokens).toBe(20);
    expect(turn.cachedInputTokens).toBe(60);
    expect(turn.cacheWriteTokens).toBe(10);
    expect(turn.retriesUsed).toBe(2);
    // 1st retry honored clamped Retry-After (30s -> 15_000ms)
    expect(sleeps).toHaveLength(2);
    expect(sleeps[0]).toBe(15_000);
    expect(retries).toHaveLength(2);
    expect(retries[0]).toMatchObject({ attempt: 1, delayMs: 15_000, reason: "http_429" });
    expect(retries[1]?.attempt).toBe(2);
  });

  it("NEVER retries after partial text-delta or tool-call output was already emitted", async () => {
    // Partial text-delta followed by 503
    let textCalls = 0;
    const textGateway: LlmGateway = {
      async *stream(): AsyncIterable<LlmStreamEvent> {
        textCalls += 1;
        yield { type: "text-delta", text: "partial " };
        throw Object.assign(new Error("Service Unavailable"), { statusCode: 503 });
      },
    };
    await expect(
      streamModelTurn({
        gateway: textGateway,
        request: makeStreamRequest(),
        signal: new AbortController().signal,
        sleep: async () => undefined,
      }),
    ).rejects.toThrow("Service Unavailable");
    expect(textCalls).toBe(1);

    // Partial tool-call followed by 502
    let toolCalls = 0;
    const toolGateway: LlmGateway = {
      async *stream(): AsyncIterable<LlmStreamEvent> {
        toolCalls += 1;
        yield {
          type: "tool-call",
          toolCallId: "tc-1",
          toolName: "sandbox_list_dir",
          input: { path: "." },
        };
        throw Object.assign(new Error("Bad Gateway"), { statusCode: 502 });
      },
    };
    await expect(
      streamModelTurn({
        gateway: toolGateway,
        request: makeStreamRequest(),
        signal: new AbortController().signal,
        sleep: async () => undefined,
      }),
    ).rejects.toThrow("Bad Gateway");
    expect(toolCalls).toBe(1);

    // Partial reasoning-delta followed by 503
    let reasoningCalls = 0;
    const reasoningGateway: LlmGateway = {
      async *stream(): AsyncIterable<LlmStreamEvent> {
        reasoningCalls += 1;
        yield { type: "reasoning-delta", text: "thinking..." };
        throw Object.assign(new Error("Service Unavailable"), { statusCode: 503 });
      },
    };
    await expect(
      streamModelTurn({
        gateway: reasoningGateway,
        request: makeStreamRequest(),
        signal: new AbortController().signal,
        sleep: async () => undefined,
      }),
    ).rejects.toThrow("Service Unavailable");
    expect(reasoningCalls).toBe(1);
  });

  it("NEVER retries 400, 401, 403, AbortError, generic Error, or context-length errors", async () => {
    const nonRetryableErrors: Error[] = [
      Object.assign(new Error("Bad Request"), { statusCode: 400 }),
      Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      Object.assign(new Error("Forbidden"), { statusCode: 403 }),
      createAbortError(),
      new Error("boom"),
      Object.assign(new Error("prompt is too long"), { statusCode: 400 }),
    ];

    for (const err of nonRetryableErrors) {
      let calls = 0;
      const sleeps: number[] = [];
      const gateway: LlmGateway = {
        async *stream(): AsyncIterable<LlmStreamEvent> {
          calls += 1;
          throw err;
        },
      };
      await expect(
        streamModelTurn({
          gateway,
          request: makeStreamRequest(),
          signal: new AbortController().signal,
          sleep: async (ms) => {
            sleeps.push(ms);
          },
        }),
      ).rejects.toThrow(err.message);
      expect(calls).toBe(1);
      expect(sleeps).toHaveLength(0);
    }
  });

  it("immediately rejects with AbortError when signal aborts during backoff sleep", async () => {
    let calls = 0;
    const controller = new AbortController();
    const gateway: LlmGateway = {
      async *stream(): AsyncIterable<LlmStreamEvent> {
        calls += 1;
        throw Object.assign(new Error("Overloaded"), { statusCode: 529 });
      },
    };

    const start = Date.now();
    const promise = streamModelTurn({
      gateway,
      request: makeStreamRequest(),
      signal: controller.signal,
      retryPolicy: { baseDelayMs: 10_000, maxDelayMs: 10_000 },
      onRetry: () => {
        setTimeout(() => controller.abort(), 15);
      },
    });

    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(calls).toBe(1);
    expect(Date.now() - start).toBeLessThan(500);
  });
});

function sseEvent(type: string, payload: unknown): string {
  return `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
}

function sseChunk(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

describe("M3 Slice 2: Provider-native prompt caching and cached token extraction", () => {
  it("builds Anthropic ephemeral cache breakpoints on consolidated system prompt and pre-tail message without duplicating instructions", () => {
    const baseMessages: ModelMessage[] = [
      { role: "user", content: "First question" },
      {
        role: "assistant",
        content: "First answer",
        providerOptions: { custom: { trace: "keep-me" } },
      },
      { role: "user", content: "Follow-up question" },
    ];

    for (const protocol of ["anthropic", "anthropic-compatible"] as const) {
      const payload = buildPromptCachePayload({
        protocol,
        model: "claude-sonnet-4-5",
        systemTexts: ["You are Muse.", "Always cite workspace files."],
        messages: baseMessages,
        threadId: "thread-abc",
      });

      expect(payload.instructions).toBeUndefined();
      expect(payload.messages).toHaveLength(4);
      expect(payload.messages[0]).toEqual({
        role: "system",
        content: "You are Muse.\n\nAlways cite workspace files.",
        providerOptions: {
          anthropic: { cacheControl: { type: "ephemeral" } },
        },
      });
      // Second-to-last non-system message (index 1 in baseMessages -> index 2 after system prepend)
      expect(payload.messages[2]?.providerOptions).toEqual({
        custom: { trace: "keep-me" },
        anthropic: { cacheControl: { type: "ephemeral" } },
      });
      // Newest turn (last message) is NOT cached so prefix stays stable
      expect(payload.messages[3]?.providerOptions).toBeUndefined();
    }

    // Original input message must not be mutated
    expect(baseMessages[1]?.providerOptions).toEqual({
      custom: { trace: "keep-me" },
    });

    // Empty system texts and single message should not create empty system block or crash
    // Also verify optional `model` can be omitted cleanly.
    const singleTurn = buildPromptCachePayload({
      protocol: "anthropic",
      systemTexts: ["   "],
      messages: [{ role: "user", content: "Solo" }],
      threadId: "thread-abc",
    });
    expect(singleTurn.instructions).toBeUndefined();
    expect(singleTurn.messages).toHaveLength(1);
    expect(singleTurn.messages[0]?.providerOptions).toBeUndefined();
  });

  it("builds deterministic hashed promptCacheKey for OpenAI/openai-compatible without leaking prompt plaintext, and stable payloads for Gemini/OpenRouter", () => {
    const secretSystem = "TOP_SECRET_SYSTEM_PROMPT_DO_NOT_LEAK";
    const msgs: ModelMessage[] = [{ role: "user", content: "Hi" }];

    const openaiA = buildPromptCachePayload({
      protocol: "openai",
      model: "gpt-5-mini",
      systemTexts: [secretSystem],
      messages: msgs,
      threadId: "thread-1",
    });
    const openaiB = buildPromptCachePayload({
      protocol: "openai-compatible",
      model: "gpt-5-mini",
      systemTexts: [secretSystem],
      messages: msgs,
      threadId: "thread-1",
    });
    const openaiOtherThread = buildPromptCachePayload({
      protocol: "openai",
      model: "gpt-5-mini",
      systemTexts: [secretSystem],
      messages: msgs,
      threadId: "thread-2",
    });

    expect(openaiA.instructions).toBe(secretSystem);
    expect(openaiA.messages).toEqual(msgs);
    const keyA = openaiA.providerOptions?.openai?.promptCacheKey;
    const keyB = openaiB.providerOptions?.openai?.promptCacheKey;
    const keyOther = openaiOtherThread.providerOptions?.openai?.promptCacheKey;
    expect(typeof keyA).toBe("string");
    expect(keyA).toMatch(/^muse-[0-9a-f]{24}$/);
    expect(keyA).toBe(keyB);
    expect(keyA).not.toBe(keyOther);
    expect(String(keyA)).not.toContain("TOP_SECRET");

    for (const protocol of ["gemini", "openrouter"] as const) {
      const payload = buildPromptCachePayload({
        protocol,
        model: "gemini-2.5-flash",
        systemTexts: ["System A", "System B"],
        messages: msgs,
        threadId: "thread-1",
      });
      expect(payload).toEqual({
        instructions: "System A\n\nSystem B",
        messages: msgs,
      });
    }
  });

  it("extracts cachedInputTokens and cacheWriteTokens across AI SDK v6/v7 usage and providerMetadata shapes", () => {
    expect(
      extractCachedTokenUsage({
        inputTokens: 1000,
        inputTokenDetails: {
          noCacheTokens: 200,
          cacheReadTokens: 650,
          cacheWriteTokens: 150,
        },
      }),
    ).toEqual({ cachedInputTokens: 650, cacheWriteTokens: 150 });

    expect(
      extractCachedTokenUsage({ cachedInputTokens: 320 }),
    ).toEqual({ cachedInputTokens: 320, cacheWriteTokens: 0 });

    expect(
      extractCachedTokenUsage(
        { inputTokens: 900 },
        {
          anthropic: {
            cacheReadInputTokens: 700,
            cacheCreationInputTokens: 120,
          },
        },
      ),
    ).toEqual({ cachedInputTokens: 700, cacheWriteTokens: 120 });

    expect(
      extractCachedTokenUsage(
        { inputTokens: 500 },
        { openai: { cachedPromptTokens: 410 } },
      ),
    ).toEqual({ cachedInputTokens: 410, cacheWriteTokens: 0 });

    expect(
      extractCachedTokenUsage(
        { inputTokens: 500 },
        { google: { cachedContentTokenCount: 280 } },
      ),
    ).toEqual({ cachedInputTokens: 280, cacheWriteTokens: 0 });

    expect(
      extractCachedTokenUsage(
        { inputTokens: 500 },
        { google: { usageMetadata: { cachedContentTokenCount: 195 } } },
      ),
    ).toEqual({ cachedInputTokens: 195, cacheWriteTokens: 0 });

    expect(
      extractCachedTokenUsage(
        { inputTokenDetails: { cacheReadTokens: -5, cacheWriteTokens: Number.NaN } },
        null,
      ),
    ).toEqual({ cachedInputTokens: 0, cacheWriteTokens: 0 });
  });

  describe("CloudLlmGateway prompt cache wire integration", () => {
    let temp: TempDir;
    let handle: DatabaseHandle;
    let server: RunningServer | null = null;

    beforeEach(async () => {
      temp = await createTempDir("m3-cache-gateway");
      handle = openDatabase({ dbPath: path.join(temp.dir, "muse.sqlite3") });
    });

    afterEach(async () => {
      await server?.close();
      server = null;
      handle.close();
      await temp.cleanup();
    });

    it("sends Anthropic cache_control breakpoints and emits cachedInputTokens & cacheWriteTokens on done", async () => {
      const capturedBodies: Array<Record<string, unknown>> = [];
      const providerApp = new Hono();
      providerApp.post("/v1/messages", async (c) => {
        capturedBodies.push((await c.req.json()) as Record<string, unknown>);
        const body = [
          sseEvent("message_start", {
            type: "message_start",
            message: {
              id: "msg_cache",
              type: "message",
              role: "assistant",
              model: "claude-sonnet-4-5",
              content: [],
              stop_reason: null,
              stop_sequence: null,
              usage: {
                input_tokens: 100,
                cache_read_input_tokens: 800,
                cache_creation_input_tokens: 250,
                output_tokens: 1,
              },
            },
          }),
          sseEvent("content_block_start", {
            type: "content_block_start",
            index: 0,
            content_block: { type: "text", text: "" },
          }),
          sseEvent("content_block_delta", {
            type: "content_block_delta",
            index: 0,
            delta: { type: "text_delta", text: "Cached reply" },
          }),
          sseEvent("content_block_stop", { type: "content_block_stop", index: 0 }),
          sseEvent("message_delta", {
            type: "message_delta",
            delta: { stop_reason: "end_turn", stop_sequence: null },
            usage: { output_tokens: 12 },
          }),
          sseEvent("message_stop", { type: "message_stop" }),
        ].join("");
        return new Response(body, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      });
      server = await startHttpServer(providerApp);

      const vault = new Vault(handle.db, TEST_MASTER_KEY);
      const models = new ModelSettingsService(handle.db, vault);
      models.setProviderKey("anthropic", "sk-ant-test-key-9999");
      models.setRoute("reasoning", "anthropic", "claude-sonnet-4-5");
      const gateway = new CloudLlmGateway({
        models,
        baseUrls: { anthropic: `${server.url}/v1` },
      });

      const events: LlmStreamEvent[] = [];
      for await (const event of gateway.stream({
        role: "reasoning",
        provider: "anthropic",
        model: "claude-sonnet-4-5",
        threadId: "thread-cache-ant",
        runId: "run-cache-ant",
        step: 0,
        messages: [
          { role: "system", content: "Stable system rules." },
          { role: "user", content: "Turn 1" },
          { role: "assistant", content: "Reply 1" },
          { role: "user", content: "Turn 2" },
        ],
      })) {
        events.push(event);
      }

      const wireBody = capturedBodies[0]!;
      expect(wireBody.system).toEqual([
        {
          type: "text",
          text: "Stable system rules.",
          cache_control: { type: "ephemeral" },
        },
      ]);
      const wireMessages = wireBody.messages as Array<{
        role: string;
        content: Array<Record<string, unknown>>;
      }>;
      expect(wireMessages).toHaveLength(3);
      expect(wireMessages[1]?.content.at(-1)?.cache_control).toEqual({
        type: "ephemeral",
      });
      expect(wireMessages[2]?.content.at(-1)?.cache_control).toBeUndefined();

      const done = events.find(
        (event): event is Extract<LlmStreamEvent, { type: "done" }> =>
          event.type === "done",
      );
      expect(done?.usage.cachedInputTokens).toBe(800);
      expect(done?.usage.cacheWriteTokens).toBe(250);
    });

    it("sends hashed OpenAI prompt_cache_key and reports cachedInputTokens when non-zero", async () => {
      const capturedBodies: Array<Record<string, unknown>> = [];
      const providerApp = new Hono();
      providerApp.post("/v1/chat/completions", async (c) => {
        capturedBodies.push((await c.req.json()) as Record<string, unknown>);
        const body = [
          sseChunk({
            id: "chatcmpl-cache",
            object: "chat.completion.chunk",
            created: 1,
            model: "gpt-5-mini",
            choices: [
              {
                index: 0,
                delta: { role: "assistant", content: "OK" },
                finish_reason: null,
              },
            ],
          }),
          sseChunk({
            id: "chatcmpl-cache",
            object: "chat.completion.chunk",
            created: 1,
            model: "gpt-5-mini",
            choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            usage: {
              prompt_tokens: 500,
              completion_tokens: 10,
              total_tokens: 510,
              prompt_tokens_details: { cached_tokens: 384 },
            },
          }),
          "data: [DONE]\n\n",
        ].join("");
        return new Response(body, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      });
      server = await startHttpServer(providerApp);

      const vault = new Vault(handle.db, TEST_MASTER_KEY);
      const models = new ModelSettingsService(handle.db, vault);
      models.setProviderKey("openai", "sk-test-openai-key-9999");
      models.setRoute("reasoning", "openai", "gpt-5-mini");
      const gateway = new CloudLlmGateway({
        models,
        baseUrls: { openai: `${server.url}/v1` },
      });

      const events: LlmStreamEvent[] = [];
      for await (const event of gateway.stream({
        role: "reasoning",
        provider: "openai",
        model: "gpt-5-mini",
        threadId: "thread-cache-oai",
        runId: "run-cache-oai",
        step: 0,
        messages: [
          { role: "system", content: "PRIVATE_SYSTEM_TEXT_XYZ" },
          { role: "user", content: "Hello OpenAI" },
        ],
      })) {
        events.push(event);
      }

      const wireBody = capturedBodies[0]!;
      expect(typeof wireBody.prompt_cache_key).toBe("string");
      expect(String(wireBody.prompt_cache_key)).toMatch(/^muse-[0-9a-f]{24}$/);
      expect(String(wireBody.prompt_cache_key)).not.toContain("PRIVATE_SYSTEM");

      const done = events.find(
        (event): event is Extract<LlmStreamEvent, { type: "done" }> =>
          event.type === "done",
      );
      expect(done?.usage).toEqual({
        inputTokens: 500,
        outputTokens: 10,
        cachedInputTokens: 384,
      });
    });

    it("passes maxRetries: 0 to AI SDK streamText so CloudLlmGateway makes 1 HTTP attempt on 503 and avoids double retry amplification with streamModelTurn", async () => {
      let requestCount = 0;
      let succeedOnAttempt = Number.POSITIVE_INFINITY;
      const providerApp = new Hono();
      providerApp.post("/v1/chat/completions", async () => {
        requestCount += 1;
        if (requestCount < succeedOnAttempt) {
          return new Response(
            JSON.stringify({ error: { message: "Service unavailable" } }),
            {
              status: 503,
              headers: { "content-type": "application/json" },
            },
          );
        }
        const body = [
          sseChunk({
            id: "chatcmpl-recover",
            object: "chat.completion.chunk",
            created: 1,
            model: "gpt-5-mini",
            choices: [
              {
                index: 0,
                delta: { role: "assistant", content: "Recovered cleanly" },
                finish_reason: null,
              },
            ],
          }),
          sseChunk({
            id: "chatcmpl-recover",
            object: "chat.completion.chunk",
            created: 1,
            model: "gpt-5-mini",
            choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 },
          }),
          "data: [DONE]\n\n",
        ].join("");
        return new Response(body, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      });
      server = await startHttpServer(providerApp);

      const vault = new Vault(handle.db, TEST_MASTER_KEY);
      const models = new ModelSettingsService(handle.db, vault);
      models.setProviderKey("openai", "sk-test-openai-key-9999");
      models.setRoute("reasoning", "openai", "gpt-5-mini");
      const gateway = new CloudLlmGateway({
        models,
        baseUrls: { openai: `${server.url}/v1` },
      });

      const baseReq: LlmStreamRequest = {
        role: "reasoning",
        provider: "openai",
        model: "gpt-5-mini",
        threadId: "thread-no-double-retry",
        runId: "run-no-double-retry",
        step: 0,
        messages: [{ role: "user", content: "Ping" }],
      };

      // 1. Direct gateway.stream() must NOT perform hidden AI SDK retries.
      const consumeStream = async () => {
        for await (const _event of gateway.stream(baseReq)) {
          // drain
        }
      };
      await expect(consumeStream()).rejects.toThrow();
      expect(requestCount).toBe(1);

      // 2. streamModelTurn owns retries exclusively: 1 retry -> exactly 2 total HTTP requests.
      requestCount = 0;
      succeedOnAttempt = 2;
      const turn = await streamModelTurn({
        gateway,
        request: baseReq,
        signal: new AbortController().signal,
        retryPolicy: { maxRetries: 1, baseDelayMs: 1, maxDelayMs: 5 },
      });
      expect(turn.content).toBe("Recovered cleanly");
      expect(turn.retriesUsed).toBe(1);
      expect(requestCount).toBe(2);
    });
  });
});

function makeMessageRow(
  id: number,
  role: "owner" | "assistant" | "tool",
  content: string,
  extra: Partial<MessageRow> = {},
): MessageRow {
  return {
    id,
    threadId: "main",
    role,
    content,
    status: "complete",
    runId: null,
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
    createdAt: 1_700_000_000_000 + id * 1000,
    updatedAt: 1_700_000_000_000 + id * 1000,
    ...extra,
  };
}

describe("M3 Slice 3: Proactive and reactive context auto-compaction", () => {
  it("estimates tokens across text, multimodal image parts, tool calls, and tool descriptors", () => {
    const plainText = "a".repeat(350);
    expect(estimateMessageTokens({ role: "user", content: plainText })).toBe(
      100,
    );

    const multimodalTokens = estimateMessageTokens({
      role: "user",
      content: [
        { type: "text", text: plainText },
        { type: "image", image: "AAAA", mimeType: "image/png" },
        { type: "image", image: "BBBB", mimeType: "image/jpeg" },
      ],
    });
    expect(multimodalTokens).toBe(100 + 2 * 1024);

    const tools = [
      {
        name: "sandbox_read_file",
        description: "Read a file inside the Sandbox workspace",
        inputSchema: {
          type: "object",
          properties: { path: { type: "string" } },
        },
      },
    ];
    const withoutTools = estimateConversationTokens([
      { role: "user", content: plainText },
    ]);
    const withTools = estimateConversationTokens(
      [{ role: "user", content: plainText }],
      tools,
    );
    expect(withTools).toBeGreaterThan(withoutTools);
    expect(withTools - withoutTools).toBe(
      Math.ceil(JSON.stringify(tools).length / 3.5),
    );
  });

  it("selectAutoCompactionSplit never splits assistant toolCalls away from matching tool results or leaves orphan tool rows", () => {
    // Too few messages (< keepRecentMessages + 2)
    const shortRows = Array.from({ length: 7 }, (_, i) =>
      makeMessageRow(i + 1, i % 2 === 0 ? "owner" : "assistant", `msg ${i + 1}`),
    );
    expect(selectAutoCompactionSplit(shortRows, 6)).toBeNull();

    // Candidate split index 4 lands right inside assistant(tc1, tc2) -> tool(tc1), tool(tc2)
    const toolRows: MessageRow[] = [
      makeMessageRow(1, "owner", "old question 1"),
      makeMessageRow(2, "assistant", "old answer 1"),
      makeMessageRow(3, "owner", "check workspace"),
      makeMessageRow(4, "assistant", "", {
        toolCalls: JSON.stringify([
          { id: "tc1", name: "sandbox_list_dir", arguments: { path: "." } },
          { id: "tc2", name: "sandbox_read_file", arguments: { path: "README.md" } },
        ]),
      }),
      makeMessageRow(5, "tool", "README.md", {
        toolCallId: "tc1",
        toolName: "sandbox_list_dir",
      }),
      makeMessageRow(6, "tool", "# Muse", {
        toolCallId: "tc2",
        toolName: "sandbox_read_file",
      }),
      makeMessageRow(7, "assistant", "Here is the README."),
      makeMessageRow(8, "owner", "thanks"),
      makeMessageRow(9, "assistant", "welcome"),
      makeMessageRow(10, "owner", "next step"),
    ];
    const split = selectAutoCompactionSplit(toolRows, 6);
    expect(split).not.toBeNull();
    // Candidate index was 10 - 6 = 4 (id=5, tool tc1); must walk back to index 3 (id=4, assistant toolCalls)
    expect(split!.olderRows.map((r) => r.id)).toEqual([1, 2, 3]);
    expect(split!.keptRows.map((r) => r.id)).toEqual([4, 5, 6, 7, 8, 9, 10]);
    expect(split!.summaryThroughMessageId).toBe(3);
    expect(split!.keptRows[0]?.role).toBe("assistant");

    // Interleaved Owner steering message between assistant(toolCalls) and tool result
    const steeredRows: MessageRow[] = [
      makeMessageRow(1, "owner", "old 1"),
      makeMessageRow(2, "assistant", "old 2"),
      makeMessageRow(3, "assistant", "", {
        toolCalls: JSON.stringify([
          { id: "tc-steer", name: "sandbox_read_file", arguments: { path: "a.txt" } },
        ]),
      }),
      makeMessageRow(4, "owner", "actually also check b.txt"),
      makeMessageRow(5, "tool", "contents of a.txt", {
        toolCallId: "tc-steer",
        toolName: "sandbox_read_file",
      }),
      makeMessageRow(6, "assistant", "got it"),
      makeMessageRow(7, "owner", "q1"),
      makeMessageRow(8, "assistant", "a1"),
      makeMessageRow(9, "owner", "q2"),
    ];
    const steeredSplit = selectAutoCompactionSplit(steeredRows, 6);
    expect(steeredSplit).not.toBeNull();
    // Candidate index 3 (id=4, owner steering) sits between id=3 assistant(tc-steer) and id=5 tool(tc-steer)
    expect(steeredSplit!.olderRows.map((r) => r.id)).toEqual([1, 2]);
    expect(steeredSplit!.keptRows[0]?.id).toBe(3);
    expect(steeredSplit!.summaryThroughMessageId).toBe(2);

    // If the entire prefix is tied to a single tool sequence starting at index 0, return null
    const unsplittable: MessageRow[] = [
      makeMessageRow(1, "assistant", "", {
        toolCalls: JSON.stringify([
          { id: "tc-root", name: "sandbox_list_dir", arguments: {} },
        ]),
      }),
      makeMessageRow(2, "owner", "steer"),
      makeMessageRow(3, "tool", "res", {
        toolCallId: "tc-root",
        toolName: "sandbox_list_dir",
      }),
      makeMessageRow(4, "assistant", "a"),
      makeMessageRow(5, "owner", "b"),
      makeMessageRow(6, "assistant", "c"),
      makeMessageRow(7, "owner", "d"),
      makeMessageRow(8, "assistant", "e"),
    ];
    expect(selectAutoCompactionSplit(unsplittable, 6)).toBeNull();
  });

  describe("AutoCompactionCoordinator end-to-end persistence & metering", () => {
    let temp: TempDir;
    let handle: DatabaseHandle;

    beforeEach(async () => {
      temp = await createTempDir("m3-auto-compaction");
      handle = openDatabase({ dbPath: path.join(temp.dir, "muse.sqlite3") });
      const now = 1_700_000_000_000;
      handle.db
        .insert(threadsTable)
        .values({
          id: "main",
          kind: "main",
          title: "Main Chat",
          createdAt: now,
          updatedAt: now,
        })
        .run();
    });

    afterEach(async () => {
      handle.close();
      await temp.cleanup();
    });

    function seedThreadMessages(
      rows: Array<{
        role: "owner" | "assistant" | "tool";
        content: string;
        toolCallId?: string | null;
        toolName?: string | null;
        toolCalls?: string | null;
      }>,
    ): number[] {
      const ids: number[] = [];
      let ts = 1_700_000_000_000;
      for (const row of rows) {
        ts += 1000;
        const inserted = handle.db
          .insert(messagesTable)
          .values({
            threadId: "main",
            role: row.role,
            content: row.content,
            status: "complete",
            toolCallId: row.toolCallId ?? null,
            toolName: row.toolName ?? null,
            toolCalls: row.toolCalls ?? null,
            createdAt: ts,
            updatedAt: ts,
          })
          .returning({ id: messagesTable.id })
          .get();
        ids.push(inserted.id);
      }
      return ids;
    }

    function createCoordinatorHarness(
      gateway: LlmGateway,
      options: { softThresholdTokens?: number; keepRecentMessages?: number } = {},
    ) {
      let currentMs = 1_700_000_500_000;
      const clock = () => new Date(currentMs);
      const vault = new Vault(handle.db, TEST_MASTER_KEY);
      const models = new ModelSettingsService(handle.db, vault, { clock });
      models.setProviderKey("anthropic", "sk-ant-test-key-1234");
      models.setRoute("reasoning", "anthropic", "claude-sonnet-4-5");
      const usage = new UsageService({ db: handle.db, clock });
      const contextCompactor = new ContextCompactor({
        db: handle.db,
        clock,
        models,
        gateway,
        usage,
        isClosed: () => false,
        hasActiveRun: () => false,
      });
      const coordinator = new AutoCompactionCoordinator({
        contextCompactor,
        clock,
        models,
        gateway,
        usage,
        isClosed: () => false,
        softThresholdTokens: options.softThresholdTokens ?? 80_000,
        keepRecentMessages: options.keepRecentMessages ?? 6,
      });
      return {
        coordinator,
        contextCompactor,
        usage,
        advanceClock: (ms: number) => {
          currentMs += ms;
        },
      };
    }

    it("proactively compacts only olderRows when estimated tokens >= softThresholdTokens, persists summaryThroughMessageId, and records usage", async () => {
      const ids = seedThreadMessages([
        { role: "owner", content: "OLDER_FACT_ALPHA: We chose SQLite WAL mode." },
        { role: "assistant", content: "OLDER_REPLY_ALPHA: Noted WAL mode." },
        { role: "owner", content: "OLDER_FACT_BETA: Keep port 3000." },
        { role: "assistant", content: "OLDER_REPLY_BETA: Port 3000 saved." },
        { role: "owner", content: "RECENT_1: Open notes" },
        {
          role: "assistant",
          content: "",
          toolCalls: JSON.stringify([
            { id: "tc-recent", name: "sandbox_list_dir", arguments: { path: "notes" } },
          ]),
        },
        {
          role: "tool",
          content: "RECENT_TOOL_RESULT: plan.md",
          toolCallId: "tc-recent",
          toolName: "sandbox_list_dir",
        },
        { role: "assistant", content: "RECENT_4: Found plan.md." },
        { role: "owner", content: "RECENT_5: Summarize it." },
        { role: "assistant", content: "RECENT_6: Summary ready." },
      ]);

      const gateway = new ScriptedLlmGateway();
      gateway.enqueue(
        scriptedStreamText(["Decisions: SQLite WAL mode and port 3000."], {
          usage: { inputTokens: 420, outputTokens: 35 },
        }),
      );

      const { coordinator, contextCompactor, usage } = createCoordinatorHarness(
        gateway,
        { softThresholdTokens: 500, keepRecentMessages: 6 },
      );

      // Below threshold: does not compact
      const skipped = await coordinator.maybeCompact({
        threadId: "main",
        runId: "run-proactive-1",
        conversation: [{ role: "user", content: "tiny" }],
      });
      expect(skipped.compacted).toBe(false);
      expect(gateway.requests).toHaveLength(0);

      // At/above threshold: compacts older rows only
      const largeConversation = [
        { role: "user" as const, content: "x".repeat(2_000) },
      ];
      const result = await coordinator.maybeCompact({
        threadId: "main",
        runId: "run-proactive-1",
        conversation: largeConversation,
      });

      expect(result.compacted).toBe(true);
      expect(result.estimatedTokensBefore).toBeGreaterThanOrEqual(500);
      expect(result.summaryThroughMessageId).toBe(ids[3]);

      // Gateway received context_compaction purpose with ONLY older rows
      expect(gateway.requests).toHaveLength(1);
      expect(gateway.requests[0]?.purpose).toBe("context_compaction");
      const promptText = JSON.stringify(gateway.requests[0]?.messages);
      expect(promptText).toContain("OLDER_FACT_ALPHA");
      expect(promptText).toContain("OLDER_REPLY_BETA");
      expect(promptText).not.toContain("RECENT_1");
      expect(promptText).not.toContain("RECENT_TOOL_RESULT");

      // Snapshot now holds summary + untouched recent messages
      const snapshot = contextCompactor.snapshot("main");
      expect(snapshot.summary).toBe(
        "Decisions: SQLite WAL mode and port 3000.",
      );
      expect(snapshot.boundary).toBe(ids[3]);
      expect(snapshot.messages.map((m) => m.id)).toEqual(ids.slice(4));

      // Usage tokens were recorded on UsageService
      const records = usage.listRecords({
        threadId: "main",
        runId: "run-proactive-1",
      });
      expect(records).toHaveLength(1);
      expect(records[0]).toMatchObject({
        provider: "anthropic",
        model: "claude-sonnet-4-5",
        role: "reasoning",
        inputTokens: 420,
        outputTokens: 35,
      });
    });

    it("supports reactive force: true compaction below softThresholdTokens and degrades gracefully on non-abort failure while rethrowing AbortError", async () => {
      const ids = seedThreadMessages(
        Array.from({ length: 10 }, (_, idx) => ({
          role: idx % 2 === 0 ? ("owner" as const) : ("assistant" as const),
          content: `turn-${idx + 1}`,
        })),
      );

      // 1. Reactive force: true succeeds even below huge soft threshold
      const gateway = new ScriptedLlmGateway();
      gateway.enqueue(
        scriptedStreamText(["Forced reactive summary."], {
          usage: { inputTokens: 150, outputTokens: 20 },
        }),
      );
      const { coordinator, contextCompactor } = createCoordinatorHarness(
        gateway,
        { softThresholdTokens: 500_000, keepRecentMessages: 6 },
      );

      const forced = await coordinator.maybeCompact({
        threadId: "main",
        runId: "run-reactive-1",
        conversation: [{ role: "user", content: "small payload" }],
        force: true,
      });
      expect(forced.compacted).toBe(true);
      expect(forced.summaryThroughMessageId).toBe(ids[3]);
      expect(contextCompactor.snapshot("main").summary).toBe(
        "Forced reactive summary.",
      );

      // Seed 6 more messages so another split is available
      seedThreadMessages(
        Array.from({ length: 6 }, (_, idx) => ({
          role: idx % 2 === 0 ? ("owner" as const) : ("assistant" as const),
          content: `extra-${idx + 1}`,
        })),
      );

      // 2. Non-abort failure degrades gracefully to { compacted: false }
      const failingGateway: LlmGateway = {
        async *stream(): AsyncIterable<LlmStreamEvent> {
          throw new Error("Temporary upstream crash");
        },
      };
      const failingHarness = createCoordinatorHarness(failingGateway, {
        softThresholdTokens: 10,
      });
      const degraded = await failingHarness.coordinator.maybeCompact({
        threadId: "main",
        runId: "run-degraded",
        conversation: [{ role: "user", content: "x".repeat(200) }],
      });
      expect(degraded.compacted).toBe(false);

      // 3. AbortError is rethrown cleanly
      const abortController = new AbortController();
      abortController.abort();
      await expect(
        failingHarness.coordinator.maybeCompact({
          threadId: "main",
          runId: "run-aborted",
          conversation: [{ role: "user", content: "x".repeat(200) }],
          signal: abortController.signal,
        }),
      ).rejects.toMatchObject({ name: "AbortError" });
    });

    it("caps oversized olderRows (messages and toolCalls) with a [truncated for compaction] marker so reactive compaction never overflows the summarizer", async () => {
      const rows: Array<{
        role: "owner" | "assistant" | "tool";
        content: string;
        toolCallId?: string | null;
        toolName?: string | null;
        toolCalls?: string | null;
      }> = [
        { role: "owner", content: "Process these huge files." },
        {
          role: "assistant",
          content: "",
          toolCalls: JSON.stringify([
            {
              id: "tc-huge-write",
              name: "sandbox_write_file",
              arguments: { path: "big.txt", content: "W".repeat(150_000) },
            },
          ]),
        },
        {
          role: "tool",
          content: "T".repeat(200_000),
          toolCallId: "tc-huge-write",
          toolName: "sandbox_write_file",
        },
      ];
      for (let i = 0; i < 18; i += 1) {
        rows.push({
          role: i % 2 === 0 ? "owner" : "assistant",
          content: `older-chunk-${i}: ${"M".repeat(10_000)}`,
        });
      }
      rows.push(
        { role: "owner", content: "RECENT_KEEP_1" },
        { role: "assistant", content: "RECENT_KEEP_2" },
      );
      seedThreadMessages(rows);

      const gateway = new ScriptedLlmGateway();
      gateway.enqueue(
        scriptedStreamText(["Compacted summary of oversized history."], {
          usage: { inputTokens: 800, outputTokens: 40 },
        }),
      );
      const { coordinator } = createCoordinatorHarness(gateway, {
        softThresholdTokens: 500_000,
        keepRecentMessages: 6,
      });

      const result = await coordinator.maybeCompact({
        threadId: "main",
        runId: "run-oversized-reactive",
        conversation: [{ role: "user", content: "huge overflow" }],
        force: true,
        keepRecentMessages: 2,
      });

      expect(result.compacted).toBe(true);
      expect(gateway.requests).toHaveLength(1);
      const userPrompt = String(
        gateway.requests[0]?.messages.find((m) => m.role === "user")?.content ??
          "",
      );
      expect(userPrompt.length).toBeLessThanOrEqual(140_000);
      expect(userPrompt).toContain("[truncated for compaction]");
      expect(userPrompt).not.toContain("RECENT_KEEP_1");
    });

    it("invokes onCompacting BEFORE compaction and onCompacted right BEFORE streamModelTurn in both proactive and reactive paths", async () => {
      seedThreadMessages(
        Array.from({ length: 10 }, (_, idx) => ({
          role: idx % 2 === 0 ? ("owner" as const) : ("assistant" as const),
          content: `history-msg-${idx + 1}`,
        })),
      );

      // 1. Below threshold: neither onCompacting nor onCompacted fires.
      const normalEvents: string[] = [];
      const normalGateway: LlmGateway = {
        async *stream(req) {
          normalEvents.push(
            req.purpose === "context_compaction" ? "llm:compact" : "llm:turn",
          );
          yield { type: "text-delta", text: "Normal reply" };
          yield {
            type: "done",
            usage: { inputTokens: 10, outputTokens: 5 },
            finishReason: "stop",
          };
        },
      };
      const normalHarness = createCoordinatorHarness(normalGateway, {
        softThresholdTokens: 50_000,
      });
      await streamModelTurnWithAutoCompaction({
        autoCompactor: normalHarness.coordinator,
        gateway: normalGateway,
        request: makeStreamRequest({
          messages: [{ role: "user", content: "short" }],
        }),
        signal: new AbortController().signal,
        rebuildConversation: async () => {
          normalEvents.push("rebuild");
          return [{ role: "user", content: "rebuilt" }];
        },
        onCompacting: () => normalEvents.push("onCompacting"),
        onCompacted: () => normalEvents.push("onCompacted"),
      });
      expect(normalEvents).toEqual(["llm:turn"]);

      // 2. Proactive compaction: onCompacting BEFORE llm:compact, onCompacted AFTER rebuild and BEFORE llm:turn.
      const proactiveEvents: string[] = [];
      const proactiveGateway: LlmGateway = {
        async *stream(req) {
          if (req.purpose === "context_compaction") {
            proactiveEvents.push("llm:compact");
            yield { type: "text-delta", text: "Proactive summary." };
            yield {
              type: "done",
              usage: { inputTokens: 50, outputTokens: 10 },
              finishReason: "stop",
            };
            return;
          }
          proactiveEvents.push("llm:turn");
          yield { type: "text-delta", text: "Proactive turn reply" };
          yield {
            type: "done",
            usage: { inputTokens: 30, outputTokens: 10 },
            finishReason: "stop",
          };
        },
      };
      const proactiveHarness = createCoordinatorHarness(proactiveGateway, {
        softThresholdTokens: 100,
      });
      const proactiveTurn = await streamModelTurnWithAutoCompaction({
        autoCompactor: proactiveHarness.coordinator,
        gateway: proactiveGateway,
        request: makeStreamRequest({
          messages: [{ role: "user", content: "x".repeat(500) }],
        }),
        signal: new AbortController().signal,
        rebuildConversation: async () => {
          proactiveEvents.push("rebuild");
          return [{ role: "user", content: "rebuilt conversation" }];
        },
        onCompacting: () => proactiveEvents.push("onCompacting"),
        onCompacted: () => proactiveEvents.push("onCompacted"),
      });
      expect(proactiveTurn.content).toBe("Proactive turn reply");
      expect(proactiveEvents).toEqual([
        "onCompacting",
        "llm:compact",
        "rebuild",
        "onCompacted",
        "llm:turn",
      ]);

      // Seed fresh rows so reactive compaction has a splittable history.
      seedThreadMessages(
        Array.from({ length: 6 }, (_, idx) => ({
          role: idx % 2 === 0 ? ("owner" as const) : ("assistant" as const),
          content: `reactive-msg-${idx + 1}`,
        })),
      );

      // 3. Proactive compaction degradation still calls onCompacted to restore status phrase.
      const degradedEvents: string[] = [];
      let compactAttempts = 0;
      const degradedGateway: LlmGateway = {
        async *stream(req) {
          if (req.purpose === "context_compaction") {
            compactAttempts += 1;
            degradedEvents.push("llm:compact");
            throw Object.assign(new Error("Service unavailable"), {
              statusCode: 503,
            });
          }
          degradedEvents.push("llm:turn");
          yield { type: "text-delta", text: "Continued after degradation" };
          yield {
            type: "done",
            usage: { inputTokens: 20, outputTokens: 5 },
            finishReason: "stop",
          };
        },
      };
      const degradedHarness = createCoordinatorHarness(degradedGateway, {
        softThresholdTokens: 100,
      });
      await streamModelTurnWithAutoCompaction({
        autoCompactor: degradedHarness.coordinator,
        gateway: degradedGateway,
        request: makeStreamRequest({
          messages: [{ role: "user", content: "x".repeat(500) }],
        }),
        signal: new AbortController().signal,
        rebuildConversation: async () => {
          degradedEvents.push("rebuild");
          return [{ role: "user", content: "rebuilt" }];
        },
        onCompacting: () => degradedEvents.push("onCompacting"),
        onCompacted: () => degradedEvents.push("onCompacted"),
      });
      // Compaction uses retryPolicy { maxRetries: 0 } -> exactly 1 attempt on 503.
      expect(compactAttempts).toBe(1);
      expect(degradedEvents).toEqual([
        "onCompacting",
        "llm:compact",
        "onCompacted",
        "llm:turn",
      ]);

      // 4. Reactive compaction on context-length overflow:
      const reactiveEvents: string[] = [];
      let overflowThrown = false;
      const reactiveGateway: LlmGateway = {
        async *stream(req) {
          if (req.purpose === "context_compaction") {
            reactiveEvents.push("llm:compact");
            yield { type: "text-delta", text: "Reactive summary." };
            yield {
              type: "done",
              usage: { inputTokens: 40, outputTokens: 10 },
              finishReason: "stop",
            };
            return;
          }
          if (!overflowThrown) {
            overflowThrown = true;
            reactiveEvents.push("llm:turn:overflow");
            throw Object.assign(new Error("maximum context length exceeded"), {
              statusCode: 400,
            });
          }
          reactiveEvents.push("llm:turn:recovered");
          yield { type: "text-delta", text: "Recovered reply" };
          yield {
            type: "done",
            usage: { inputTokens: 25, outputTokens: 8 },
            finishReason: "stop",
          };
        },
      };
      const reactiveHarness = createCoordinatorHarness(reactiveGateway, {
        softThresholdTokens: 500_000,
      });
      const reactiveTurn = await streamModelTurnWithAutoCompaction({
        autoCompactor: reactiveHarness.coordinator,
        gateway: reactiveGateway,
        request: makeStreamRequest({
          messages: [{ role: "user", content: "prompt" }],
        }),
        signal: new AbortController().signal,
        rebuildConversation: async () => {
          reactiveEvents.push("rebuild");
          return [{ role: "user", content: "compacted prompt" }];
        },
        onCompacting: () => reactiveEvents.push("onCompacting"),
        onCompacted: () => reactiveEvents.push("onCompacted"),
      });
      expect(reactiveTurn.content).toBe("Recovered reply");
      expect(reactiveEvents).toEqual([
        "llm:turn:overflow",
        "onCompacting",
        "llm:compact",
        "rebuild",
        "onCompacted",
        "llm:turn:recovered",
      ]);
    });
  });
});
