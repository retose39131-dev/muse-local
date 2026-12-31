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

export const MAX_DISTILLED_CANDIDATES_PER_RUN = 3;
export const MAX_DISTILLED_MEMORY_CHARS = 280;

export const DISTILLATION_SYSTEM_PROMPT = [
  "You distill durable, reusable personal Memory strictly about the Owner from one Run transcript.",
  "Be highly selective: extract ONLY lasting personal context shared by or about the Owner — identity/addressing, stable preferences, explicit standing rules, key contacts/relationships, or long-term personal goals/projects.",
  "Return [] for normal coding, browsing, troubleshooting, Space/Artifact creation, Routine setup, one-off questions, or any Run where the Owner did not share durable personal context.",
  "NEVER save:",
  "- Artifact or Space implementation details, HTML/CSS/JS specs, Artifact IDs, or localStorage notes (already stored in artifacts).",
  "- Routine or Event Hook schedules or implementation details (already stored in routines/event_hooks).",
  "- Temporary web research snapshots (GitHub stars, PR counts, prices, news stats).",
  "- Transient tool, sandbox, or proxy errors (INTERNAL_ERROR, timeouts, RPC failures).",
  "Every item must be short and atomic: 1 concise sentence, target <= 120 characters, max 240 characters. Emit at most 3 items per Run.",
  "Return ONLY a JSON array of objects with keys content and category (preference, fact, contact, goal, rule). Skip duplicates of existingMemories.",
].join("\n");

const UUID_RE =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
const ARTIFACT_SPEC_RE =
  /\b(?:artifact(?:\s*id)?|space|html|css|js|javascript|kb|localstorage|document|widget|sandbox)\b|产物|空间|网页/i;
