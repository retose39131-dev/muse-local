import type Database from "better-sqlite3";
import { and, asc, desc, eq, inArray, like, type SQL } from "drizzle-orm";
import {
  MEMORY_CATEGORIES,
  type MemoryCategory,
  type MemoryDto,
  type MemoryImportResponse,
  type MemorySettingsResponse,
  type MemorySettingsUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { memories, memorySettings, messages, modelRoutes } from "../db/schema.js";
import { AppError } from "../errors.js";
import type {
  LlmConversationMessage,
  LlmEmbedRequest,
  LlmGateway,
  LlmUsage,
} from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { UsageService } from "../usage/service.js";
import {
  classifyMemoryCandidate,
  memoryTextSimilarity,
  normalizeMemoryContent,
  type ExistingMemorySummary,
} from "./dedupe.js";
import { ensureMemoryFts, searchMemoryFts, searchMemoryLike } from "./fts.js";
import {
  exportMemoryMarkdown,
  parseMemoryMarkdown,
  type MemoryMarkdownEntry,
} from "./markdown.js";

type MemoryRow = typeof memories.$inferSelect;
type MemorySettingsRow = typeof memorySettings.$inferSelect;

export interface MemoryServiceOptions {
  db: MuseDatabase;
  sqlite: Database.Database;
  models: ModelSettingsService;
  gateway: LlmGateway;
  usage?: UsageService;
  realtime?: RealtimeHub;
  clock?: () => Date;
}

interface EmbeddingSpec {
  provider: string;
  model: string;
  key: string;
}

interface UsageAttribution {
  threadId?: string | null;
  runId?: string | null;
  routineId?: string | null;
}

const MAX_RELEVANT_MEMORIES = 8;
const MAX_PINNED_MEMORIES = 24;
const VECTOR_MIN_SIMILARITY = 0.1;

function isCategory(value: string): value is MemoryCategory {
  return (MEMORY_CATEGORIES as readonly string[]).includes(value);
}

function toDto(row: MemoryRow): MemoryDto {
  return {
    id: row.id,
    content: row.content,
    category: isCategory(row.category) ? row.category : "fact",
    pinned: row.pinned,
    sourceThreadId: row.sourceThreadId,
    sourceRunId: row.sourceRunId,
    hasEmbedding: row.embedding !== null,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

function parseEmbedding(raw: string | null): number[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.length > 0 &&
      parsed.every((value) => typeof value === "number" && Number.isFinite(value))
    ) {
      return parsed as number[];
    }
  } catch {
    // Ignore malformed stored vectors.
  }
  return null;
}

function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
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

interface ParsedCandidate {
  content: string;
  category: MemoryCategory;
}

function stripCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return fenced?.[1]?.trim() ?? trimmed;
}

export function parseDistilledCandidates(raw: string): ParsedCandidate[] {
  const text = stripCodeFence(raw);
  if (!text) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    const startArray = text.indexOf("[");
    const endArray = text.lastIndexOf("]");
    if (startArray >= 0 && endArray > startArray) {
      try {
        parsed = JSON.parse(text.slice(startArray, endArray + 1));
      } catch {
        return [];
      }
    } else {
      return [];
    }
  }
  const list = Array.isArray(parsed)
    ? parsed
    : parsed &&
        typeof parsed === "object" &&
        Array.isArray((parsed as { memories?: unknown }).memories)
      ? ((parsed as { memories: unknown[] }).memories)
      : [];
  const candidates: ParsedCandidate[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.content !== "string") continue;
    const content = record.content.trim().slice(0, 4_000);
    if (!content) continue;
    const categoryRaw =
      typeof record.category === "string" ? record.category.trim() : "fact";
    candidates.push({
      content,
      category: isCategory(categoryRaw) ? categoryRaw : "fact",
    });
  }
  return candidates;
}

export class MemoryService {
  private readonly db: MuseDatabase;
  private readonly sqlite: Database.Database;
  private readonly models: ModelSettingsService;
  private readonly gateway: LlmGateway;
  private readonly usage?: UsageService;
  private readonly realtime?: RealtimeHub;
  private readonly clock: () => Date;
  private readonly pendingExtractions = new Set<Promise<void>>();
  private readonly extractionControllers = new Set<AbortController>();
  private closed = false;

