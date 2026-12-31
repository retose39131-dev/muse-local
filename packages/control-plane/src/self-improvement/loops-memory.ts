import type { MemoryDto } from "@muse/shared";
import {
  checkAborted,
  type MemoryConsolidationResult,
  type SelfImprovementMemoryLike,
  type SelfImprovementSystemFilesLike,
} from "./loops-shared.js";

export const MAX_MEMORY_DELETIONS_PER_RUN = 50;

function parseTimestamp(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function normalizeMemoryContent(content: string): string {
  const normalized = content
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[\s.!?,;:。！？，；：、…~]+$/g, "")
    .trim();
  return normalized || content.trim().toLowerCase();
}

function compareMemoryPriority(a: MemoryDto, b: MemoryDto): number {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
  return (
    parseTimestamp(b.updatedAt) - parseTimestamp(a.updatedAt) ||
    parseTimestamp(b.createdAt) - parseTimestamp(a.createdAt) ||
    b.id - a.id
  );
}

export async function runMemoryConsolidationLoop(deps: {
  memory: SelfImprovementMemoryLike;
  systemFiles?: SelfImprovementSystemFilesLike;
  signal?: AbortSignal;
}): Promise<MemoryConsolidationResult> {
  checkAborted(deps.signal);
  const all = deps.memory.list();
  const sorted = [...all].sort(compareMemoryPriority);
  const seenByCategory = new Set<string>();
  const seenExact = new Set<string>();
  let deduplicated = 0;

  for (const item of sorted) {
    checkAborted(deps.signal);
    const normalized = normalizeMemoryContent(item.content);
    const exact = item.content.trim().replace(/\s+/g, " ");
    const categoryKey = `${String(item.category).toLowerCase()}\0${normalized}`;
    if (seenByCategory.has(categoryKey) || seenExact.has(exact)) {
      if (deduplicated < MAX_MEMORY_DELETIONS_PER_RUN) {
        deps.memory.delete(item.id);
        deduplicated += 1;
      }
      continue;
    }
    seenByCategory.add(categoryKey);
    seenExact.add(exact);
  }

  if (deduplicated > 0) {
    if (typeof deps.systemFiles?.syncMemoryMarkdown === "function") {
      await deps.systemFiles.syncMemoryMarkdown();
    } else if (typeof deps.memory.syncMemoryMarkdown === "function") {
      await deps.memory.syncMemoryMarkdown();
    }
  }
  return { scanned: all.length, deduplicated, kept: all.length - deduplicated };
}
