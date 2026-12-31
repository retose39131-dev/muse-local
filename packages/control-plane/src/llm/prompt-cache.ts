import { createHash } from "node:crypto";
import type { ModelMessage } from "ai";
import type { ProviderProtocol } from "@muse/shared";

export type PromptCacheProviderOptions = NonNullable<
  ModelMessage["providerOptions"]
>;

export interface PromptCachePayloadInput {
  protocol: ProviderProtocol;
  model?: string;
  systemTexts: readonly string[];
  messages: ModelMessage[];
  threadId: string;
}

export interface PromptCachePayload {
  instructions?: string;
  messages: ModelMessage[];
  providerOptions?: PromptCacheProviderOptions;
}

export interface CachedTokenUsage {
  cachedInputTokens: number;
  cacheWriteTokens: number;
}

const ANTHROPIC_MAX_CACHE_BREAKPOINTS = 4;
const ANTHROPIC_EPHEMERAL_CACHE_CONTROL = { type: "ephemeral" } as const;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function hasAnthropicCacheControl(message: ModelMessage): boolean {
  const anthropic = asRecord(message.providerOptions?.anthropic);
  return Boolean(anthropic?.cacheControl ?? anthropic?.cache_control);
}

function withAnthropicCacheControl(message: ModelMessage): ModelMessage {
  const existingProviderOptions = message.providerOptions ?? {};
  const existingAnthropic = existingProviderOptions.anthropic ?? {};
  return {
    ...message,
    providerOptions: {
      ...existingProviderOptions,
      anthropic: {
        ...existingAnthropic,
        cacheControl: { ...ANTHROPIC_EPHEMERAL_CACHE_CONTROL },
      },
    },
  };
}

function toNonNegativeInt(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.round(value);
}

function pickFirstPositiveInt(candidates: readonly unknown[]): number {
  for (const candidate of candidates) {
    const parsed = toNonNegativeInt(candidate);
    if (parsed !== null && parsed > 0) {
      return parsed;
    }
  }
  return 0;
}

/**
 * Builds provider-native prompt caching directives without leaking raw system
 * prompt content into external cache keys or duplicating system instructions.
 */
export function buildPromptCachePayload(
  input: PromptCachePayloadInput,
): PromptCachePayload {
  const joinedSystem = input.systemTexts
    .map((text) => text.trim())
    .filter((text) => text.length > 0)
    .join("\n\n");

  if (
    input.protocol === "anthropic" ||
    input.protocol === "anthropic-compatible"
  ) {
    const clonedMessages: ModelMessage[] = input.messages.map((message) => ({
      ...message,
    }));
    let breakpoints = clonedMessages.reduce(
      (count, message) => count + (hasAnthropicCacheControl(message) ? 1 : 0),
      0,
    );

    const nonSystemIndices: number[] = [];
    for (let i = 0; i < clonedMessages.length; i += 1) {
      if (clonedMessages[i]!.role !== "system") {
        nonSystemIndices.push(i);
      }
    }

    const prefixMessages: ModelMessage[] = [];
    if (joinedSystem.length > 0) {
      const systemMessage: ModelMessage =
        breakpoints < ANTHROPIC_MAX_CACHE_BREAKPOINTS
          ? {
              role: "system",
              content: joinedSystem,
              providerOptions: {
                anthropic: {
                  cacheControl: { ...ANTHROPIC_EPHEMERAL_CACHE_CONTROL },
                },
              },
            }
          : { role: "system", content: joinedSystem };
      if (breakpoints < ANTHROPIC_MAX_CACHE_BREAKPOINTS) {
        breakpoints += 1;
      }
      prefixMessages.push(systemMessage);
    }

    if (
      nonSystemIndices.length >= 2 &&
      breakpoints < ANTHROPIC_MAX_CACHE_BREAKPOINTS
    ) {
      const targetIndex = nonSystemIndices[nonSystemIndices.length - 2]!;
      const target = clonedMessages[targetIndex]!;
      if (!hasAnthropicCacheControl(target)) {
        clonedMessages[targetIndex] = withAnthropicCacheControl(target);
      }
    }

    return {
      messages: [...prefixMessages, ...clonedMessages],
    };
  }

  if (input.protocol === "openai" || input.protocol === "openai-compatible") {
    const digest = createHash("sha256")
      .update(`${input.threadId}\0${joinedSystem}`)
      .digest("hex")
      .slice(0, 24);
    const promptCacheKey = `muse-${digest}`;
    return {
      ...(joinedSystem ? { instructions: joinedSystem } : {}),
      messages: input.messages,
      providerOptions: {
        openai: { promptCacheKey },
      },
    };
  }

  return {
    ...(joinedSystem ? { instructions: joinedSystem } : {}),
    messages: input.messages,
  };
}

/**
 * Extracts normalized cached input and cache write token counts across AI SDK
 * v6/v7 `usage.inputTokenDetails`, legacy `usage.cachedInputTokens`, and
 * provider-specific `providerMetadata` payloads.
 */
export function extractCachedTokenUsage(
  usage: unknown,
  providerMetadata?: unknown,
): CachedTokenUsage {
  const usageRecord = asRecord(usage);
  const inputDetails = asRecord(usageRecord?.inputTokenDetails);

  const metaRecord = asRecord(providerMetadata);
  const anthropicMeta = asRecord(metaRecord?.anthropic);
  const anthropicRawUsage = asRecord(anthropicMeta?.usage);
  const openaiMeta = asRecord(metaRecord?.openai);
  const googleMeta = asRecord(metaRecord?.google);
  const googleUsageMeta = asRecord(googleMeta?.usageMetadata);

  const cachedInputTokens = pickFirstPositiveInt([
    inputDetails?.cacheReadTokens,
    usageRecord?.cachedInputTokens,
    anthropicMeta?.cacheReadInputTokens,
    anthropicRawUsage?.cache_read_input_tokens,
    openaiMeta?.cachedPromptTokens,
    googleMeta?.cachedContentTokenCount,
    googleUsageMeta?.cachedContentTokenCount,
  ]);

  const cacheWriteTokens = pickFirstPositiveInt([
    inputDetails?.cacheWriteTokens,
    anthropicMeta?.cacheCreationInputTokens,
    anthropicRawUsage?.cache_creation_input_tokens,
    openaiMeta?.cacheWriteTokens,
  ]);

  return { cachedInputTokens, cacheWriteTokens };
}

/**
 * Formats an AI SDK usage record + optional providerMetadata into the gateway's
 * normalized token summary, omitting zero-valued cache fields so callers that
 * assert exact `{ inputTokens, outputTokens }` stay unaffected.
 */
export function toStreamUsage(
  usage: { inputTokens?: number; outputTokens?: number },
  providerMetadata?: unknown,
): {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  cacheWriteTokens?: number;
} {
  const cached = extractCachedTokenUsage(usage, providerMetadata);
  return {
    inputTokens: usage.inputTokens ?? 0,
    outputTokens: usage.outputTokens ?? 0,
    ...(cached.cachedInputTokens > 0
      ? { cachedInputTokens: cached.cachedInputTokens }
      : {}),
    ...(cached.cacheWriteTokens > 0
      ? { cacheWriteTokens: cached.cacheWriteTokens }
      : {}),
  };
}