const NOISE_PATTERNS: readonly RegExp[] = [
  /\bINTERNAL_ERROR\b/i,
  /\bSandbox RPC failed\b/i,
  /\b(?:ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|ERR_CONNECTION_REFUSED)\b/,
  /\bSentinelProxy\b.*\b(?:failed|error|timeout|timed out|blocked|50[234])\b/i,
  /\bat\s+[\w$.<>]+\s+\([^)\n]+:\d+:\d+\)/,
  /\bat\s+(?:file:\/\/|\/|[A-Za-z]:\\)[^\s)\n]+:\d+:\d+/,
  /Traceback \(most recent call last\):/i,
  /\bFile "[^"]+", line \d+/i,
  /<!DOCTYPE\s+html/i,
  /<(?:html|script|style)\b/i,
  /\blocalStorage\.(?:getItem|setItem|removeItem)\s*\(/i,
  /\bartifact[_\s-]?id\s*[:=#]/i,
];

export function isNoisyDistilledCandidate(content: string): boolean {
  const trimmed = content.trim();
  if (!trimmed) return true;
  if (NOISE_PATTERNS.some((pattern) => pattern.test(trimmed))) return true;
  return UUID_RE.test(trimmed) && ARTIFACT_SPEC_RE.test(trimmed);
}

function truncateMemoryContent(
  raw: string,
  maxChars = MAX_DISTILLED_MEMORY_CHARS,
): string {
  const trimmed = raw.trim();
  if (trimmed.length <= maxChars) return trimmed;
  const slice = trimmed.slice(0, maxChars);
  const minSentenceBreak = Math.floor(maxChars * 0.5);
  let sentenceEnd = -1;
  for (const match of slice.matchAll(/(?:[.!?;](?=\s|$)|[。！？；])/g)) {
    const index = match.index ?? -1;
    if (index >= minSentenceBreak) sentenceEnd = index;
  }
  if (sentenceEnd >= minSentenceBreak) {
    return slice.slice(0, sentenceEnd + 1).trim();
  }
  if (/\s/.test(trimmed[maxChars] ?? "")) {
    return slice.trim();
  }
  const minWordBreak = Math.floor(maxChars * 0.6);
  const lastSpace = slice.search(/\s+\S*$/);
  if (lastSpace >= minWordBreak) {
    return slice.slice(0, lastSpace).trim();
  }
  return slice.trim();
}

export function normalizeMemoryContent(content: string): string {
  return content
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[\s.!?,;:。！？，；：、…~]+$/g, "")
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

const MAX_MERGE_LENGTH_RATIO = 2.5;

function isSafeMergeRefinement(
  existingContent: string,
  candidateContent: string,
): boolean {
  const existingTrimmed = existingContent.trim();
  const candidateTrimmed = candidateContent.trim();
  if (!existingTrimmed || candidateTrimmed.length <= existingTrimmed.length) {
    return false;
  }
  if (candidateTrimmed.length > MAX_DISTILLED_MEMORY_CHARS) return false;
  if (/\n\s*\n/.test(candidateTrimmed)) return false;
  return (
    candidateTrimmed.length <=
    Math.ceil(existingTrimmed.length * MAX_MERGE_LENGTH_RATIO)
  );
}

function matchesExistingForMerge(
  existingContent: string,
  normalizedExisting: string,
  candidateContent: string,
  normalizedCandidate: string,
): boolean {
  return (
    normalizedCandidate.includes(normalizedExisting) ||
    memoryTextSimilarity(existingContent, candidateContent) >= 0.8
  );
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
  const normalizedEntries: Array<{
    entry: ExistingMemorySummary;
    normalized: string;
  }> = [];
  for (const entry of existing) {
    const normalizedExisting = normalizeMemoryContent(entry.content);
    if (!normalizedExisting) continue;
    if (
      normalizedExisting === normalizedCandidate ||
      normalizedExisting.includes(normalizedCandidate)
    ) {
      return { kind: "skip" };
    }
    normalizedEntries.push({ entry, normalized: normalizedExisting });
  }
  for (const { entry, normalized } of normalizedEntries) {
    if (
      matchesExistingForMerge(
        entry.content,
        normalized,
        candidate.content,
        normalizedCandidate,
      )
    ) {
      if (isSafeMergeRefinement(entry.content, candidate.content)) {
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
      isSafeMergeRefinement(entry.content, candidate.content) &&
      matchesExistingForMerge(
        entry.content,
        normalizedExisting,
        candidate.content,
        normalizedCandidate,
      )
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
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.content !== "string") continue;
    const rawContent = record.content.trim();
    if (!rawContent || isNoisyDistilledCandidate(rawContent)) continue;
    const content = truncateMemoryContent(rawContent);
    if (!content || isNoisyDistilledCandidate(content)) continue;
    const normalized = normalizeMemoryContent(content);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    const categoryRaw =
      typeof record.category === "string" ? record.category.trim() : "fact";
    candidates.push({
      content,
      category: isCategory(categoryRaw) ? categoryRaw : "fact",
    });
    if (candidates.length >= MAX_DISTILLED_CANDIDATES_PER_RUN) break;
  }
  return candidates;
}

export const MAX_OWNER_TURN_CHARS = 1_500;
export const MAX_ASSISTANT_TURN_CHARS = 600;
export const MAX_DISTILLATION_TRANSCRIPT_CHARS = 4_000;

export interface DistillationTranscriptRow {
  role: string;
  content: string;
}

function capTurnText(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

/**
 * Builds an Owner-focused bounded Run transcript for background distillation:
 * preserves Owner turns up to 1,500 chars, caps Assistant turns to 600 chars,
 * and caps the combined transcript to 4,000 chars while prioritizing Owner turns.
 */
export function buildBoundedDistillationTranscript(
  rows: readonly DistillationTranscriptRow[],
): string {
  const entries = rows
    .filter(
      (row) =>
        (row.role === "owner" || row.role === "assistant") &&
        row.content.trim().length > 0,
    )
    .map((row, index) => {
      const isOwner = row.role === "owner";
      const body = capTurnText(
        row.content,
        isOwner ? MAX_OWNER_TURN_CHARS : MAX_ASSISTANT_TURN_CHARS,
      );
      return {
        index,
        isOwner,
        line: `${isOwner ? "Owner" : "Assistant"}: ${body}`,
      };
    });
  if (entries.length === 0) return "";
  const full = entries.map((entry) => entry.line).join("\n");
  if (full.length <= MAX_DISTILLATION_TRANSCRIPT_CHARS) return full;

  const kept = new Map<number, string>();
  let used = 0;
  const addBudgeted = (index: number, line: string): boolean => {
    const separator = kept.size > 0 ? 1 : 0;
    const needed = line.length + separator;
    if (used + needed <= MAX_DISTILLATION_TRANSCRIPT_CHARS) {
      kept.set(index, line);
      used += needed;
      return true;
    }
    const remaining = MAX_DISTILLATION_TRANSCRIPT_CHARS - used - separator;
    if (remaining >= 40) {
      const clipped = capTurnText(line, remaining);
      kept.set(index, clipped);
      used += clipped.length + separator;
      return true;
    }
    return false;
  };

  for (const entry of entries.filter((item) => item.isOwner).reverse()) {
    addBudgeted(entry.index, entry.line);
  }
  for (const entry of entries.filter((item) => !item.isOwner)) {
    if (!addBudgeted(entry.index, entry.line)) break;
  }

  return [...kept.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, line]) => line)
    .join("\n");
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
