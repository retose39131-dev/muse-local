import { asc, eq } from "drizzle-orm";
import { MEMORY_CATEGORIES, type MemoryCategory } from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { memories, messages, modelRoutes } from "../db/schema.js";
import type { LlmConversationMessage, LlmGateway } from "../llm/gateway.js";
import type { ModelSettingsService } from "../llm/settings.js";
import type { UsageService } from "../usage/service.js";

function isCategory(value: string): value is MemoryCategory {
  return (MEMORY_CATEGORIES as readonly string[]).includes(value);
}

export interface ParsedCandidate {
  content: string;
  category: MemoryCategory;
}

export interface ExistingMemorySummary {
  content: string;
  category: MemoryCategory;
}

export type MemoryCandidateDecision =
  | { kind: "skip" }
  | {
      kind: "merge";
      content: string;
      category: MemoryCategory;
    }
  | { kind: "create" };

export const DISTILLATION_SYSTEM_PROMPT =
  "You distill durable personal Memory about the Owner from one Run transcript. Return ONLY a JSON array of objects with keys content and category. Category must be one of preference, fact, contact, goal, rule. Skip transient chatter and duplicates of existing memories.";

export function normalizeMemoryContent(content: string): string {
  return content
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.!?;,:]+$/g, "")
    .toLowerCase();
}

function tokenSet(content: string): Set<string> {
  const normalized = normalizeMemoryContent(content);
  const tokens = normalized.match(/[\p{L}\p{N}_]+/gu) ?? [];
  return new Set(tokens.filter((token) => token.length > 1));
}

export function memoryTextSimilarity(a: string, b: string): number {
  const left = tokenSet(a);
  const right = tokenSet(b);
  if (left.size === 0 && right.size === 0) return 1;
  if (left.size === 0 || right.size === 0) return 0;
  let intersection = 0;
  for (const token of left) {
    if (right.has(token)) intersection += 1;
  }
  const union = left.size + right.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Decides whether a distilled candidate is already represented by an existing
 * Memory (skip), makes an existing entry more specific (merge), or is new.
 */
export function classifyMemoryCandidate(
  existing: readonly ExistingMemorySummary[],
  candidate: { content: string; category: MemoryCategory },
): MemoryCandidateDecision {
  const normalizedCandidate = normalizeMemoryContent(candidate.content);
  if (!normalizedCandidate) return { kind: "skip" };
  for (const entry of existing) {
    const normalizedExisting = normalizeMemoryContent(entry.content);
    if (!normalizedExisting) continue;
    if (normalizedExisting === normalizedCandidate) {
      return { kind: "skip" };
    }
    if (normalizedExisting.includes(normalizedCandidate)) {
      return { kind: "skip" };
    }
    if (normalizedCandidate.includes(normalizedExisting)) {
      if (candidate.content.trim().length > entry.content.trim().length) {
        return {
          kind: "merge",
          content: candidate.content.trim(),
          category: candidate.category,
        };
      }
      return { kind: "skip" };
    }
    if (memoryTextSimilarity(entry.content, candidate.content) >= 0.8) {
      if (candidate.content.trim().length > entry.content.trim().length) {
        return {
          kind: "merge",
          content: candidate.content.trim(),
          category: candidate.category,
        };
      }
      return { kind: "skip" };
    }
  }
  return { kind: "create" };
}

export function findMergeTarget<T extends ExistingMemorySummary>(
  existing: readonly T[],
  candidate: { content: string; category: MemoryCategory },
): T | undefined {
  return existing.find(
    (entry) =>
      candidate.content.trim().length > entry.content.trim().length &&
      (normalizeMemoryContent(candidate.content).includes(
        normalizeMemoryContent(entry.content),
      ) ||
        memoryTextSimilarity(entry.content, candidate.content) >= 0.8),
  );
}

export function stripCodeFence(raw: string): string {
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
      ? (parsed as { memories: unknown[] }).memories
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

export function buildDistillationMessages(
  transcript: string,
  existing: readonly ExistingMemorySummary[],
): LlmConversationMessage[] {
  return [
    { role: "system", content: DISTILLATION_SYSTEM_PROMPT },
    {
      role: "user",
      content: JSON.stringify({
        transcript,
        existingMemories: existing,
      }),
    },
  ];
}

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
