import type Database from "better-sqlite3";
import { and, desc, eq, like, type SQL } from "drizzle-orm";
import {
  MEMORY_CATEGORIES,
  type MemoryCategory,
  type MemoryDto,
  type MemoryImportResponse,
  type MemorySettingsResponse,
  type MemorySettingsUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { memories, memorySettings } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { LlmGateway } from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { UsageService } from "../usage/service.js";
import { ensureMemoryFts } from "./fts.js";
import {
  MemoryEmbeddingIndex,
  searchMemories,
  type UsageAttribution,
} from "./memory-embedding.js";
import { MemoryDistiller } from "./memory-distiller.js";
import {
  exportMemoriesMarkdown,
  importMemoriesMarkdownIntoDatabase,
} from "./memory-markdown.js";

export {
  parseDistilledCandidates,
  type ParsedCandidate,
} from "./memory-distiller.js";
export type { MemoryMarkdownEntry } from "./memory-markdown.js";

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
  onChanged?: () => void;
}

const MAX_RELEVANT_MEMORIES = 8;
const MAX_PINNED_MEMORIES = 24;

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

export class MemoryService {
  private readonly db: MuseDatabase;
  private readonly sqlite: Database.Database;
  private readonly models: ModelSettingsService;
  private readonly gateway: LlmGateway;
  private readonly realtime?: RealtimeHub;
  private readonly clock: () => Date;
  private onChanged?: () => void;
  private readonly embeddingIndex: MemoryEmbeddingIndex;
  private readonly distiller: MemoryDistiller;

  constructor(options: MemoryServiceOptions) {
    this.db = options.db;
    this.sqlite = options.sqlite;
    this.models = options.models;
    this.gateway = options.gateway;
    this.realtime = options.realtime;
    this.clock = options.clock ?? (() => new Date());
    this.onChanged = options.onChanged;
    ensureMemoryFts(options.sqlite);
    this.embeddingIndex = new MemoryEmbeddingIndex({
      db: options.db,
      sqlite: options.sqlite,
      gateway: options.gateway,
      usage: options.usage,
      capabilities: {
        providerExists: (provider) => this.models.providerExists(provider),
        hasProviderKey: (provider) => this.models.hasProviderKey(provider),
      },
      getSettingsRow: () => this.getSettingsRow(),
      toDto: (row) => toDto(row),
    });
    this.distiller = new MemoryDistiller({
      db: options.db,
      models: options.models,
      gateway: options.gateway,
      usage: options.usage,
      clock: this.clock,
      isAutoExtractEnabled: () => this.getSettingsRow().autoExtract,
      onMemoryCreated: (id) => this.notifyMemoryChange("created", this.get(id)),
      onMemoryUpdated: (id) => this.notifyMemoryChange("updated", this.get(id)),
    });
  }

  setOnChanged(callback?: () => void): void {
    this.onChanged = callback;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private notifyChanged(): void {
    try {
      this.onChanged?.();
    } catch {
      // Sync hook failures must never break Memory CRUD or distillation.
    }
  }

  private notifyMemoryChange(
    action: "created" | "updated" | "deleted",
    memory: MemoryDto | null,
  ): void {
    if (action === "deleted" || memory) {
      this.realtime?.broadcast({
        type: "memory.updated",
        action,
        memory,
        memoryId: memory?.id ?? null,
      });
    }
    this.notifyChanged();
  }

  private getSettingsRow(): MemorySettingsRow {
    const existing = this.db.select().from(memorySettings).where(eq(memorySettings.id, 1)).get();
    if (existing) return existing;
    const now = this.nowMs();
    this.db
      .insert(memorySettings)
      .values({ id: 1, autoExtract: true, embeddingProvider: null, embeddingModel: null, updatedAt: now })
      .onConflictDoNothing()
      .run();
    const created = this.db.select().from(memorySettings).where(eq(memorySettings.id, 1)).get();
    if (!created) throw new Error("Unable to initialize memory settings");
    return created;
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
    const row = this.db.select().from(memories).where(eq(memories.id, id)).get();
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
    this.notifyMemoryChange("created", dto);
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
    const existing = this.db.select().from(memories).where(eq(memories.id, id)).get();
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
    this.notifyMemoryChange("updated", updated);
    return updated;
  }

  delete(id: number): void {
    const existing = this.get(id);
    const result = this.db.delete(memories).where(eq(memories.id, id)).run();
    if (result.changes === 0) {
      throw new AppError(404, "MEMORY_NOT_FOUND", `Memory ${id} was not found`);
    }
    this.notifyMemoryChange("deleted", existing);
  }

  /** Public Memory search used by the built-in memory_search tool. */
  search(
    query: string,
    options: { limit?: number; category?: MemoryCategory } = {},
  ): MemoryDto[] {
    return searchMemories(this.sqlite, query, options, {
      list: (filter) => this.list(filter),
      get: (id) => this.get(id),
    });
  }

  exportMarkdown(): string {
    return exportMemoriesMarkdown(this.list());
  }

  importMarkdown(
    markdown: string,
    options: { replace?: boolean } = {},
  ): MemoryImportResponse {
    const result = importMemoriesMarkdownIntoDatabase(this.db, markdown, this.nowMs(), options);
    this.notifyChanged();
    return result;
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
    const relevant = await this.embeddingIndex.searchRelevant(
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

  triggerExtraction(input: { threadId: string; runId: string; routineId?: string | null }): void {
    this.distiller.triggerExtraction(input);
  }

  async abortPendingExtractions(): Promise<void> {
    this.distiller.abortPending();
    await this.distiller.waitForIdle();
  }

  waitForIdle(): Promise<void> {
    return this.distiller.waitForIdle();
  }

  close(): void {
    this.distiller.close();
  }
}
