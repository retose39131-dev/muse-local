import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type {
  AssistantProfileResponse,
  AssistantStatusResponse,
  MainChatStateResponse,
  MemorySettingsResponse,
  ModelSettingsResponse,
  ProviderKeyResponse,
  ProviderModelsFetchResponse,
  ProviderTestResponse,
  SendMessageResponse,
  SystemOverviewResponse,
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
import {
  ScriptedLlmGateway,
  deferred,
  streamText,
} from "./scripted-gateway.js";

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
}

async function setupOwner(serverUrl: string): Promise<string> {
  const setup = await fetch(`${serverUrl}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  return sessionCookieFrom(setup);
}

async function jsonRequest<T>(
  serverUrl: string,
  cookie: string,
  pathName: string,
  init: { method?: string; body?: unknown } = {},
): Promise<{ status: number; body: T; text: string }> {
  const response = await fetch(`${serverUrl}${pathName}`, {
    method: init.method ?? "GET",
    headers: {
      cookie,
      ...(init.body !== undefined
        ? { "content-type": "application/json" }
        : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: (text ? JSON.parse(text) : null) as T,
    text,
  };
}

function createEchoTool(): AgentTool {
  return {
    name: "custom_echo",
    description: "Echo text for custom provider tests",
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

function sse(payload: unknown, event?: string): string {
  return `${event ? `event: ${event}\n` : ""}data: ${JSON.stringify(payload)}\n\n`;
}

async function waitUntil<T>(
  check: () => Promise<T | null | undefined | false> | T | null | undefined | false,
  timeoutMs = 8_000,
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

async function waitForRunStatus(
  serverUrl: string,
  cookie: string,
  runId: string,
  status: string,
): Promise<MainChatStateResponse> {
  return waitUntil(async () => {
    const state = await jsonRequest<MainChatStateResponse>(
      serverUrl,
      cookie,
      "/api/threads/main",
    );
    const activeMatch = state.body.activeRun?.id === runId &&
      state.body.activeRun.status === status;
    const messageMatch = state.body.latestRun?.id === runId &&
      state.body.latestRun.status === status;
    return activeMatch || messageMatch ? state.body : null;
  });
}

describe("custom cloud providers and Assistant Profile", () => {
  let temp: TempDir;
  let harness: Harness | null = null;
  let providerServer: RunningServer | null = null;

  beforeEach(async () => {
    temp = await createTempDir("custom-providers-assistant");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await providerServer?.close();
    providerServer = null;
    await temp.cleanup();
  });

  it("creates, edits, tests, fetches models and deletes custom providers with Vault-encrypted keys and headers", async () => {
    const providerRequests: Array<{
      path: string;
      authorization: string | null;
      tenant: string | null;
    }> = [];
    const providerApp = new Hono();
    providerApp.get("/v1/models", (c) => {
      const authorization = c.req.header("authorization") ?? null;
      if (authorization !== "Bearer sk-custom-openai-secret-1234") {
        return c.json({ error: { message: "unauthorized" } }, 401);
      }
      providerRequests.push({
        path: new URL(c.req.url).pathname,
        authorization,
        tenant: c.req.header("x-muse-tenant") ?? null,
      });
      return c.json({
        object: "list",
        data: [{ id: "local-gpt-1" }, { id: "local-gpt-2" }],
      });
    });
    providerServer = await startHttpServer(providerApp);

    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    const server = await startHttpServer(cp.app);
    harness = { cp, server, cookie: await setupOwner(server.url) };
    const { cookie } = harness;

    const apiKey = "sk-custom-openai-secret-1234";
    const headerValue = "tenant-secret-value";
    const created = await jsonRequest<ProviderKeyResponse>(
      server.url,
      cookie,
      "/api/settings/models/providers",
      {
        method: "POST",
        body: {
          name: "Local Gateway",
          protocol: "openai-compatible",
          baseUrl: `${providerServer.url}/v1`,
          apiKey,
          headers: { "X-Muse-Tenant": headerValue },
        },
      },
    );
    expect(created.status).toBe(201);
    expect(created.text).not.toContain(apiKey);
    expect(created.text).not.toContain(headerValue);
    const customId = created.body.provider.id;
    expect(customId).toMatch(/^custom_/);
    expect(created.body.provider).toMatchObject({
      kind: "custom",
      label: "Local Gateway",
      protocol: "openai-compatible",
      baseUrl: `${providerServer.url}/v1`,
      configured: true,
      headerNames: ["X-Muse-Tenant"],
      supportsEmbedding: true,
    });
    expect(created.body.provider.keyMasked).toMatch(/1234$/);

    expect(cp.vault.getSecret("model_provider", customId)).toBe(apiKey);
    expect(cp.vault.getSecret("model_provider_headers", customId)).toContain(
      headerValue,
    );
    const vaultRows = cp.sqlite
      .prepare(
        "select scope, ciphertext, iv, auth_tag from vault_secrets where name = ?",
      )
      .all(customId) as Array<{
      scope: string;
      ciphertext: string;
      iv: string;
      auth_tag: string;
    }>;
    expect(vaultRows.length).toBe(2);
    for (const row of vaultRows) {
      expect(row.ciphertext).not.toContain(apiKey);
      expect(row.ciphertext).not.toContain(headerValue);
      expect(Buffer.from(row.ciphertext, "base64").toString("utf8")).not.toContain(
        "sk-custom",
      );
    }
    const customRowJson = JSON.stringify(
      cp.sqlite.prepare("select * from custom_providers").all(),
    );
    expect(customRowJson).not.toContain(apiKey);
    expect(customRowJson).not.toContain(headerValue);

    const addCustomModel = await jsonRequest<ProviderKeyResponse>(
      server.url,
      cookie,
      `/api/settings/models/providers/${customId}/models`,
      { method: "POST", body: { model: "local-gpt-1" } },
    );
    expect(addCustomModel.status).toBe(200);
    expect(addCustomModel.body.provider.models).toContain("local-gpt-1");
    expect(addCustomModel.body.provider.defaultModel).toBe("local-gpt-1");

    const addBuiltinModel = await jsonRequest<ProviderKeyResponse>(
      server.url,
      cookie,
      "/api/settings/models/providers/openai/models",
      { method: "POST", body: { model: "gpt-5-custom-preview" } },
    );
    expect(addBuiltinModel.status).toBe(200);
    expect(addBuiltinModel.body.provider.models).toContain("gpt-5-custom-preview");

    const fetched = await jsonRequest<ProviderModelsFetchResponse>(
      server.url,
      cookie,
      `/api/settings/models/providers/${customId}/models/fetch`,
      { method: "POST" },
    );
    expect(fetched.status).toBe(200);
    expect(fetched.body).toEqual({
      provider: customId,
      models: ["local-gpt-1", "local-gpt-2"],
    });
    expect(providerRequests[0]).toMatchObject({
      path: "/v1/models",
      authorization: `Bearer ${apiKey}`,
      tenant: headerValue,
    });

    const probed = await jsonRequest<ProviderTestResponse>(
      server.url,
      cookie,
      `/api/settings/models/providers/${customId}/test`,
      { method: "POST" },
    );
    expect(probed.status).toBe(200);
    expect(probed.body).toMatchObject({
      provider: customId,
      ok: true,
      detail: null,
    });
    expect(probed.body.latencyMs).toBeGreaterThanOrEqual(0);

    const updated = await jsonRequest<ProviderKeyResponse>(
      server.url,
      cookie,
      `/api/settings/models/providers/${customId}`,
      {
        method: "PUT",
        body: {
          name: "Local Gateway v2",
          apiKey: "sk-custom-updated-secret-9876",
          headers: { "X-Muse-Tenant": "tenant-updated" },
        },
      },
    );
    expect(updated.status).toBe(200);
    expect(updated.body.provider).toMatchObject({
      label: "Local Gateway v2",
      headerNames: ["X-Muse-Tenant"],
    });
    expect(updated.body.provider.keyMasked).toMatch(/9876$/);
    expect(cp.vault.getSecret("model_provider", customId)).toBe(
      "sk-custom-updated-secret-9876",
    );
    expect(cp.vault.getSecret("model_provider_headers", customId)).toContain(
      "tenant-updated",
    );

    const routeReasoning = await jsonRequest<{ route: unknown }>(
      server.url,
      cookie,
      "/api/settings/models/routes/reasoning",
      {
        method: "PUT",
        body: { provider: customId, model: "local-arbitrary-model" },
      },
    );
    expect(routeReasoning.status).toBe(200);
    expect(routeReasoning.body.route).toMatchObject({
      role: "reasoning",
      provider: customId,
      model: "local-arbitrary-model",
      configured: true,
    });

    const routeVision = await jsonRequest<{ route: unknown }>(
      server.url,
      cookie,
      "/api/settings/models/routes/vision",
      {
        method: "PUT",
        body: { provider: customId, model: "local-vision-custom" },
      },
    );
    expect(routeVision.status).toBe(200);

    const routeMemory = await jsonRequest<{ route: unknown }>(
      server.url,
      cookie,
      "/api/settings/models/routes/memory",
      {
        method: "PUT",
        body: { provider: customId, model: "local-memory-custom" },
      },
    );
    expect(routeMemory.status).toBe(200);

    const memorySettings = await jsonRequest<MemorySettingsResponse>(
      server.url,
      cookie,
      "/api/settings/memory",
      {
        method: "PUT",
        body: {
          embeddingProvider: customId,
          embeddingModel: "local-embed-custom",
        },
      },
    );
    expect(memorySettings.status).toBe(200);
    expect(memorySettings.body.embedding).toEqual({
      provider: customId,
      model: "local-embed-custom",
      configured: true,
    });

    const settings = await jsonRequest<ModelSettingsResponse>(
      server.url,
      cookie,
      "/api/settings/models",
    );
    expect(settings.body.providers.find((item) => item.id === customId)).toMatchObject({
      label: "Local Gateway v2",
    });
    expect(settings.body.routes.reasoning).toMatchObject({
      provider: customId,
      model: "local-arbitrary-model",
      configured: true,
    });
    expect(settings.body.routes.vision).toMatchObject({
      provider: customId,
      model: "local-vision-custom",
    });
    expect(settings.body.routes.memory).toMatchObject({
      provider: customId,
      model: "local-memory-custom",
    });

    const invalidProtocol = await jsonRequest<{ error: { code: string } }>(
      server.url,
      cookie,
      "/api/settings/models/providers",
      {
        method: "POST",
        body: {
          name: "Bad",
          protocol: "ftp-compatible",
          baseUrl: "http://127.0.0.1:1234",
          apiKey: "sk-bad",
        },
      },
    );
    expect(invalidProtocol.status).toBe(400);
    expect(invalidProtocol.body.error.code).toBe("VALIDATION_ERROR");

    const deleted = await jsonRequest<ProviderKeyResponse>(
      server.url,
      cookie,
      `/api/settings/models/providers/${customId}`,
      { method: "DELETE" },
    );
    expect(deleted.status).toBe(200);
    expect(deleted.body.provider.configured).toBe(false);
    expect(cp.vault.getSecret("model_provider", customId)).toBeNull();
    expect(cp.vault.getSecret("model_provider_headers", customId)).toBeNull();

    const afterDelete = await jsonRequest<ModelSettingsResponse>(
      server.url,
      cookie,
      "/api/settings/models",
    );
    expect(afterDelete.body.providers.some((item) => item.id === customId)).toBe(
      false,
    );
    expect(afterDelete.body.routes.reasoning.configured).toBe(false);
  });

  it("streams tool calls, final text and embeddings through an OpenAI-compatible custom provider", async () => {
    const chatBodies: Array<Record<string, unknown>> = [];
    const chatHeaders: Array<{ authorization: string | null; marker: string | null }> = [];
    const embeddingBodies: Array<Record<string, unknown>> = [];
    const embeddingHeaders: Array<{
      authorization: string | null;
      marker: string | null;
    }> = [];

    const providerApp = new Hono();
    providerApp.post("/v1/chat/completions", async (c) => {
      const body = (await c.req.json()) as Record<string, unknown>;
      chatBodies.push(body);
      chatHeaders.push({
        authorization: c.req.header("authorization") ?? null,
        marker: c.req.header("x-custom-provider") ?? null,
      });
      const messages = (body.messages ?? []) as Array<{ role?: string }>;
      const hasToolResult = messages.some((message) => message.role === "tool");
      const stream = hasToolResult
        ? [
            sse({
              id: "chatcmpl-custom-final",
              object: "chat.completion.chunk",
              created: 1,
              model: "custom-chat-model",
              choices: [
                {
                  index: 0,
                  delta: { role: "assistant", content: "Custom openai reply" },
                  finish_reason: null,
                },
              ],
            }),
            sse({
              id: "chatcmpl-custom-final",
              object: "chat.completion.chunk",
              created: 1,
              model: "custom-chat-model",
              choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
              usage: { prompt_tokens: 20, completion_tokens: 5, total_tokens: 25 },
            }),
            "data: [DONE]\n\n",
          ].join("")
        : [
            sse({
              id: "chatcmpl-custom-tool",
              object: "chat.completion.chunk",
              created: 1,
              model: "custom-chat-model",
              choices: [
                {
                  index: 0,
                  delta: {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                      {
                        index: 0,
                        id: "call_custom_1",
                        type: "function",
                        function: {
                          name: "custom_echo",
                          arguments: JSON.stringify({ text: "ping" }),
                        },
                      },
                    ],
                  },
                  finish_reason: null,
                },
              ],
            }),
            sse({
              id: "chatcmpl-custom-tool",
              object: "chat.completion.chunk",
              created: 1,
              model: "custom-chat-model",
              choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
              usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 },
            }),
            "data: [DONE]\n\n",
          ].join("");
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    });
    providerApp.post("/v1/embeddings", async (c) => {
      const body = (await c.req.json()) as Record<string, unknown>;
      embeddingBodies.push(body);
      embeddingHeaders.push({
        authorization: c.req.header("authorization") ?? null,
        marker: c.req.header("x-custom-provider") ?? null,
      });
      return c.json({
        object: "list",
        data: [
          {
            object: "embedding",
            index: 0,
            embedding: [0.25, 0.5, 0.75],
          },
        ],
        model: body.model,
        usage: { prompt_tokens: 3, total_tokens: 3 },
      });
    });
    providerServer = await startHttpServer(providerApp);

    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      tools: [createEchoTool()],
      approvalSweepIntervalMs: 0,
    });
    const server = await startHttpServer(cp.app);
    const cookie = await setupOwner(server.url);
    harness = { cp, server, cookie };
    await jsonRequest(server.url, cookie, "/api/settings/memory", {
      method: "PUT",
      body: { autoExtract: false },
    });

    const created = await jsonRequest<ProviderKeyResponse>(
      server.url,
      cookie,
      "/api/settings/models/providers",
      {
        method: "POST",
        body: {
          name: "Custom OpenAI Server",
          protocol: "openai-compatible",
          baseUrl: `${providerServer.url}/v1`,
          apiKey: "sk-custom-openai-key-5555",
          headers: { "X-Custom-Provider": "marker-openai" },
        },
      },
    );
    expect(created.status).toBe(201);
    const providerId = created.body.provider.id;

    const route = await jsonRequest(server.url, cookie, "/api/settings/models/routes/reasoning", {
      method: "PUT",
      body: { provider: providerId, model: "custom-chat-model" },
    });
    expect(route.status).toBe(200);

    const sent = await jsonRequest<SendMessageResponse>(
      server.url,
      cookie,
      "/api/threads/main/messages",
      { method: "POST", body: { content: "Please echo ping" } },
    );
    expect(sent.status).toBe(201);
    await waitForRunStatus(server.url, cookie, sent.body.run.id, "completed");

    const state = await jsonRequest<MainChatStateResponse>(
      server.url,
      cookie,
      "/api/threads/main",
    );
    const assistant = state.body.messages.find(
      (message) => message.role === "assistant" && message.status === "complete",
    );
    expect(assistant?.content).toBe("Custom openai reply");
    expect(
      chatBodies.filter((body) => !JSON.stringify(body).includes("Activity summary"))
        .length,
    ).toBe(2);
    expect(chatBodies[0]).toMatchObject({
      model: "custom-chat-model",
      stream: true,
    });
    expect(chatHeaders[0]).toEqual({
      authorization: "Bearer sk-custom-openai-key-5555",
      marker: "marker-openai",
    });
    expect(chatHeaders[1]).toEqual({
      authorization: "Bearer sk-custom-openai-key-5555",
      marker: "marker-openai",
    });
    expect(JSON.stringify(chatBodies[0]?.tools)).toContain("custom_echo");
    expect(JSON.stringify(chatBodies[1])).toContain("ping");

    expect(cp.llmGateway.embed).toBeTypeOf("function");
    const embedded = await cp.llmGateway.embed!({
      provider: providerId,
      model: "custom-embed-model",
      text: "hello custom embeddings",
    });
    expect("embedding" in embedded ? embedded.embedding : embedded).toEqual([
      0.25, 0.5, 0.75,
    ]);
    expect(embeddingBodies[0]).toMatchObject({ model: "custom-embed-model" });
    expect(embeddingHeaders[0]).toEqual({
      authorization: "Bearer sk-custom-openai-key-5555",
      marker: "marker-openai",
    });

    const records = await jsonRequest<UsageRecordListResponse>(
      server.url,
      cookie,
      "/api/usage/records",
    );
    expect(
      records.body.records.some(
        (record) =>
          record.provider === providerId &&
          record.model === "custom-chat-model" &&
          record.role === "reasoning",
      ),
    ).toBe(true);
  });

  it("streams tool calls and final text through an Anthropic-compatible custom provider", async () => {
    const requestHeaders: Array<{
      apiKey: string | null;
      anthropicVersion: string | null;
      marker: string | null;
    }> = [];
    const requestBodies: Array<Record<string, unknown>> = [];

    const anthropicSse = (events: Array<{ event: string; data: unknown }>) =>
      events.map(({ event, data }) => sse(data, event)).join("");

    const providerApp = new Hono();
    providerApp.get("/v1/models", (c) => {
      requestHeaders.push({
        apiKey: c.req.header("x-api-key") ?? null,
        anthropicVersion: c.req.header("anthropic-version") ?? null,
        marker: c.req.header("x-anthropic-marker") ?? null,
      });
      return c.json({
        data: [{ type: "model", id: "claude-custom-model" }],
        has_more: false,
      });
    });
    providerApp.post("/v1/messages", async (c) => {
      const body = (await c.req.json()) as Record<string, unknown>;
      requestHeaders.push({
        apiKey: c.req.header("x-api-key") ?? null,
        anthropicVersion: c.req.header("anthropic-version") ?? null,
        marker: c.req.header("x-anthropic-marker") ?? null,
      });
      requestBodies.push(body);
      const secondCall = requestBodies.length > 1;
      const events = secondCall
        ? [
            {
              event: "message_start",
              data: {
                type: "message_start",
                message: {
                  id: "msg_custom_2",
                  type: "message",
                  role: "assistant",
                  model: "claude-custom-model",
                  content: [],
                  stop_reason: null,
                  stop_sequence: null,
                  usage: { input_tokens: 20, output_tokens: 1 },
                },
              },
            },
            {
              event: "content_block_start",
              data: {
                type: "content_block_start",
                index: 0,
                content_block: { type: "text", text: "" },
              },
            },
            {
              event: "content_block_delta",
              data: {
                type: "content_block_delta",
                index: 0,
                delta: { type: "text_delta", text: "Custom anthropic reply" },
              },
            },
            {
              event: "content_block_stop",
              data: { type: "content_block_stop", index: 0 },
            },
            {
              event: "message_delta",
              data: {
                type: "message_delta",
                delta: { stop_reason: "end_turn", stop_sequence: null },
                usage: { output_tokens: 4 },
              },
            },
            { event: "message_stop", data: { type: "message_stop" } },
          ]
        : [
            {
              event: "message_start",
              data: {
                type: "message_start",
                message: {
                  id: "msg_custom_1",
                  type: "message",
                  role: "assistant",
                  model: "claude-custom-model",
                  content: [],
                  stop_reason: null,
                  stop_sequence: null,
                  usage: { input_tokens: 10, output_tokens: 1 },
                },
              },
            },
            {
              event: "content_block_start",
              data: {
                type: "content_block_start",
                index: 0,
                content_block: {
                  type: "tool_use",
                  id: "toolu_custom_1",
                  name: "custom_echo",
                  input: {},
                },
              },
            },
            {
              event: "content_block_delta",
              data: {
                type: "content_block_delta",
                index: 0,
                delta: {
                  type: "input_json_delta",
                  partial_json: JSON.stringify({ text: "ping" }),
                },
              },
            },
            {
              event: "content_block_stop",
              data: { type: "content_block_stop", index: 0 },
            },
            {
              event: "message_delta",
              data: {
                type: "message_delta",
                delta: { stop_reason: "tool_use", stop_sequence: null },
                usage: { output_tokens: 5 },
              },
            },
            { event: "message_stop", data: { type: "message_stop" } },
          ];
      return new Response(anthropicSse(events), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    });
    providerServer = await startHttpServer(providerApp);

    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      tools: [createEchoTool()],
      approvalSweepIntervalMs: 0,
    });
    const server = await startHttpServer(cp.app);
    const cookie = await setupOwner(server.url);
    harness = { cp, server, cookie };
    await jsonRequest(server.url, cookie, "/api/settings/memory", {
      method: "PUT",
      body: { autoExtract: false },
    });

    const created = await jsonRequest<ProviderKeyResponse>(
      server.url,
      cookie,
      "/api/settings/models/providers",
      {
        method: "POST",
        body: {
          name: "Custom Anthropic Server",
          protocol: "anthropic-compatible",
          baseUrl: `${providerServer.url}/v1`,
          apiKey: "sk-ant-custom-key-7777",
          headers: { "X-Anthropic-Marker": "marker-anthropic" },
        },
      },
    );
    expect(created.status).toBe(201);
    const providerId = created.body.provider.id;
    expect(created.body.provider.supportsEmbedding).toBe(false);

    const fetched = await jsonRequest<ProviderModelsFetchResponse>(
      server.url,
      cookie,
      `/api/settings/models/providers/${providerId}/models/fetch`,
      { method: "POST" },
    );
    expect(fetched.status).toBe(200);
    expect(fetched.body.models).toEqual(["claude-custom-model"]);
    expect(requestHeaders[0]).toEqual({
      apiKey: "sk-ant-custom-key-7777",
      anthropicVersion: "2023-06-01",
      marker: "marker-anthropic",
    });

    const route = await jsonRequest(
      server.url,
      cookie,
      "/api/settings/models/routes/reasoning",
      {
        method: "PUT",
        body: { provider: providerId, model: "claude-custom-model" },
      },
    );
    expect(route.status).toBe(200);

    const sent = await jsonRequest<SendMessageResponse>(
      server.url,
      cookie,
      "/api/threads/main/messages",
      { method: "POST", body: { content: "Echo ping via Anthropic" } },
    );
    expect(sent.status).toBe(201);
    await waitForRunStatus(server.url, cookie, sent.body.run.id, "completed");

    const state = await jsonRequest<MainChatStateResponse>(
      server.url,
      cookie,
      "/api/threads/main",
    );
    const assistant = state.body.messages.find(
      (message) => message.role === "assistant" && message.status === "complete",
    );
    expect(assistant?.content).toBe("Custom anthropic reply");
    expect(
      requestBodies.filter((body) => !JSON.stringify(body).includes("Activity summary"))
        .length,
    ).toBe(2);
    expect(requestBodies[0]).toMatchObject({
      model: "claude-custom-model",
      stream: true,
    });
    expect(requestHeaders[1]).toEqual({
      apiKey: "sk-ant-custom-key-7777",
      anthropicVersion: "2023-06-01",
      marker: "marker-anthropic",
    });
    expect(requestHeaders[2]).toEqual({
      apiKey: "sk-ant-custom-key-7777",
      anthropicVersion: "2023-06-01",
      marker: "marker-anthropic",
    });
    expect(JSON.stringify(requestBodies[0]?.tools)).toContain("custom_echo");
    expect(JSON.stringify(requestBodies[1])).toContain("ping");

    const embedAttempt = await fetch(
      `${server.url}/api/settings/memory`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({
          embeddingProvider: providerId,
          embeddingModel: "claude-embed",
        }),
      },
    );
    expect(embedAttempt.status).toBe(200);
    await expect(
      cp.llmGateway.embed!({
        provider: providerId,
        model: "claude-embed",
        text: "not supported",
      }),
    ).rejects.toMatchObject({ code: "EMBEDDING_NOT_SUPPORTED" });
  });

  it("persists Assistant Profile defaults, presets, uploaded avatars and realtime status", async () => {
    const gateway = new ScriptedLlmGateway();
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      llmGateway: gateway,
      approvalSweepIntervalMs: 0,
    });
    const server = await startHttpServer(cp.app);
    const cookie = await setupOwner(server.url);
    harness = { cp, server, cookie };

    const initial = await jsonRequest<AssistantProfileResponse>(
      server.url,
      cookie,
      "/api/settings/assistant",
    );
    expect(initial.status).toBe(200);
    expect(initial.body.profile).toMatchObject({
      name: "Phoenix",
      locale: "zh-CN",
      avatar: { kind: "preset", preset: "phoenix", url: null },
    });
    expect(initial.body.profile.updatedAt).toEqual(expect.any(String));

    const updated = await jsonRequest<AssistantProfileResponse>(
      server.url,
      cookie,
      "/api/settings/assistant",
      {
        method: "PUT",
        body: { name: "小凤", locale: "en", avatarPreset: "aurora" },
      },
    );
    expect(updated.status).toBe(200);
    expect(updated.body.profile).toMatchObject({
      name: "小凤",
      locale: "en",
      avatar: { kind: "preset", preset: "aurora", url: null },
    });

    const persisted = await jsonRequest<AssistantProfileResponse>(
      server.url,
      cookie,
      "/api/assistant/profile",
    );
    expect(persisted.body.profile).toMatchObject({
      name: "小凤",
      locale: "en",
      avatar: { kind: "preset", preset: "aurora", url: null },
    });

    const invalidLocale = await jsonRequest<{ error: { code: string } }>(
      server.url,
      cookie,
      "/api/settings/assistant",
      { method: "PUT", body: { locale: "fr" } },
    );
    expect(invalidLocale.status).toBe(400);
    expect(invalidLocale.body.error.code).toBe("VALIDATION_ERROR");

    const conflictingAvatar = await jsonRequest<{ error: { code: string } }>(
      server.url,
      cookie,
      "/api/settings/assistant",
      {
        method: "PUT",
        body: {
          avatarPreset: "phoenix",
          avatarDataUrl: "data:image/png;base64,iVBORw0KGgo=",
        },
      },
    );
    expect(conflictingAvatar.status).toBe(400);

    const pngBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=",
      "base64",
    );
    const uploaded = await jsonRequest<AssistantProfileResponse>(
      server.url,
      cookie,
      "/api/settings/assistant",
      {
        method: "PUT",
        body: {
          avatarDataUrl: `data:image/png;base64,${pngBytes.toString("base64")}`,
        },
      },
    );
    expect(uploaded.status).toBe(200);
    expect(uploaded.body.profile.avatar.kind).toBe("custom");
    expect(uploaded.body.profile.avatar.preset).toBeNull();
    expect(uploaded.body.profile.avatar.url).toMatch(/^\/api\/assistant\/avatar\?v=/);

    const avatarResponse = await fetch(
      `${server.url}${uploaded.body.profile.avatar.url}`,
      { headers: { cookie } },
    );
    expect(avatarResponse.status).toBe(200);
    expect(avatarResponse.headers.get("content-type")).toBe("image/png");
    const avatarBytes = Buffer.from(await avatarResponse.arrayBuffer());
    expect(avatarBytes.equals(pngBytes)).toBe(true);

    const profileRow = cp.sqlite
      .prepare("select * from assistant_profile where id = 1")
      .get() as Record<string, unknown>;
    expect(JSON.stringify(profileRow)).not.toContain(pngBytes.toString("base64"));
    expect(String(profileRow.avatar_file)).toMatch(/\.png$/);
    const avatarDir = path.join(temp.dir, "assistant");
    expect(existsSync(avatarDir)).toBe(true);
    expect(readdirSync(avatarDir).length).toBe(1);
    expect(
      existsSync(path.join(avatarDir, String(profileRow.avatar_file))),
    ).toBe(true);

    const switchedBack = await jsonRequest<AssistantProfileResponse>(
      server.url,
      cookie,
      "/api/settings/assistant",
      { method: "PUT", body: { avatarPreset: "phoenix" } },
    );
    expect(switchedBack.body.profile.avatar).toMatchObject({
      kind: "preset",
      preset: "phoenix",
    });
    expect(readdirSync(avatarDir).length).toBe(0);
    const missingAvatar = await fetch(`${server.url}/api/assistant/avatar`, {
      headers: { cookie },
    });
    expect(missingAvatar.status).toBe(404);

    await jsonRequest(server.url, cookie, "/api/settings/models/providers/anthropic", {
      method: "PUT",
      body: { apiKey: "sk-ant-status-key-4321" },
    });
    await jsonRequest(server.url, cookie, "/api/settings/models/routes/reasoning", {
      method: "PUT",
      body: { provider: "anthropic", model: "claude-sonnet-4-5" },
    });
    await jsonRequest(server.url, cookie, "/api/settings/memory", {
      method: "PUT",
      body: { autoExtract: false },
    });

    const connected = await jsonRequest<AssistantStatusResponse>(
      server.url,
      cookie,
      "/api/assistant/status",
    );
    expect(connected.body).toMatchObject({
      status: "connected",
      activeRunCount: 0,
      pendingApprovalCount: 0,
      profile: { name: "小凤", locale: "en" },
    });

    cp.assistant.beginWarmup();
    const warming = await jsonRequest<AssistantStatusResponse>(
      server.url,
      cookie,
      "/api/assistant/status",
    );
    expect(warming.body.status).toBe("warming");
    cp.assistant.markReady();

    const overview = await jsonRequest<SystemOverviewResponse>(
      server.url,
      cookie,
      "/api/system/overview",
    );
    expect(overview.body.assistant).toMatchObject({
      status: "connected",
      profile: { name: "小凤", locale: "en" },
    });

    const gate = deferred();
    gateway.enqueue(
      streamText(["Working on it"], { waitBeforeFinish: gate.promise }),
    );
    const sent = await jsonRequest<SendMessageResponse>(
      server.url,
      cookie,
      "/api/threads/main/messages",
      { method: "POST", body: { content: "Hold the run open" } },
    );
    expect(sent.status).toBe(201);
    await waitUntil(async () => {
      const state = await jsonRequest<MainChatStateResponse>(
        server.url,
        cookie,
        "/api/threads/main",
      );
      return state.body.activeRun?.id === sent.body.run.id &&
        state.body.activeRun.status === "running"
        ? state.body
        : null;
    });
    const working = await jsonRequest<AssistantStatusResponse>(
      server.url,
      cookie,
      "/api/assistant/status",
    );
    expect(working.body).toMatchObject({
      status: "working",
      activeRunCount: 1,
    });

    gate.resolve();
    await waitForRunStatus(server.url, cookie, sent.body.run.id, "completed");
    const idleAgain = await jsonRequest<AssistantStatusResponse>(
      server.url,
      cookie,
      "/api/assistant/status",
    );
    expect(idleAgain.body.status).toBe("connected");
  });
});
