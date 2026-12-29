import type {
  LlmEmbedRequest,
  LlmGateway,
  LlmUsage,
} from "../llm/gateway.js";
import type { UsageService } from "../usage/service.js";

export interface EmbeddingSpec {
  provider: string;
  model: string;
  key: string;
}

export interface EmbeddingSettingsRow {
  embeddingProvider: string | null;
  embeddingModel: string | null;
}

export interface EmbeddingProviderCapabilities {
  providerExists(provider: string): boolean;
  hasProviderKey(provider: string): boolean;
}

export interface UsageAttribution {
  threadId?: string | null;
  runId?: string | null;
  routineId?: string | null;
}

export function resolveEmbeddingSpec(
  row: EmbeddingSettingsRow,
  capabilities: EmbeddingProviderCapabilities,
): EmbeddingSpec | null {
  const provider = row.embeddingProvider;
  const model = row.embeddingModel;
  if (!provider || !model) return null;
  if (!capabilities.providerExists(provider)) return null;
  if (!capabilities.hasProviderKey(provider)) return null;
  return { provider, model, key: `${provider}:${model}` };
}

export interface EmbedMemoryTextInput {
  text: string;
  spec: EmbeddingSpec;
  gateway: LlmGateway;
  usage?: UsageService;
  attribution?: UsageAttribution;
}

export async function embedMemoryText(
  input: EmbedMemoryTextInput,
): Promise<number[] | null> {
  if (!input.gateway.embed) return null;
  const attribution = input.attribution ?? {};
  try {
    const request: LlmEmbedRequest = {
      provider: input.spec.provider,
      model: input.spec.model,
      text: input.text,
      threadId: attribution.threadId ?? null,
      runId: attribution.runId ?? null,
      routineId: attribution.routineId ?? null,
    };
    const raw = await input.gateway.embed(request);
    let vector: unknown;
    let reportedUsage: LlmUsage | undefined;
    if (Array.isArray(raw)) {
      vector = raw;
    } else {
      vector = raw.embedding;
      reportedUsage = raw.usage;
    }
    if (!Array.isArray(vector) || vector.length === 0) return null;
    const embedding = vector.map((value) => Number(value));
    if (!embedding.every(Number.isFinite)) return null;
    const inputTokens =
      reportedUsage?.inputTokens ?? Math.max(1, Math.ceil(input.text.length / 4));
    const outputTokens = reportedUsage?.outputTokens ?? 0;
    input.usage?.record({
      provider: input.spec.provider,
      model: input.spec.model,
      role: "embedding",
      threadId: attribution.threadId ?? null,
      runId: attribution.runId ?? null,
      routineId: attribution.routineId ?? null,
      inputTokens,
      outputTokens,
    });
    return embedding;
  } catch {
    return null;
  }
}
