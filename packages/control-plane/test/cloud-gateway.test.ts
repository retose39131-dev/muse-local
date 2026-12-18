import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import {
  CloudLlmGateway,
  type LlmStreamEvent,
} from "../src/llm/gateway.js";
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

describe("CloudLlmGateway multi-provider adapter", () => {
  let temp: TempDir;
  let handle: DatabaseHandle;
  let server: RunningServer | null = null;

  beforeEach(async () => {
    temp = await createTempDir("cloud-gateway");
    handle = openDatabase({ dbPath: path.join(temp.dir, "muse.sqlite3") });
  });

  afterEach(async () => {
    await server?.close();
    server = null;
    handle.close();
    await temp.cleanup();
  });

  it("surfaces model tool calls and sends tool results back through the cloud adapter", async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];

    const providerApp = new Hono();
    providerApp.post("/v1/chat/completions", async (c) => {
      const body = (await c.req.json()) as Record<string, unknown>;
      capturedBodies.push(body);
      const first = capturedBodies.length === 1;
      const chunk = first
        ? {
            id: "chatcmpl-tool",
            object: "chat.completion.chunk",
            created: 1,
            model: "gpt-5-mini",
            choices: [
              {
                index: 0,
                delta: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      index: 0,
                      id: "call_1",
                      type: "function",
                      function: {
                        name: "sandbox_list_dir",
                        arguments: JSON.stringify({ path: "notes" }),
                      },
                    },
                  ],
                },
                finish_reason: null,
              },
            ],
          }
        : {
            id: "chatcmpl-tool",
            object: "chat.completion.chunk",
            created: 1,
            model: "gpt-5-mini",
            choices: [
              {
                index: 0,
                delta: { role: "assistant", content: "Done with notes." },
                finish_reason: null,
              },
            ],
          };
      const finish = {
        id: "chatcmpl-tool",
        object: "chat.completion.chunk",
        created: 1,
        model: "gpt-5-mini",
        choices: [
          {
            index: 0,
            delta: {},
            finish_reason: first ? "tool_calls" : "stop",
          },
        ],
        usage: { prompt_tokens: 15, completion_tokens: 6, total_tokens: 21 },
      };
      const bodyText = `${sseChunk(chunk)}${sseChunk(finish)}data: [DONE]\n\n`;
      return new Response(bodyText, {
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

    const tools = [
      {
        name: "sandbox_list_dir",
        description: "List a Sandbox workspace directory",
        parameters: {
          type: "object",
          properties: { path: { type: "string" } },
        },
      },
    ];

    const firstEvents: LlmStreamEvent[] = [];
    for await (const event of gateway.stream({
      role: "reasoning",
      provider: "openai",
      model: "gpt-5-mini",
      threadId: "main",
      runId: "run-tool",
      step: 0,
      messages: [{ role: "user", content: "List notes" }],
      tools,
    })) {
      firstEvents.push(event);
    }

    expect(firstEvents).toEqual(
      expect.arrayContaining([
        {
          type: "tool-call",
          toolCallId: "call_1",
          toolName: "sandbox_list_dir",
          input: { path: "notes" },
        },
        expect.objectContaining({ type: "done" }),
      ]),
    );
    expect(
      (capturedBodies[0]?.tools as Array<{ function?: { name?: string } }>)[0]
        ?.function?.name,
    ).toBe("sandbox_list_dir");

    const secondEvents: LlmStreamEvent[] = [];
    for await (const event of gateway.stream({
      role: "reasoning",
      provider: "openai",
      model: "gpt-5-mini",
      threadId: "main",
      runId: "run-tool",
      step: 1,
      messages: [
        { role: "user", content: "List notes" },
        {
          role: "assistant",
          content: "",
          toolCalls: [
            {
              id: "call_1",
              name: "sandbox_list_dir",
              arguments: { path: "notes" },
            },
          ],
        },
        {
          role: "tool",
          toolCallId: "call_1",
          toolName: "sandbox_list_dir",
          content: "path: notes\nentries (1):\n- plan.md (file, 12 bytes)",
        },
      ],
      tools,
    })) {
      secondEvents.push(event);
    }

    expect(
      secondEvents
        .filter(
          (event): event is Extract<LlmStreamEvent, { type: "text-delta" }> =>
            event.type === "text-delta",
        )
        .map((event) => event.text)
        .join(""),
    ).toBe("Done with notes.");
    const secondMessages = capturedBodies[1]?.messages as Array<{
      role?: string;
      tool_call_id?: string;
      content?: unknown;
    }>;
    const toolMessage = secondMessages.find((message) => message.role === "tool");
    expect(toolMessage?.tool_call_id).toBe("call_1");
    expect(JSON.stringify(toolMessage?.content)).toContain("plan.md");
  });

  it("uses the routed model and Vault API key against an OpenAI-compatible endpoint", async () => {
    let capturedAuthorization: string | null = null;
    let capturedBody: {
      model?: string;
      messages?: Array<{ role: string; content: unknown }>;
    } | null = null;

    const providerApp = new Hono();
    providerApp.post("/v1/chat/completions", async (c) => {
      capturedAuthorization = c.req.header("authorization") ?? null;
      capturedBody = (await c.req.json()) as typeof capturedBody;
      const body = [
        sseChunk({
          id: "chatcmpl-test",
          object: "chat.completion.chunk",
          created: 1,
          model: "gpt-5-mini",
          choices: [
            {
              index: 0,
              delta: { role: "assistant", content: "Hello" },
              finish_reason: null,
            },
          ],
        }),
        sseChunk({
          id: "chatcmpl-test",
          object: "chat.completion.chunk",
          created: 1,
          model: "gpt-5-mini",
          choices: [
            {
              index: 0,
              delta: { content: " world" },
              finish_reason: null,
            },
          ],
        }),
        sseChunk({
          id: "chatcmpl-test",
          object: "chat.completion.chunk",
          created: 1,
          model: "gpt-5-mini",
          choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
          usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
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
      runId: "run-1",
      step: 0,
      messages: [{ role: "user", content: "Hi Muse" }],
    })) {
      events.push(event);
    }

    expect(capturedAuthorization).toBe("Bearer sk-test-openai-key-9999");
    expect(capturedBody?.model).toBe("gpt-5-mini");
    expect(
      capturedBody?.messages?.some(
        (message) =>
          message.role === "user" && JSON.stringify(message.content).includes("Hi Muse"),
      ),
    ).toBe(true);

    const text = events
      .filter(
        (event): event is Extract<LlmStreamEvent, { type: "text-delta" }> =>
          event.type === "text-delta",
      )
      .map((event) => event.text)
      .join("");
    expect(text).toBe("Hello world");
    const done = events.find(
      (event): event is Extract<LlmStreamEvent, { type: "done" }> =>
        event.type === "done",
    );
    expect(done?.usage).toEqual({ inputTokens: 10, outputTokens: 4 });
    expect(done?.finishReason).toBe("stop");
  });
});
