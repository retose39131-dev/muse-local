import type Database from "better-sqlite3";
import { desc, eq, inArray } from "drizzle-orm";
import type { MemoryCategory, MemoryDto } from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { memories } from "../db/schema.js";
import type { LlmGateway } from "../llm/gateway.js";
import type { UsageService } from "../usage/service.js";
import { searchMemoryFts, searchMemoryLike } from "./fts.js";
import {
  embedMemoryText,
  resolveEmbeddingSpec,
  type EmbeddingProviderCapabilities,
  type EmbeddingSettingsRow,
  type EmbeddingSpec,
  type UsageAttribution,
} from "./memory-embedder.js";
import {
  buildFtsRankMap,
  cosineSimilarity,
  parseEmbedding,
  rankHybridCandidates,
} from "./memory-hybrid-ranking.js";

export {
  VECTOR_MIN_SIMILARITY,
  buildFtsRankMap,
  cosineSimilarity,
  parseEmbedding,
  rankHybridCandidates,
  scoreHybridMemory,
  type HybridCandidate,
} from "./memory-hybrid-ranking.js";
export {
  embedMemoryText,
  resolveEmbeddingSpec,
  type EmbedMemoryTextInput,
  type EmbeddingProviderCapabilities,
  type EmbeddingSettingsRow,
  type EmbeddingSpec,
  type UsageAttribution,
} from "./memory-embedder.js";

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
 * provider, embeds on demand, persists vectors, and ranks FTS5 + vector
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
