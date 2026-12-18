import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import { CloudLlmGateway, type LlmStreamEvent } from "../src/llm/gateway.js";
import { ModelSettingsService } from "../src/llm/settings.js";
import { Vault } from "../src/vault/vault.js";
import {
  createTempDir,
  startHttpServer,
  TEST_MASTER_KEY,
  type RunningServer,
  type TempDir,
} from "./helpers.js";

function sseChunk(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

function sseEvent(type: string, payload: unknown): string {
  return `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
}

function collectReasoning(events: LlmStreamEvent[]): string {
  return events
    .filter(
      (event): event is Extract<LlmStreamEvent, { type: "reasoning-delta" }> =>
        event.type === "reasoning-delta",
    )
    .map((event) => event.text)
    .join("");
}

describe("CloudLlmGateway reasoning capture", () => {
  let temp: TempDir;
  let handle: DatabaseHandle;
  let server: RunningServer | null = null;

  beforeEach(async () => {
    temp = await createTempDir("cloud-gateway-reasoning");
    handle = openDatabase({ dbPath: path.join(temp.dir, "muse.sqlite3") });
  });

  afterEach(async () => {
    await server?.close();
    server = null;
    handle.close();
    await temp.cleanup();
  });

  it("captures OpenAI-compatible reasoning_content and reasoning deltas", async () => {
    const providerApp = new Hono();
    providerApp.post("/v1/chat/completions", async () => {
      const body = [
        sseChunk({
          id: "chatcmpl-reason",
          object: "chat.completion.chunk",
          created: 1,
          model: "gpt-5-mini",
          choices: [
            {
              index: 0,
              delta: { role: "assistant", reasoning_content: "思考A" },
              finish_reason: null,
            },
          ],
        }),
        sseChunk({
          id: "chatcmpl-reason",
          object: "chat.completion.chunk",
          created: 1,
          model: "gpt-5-mini",
          choices: [
            {
              index: 0,
              delta: { reasoning: "思考B" },
              finish_reason: null,
            },
          ],
        }),
        sseChunk({
          id: "chatcmpl-reason",
          object: "chat.completion.chunk",
          created: 1,
          model: "gpt-5-mini",
          choices: [
            {
              index: 0,
              delta: { content: "答案" },
              finish_reason: null,
            },
          ],
        }),
        sseChunk({
          id: "chatcmpl-reason",
          object: "chat.completion.chunk",
          created: 1,
          model: "gpt-5-mini",
          choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
          usage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 },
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
      threadId: "main",
      runId: "run-reasoning",
      step: 0,
      messages: [{ role: "user", content: "Think" }],
    })) {
      events.push(event);
    }
    expect(collectReasoning(events)).toBe("思考A思考B");
    expect(
      events
        .filter(
          (event): event is Extract<LlmStreamEvent, { type: "text-delta" }> =>
            event.type === "text-delta",
        )
        .map((event) => event.text)
        .join(""),
    ).toBe("答案");
  });

  it("captures Anthropic thinking deltas as reasoning-delta events", async () => {
    const providerApp = new Hono();
    providerApp.post("/v1/messages", async () => {
      const body = [
        sseEvent("message_start", {
          type: "message_start",
          message: {
            id: "msg_1",
            type: "message",
            role: "assistant",
            model: "claude-sonnet-4-5",
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 12, output_tokens: 1 },
          },
        }),
        sseEvent("content_block_start", {
          type: "content_block_start",
          index: 0,
          content_block: { type: "thinking", thinking: "" },
        }),
        sseEvent("content_block_delta", {
          type: "content_block_delta",
          index: 0,
          delta: { type: "thinking_delta", thinking: "深入思考" },
        }),
        sseEvent("content_block_stop", {
          type: "content_block_stop",
          index: 0,
        }),
        sseEvent("content_block_start", {
          type: "content_block_start",
          index: 1,
          content_block: { type: "text", text: "" },
        }),
        sseEvent("content_block_delta", {
          type: "content_block_delta",
          index: 1,
          delta: { type: "text_delta", text: "最终答案" },
        }),
        sseEvent("content_block_stop", {
          type: "content_block_stop",
          index: 1,
        }),
        sseEvent("message_delta", {
          type: "message_delta",
          delta: { stop_reason: "end_turn", stop_sequence: null },
          usage: { output_tokens: 6 },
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
      threadId: "main",
      runId: "run-thinking",
      step: 0,
      messages: [{ role: "user", content: "Think" }],
    })) {
      events.push(event);
    }
    expect(collectReasoning(events)).toBe("深入思考");
    expect(
      events
        .filter(
          (event): event is Extract<LlmStreamEvent, { type: "text-delta" }> =>
            event.type === "text-delta",
        )
        .map((event) => event.text)
        .join(""),
    ).toBe("最终答案");
  });
});
