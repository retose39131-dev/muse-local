import {
  MEMORY_CATEGORIES,
  type MemoryCategory,
  type MemoryDto,
} from "@muse/shared";

export interface MemoryMarkdownEntry {
  content: string;
  category: MemoryCategory;
  pinned: boolean;
  sourceThreadId: string | null;
  sourceRunId: string | null;
  createdAt: string;
  updatedAt: string;
}

function isCategory(value: string): value is MemoryCategory {
  return (MEMORY_CATEGORIES as readonly string[]).includes(value);
}

function formatEntry(entry: MemoryDto | MemoryMarkdownEntry): string {
  const sourceThreadId = entry.sourceThreadId ?? "";
  const sourceRunId = entry.sourceRunId ?? "";
  const lines = [
    "<!-- muse-memory:start -->",
    `category: ${entry.category}`,
    `pinned: ${entry.pinned ? "true" : "false"}`,
    `sourceThreadId: ${sourceThreadId}`,
    `sourceRunId: ${sourceRunId}`,
    `createdAt: ${entry.createdAt}`,
    `updatedAt: ${entry.updatedAt}`,
    "",
    entry.content,
    "<!-- muse-memory:end -->",
  ];
  return lines.join("\n");
}

/**
 * Serializes the whole Memory library as portable Markdown. Each entry carries
 * explicit metadata markers so a round-trip import preserves category, pinned
 * state, source Thread and timestamps.
 */
export function exportMemoryMarkdown(
  memories: readonly (MemoryDto | MemoryMarkdownEntry)[],
): string {
  const header = "# Muse Memory\n\n";
  if (memories.length === 0) {
    return `${header}_No memories stored._\n`;
  }
  const blocks = memories.map(formatEntry);
  return `${header}${blocks.join("\n\n")}\n`;
}

function parseBoolean(raw: string | undefined): boolean {
  return raw?.trim().toLowerCase() === "true";
}

function parseNullable(raw: string | undefined): string | null {
  const value = raw?.trim() ?? "";
  return value.length > 0 ? value : null;
}

function parseTimestamp(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Date.parse(raw.trim());
  return Number.isNaN(parsed) ? fallback : parsed;
}

/**
 * Parses Markdown produced by `exportMemoryMarkdown`. Unknown categories fall
 * back to `fact`; entries without content are ignored.
 */
export function parseMemoryMarkdown(
  markdown: string,
  now: number,
): MemoryMarkdownEntry[] {
  const entries: MemoryMarkdownEntry[] = [];
  const blockPattern =
    /<!--\s*muse-memory:start\s*-->\r?\n([\s\S]*?)\r?\n<!--\s*muse-memory:end\s*-->/g;
  for (const match of markdown.matchAll(blockPattern)) {
    const block = match[1] ?? "";
    const separator = block.search(/\r?\n\r?\n/);
    if (separator === -1) continue;
    const header = block.slice(0, separator);
    const content = block.slice(separator).replace(/^\r?\n\r?\n/, "");
    if (!content.trim()) continue;
    const metadata = new Map<string, string>();
    for (const line of header.split(/\r?\n/)) {
      const colon = line.indexOf(":");
      if (colon === -1) continue;
      metadata.set(
        line.slice(0, colon).trim(),
        line.slice(colon + 1).trim(),
      );
    }
    const categoryRaw = metadata.get("category") ?? "fact";
    const createdAt = parseTimestamp(metadata.get("createdAt"), now);
    const updatedAt = parseTimestamp(metadata.get("updatedAt"), createdAt);
    entries.push({
      content: content.trim(),
      category: isCategory(categoryRaw) ? categoryRaw : "fact",
      pinned: parseBoolean(metadata.get("pinned")),
      sourceThreadId: parseNullable(metadata.get("sourceThreadId")),
      sourceRunId: parseNullable(metadata.get("sourceRunId")),
      createdAt: new Date(createdAt).toISOString(),
      updatedAt: new Date(updatedAt).toISOString(),
    });
  }
  return entries;
}
