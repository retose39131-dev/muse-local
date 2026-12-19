import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import {
  embed as aiEmbed,
  jsonSchema,
  streamText,
  tool,
  type LanguageModel,
  type ModelMessage,
  type ToolSet,
} from "ai";
import type { ModelProviderId, ModelRole } from "@muse/shared";
import type {
  ModelSettingsService,
  ProviderRuntimeConfig,
} from "./settings.js";
import { AppError } from "../errors.js";

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface LlmTextContentPart {
  type: "text";
  text: string;
}

export interface LlmImageContentPart {
  type: "image";
  /** Base64 bytes or a full data URL accepted by the provider adapter. */
  image: string;
  mimeType: string;
}

export type LlmContentPart = LlmTextContentPart | LlmImageContentPart;
export type LlmMessageContent = string | LlmContentPart[];

export function llmContentText(content: LlmMessageContent): string {
  if (typeof content === "string") return content;
  return content
    .filter((part): part is LlmTextContentPart => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

export interface LlmConversationMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: LlmMessageContent;
  toolCalls?: LlmToolCall[];
  toolCallId?: string;
  toolName?: string;
}

/**
 * Tool schema accepted by the model gateway. Agent tools expose JSON Schema
 * through `inputSchema`, while older local adapters describe it as
 * `parameters`; both are normalized before calling the provider.
 */
export interface LlmToolDescriptor {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  parameters?: Record<string, unknown>;
}

export type LlmToolDefinition = LlmToolDescriptor;

export interface LlmStreamRequest {
  role: ModelRole;
  provider: string;
  model: string;
  threadId: string;
  runId: string;
  routineId?: string | null;
  step: number;
  /** Optional background task purpose (for example activity_summary). */
  purpose?: "activity_summary" | "context_compaction";
  messages: LlmConversationMessage[];
  tools?: LlmToolDescriptor[];
  signal?: AbortSignal;
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface LlmEmbedRequest {
  provider: string;
  model: string;
  text: string;
  threadId?: string | null;
  runId?: string | null;
  routineId?: string | null;
}

export interface LlmEmbedResult {
  embedding: number[];
  usage?: LlmUsage;
}

export type LlmStreamEvent =
  | { type: "text-delta"; text: string }
  | { type: "reasoning-delta"; text: string }
  | {
      type: "tool-call";
      toolCallId: string;
      toolName: string;
      input: unknown;
    }
  | { type: "tool-call"; toolCall: LlmToolCall }
  | { type: "done"; usage: LlmUsage; finishReason: string };

/**
 * Top-level cloud model seam. The Control Plane orchestrator only talks to
 * this interface, so integration tests inject a deterministic stub at the
 * composition root while production uses the multi-provider cloud gateway.
 */
export interface LlmGateway {
  stream(request: LlmStreamRequest): AsyncIterable<LlmStreamEvent>;
  /** Optional cloud embedding capability used for hybrid Memory ranking. */
  embed?(request: LlmEmbedRequest): Promise<number[] | LlmEmbedResult>;
}

export interface CloudLlmGatewayOptions {
  models: ModelSettingsService;
  baseUrls?: Partial<Record<ModelProviderId, string>>;
}

function normalizeArguments(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function toModelMessages(messages: LlmConversationMessage[]): ModelMessage[] {
  return messages.map((message) => {
    if (message.role === "tool") {
      return {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: message.toolCallId ?? "unknown",
            toolName: message.toolName ?? "unknown",
            output: { type: "text", value: llmContentText(message.content) },
          },
        ],
      } satisfies ModelMessage;
    }
    if (message.role === "assistant") {
      const text = llmContentText(message.content);
      if (message.toolCalls && message.toolCalls.length > 0) {
        return {
          role: "assistant",
          content: [
            ...(text ? [{ type: "text" as const, text }] : []),
            ...message.toolCalls.map((call) => ({
              type: "tool-call" as const,
              toolCallId: call.id,
              toolName: call.name,
              input: call.arguments,
            })),
          ],
        } satisfies ModelMessage;
      }
      return {
        role: "assistant",
        content: text,
      } satisfies ModelMessage;
    }
    if (message.role === "system") {
      return {
        role: "system",
        content: llmContentText(message.content),
      } satisfies ModelMessage;
    }
    if (typeof message.content === "string") {
      return {
        role: "user",
        content: message.content,
      } satisfies ModelMessage;
    }
    return {
      role: "user",
      content: message.content.map((part) => {
        if (part.type === "text") {
          return { type: "text" as const, text: part.text };
        }
        const dataUrl = part.image.startsWith("data:")
          ? part.image
          : `data:${part.mimeType};base64,${part.image}`;
        return {
          type: "image" as const,
          image: dataUrl,
          mediaType: part.mimeType,
        };
      }),
    } satisfies ModelMessage;
  });
}

function toToolSet(descriptors: LlmToolDescriptor[] | undefined): ToolSet {
  const tools: ToolSet = {};
  for (const descriptor of descriptors ?? []) {
    const schema =
      descriptor.inputSchema ??
      descriptor.parameters ?? {
        type: "object",
        properties: {},
      };
    tools[descriptor.name] = tool({
      description: descriptor.description,
      inputSchema: jsonSchema(schema as Parameters<typeof jsonSchema>[0]),
    });
  }
  return tools;
}

function extractRawReasoningText(rawValue: unknown): string | null {
  if (!rawValue || typeof rawValue !== "object") return null;
  const record = rawValue as Record<string, unknown>;
  const stringFrom = (value: unknown): string | null => {
    if (typeof value === "string" && value.length > 0) return value;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const nested = value as Record<string, unknown>;
      for (const key of ["text", "content", "thinking"]) {
        if (typeof nested[key] === "string" && (nested[key] as string).length > 0) {
          return nested[key] as string;
        }
      }
    }
    return null;
  };
  for (const key of ["reasoning_content", "reasoning"]) {
    const value = stringFrom(record[key]);
    if (value) return value;
  }
  const choices = Array.isArray(record.choices) ? record.choices : null;
  if (choices) {
    for (const choice of choices) {
      if (!choice || typeof choice !== "object") continue;
      const choiceRecord = choice as Record<string, unknown>;
      for (const containerKey of ["delta", "message"]) {
        const container = choiceRecord[containerKey];
        if (!container || typeof container !== "object") continue;
        const containerRecord = container as Record<string, unknown>;
        for (const key of ["reasoning_content", "reasoning", "thinking"]) {
          const value = stringFrom(containerRecord[key]);
          if (value) return value;
        }
      }
    }
  }
  // Anthropic-style raw content_block_delta chunks are also accepted as a
  // fallback for compatible endpoints that emit thinking_delta events.
  const delta = record.delta;
  if (delta && typeof delta === "object" && !Array.isArray(delta)) {
    const deltaRecord = delta as Record<string, unknown>;
    if (
      deltaRecord.type === "thinking_delta" ||
      deltaRecord.type === "reasoning_delta"
    ) {
      const value = stringFrom(deltaRecord.thinking ?? deltaRecord.reasoning);
      if (value) return value;
    }
  }
  return null;
}

