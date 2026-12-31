import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { embed as aiEmbed, streamText, type LanguageModel } from "ai";
import type { ModelProviderId, ModelRole } from "@muse/shared";
import { AppError } from "../errors.js";
import {
  extractRawReasoningText,
  llmContentText,
  normalizeArguments,
  toModelMessages,
  toToolSet,
  type LlmConversationMessage,
  type LlmToolCall,
  type LlmToolDescriptor,
} from "./llm-message-adapter.js";
import { buildPromptCachePayload, toStreamUsage } from "./prompt-cache.js";
import type {
  ModelSettingsService,
  ProviderRuntimeConfig,
} from "./settings.js";

export {
  llmContentText,
  type LlmContentPart,
  type LlmConversationMessage,
  type LlmImageContentPart,
  type LlmMessageContent,
  type LlmTextContentPart,
  type LlmToolCall,
  type LlmToolDefinition,
  type LlmToolDescriptor,
} from "./llm-message-adapter.js";

export interface LlmStreamRequest {
  role: ModelRole;
  provider: string;
  model: string;
  threadId: string;
  runId: string;
  routineId?: string | null;
  step: number;
  /** Optional background task purpose (for example activity_summary). */
  purpose?: "activity_summary" | "context_compaction" | "feed_regenerate";
  messages: LlmConversationMessage[];
  tools?: LlmToolDescriptor[];
  signal?: AbortSignal;
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  cacheWriteTokens?: number;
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

  private providerClientOptions(config: ProviderRuntimeConfig) {
    const baseURL = this.baseUrlFor(config);
    const headers =
      Object.keys(config.headers).length > 0 ? config.headers : undefined;
    return {
      apiKey: config.apiKey,
      ...(baseURL ? { baseURL } : {}),
      ...(headers ? { headers } : {}),
    };
  }

  private createModel(
    config: ProviderRuntimeConfig,
    modelId: string,
  ): LanguageModel {
    const shared = this.providerClientOptions(config);
    switch (config.protocol) {
      case "anthropic":
      case "anthropic-compatible":
        return createAnthropic(shared).chat(modelId);
      case "openai":
      case "openai-compatible":
        return createOpenAI(shared).chat(modelId);
      case "gemini":
        return createGoogleGenerativeAI(shared).chat(modelId);
      case "openrouter":
        return createOpenRouter(shared).chat(modelId);
    }
  }

  private createEmbeddingModel(
    config: ProviderRuntimeConfig,
    modelId: string,
  ): Parameters<typeof aiEmbed>[0]["model"] {
    const shared = this.providerClientOptions(config);
    switch (config.protocol) {
      case "openai":
      case "openai-compatible":
        return createOpenAI(shared).embedding(modelId);
      case "gemini":
        return createGoogleGenerativeAI(shared).embedding(modelId);
      case "openrouter":
        return createOpenRouter(shared).textEmbeddingModel(modelId);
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
    const protocol = config.protocol;
    const systemTexts = request.messages
      .filter((message) => message.role === "system")
      .map((message) => llmContentText(message.content).trim())
      .filter((content) => content.length > 0);
    const baseMessages = toModelMessages(
      request.messages.filter((message) => message.role !== "system"),
    );
    const cached = buildPromptCachePayload({
      protocol,
      systemTexts,
      messages: baseMessages,
      threadId: request.threadId,
    });
    const tools = toToolSet(request.tools);
    const hasTools = Object.keys(tools).length > 0;
    const allowSystemInMessages = cached.messages.some(
      (message) => message.role === "system",
    );

    const result = streamText({
      model,
      ...(cached.instructions ? { instructions: cached.instructions } : {}),
      messages: cached.messages,
      ...(allowSystemInMessages ? { allowSystemInMessages: true } : {}),
      ...(cached.providerOptions
        ? { providerOptions: cached.providerOptions }
        : {}),
      abortSignal: request.signal,
      includeRawChunks: true,
      maxRetries: 0,
      ...(hasTools ? { tools } : {}),
    });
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

    const [usage, finishReason, providerMetadata] = await Promise.all([
      result.usage,
      result.finishReason,
      Promise.resolve(result.providerMetadata).catch(() => undefined),
    ]);
    yield {
      type: "done",
      usage: toStreamUsage(usage, providerMetadata),
      finishReason: finishReason ?? "stop",
    };
  }
}

export function createAbortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}