  constructor(options: MemoryServiceOptions) {
    this.db = options.db;
    this.sqlite = options.sqlite;
    this.models = options.models;
    this.gateway = options.gateway;
    this.usage = options.usage;
    this.realtime = options.realtime;
    this.clock = options.clock ?? (() => new Date());
    ensureMemoryFts(this.sqlite);
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private broadcastMemory(
    action: "created" | "updated" | "deleted",
    memory: MemoryDto | null,
  ): void {
    this.realtime?.broadcast({
      type: "memory.updated",
      action,
      memory,
      memoryId: memory?.id ?? null,
    });
  }

  private getSettingsRow(): MemorySettingsRow {
    const existing = this.db
      .select()
      .from(memorySettings)
      .where(eq(memorySettings.id, 1))
      .get();
    if (existing) return existing;
    const now = this.nowMs();
    this.db
      .insert(memorySettings)
      .values({
        id: 1,
        autoExtract: true,
        embeddingProvider: null,
        embeddingModel: null,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();
    const created = this.db
      .select()
      .from(memorySettings)
      .where(eq(memorySettings.id, 1))
      .get();
    if (!created) throw new Error("Unable to initialize memory settings");
    return created;
  }

  private embeddingSpec(): EmbeddingSpec | null {
    const row = this.getSettingsRow();
    const provider = row.embeddingProvider;
    const model = row.embeddingModel;
    if (!provider || !model) return null;
    if (!this.models.providerExists(provider)) return null;
    if (!this.models.hasProviderKey(provider)) return null;
    return { provider, model, key: `${provider}:${model}` };
  }

  private async embedText(
    text: string,
    spec: EmbeddingSpec,
    attribution: UsageAttribution = {},
  ): Promise<number[] | null> {
    if (!this.gateway.embed) return null;
    try {
      const request: LlmEmbedRequest = {
        provider: spec.provider,
        model: spec.model,
        text,
        threadId: attribution.threadId ?? null,
        runId: attribution.runId ?? null,
        routineId: attribution.routineId ?? null,
      };
      const raw = await this.gateway.embed(request);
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
        reportedUsage?.inputTokens ?? Math.max(1, Math.ceil(text.length / 4));
      const outputTokens = reportedUsage?.outputTokens ?? 0;
      this.usage?.record({
        provider: spec.provider,
        model: spec.model,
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

  getSettings(): MemorySettingsResponse {
    const row = this.getSettingsRow();
    const providerRaw = row.embeddingProvider;
    const provider =
      providerRaw && this.models.providerExists(providerRaw)
        ? providerRaw
        : null;
    const model = row.embeddingModel;
    return {
      autoExtract: row.autoExtract,
      embedding: {
        provider,
        model,
        configured: Boolean(
          provider &&
            model &&
            this.models.hasProviderKey(provider) &&
            this.gateway.embed,
        ),
      },
    };
  }

  updateSettings(
    request: MemorySettingsUpdateRequest,
  ): MemorySettingsResponse {
    const current = this.getSettingsRow();
    const autoExtract = request.autoExtract ?? current.autoExtract;
    let providerRaw =
      request.embeddingProvider !== undefined
        ? request.embeddingProvider
        : current.embeddingProvider;
    let model =
      request.embeddingModel !== undefined
        ? request.embeddingModel
        : current.embeddingModel;
    if (
      providerRaw !== null &&
      providerRaw !== undefined &&
      (!providerRaw.trim() || !this.models.providerExists(providerRaw))
    ) {
      throw new AppError(
        400,
        "UNKNOWN_PROVIDER",
        `Unsupported embedding provider: ${providerRaw}`,
      );
    }
    if (providerRaw === null || model === null || !model) {
      providerRaw = null;
      model = null;
    } else if (!this.models.hasProviderKey(providerRaw)) {
      throw new AppError(
        400,
        "PROVIDER_NOT_CONFIGURED",
        `Provider "${providerRaw}" has no API key in the Vault`,
      );
    }
    const embeddingChanged =
      providerRaw !== current.embeddingProvider ||
      model !== current.embeddingModel;
    this.db
      .insert(memorySettings)
      .values({
        id: 1,
        autoExtract,
        embeddingProvider: providerRaw,
        embeddingModel: model,
        updatedAt: this.nowMs(),
      })
      .onConflictDoUpdate({
        target: memorySettings.id,
        set: {
          autoExtract,
          embeddingProvider: providerRaw,
          embeddingModel: model,
          updatedAt: this.nowMs(),
        },
      })
      .run();
    if (embeddingChanged) {
      this.db
        .update(memories)
        .set({ embedding: null, embeddingModel: null })
        .run();
    }
    return this.getSettings();
  }

  get(id: number): MemoryDto | null {
    const row = this.db
      .select()
      .from(memories)
      .where(eq(memories.id, id))
      .get();
    return row ? toDto(row) : null;
  }

  list(filter: { category?: string; q?: string } = {}): MemoryDto[] {
    const conditions: SQL[] = [];
    if (filter.category) {
      if (!isCategory(filter.category)) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          `Unsupported Memory category: ${filter.category}`,
        );
      }
      conditions.push(eq(memories.category, filter.category));
    }
    const q = filter.q?.trim();
    if (q) {
      conditions.push(like(memories.content, `%${q}%`));
    }
    return this.db
      .select()
      .from(memories)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(
        desc(memories.pinned),
        desc(memories.updatedAt),
        desc(memories.id),
      )
      .all()
      .map(toDto);
  }

  create(input: {
    content: string;
    category?: MemoryCategory;
    pinned?: boolean;
    sourceThreadId?: string | null;
    sourceRunId?: string | null;
  }): MemoryDto {
    const content = input.content.trim();
    if (!content) {
      throw new AppError(400, "VALIDATION_ERROR", "Memory content is required");
    }
    const now = this.nowMs();
    const row = this.db
      .insert(memories)
      .values({
        content,
        category: input.category ?? "fact",
        pinned: input.pinned ?? false,
        sourceThreadId: input.sourceThreadId ?? null,
        sourceRunId: input.sourceRunId ?? null,
        embedding: null,
        embeddingModel: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    const dto = toDto(row);
    this.broadcastMemory("created", dto);
    return dto;
  }

  update(
    id: number,
    request: {
      content?: string;
      category?: MemoryCategory;
      pinned?: boolean;
      sourceThreadId?: string | null;
    },
  ): MemoryDto {
    const existing = this.db
      .select()
      .from(memories)
      .where(eq(memories.id, id))
      .get();
    if (!existing) {
      throw new AppError(404, "MEMORY_NOT_FOUND", `Memory ${id} was not found`);
    }
    const content =
      request.content !== undefined ? request.content.trim() : existing.content;
    if (!content) {
      throw new AppError(400, "VALIDATION_ERROR", "Memory content is required");
    }
    const contentChanged = content !== existing.content;
    this.db
      .update(memories)
      .set({
        content,
        category: request.category ?? existing.category,
        pinned: request.pinned ?? existing.pinned,
        sourceThreadId:
          request.sourceThreadId !== undefined
            ? request.sourceThreadId
            : existing.sourceThreadId,
        embedding: contentChanged ? null : existing.embedding,
        embeddingModel: contentChanged ? null : existing.embeddingModel,
        updatedAt: this.nowMs(),
      })
      .where(eq(memories.id, id))
      .run();
    const updated = this.get(id)!;
    this.broadcastMemory("updated", updated);
    return updated;
  }

  delete(id: number): void {
    const existing = this.get(id);
    const result = this.db
      .delete(memories)
      .where(eq(memories.id, id))
      .run();
    if (result.changes === 0) {
      throw new AppError(404, "MEMORY_NOT_FOUND", `Memory ${id} was not found`);
    }
    this.broadcastMemory("deleted", existing);
  }

  /** Public Memory search used by the built-in memory_search tool. */
  search(
    query: string,
    options: { limit?: number; category?: MemoryCategory } = {},
  ): MemoryDto[] {
    const limit = Math.min(Math.max(options.limit ?? 10, 1), 50);
    const trimmed = query.trim();
    if (!trimmed) {
      return this.list({
        ...(options.category ? { category: options.category } : {}),
      }).slice(0, limit);
    }
    const matches: MemoryDto[] = [];
    const seen = new Set<number>();
    const add = (dto: MemoryDto): void => {
      if (seen.has(dto.id)) return;
      if (options.category && dto.category !== options.category) return;
      seen.add(dto.id);
      matches.push(dto);
    };
    for (const match of searchMemoryFts(this.sqlite, trimmed, limit * 2)) {
      const dto = this.get(match.id);
      if (dto) add(dto);
    }
    if (matches.length < limit) {
      for (const dto of this.list({
        q: trimmed,
        ...(options.category ? { category: options.category } : {}),
      })) {
        add(dto);
        if (matches.length >= limit) break;
      }
    }
    if (matches.length === 0) {
      for (const dto of this.list({
        ...(options.category ? { category: options.category } : {}),
      })) {
        if (dto.content.toLowerCase().includes(trimmed.toLowerCase())) add(dto);
        if (matches.length >= limit) break;
      }
    }
    return matches.slice(0, limit);
  }

  exportMarkdown(): string {
    return exportMemoryMarkdown(this.list());
  }

  importMarkdown(
    markdown: string,
    options: { replace?: boolean } = {},
  ): MemoryImportResponse {
    const now = this.nowMs();
    const entries = parseMemoryMarkdown(markdown, now);
    if (options.replace) {
      this.db.delete(memories).run();
    }
    const existing = this.db
      .select()
      .from(memories)
      .orderBy(asc(memories.id))
      .all()
      .map((row) => ({
        id: row.id,
        content: row.content,
        category: isCategory(row.category) ? row.category : ("fact" as const),
      }));
    const known = new Set(existing.map((entry) => normalizeMemoryContent(entry.content)));
    let imported = 0;
    let skipped = 0;
    for (const entry of entries) {
      const normalized = normalizeMemoryContent(entry.content);
      if (!normalized || known.has(normalized)) {
        skipped += 1;
        continue;
      }
      const createdAt = Date.parse(entry.createdAt);
      const updatedAt = Date.parse(entry.updatedAt);
      this.db
        .insert(memories)
        .values({
          content: entry.content,
          category: entry.category,
          pinned: entry.pinned,
          sourceThreadId: entry.sourceThreadId,
          sourceRunId: entry.sourceRunId,
          embedding: null,
          embeddingModel: null,
          createdAt: Number.isNaN(createdAt) ? now : createdAt,
          updatedAt: Number.isNaN(updatedAt) ? now : updatedAt,
        })
        .run();
      known.add(normalized);
      imported += 1;
    }
    return {
      imported,
      skipped,
      total: this.db.select().from(memories).all().length,
    };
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

  private async searchRelevant(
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
    const ftsRank = new Map<number, number>();
    ftsMatches.forEach((match, index) => {
      ftsRank.set(
        match.id,
        1 - (index / Math.max(ftsMatches.length, 1)) * 0.5,
      );
    });

    const spec = this.embeddingSpec();
    const hasEmbed = Boolean(spec && this.gateway.embed);
    if (!hasEmbed || !spec) {
      if (ftsIds.length === 0) return [];
      const rows = this.db
        .select()
        .from(memories)
        .where(inArray(memories.id, ftsIds))
        .all();
      const byId = new Map(rows.map((row) => [row.id, row]));
      return ftsIds
        .map((id) => byId.get(id))
        .filter((row): row is MemoryRow => row !== undefined)
        .slice(0, limit)
        .map(toDto);
    }

    const queryVector = await this.embedText(trimmed, spec, attribution);
    if (!queryVector) {
      if (ftsIds.length === 0) return [];
      const rows = this.db
        .select()
        .from(memories)
        .where(inArray(memories.id, ftsIds))
        .all();
      const byId = new Map(rows.map((row) => [row.id, row]));
      return ftsIds
        .map((id) => byId.get(id))
        .filter((row): row is MemoryRow => row !== undefined)
        .slice(0, limit)
        .map(toDto);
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

    const scored: Array<{ row: MemoryRow; score: number }> = [];
    for (const row of allRows) {
      if (excludeIds.has(row.id)) continue;
      const fts = ftsRank.get(row.id);
      const similarity = vectors.get(row.id);
      if (fts === undefined && (similarity === undefined || similarity < VECTOR_MIN_SIMILARITY)) {
        continue;
      }
      let score = 0;
      if (fts !== undefined && similarity !== undefined) {
        score = fts * 0.45 + Math.max(0, similarity) * 0.55;
      } else if (fts !== undefined) {
        score = fts * 0.45;
      } else if (similarity !== undefined) {
        score = similarity;
      }
      scored.push({ row, score });
    }
    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.row.updatedAt !== b.row.updatedAt) {
        return b.row.updatedAt - a.row.updatedAt;
      }
      return b.row.id - a.row.id;
    });
    return scored.slice(0, limit).map((item) => toDto(item.row));
  }

  /**
   * Assembles the Memory context injected before every reasoning step:
   * pinned core profile first, then context-relevant entries ranked by FTS5
   * (or hybrid FTS5 + cloud embedding when configured).
   */
  async retrieveContext(
    query: string,
    attribution: UsageAttribution = {},
  ): Promise<string | null> {
    const pinned = this.db
      .select()
      .from(memories)
      .where(eq(memories.pinned, true))
      .orderBy(desc(memories.updatedAt), desc(memories.id))
      .limit(MAX_PINNED_MEMORIES)
      .all()
      .map(toDto);
    const pinnedIds = new Set(pinned.map((memory) => memory.id));
    const relevant = await this.searchRelevant(
      query,
      pinnedIds,
      MAX_RELEVANT_MEMORIES,
      attribution,
    );
    if (pinned.length === 0 && relevant.length === 0) return null;
    const lines: string[] = [
      "You have persistent Memory about the Owner shared across every Thread. Use it when it helps; never claim a Memory you were not given.",
    ];
    if (pinned.length > 0) {
      lines.push("", "Pinned core profile:");
      for (const memory of pinned) {
        lines.push(`- [${memory.category}] ${memory.content}`);
      }
    }
    if (relevant.length > 0) {
      lines.push("", "Relevant memories for the current context:");
      for (const memory of relevant) {
        lines.push(`- [${memory.category}] ${memory.content}`);
      }
    }
    return lines.join("\n");
  }

  private allSummaryRows(): Array<{
    id: number;
    content: string;
    category: MemoryCategory;
  }> {
    return this.db
      .select()
      .from(memories)
      .orderBy(asc(memories.id))
      .all()
      .map((row) => ({
        id: row.id,
        content: row.content,
        category: isCategory(row.category) ? row.category : ("fact" as const),
      }));
  }

  /**
   * Schedules background Memory distillation after a Run completes. Never
   * blocks the Run and never throws into the caller.
   */
  triggerExtraction(input: {
    threadId: string;
    runId: string;
    routineId?: string | null;
  }): void {
    if (this.closed) return;
    const promise = Promise.resolve()
      .then(() => this.extractFromRun(input))
      .catch(() => undefined)
      .finally(() => {
        this.pendingExtractions.delete(promise);
      });
    this.pendingExtractions.add(promise);
  }

  async waitForIdle(): Promise<void> {
    while (this.pendingExtractions.size > 0) {
      await Promise.all([...this.pendingExtractions]);
    }
  }

  /**
   * Resolves the background Memory distillation route. The dedicated role
   * (`memory_extract`, then `memory`) is preferred when its provider still has
   * an API key; otherwise we fall back to the configured primary reasoning
   * route instead of silently dropping extraction.
   */
  private resolveExtractionRoute(): {
    provider: string;
    model: string;
  } | null {
    for (const role of ["memory_extract", "memory"]) {
      const row = this.db
        .select()
        .from(modelRoutes)
        .where(eq(modelRoutes.role, role))
        .get();
      if (
        row?.provider &&
        row.model &&
        this.models.providerExists(row.provider) &&
        this.models.hasProviderKey(row.provider)
      ) {
        return { provider: row.provider, model: row.model };
      }
    }
    try {
      const fallback = this.models.resolveRoute("reasoning");
      return { provider: fallback.provider, model: fallback.model };
    } catch {
      return null;
    }
  }

  private async extractFromRun(input: {
    threadId: string;
    runId: string;
    routineId?: string | null;
  }): Promise<void> {
    if (this.closed) return;
    const settings = this.getSettingsRow();
    if (!settings.autoExtract) return;
    if (this.usage?.isOverGlobalBudget(this.clock())) return;
    const route = this.resolveExtractionRoute();
    if (!route) return;
    const rows = this.db
      .select()
      .from(messages)
      .where(eq(messages.runId, input.runId))
      .orderBy(asc(messages.id))
      .all();
    const transcript = rows
      .filter(
        (row) =>
          (row.role === "owner" || row.role === "assistant") &&
          row.content.trim().length > 0,
      )
      .map((row) => `${row.role === "owner" ? "Owner" : "Assistant"}: ${row.content.trim()}`)
      .join("\n");
    if (!transcript) return;
    const existing = this.allSummaryRows();
    const messagesForModel: LlmConversationMessage[] = [
      {
        role: "system",
        content:
          "You distill durable personal Memory about the Owner from one Run transcript. Return ONLY a JSON array of objects with keys content and category. Category must be one of preference, fact, contact, goal, rule. Skip transient chatter and duplicates of existing memories.",
      },
      {
        role: "user",
        content: JSON.stringify({
          transcript,
          existingMemories: existing satisfies ExistingMemorySummary[],
        }),
      },
    ];
    const controller = new AbortController();
    this.extractionControllers.add(controller);
    let text = "";
    let inputTokens = 0;
    let outputTokens = 0;
    let usageReported = false;
    try {
      for await (const event of this.gateway.stream({
        role: "memory",
        provider: route.provider,
        model: route.model,
        threadId: input.threadId,
        runId: input.runId,
        routineId: input.routineId ?? null,
        step: 0,
        messages: messagesForModel,
        signal: controller.signal,
      })) {
        if (controller.signal.aborted) return;
        if (event.type === "text-delta") {
          text += event.text;
        } else if (event.type === "done") {
          inputTokens = event.usage.inputTokens;
          outputTokens = event.usage.outputTokens;
          usageReported = true;
        }
      }
    } catch {
      return;
    } finally {
      this.extractionControllers.delete(controller);
    }
    if (!usageReported) return;
    this.usage?.record({
      provider: route.provider,
      model: route.model,
      role: "memory",
      threadId: input.threadId,
      runId: input.runId,
      routineId: input.routineId ?? null,
      inputTokens,
      outputTokens,
    });
    if (this.closed || !text.trim()) return;
    if (!this.getSettingsRow().autoExtract) return;
    const candidates = parseDistilledCandidates(text);
    if (candidates.length === 0) return;

    const now = this.nowMs();
    const current = this.allSummaryRows();
    for (const candidate of candidates) {
      const decision = classifyMemoryCandidate(current, candidate);
      if (decision.kind === "skip") continue;
      if (decision.kind === "merge") {
        const target = current.find((entry) =>
          candidate.content.trim().length > entry.content.trim().length &&
          (normalizeMemoryContent(candidate.content).includes(
            normalizeMemoryContent(entry.content),
          ) ||
            memoryTextSimilarity(entry.content, candidate.content) >= 0.8),
        );
        if (target) {
          this.db
            .update(memories)
            .set({
              content: decision.content,
              category: decision.category,
              embedding: null,
              embeddingModel: null,
              updatedAt: now,
            })
            .where(eq(memories.id, target.id))
            .run();
          const merged = this.get(target.id);
          if (merged) this.broadcastMemory("updated", merged);
          target.content = decision.content;
          target.category = decision.category;
          continue;
        }
      }
      const row = this.db
        .insert(memories)
        .values({
          content: candidate.content,
          category: candidate.category,
          pinned: false,
          sourceThreadId: input.threadId,
          sourceRunId: input.runId,
          embedding: null,
          embeddingModel: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      const dto = this.get(row.id);
      if (dto) this.broadcastMemory("created", dto);
      current.push({
        id: row.id,
        content: row.content,
        category: candidate.category,
      });
    }
  }

  close(): void {
    this.closed = true;
    for (const controller of this.extractionControllers) {
      controller.abort();
    }
    this.extractionControllers.clear();
  }
}

// Keep MemoryMarkdownEntry exported for typed test fixtures.
export type { MemoryMarkdownEntry };
