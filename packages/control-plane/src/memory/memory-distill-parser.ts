import { MEMORY_CATEGORIES, type MemoryCategory } from "@muse/shared";
import type { LlmConversationMessage } from "../llm/gateway.js";

export function isCategory(value: string): value is MemoryCategory {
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

export function tokenSet(content: string): Set<string> {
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
  const normalizedCandidate = normalizeMemoryContent(candidate.content);
  if (!normalizedCandidate) return undefined;
  return existing.find((entry) => {
    const normalizedExisting = normalizeMemoryContent(entry.content);
    if (!normalizedExisting) return false;
    return (
      candidate.content.trim().length > entry.content.trim().length &&
      (normalizedCandidate.includes(normalizedExisting) ||
        memoryTextSimilarity(entry.content, candidate.content) >= 0.8)
    );
  });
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
