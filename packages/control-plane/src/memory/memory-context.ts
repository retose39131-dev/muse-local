import { desc, eq } from "drizzle-orm";
import type { MemoryDto } from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { memories } from "../db/schema.js";
import type {
  MemoryEmbeddingIndex,
  UsageAttribution,
} from "./memory-embedding.js";

type MemoryRow = typeof memories.$inferSelect;

const MAX_PINNED_MEMORIES = 24;
const MAX_STANDING_RULES = 16;
const MAX_RELEVANT_MEMORIES = 8;

/**
 * Identifies unpinned Owner addressing or assistant self-reference instructions
 * (both first/second-person and third-person distilled phrasings) so they stay
 * active across every Thread without leaking unrelated facts or contacts.
 */
const STANDING_ADDRESSING_PATTERNS: readonly RegExp[] = [
  /(?:主人|父亲|爸爸|老板|用户|我|他|她|muse|对话|应答|回复|回答).{0,20}(?:称呼|自称|叫我|称我|叫他|叫她|应声|以此称|昵称)/i,
  /(?:称呼|自称|叫我|称我|叫他|叫她|应声|以此称|昵称).{0,16}(?:主人|父亲|爸爸|老板|我|muse|应答|回复|回应|自称)/i,
  /以后(?:都)?叫(?:我|他|她|muse)/i,
  /\b(?:call|address)\s+(?:me|the\s+owner|owner)\s+as\b/i,
  /\b(?:prefers?|wants?|asks?)\s+(?:to\s+be\s+called|to\s+be\s+addressed\s+as|muse\s+to\s+(?:call|address)\s+(?:them|him|her|me|the\s+owner|itself)|muse\s+to\s+refer\s+to\s+itself)\b/i,
  /\b(?:refer\s+to\s+(?:yourself|itself)|call\s+(?:yourself|itself))\s+as\b/i,
  /\b(?:please\s+)?call\s+me\s+(?!on\b|at\b|in\b|by\s+\d|tomorrow\b|tonight\b|today\b|next\b|back\b|when\b|if\b|later\b)[a-zA-Z\u4e00-\u9fff"“”'‘’「」]+/i,
  /\b(?:preferred\s+nickname|addressing\s+(?:rule|preference)|nickname\s+for\s+(?:me|you|muse|the\s+owner))\b/i,
];

function isStandingAddressingRule(content: string, category: string): boolean {
  if (category !== "preference" && category !== "fact") return false;
  return STANDING_ADDRESSING_PATTERNS.some((pattern) => pattern.test(content));
}

function appendMemorySection(
  lines: string[],
  heading: string,
  items: readonly MemoryDto[],
): void {
  if (items.length === 0) return;
  lines.push("", heading);
  for (const memory of items) {
    lines.push(`- [${memory.category}] ${memory.content}`);
  }
}

export async function assembleMemoryContext(input: {
  db: MuseDatabase;
  embeddingIndex: MemoryEmbeddingIndex;
  toDto: (row: MemoryRow) => MemoryDto;
  query: string;
  attribution?: UsageAttribution;
}): Promise<string | null> {
  const pinned = input.db
    .select()
    .from(memories)
    .where(eq(memories.pinned, true))
    .orderBy(desc(memories.updatedAt), desc(memories.id))
    .limit(MAX_PINNED_MEMORIES)
    .all()
    .map(input.toDto);
  const excludedIds = new Set(pinned.map((memory) => memory.id));

  // Omit large embedding blobs when scanning unpinned entries for standing rules.
  const unpinnedMeta = input.db
    .select({
      id: memories.id,
      content: memories.content,
      category: memories.category,
      pinned: memories.pinned,
      sourceThreadId: memories.sourceThreadId,
      sourceRunId: memories.sourceRunId,
      createdAt: memories.createdAt,
      updatedAt: memories.updatedAt,
    })
    .from(memories)
    .where(eq(memories.pinned, false))
    .orderBy(desc(memories.updatedAt), desc(memories.id))
    .all();

  const standingRules: MemoryDto[] = [];
  for (const row of unpinnedMeta) {
    if (standingRules.length >= MAX_STANDING_RULES) break;
    if (row.category === "rule" || isStandingAddressingRule(row.content, row.category)) {
      const dto = input.toDto({
        ...row,
        embedding: null,
        embeddingModel: null,
      });
      standingRules.push(dto);
      excludedIds.add(dto.id);
    }
  }

  const relevant = await input.embeddingIndex.searchRelevant(
    input.query,
    excludedIds,
    MAX_RELEVANT_MEMORIES,
    input.attribution ?? {},
  );
  if (pinned.length === 0 && standingRules.length === 0 && relevant.length === 0) {
    return null;
  }

  const lines: string[] = [
    "You have persistent Memory about the Owner shared across every Thread (Main Chat and every Side Chat). Honor Pinned core profile and Standing Owner rules in every Thread; use Relevant memories when they help, and never claim a Memory you were not given.",
  ];
  appendMemorySection(lines, "Pinned core profile:", pinned);
  appendMemorySection(
    lines,
    "Standing Owner rules (apply across every Thread):",
    standingRules,
  );
  appendMemorySection(
    lines,
    "Relevant memories for the current context:",
    relevant,
  );
  return lines.join("\n");
}
