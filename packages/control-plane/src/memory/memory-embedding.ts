import type Database from "better-sqlite3";
import { desc, eq, inArray } from "drizzle-orm";
import type { MemoryCategory, MemoryDto } from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { memories } from "../db/schema.js";
import type {
  LlmEmbedRequest,
  LlmGateway,
  LlmUsage,
} from "../llm/gateway.js";
import type { UsageService } from "../usage/service.js";
import { searchMemoryFts, searchMemoryLike } from "./fts.js";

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

export const VECTOR_MIN_SIMILARITY = 0.1;
const FTS_WEIGHT = 0.45;
const VECTOR_WEIGHT = 0.55;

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

export function parseEmbedding(raw: string | null): number[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.length > 0 &&
      parsed.every(
        (value) => typeof value === "number" && Number.isFinite(value),
      )
    ) {
      return parsed as number[];
    }
  } catch {
    // Ignore malformed stored vectors.
  }
  return null;
}

export function cosineSimilarity(
  a: readonly number[],
  b: readonly number[],
): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i]!;
    const right = b[i]!;
    dot += left * right;
    normA += left * left;
    normB += right * right;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function buildFtsRankMap(
  matches: readonly { id: number }[],
): Map<number, number> {
  const rank = new Map<number, number>();
  matches.forEach((match, index) => {
    rank.set(match.id, 1 - (index / Math.max(matches.length, 1)) * 0.5);
  });
  return rank;
}

export function scoreHybridMemory(
  ftsRank: number | undefined,
  similarity: number | undefined,
): number | null {
  if (
    ftsRank === undefined &&
    (similarity === undefined || similarity < VECTOR_MIN_SIMILARITY)
  ) {
    return null;
  }
  if (ftsRank !== undefined && similarity !== undefined) {
    return (
      ftsRank * FTS_WEIGHT + Math.max(0, similarity) * VECTOR_WEIGHT
    );
  }
  if (ftsRank !== undefined) return ftsRank * FTS_WEIGHT;
  return similarity ?? null;
}

export interface HybridCandidate<T> {
  item: T;
  id: number;
  updatedAt: number;
  ftsRank: number | undefined;
  similarity: number | undefined;
}