export class CloudLlmGateway implements LlmGateway {
  private readonly models: ModelSettingsService;
  private readonly baseUrls: Partial<Record<ModelProviderId, string>>;

  constructor(options: CloudLlmGatewayOptions) {
    this.models = options.models;
    this.baseUrls = options.baseUrls ?? {};
  }

  private baseUrlFor(config: ProviderRuntimeConfig): string | undefined {
    if (config.kind === "builtin") {
      const override = this.baseUrls[config.id as ModelProviderId];
      if (override) return override;
    }
    return config.baseUrl ?? undefined;
  }

  private createModel(
    config: ProviderRuntimeConfig,
    modelId: string,
  ): LanguageModel {
    const baseURL = this.baseUrlFor(config);
    const headers =
      Object.keys(config.headers).length > 0 ? config.headers : undefined;
    const shared = {
      apiKey: config.apiKey,
      ...(baseURL ? { baseURL } : {}),
      ...(headers ? { headers } : {}),
    };
    switch (config.protocol) {
      case "anthropic":
      case "anthropic-compatible": {
        const anthropic = createAnthropic(shared);
        return anthropic.chat(modelId);
      }
      case "openai":
      case "openai-compatible": {
        const openai = createOpenAI(shared);
        return openai.chat(modelId);
      }
      case "gemini": {
        const google = createGoogleGenerativeAI(shared);
        return google.chat(modelId);
      }
      case "openrouter": {
        const openrouter = createOpenRouter(shared);
        return openrouter.chat(modelId);
      }
    }
  }

