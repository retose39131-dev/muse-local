import { asc, eq } from "drizzle-orm";
import { MEMORY_CATEGORIES, type MemoryCategory } from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { memories, messages, modelRoutes } from "../db/schema.js";
import type { LlmGateway } from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { UsageService } from "../usage/service.js";
import {
  buildDistillationMessages,
  classifyMemoryCandidate,
  findMergeTarget,
  parseDistilledCandidates,
} from "./memory-distill-parser.js";

export {
  DISTILLATION_SYSTEM_PROMPT,
  buildDistillationMessages,
  classifyMemoryCandidate,
  findMergeTarget,
  isCategory,
  memoryTextSimilarity,
  normalizeMemoryContent,
  parseDistilledCandidates,
  stripCodeFence,
  tokenSet,
} from "./memory-distill-parser.js";
export type {
  ExistingMemorySummary,
  MemoryCandidateDecision,
  ParsedCandidate,
} from "./memory-distill-parser.js";

export interface DistillRunInput {
  threadId: string;
  runId: string;
  routineId?: string | null;
}

export interface MemoryDistillerOptions {
  db: MuseDatabase;
  models: ModelSettingsService;
  gateway: LlmGateway;
  usage?: UsageService;
  clock: () => Date;
  isAutoExtractEnabled: () => boolean;
  onMemoryCreated: (id: number) => void;
  onMemoryUpdated: (id: number) => void;
}

/**
 * Background Memory distiller: resolves the extraction model route, streams
 * one Run transcript, parses candidates, and merges or persists each decision
 * without blocking the Run or throwing into the caller.
 */
export class MemoryDistiller {
  private readonly db: MuseDatabase;
  private readonly models: ModelSettingsService;
  private readonly gateway: LlmGateway;
  private readonly usage?: UsageService;
  private readonly clock: () => Date;
  private readonly isAutoExtractEnabled: () => boolean;
  private readonly onMemoryCreated: (id: number) => void;
  private readonly onMemoryUpdated: (id: number) => void;
  private readonly pendingExtractions = new Set<Promise<void>>();
  private readonly extractionControllers = new Set<AbortController>();
  private closed = false;

  constructor(options: MemoryDistillerOptions) {
    this.db = options.db;
    this.models = options.models;
    this.gateway = options.gateway;
    this.usage = options.usage;
    this.clock = options.clock;
    this.isAutoExtractEnabled = options.isAutoExtractEnabled;
    this.onMemoryCreated = options.onMemoryCreated;
    this.onMemoryUpdated = options.onMemoryUpdated;
  }

  private nowMs(): number {
    return this.clock().getTime();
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
        category: (MEMORY_CATEGORIES as readonly string[]).includes(
          row.category,
        )
          ? (row.category as MemoryCategory)
          : ("fact" as const),
      }));
  }

  triggerExtraction(input: DistillRunInput): void {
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

  private async extractFromRun(input: DistillRunInput): Promise<void> {
    if (this.closed) return;
    if (!this.isAutoExtractEnabled()) return;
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
      .map(
        (row) =>
          `${row.role === "owner" ? "Owner" : "Assistant"}: ${row.content.trim()}`,
      )
      .join("\n");
    if (!transcript) return;
    const messagesForModel = buildDistillationMessages(
      transcript,
      this.allSummaryRows(),
    );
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
    if (!this.isAutoExtractEnabled()) return;
    const candidates = parseDistilledCandidates(text);
    if (candidates.length === 0) return;

    const now = this.nowMs();
    const current = this.allSummaryRows();
    for (const candidate of candidates) {
      const decision = classifyMemoryCandidate(current, candidate);
      if (decision.kind === "skip") continue;
      if (decision.kind === "merge") {
        const target = findMergeTarget(current, candidate);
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
          this.onMemoryUpdated(target.id);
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
      this.onMemoryCreated(row.id);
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