export function rankHybridCandidates<T>(
  candidates: readonly HybridCandidate<T>[],
  limit: number,
): Array<{ item: T; score: number }> {
  const scored: Array<{
    item: T;
    id: number;
    updatedAt: number;
    score: number;
  }> = [];
  for (const candidate of candidates) {
    const score = scoreHybridMemory(candidate.ftsRank, candidate.similarity);
    if (score === null) continue;
    scored.push({
      item: candidate.item,
      id: candidate.id,
      updatedAt: candidate.updatedAt,
      score,
    });
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.updatedAt - a.updatedAt ||
      b.id - a.id,
  );
  return scored.slice(0, limit).map(({ item, score }) => ({ item, score }));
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

type MemoryRow = typeof memories.$inferSelect;

export interface MemorySearchDeps {
  list(filter: { category?: string; q?: string }): MemoryDto[];
  get(id: number): MemoryDto | null;
}

export function searchMemories(
  sqlite: Database.Database,
  query: string,
  options: { limit?: number; category?: MemoryCategory } = {},
  deps: MemorySearchDeps,
): MemoryDto[] {
  const limit = Math.min(Math.max(options.limit ?? 10, 1), 50);
  const trimmed = query.trim();
  if (!trimmed) {
    return deps
      .list({
        ...(options.category ? { category: options.category } : {}),
      })
      .slice(0, limit);
  }
  const matches: MemoryDto[] = [];
  const seen = new Set<number>();
  const add = (dto: MemoryDto): void => {
    if (seen.has(dto.id)) return;
    if (options.category && dto.category !== options.category) return;
    seen.add(dto.id);
    matches.push(dto);
  };
  for (const match of searchMemoryFts(sqlite, trimmed, limit * 2)) {
    const dto = deps.get(match.id);
    if (dto) add(dto);
  }
  if (matches.length < limit) {
    for (const dto of deps.list({
      q: trimmed,
      ...(options.category ? { category: options.category } : {}),
    })) {
      add(dto);
      if (matches.length >= limit) break;
    }
  }
  if (matches.length === 0) {
    for (const dto of deps.list({
      ...(options.category ? { category: options.category } : {}),
    })) {
      if (dto.content.toLowerCase().includes(trimmed.toLowerCase())) add(dto);
      if (matches.length >= limit) break;
    }
  }
  return matches.slice(0, limit);
}

export interface MemoryEmbeddingIndexOptions {
  db: MuseDatabase;
  sqlite: Database.Database;
  gateway: LlmGateway;
  usage?: UsageService;
  capabilities: EmbeddingProviderCapabilities;
  getSettingsRow: () => EmbeddingSettingsRow;
  toDto: (row: MemoryRow) => MemoryDto;
}

/**
 * Owns the hybrid retrieval path for Memory: resolves the configured embedding
 * provider, embedding on demand, persists vectors, and ranks FTS5 + vector
 * candidates through one seam.
 */
export class MemoryEmbeddingIndex {
  private readonly db: MuseDatabase;
  private readonly sqlite: Database.Database;
  private readonly gateway: LlmGateway;
  private readonly usage?: UsageService;
  private readonly capabilities: EmbeddingProviderCapabilities;
  private readonly getSettingsRow: () => EmbeddingSettingsRow;
  private readonly toDto: (row: MemoryRow) => MemoryDto;

  constructor(options: MemoryEmbeddingIndexOptions) {
    this.db = options.db;
    this.sqlite = options.sqlite;
    this.gateway = options.gateway;
    this.usage = options.usage;
    this.capabilities = options.capabilities;
    this.getSettingsRow = options.getSettingsRow;
    this.toDto = options.toDto;
  }

  private embeddingSpec(): EmbeddingSpec | null {
    return resolveEmbeddingSpec(this.getSettingsRow(), this.capabilities);
  }

  private embedText(
    text: string,
    spec: EmbeddingSpec,
    attribution: UsageAttribution = {},
  ): Promise<number[] | null> {
    return embedMemoryText({
      text,
      spec,
      gateway: this.gateway,
      usage: this.usage,
      attribution,
    });
  }

  private async ensureRowEmbedding(
    row: MemoryRow,
    spec: EmbeddingSpec,
    attribution: UsageAttribution,
  ): Promise<number[] | null> {
    if (row.embeddingModel === spec.key) {
      const stored = parseEmbedding(row.embedding);
      if (stored) return stored;
    }
    const vector = await this.embedText(row.content, spec, attribution);
    if (!vector) return null;
    this.db
      .update(memories)
      .set({
        embedding: JSON.stringify(vector),
        embeddingModel: spec.key,
      })
      .where(eq(memories.id, row.id))
      .run();
    return vector;
  }

  private memoriesByIds(ids: readonly number[], limit: number): MemoryDto[] {
    if (ids.length === 0) return [];
    const rows = this.db
      .select()
      .from(memories)
      .where(inArray(memories.id, [...ids]))
      .all();
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids
      .map((id) => byId.get(id))
      .filter((row): row is MemoryRow => row !== undefined)
      .slice(0, limit)
      .map((row) => this.toDto(row));
  }

  async searchRelevant(
    query: string,
    excludeIds: ReadonlySet<number>,
    limit: number,
    attribution: UsageAttribution,
  ): Promise<MemoryDto[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    let ftsMatches = searchMemoryFts(this.sqlite, trimmed, 50);
    if (ftsMatches.length === 0) {
      ftsMatches = searchMemoryLike(this.sqlite, trimmed, 50);
    }
    ftsMatches = ftsMatches.filter((match) => !excludeIds.has(match.id));
    const ftsIds = ftsMatches.map((match) => match.id);
    const ftsRank = buildFtsRankMap(ftsMatches);

    const spec = this.embeddingSpec();
    if (!spec || !this.gateway.embed) {
      return this.memoriesByIds(ftsIds, limit);
    }

    const queryVector = await this.embedText(trimmed, spec, attribution);
    if (!queryVector) {
      return this.memoriesByIds(ftsIds, limit);
    }

    const allRows = this.db
      .select()
      .from(memories)
      .where(eq(memories.pinned, false))
      .orderBy(desc(memories.updatedAt), desc(memories.id))
      .all();
    const vectors = new Map<number, number>();
    for (const row of allRows) {
      if (excludeIds.has(row.id)) continue;
      const vector = await this.ensureRowEmbedding(row, spec, attribution);
      if (!vector) continue;
      vectors.set(row.id, cosineSimilarity(queryVector, vector));
    }

    const candidates = allRows
      .filter((row) => !excludeIds.has(row.id))
      .map((row) => ({
        item: row,
        id: row.id,
        updatedAt: row.updatedAt,
        ftsRank: ftsRank.get(row.id),
        similarity: vectors.get(row.id),
      }));
    return rankHybridCandidates(candidates, limit).map((entry) =>
      this.toDto(entry.item),
    );
  }
}