  private createEmbeddingModel(
    config: ProviderRuntimeConfig,
    modelId: string,
  ): Parameters<typeof aiEmbed>[0]["model"] {
    const baseURL = this.baseUrlFor(config);
    const headers =
      Object.keys(config.headers).length > 0 ? config.headers : undefined;
    const shared = {
      apiKey: config.apiKey,
      ...(baseURL ? { baseURL } : {}),
      ...(headers ? { headers } : {}),
    };
    switch (config.protocol) {
      case "openai":
      case "openai-compatible": {
        const openai = createOpenAI(shared);
        return openai.embedding(modelId);
      }
      case "gemini": {
        const google = createGoogleGenerativeAI(shared);
        return google.embedding(modelId);
      }
      case "openrouter": {
        const openrouter = createOpenRouter(shared);
        return openrouter.textEmbeddingModel(modelId);
      }
      case "anthropic":
      case "anthropic-compatible":
        throw new AppError(
          400,
          "EMBEDDING_NOT_SUPPORTED",
          "Anthropic-compatible providers do not expose a cloud embedding model; choose OpenAI-compatible, Gemini, OpenAI or OpenRouter for Memory embeddings",
        );
    }
  }

  async embed(request: LlmEmbedRequest): Promise<LlmEmbedResult> {
    const config = this.models.getProviderRuntimeConfig(request.provider);
    const model = this.createEmbeddingModel(config, request.model);
    const result = await aiEmbed({ model, value: request.text });
    return {
      embedding: result.embedding.map((value) => Number(value)),
      usage: {
        inputTokens: result.usage?.tokens ?? 0,
        outputTokens: 0,
      },
    };
  }

  async *stream(request: LlmStreamRequest): AsyncIterable<LlmStreamEvent> {
    const config = this.models.getProviderRuntimeConfig(request.provider);
    const model = this.createModel(config, request.model);
    const systemTexts = request.messages
      .filter((message) => message.role === "system")
      .map((message) => llmContentText(message.content).trim())
      .filter((content) => content.length > 0);
    const messages = toModelMessages(
      request.messages.filter((message) => message.role !== "system"),
    );
    const tools = toToolSet(request.tools);
    const hasTools = Object.keys(tools).length > 0;
    const instructions = systemTexts.join("\n\n");

    const result = streamText({
      model,
      ...(instructions ? { instructions } : {}),
      messages,
      abortSignal: request.signal,
      includeRawChunks: true,
      ...(hasTools ? { tools } : {}),
    });
    const protocol = config.protocol;
    const extractsRawReasoning =
      protocol === "openai" || protocol === "openai-compatible";

    for await (const part of result.fullStream) {
      if (request.signal?.aborted) {
        throw createAbortError();
      }
      if (part.type === "reasoning-delta") {
        const text =
          typeof part.text === "string"
            ? part.text
            : (part as { delta?: unknown }).delta;
        if (typeof text === "string" && text.length > 0) {
          yield { type: "reasoning-delta", text };
        }
      } else if (part.type === "raw") {
        if (extractsRawReasoning) {
          const text = extractRawReasoningText(part.rawValue);
          if (text) {
            yield { type: "reasoning-delta", text };
          }
        }
      } else if (part.type === "text-delta") {
        if (part.text.length > 0) {
          yield { type: "text-delta", text: part.text };
        }
      } else if (part.type === "tool-call") {
        yield {
          type: "tool-call",
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          input: normalizeArguments(part.input),
        };
      } else if (part.type === "error") {
        throw part.error;
      } else if (part.type === "abort") {
        throw createAbortError();
      }
    }

    const [usage, finishReason] = await Promise.all([
      result.usage,
      result.finishReason,
    ]);
    yield {
      type: "done",
      usage: {
        inputTokens: usage.inputTokens ?? 0,
        outputTokens: usage.outputTokens ?? 0,
      },
      finishReason: finishReason ?? "stop",
    };
  }
}

export function createAbortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}
