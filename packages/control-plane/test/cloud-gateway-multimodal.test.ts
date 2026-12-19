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

const SAMPLE_IMAGE_BASE64 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03, 0x04,
]).toString("base64");

function sseChunk(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

function sseEvent(type: string, payload: unknown): string {
  return `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
}

function openAiTextStream(text: string): string {
  return [
    sseChunk({
      id: "chatcmpl-vision",
      object: "chat.completion.chunk",
      created: 1,
      model: "gpt-5-mini",
      choices: [
        {
          index: 0,
          delta: { role: "assistant", content: text },
          finish_reason: null,
        },
      ],
    }),
    sseChunk({
      id: "chatcmpl-vision",
      object: "chat.completion.chunk",
      created: 1,
      model: "gpt-5-mini",
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      usage: { prompt_tokens: 20, completion_tokens: 5, total_tokens: 25 },
    }),
    "data: [DONE]\n\n",
  ].join("");
}

function anthropicTextStream(text: string): string {
  return [
    sseEvent("message_start", {
      type: "message_start",
      message: {
        id: "msg_vision",
        type: "message",
        role: "assistant",
        model: "claude-sonnet-4-5",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 20, output_tokens: 1 },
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
      delta: { type: "text_delta", text },
    }),
    sseEvent("content_block_stop", { type: "content_block_stop", index: 0 }),
    sseEvent("message_delta", {
      type: "message_delta",
      delta: { stop_reason: "end_turn", stop_sequence: null },
      usage: { output_tokens: 5 },
    }),
    sseEvent("message_stop", { type: "message_stop" }),
  ].join("");
}

async function collect(events: AsyncIterable<LlmStreamEvent>): Promise<string> {
  let text = "";
  for await (const event of events) {
    if (event.type === "text-delta") text += event.text;
  }
  return text;
}

describe("CloudLlmGateway multimodal vision input", () => {
  let temp: TempDir;
  let handle: DatabaseHandle;
  let server: RunningServer | null = null;

  beforeEach(async () => {
    temp = await createTempDir("cloud-gateway-vision");
    handle = openDatabase({ dbPath: path.join(temp.dir, "muse.sqlite3") });
  });

  afterEach(async () => {
    await server?.close();
    server = null;
    handle.close();
    await temp.cleanup();
  });

  it("sends base64 image parts to an OpenAI-compatible adapter", async () => {
    const captured: Array<Record<string, unknown>> = [];
    const providerApp = new Hono();
    providerApp.post("/v1/chat/completions", async (c) => {
      captured.push((await c.req.json()) as Record<string, unknown>);
      return new Response(openAiTextStream("I see a PNG."), {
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

    const text = await collect(
      gateway.stream({
        role: "reasoning",
        provider: "openai",
        model: "gpt-5-mini",
        threadId: "main",
        runId: "run-vision",
        step: 0,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "What is in this image?" },
              {
                type: "image",
                image: SAMPLE_IMAGE_BASE64,
                mimeType: "image/png",
              },
            ],
          },
        ],
      }),
    );

    expect(text).toBe("I see a PNG.");
    const messages = captured[0]?.messages as Array<{
      role: string;
      content: unknown;
    }>;
    expect(messages[0]?.role).toBe("user");
    expect(Array.isArray(messages[0]?.content)).toBe(true);
    const parts = messages[0]?.content as Array<Record<string, unknown>>;
    expect(parts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "text", text: "What is in this image?" }),
        expect.objectContaining({
          type: "image_url",
          image_url: expect.objectContaining({
            url: `data:image/png;base64,${SAMPLE_IMAGE_BASE64}`,
          }),
        }),
      ]),
    );
  });

  it("sends base64 image blocks to the Anthropic adapter", async () => {
    const captured: Array<Record<string, unknown>> = [];
    const providerApp = new Hono();
    providerApp.post("/v1/messages", async (c) => {
      captured.push((await c.req.json()) as Record<string, unknown>);
      return new Response(anthropicTextStream("Anthropic sees it."), {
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

    const text = await collect(
      gateway.stream({
        role: "reasoning",
        provider: "anthropic",
        model: "claude-sonnet-4-5",
        threadId: "main",
        runId: "run-vision-anthropic",
        step: 0,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "Describe it." },
              {
                type: "image",
                image: `data:image/png;base64,${SAMPLE_IMAGE_BASE64}`,
                mimeType: "image/png",
              },
            ],
          },
        ],
      }),
    );

    expect(text).toBe("Anthropic sees it.");
    const messages = captured[0]?.messages as Array<{
      role: string;
      content: unknown;
    }>;
    const parts = messages[0]?.content as Array<Record<string, unknown>>;
    expect(parts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "text", text: "Describe it." }),
        expect.objectContaining({
          type: "image",
          source: {
            type: "base64",
            media_type: "image/png",
            data: SAMPLE_IMAGE_BASE64,
          },
        }),
      ]),
    );
  });

  it("sends multimodal parts through OpenRouter chat completions", async () => {
    const captured: Array<Record<string, unknown>> = [];
    const providerApp = new Hono();
    providerApp.post("/v1/chat/completions", async (c) => {
      captured.push((await c.req.json()) as Record<string, unknown>);
      return new Response(openAiTextStream("OpenRouter sees it."), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    });
    server = await startHttpServer(providerApp);

    const vault = new Vault(handle.db, TEST_MASTER_KEY);
    const models = new ModelSettingsService(handle.db, vault);
    models.setProviderKey("openrouter", "sk-or-test-key-9999");
    models.setRoute("reasoning", "openrouter", "openai/gpt-5");
    const gateway = new CloudLlmGateway({
      models,
      baseUrls: { openrouter: `${server.url}/v1` },
    });

    const text = await collect(
      gateway.stream({
        role: "reasoning",
        provider: "openrouter",
        model: "openai/gpt-5",
        threadId: "main",
        runId: "run-vision-openrouter",
        step: 0,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "OpenRouter image" },
              {
                type: "image",
                image: SAMPLE_IMAGE_BASE64,
                mimeType: "image/png",
              },
            ],
          },
        ],
      }),
    );

    expect(text).toBe("OpenRouter sees it.");
    const messages = captured[0]?.messages as Array<{
      role: string;
      content: unknown;
    }>;
    const parts = messages[0]?.content as Array<Record<string, unknown>>;
    expect(parts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "text", text: "OpenRouter image" }),
        expect.objectContaining({
          type: "image_url",
          image_url: expect.objectContaining({
            url: `data:image/png;base64,${SAMPLE_IMAGE_BASE64}`,
          }),
        }),
      ]),
    );
  });

  it("sends inline image data to the Gemini adapter", async () => {
    const captured: Array<Record<string, unknown>> = [];
    const providerApp = new Hono();
    providerApp.post(
      "/v1beta/models/gemini-2.5-flash:streamGenerateContent",
      async (c) => {
        captured.push((await c.req.json()) as Record<string, unknown>);
        const body = [
          sseChunk({
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [{ text: "Gemini sees it." }],
                },
                finishReason: null,
                index: 0,
              },
            ],
          }),
          sseChunk({
            candidates: [
              {
                content: { role: "model", parts: [{ text: "" }] },
                finishReason: "STOP",
                index: 0,
              },
            ],
            usageMetadata: {
              promptTokenCount: 20,
              candidatesTokenCount: 5,
              totalTokenCount: 25,
            },
          }),
        ].join("");
        return new Response(body, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      },
    );
    server = await startHttpServer(providerApp);

    const vault = new Vault(handle.db, TEST_MASTER_KEY);
    const models = new ModelSettingsService(handle.db, vault);
    models.setProviderKey("gemini", "gemini-test-key-9999");
    models.setRoute("reasoning", "gemini", "gemini-2.5-flash");
    const gateway = new CloudLlmGateway({
      models,
      baseUrls: { gemini: `${server.url}/v1beta` },
    });

    const text = await collect(
      gateway.stream({
        role: "reasoning",
        provider: "gemini",
        model: "gemini-2.5-flash",
        threadId: "main",
        runId: "run-vision-gemini",
        step: 0,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "Gemini image" },
              {
                type: "image",
                image: SAMPLE_IMAGE_BASE64,
                mimeType: "image/png",
              },
            ],
          },
        ],
      }),
    );

    expect(text).toBe("Gemini sees it.");
    const contents = captured[0]?.contents as Array<{
      role?: string;
      parts?: Array<Record<string, unknown>>;
    }>;
    expect(contents[0]?.parts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: "Gemini image" }),
        expect.objectContaining({
          inlineData: {
            mimeType: "image/png",
            data: SAMPLE_IMAGE_BASE64,
          },
        }),
      ]),
    );
  });
});
