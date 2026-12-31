export const VECTOR_MIN_SIMILARITY = 0.1;
const FTS_WEIGHT = 0.45;
const VECTOR_WEIGHT = 0.55;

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
    const blended =
      ftsRank * FTS_WEIGHT + Math.max(0, similarity) * VECTOR_WEIGHT;
    // A lexical hit must never penalize a strong semantic vector match.
    return similarity >= VECTOR_MIN_SIMILARITY
      ? Math.max(similarity, blended)
      : blended;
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
