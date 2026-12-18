import type { MemoryCategory } from "@muse/shared";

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

export type MemoryCandidateDecision =
  | { kind: "skip" }
  | {
      kind: "merge";
      content: string;
      category: MemoryCategory;
    }
  | { kind: "create" };

export interface ExistingMemorySummary {
  content: string;
  category: MemoryCategory;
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
