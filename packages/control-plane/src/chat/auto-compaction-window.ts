import { parseToolCalls, type MessageRow } from "./run-model.js";

export const DEFAULT_KEEP_RECENT_MESSAGES = 6;
export const DEFAULT_MIN_MESSAGES_TO_COMPACT = 8;
export const DEFAULT_MAX_EXISTING_SUMMARY_CHARS = 16_000;
const DEFAULT_MAX_COMPACTION_TOTAL_CHARS = 120_000;
const DEFAULT_MAX_COMPACTION_MESSAGE_CHARS = 12_000;
const COMPACTION_TRUNCATION_MARKER = "\n...[truncated for compaction]";

export interface AutoCompactionSplit {
  olderRows: MessageRow[];
  keptRows: MessageRow[];
  summaryThroughMessageId: number;
}

export function truncateForCompaction(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  if (maxChars <= COMPACTION_TRUNCATION_MARKER.length) {
    return COMPACTION_TRUNCATION_MARKER.trimStart().slice(
      0,
      Math.max(0, maxChars),
    );
  }
  const headLen = maxChars - COMPACTION_TRUNCATION_MARKER.length;
  return `${text.slice(0, headLen).trimEnd()}${COMPACTION_TRUNCATION_MARKER}`;
}

function boundToolCallsForCompaction(
  rawToolCalls: string | null,
  maxChars: number,
): string | null {
  if (!rawToolCalls) return null;
  if (rawToolCalls.length <= maxChars) return rawToolCalls;
  const parsed = parseToolCalls(rawToolCalls);
  if (parsed.length === 0) return null;
  const stubbed = parsed.map((call) => ({
    id: call.id,
    name: call.name,
    arguments: { _truncated: "[truncated for compaction]" },
  }));
  const serialized = JSON.stringify(stubbed);
  if (serialized.length <= maxChars) return serialized;
  const kept: typeof stubbed = [];
  for (const call of stubbed) {
    const candidate = JSON.stringify([...kept, call]);
    if (candidate.length > maxChars) break;
    kept.push(call);
  }
  return kept.length > 0 ? JSON.stringify(kept) : null;
}

export function boundRowsForCompaction(
  rows: readonly MessageRow[],
  maxTotalChars = DEFAULT_MAX_COMPACTION_TOTAL_CHARS,
  maxMessageChars = DEFAULT_MAX_COMPACTION_MESSAGE_CHARS,
): MessageRow[] {
  const bounded: MessageRow[] = [];
  let remaining = maxTotalChars;
  let truncatedTail = false;

  for (const row of rows) {
    const rowBudget = Math.min(maxMessageChars, remaining);
    if (rowBudget <= COMPACTION_TRUNCATION_MARKER.length) {
      truncatedTail = true;
      break;
    }

    const content = truncateForCompaction(row.content, rowBudget);
    remaining = Math.max(0, remaining - content.length - 24);

    let toolCalls = row.toolCalls;
    if (toolCalls) {
      const toolBudget = Math.min(maxMessageChars, remaining);
      const hadValidToolCalls = parseToolCalls(toolCalls).length > 0;
      toolCalls =
        toolBudget > 40
          ? boundToolCallsForCompaction(toolCalls, toolBudget)
          : null;
      if (toolCalls) {
        remaining = Math.max(0, remaining - toolCalls.length - 24);
      } else if (hadValidToolCalls) {
        truncatedTail = true;
      }
    }

    bounded.push({ ...row, content, toolCalls });
  }

  if (truncatedTail && bounded.length > 0) {
    const last = bounded[bounded.length - 1]!;
    if (!last.content.includes("[truncated for compaction]")) {
      bounded[bounded.length - 1] = {
        ...last,
        content: last.content
          ? `${last.content}${COMPACTION_TRUNCATION_MARKER}`
          : COMPACTION_TRUNCATION_MARKER.trimStart(),
      };
    }
  }

  return bounded;
}

export function resolveMinMessagesToCompact(input: {
  force: boolean;
  keepRecent: number;
  hasKeepRecentOverride: boolean;
  configuredMinMessages?: number;
}): number {
  const minimumSplittable = input.keepRecent + 2;
  if (input.force) {
    return minimumSplittable;
  }
  if (input.hasKeepRecentOverride && input.configuredMinMessages === undefined) {
    return minimumSplittable;
  }
  return Math.max(
    input.configuredMinMessages ?? DEFAULT_MIN_MESSAGES_TO_COMPACT,
    minimumSplittable,
  );
}

/**
 * Selects a safe boundary that compacts older Thread messages into a rolling
 * summary while preserving at least `keepRecentMessages` recent messages.
 *
 * Never slices between an assistant `toolCalls` message and any of its matching
 * `role === "tool"` results (including interleaved Owner steering messages),
 * and never leaves an orphan `role === "tool"` message at the start of
 * `keptRows`.
 */
export function selectAutoCompactionSplit(
  rows: readonly MessageRow[],
  keepRecentMessages = DEFAULT_KEEP_RECENT_MESSAGES,
): AutoCompactionSplit | null {
  const keepCount = Math.max(1, Math.floor(keepRecentMessages));
  if (rows.length < keepCount + 2) {
    return null;
  }

  // Map each tool row index to the nearest preceding assistant row that issued
  // its matching toolCallId.
  const assistantCallIdsByIndex = new Map<number, Set<string>>();
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (row.role !== "assistant" || !row.toolCalls) continue;
    const parsed = parseToolCalls(row.toolCalls);
    if (parsed.length === 0) continue;
    const ids = new Set<string>();
    for (const call of parsed) {
      const trimmed = call.id.trim();
      if (trimmed) ids.add(trimmed);
    }
    if (ids.size > 0) {
      assistantCallIdsByIndex.set(i, ids);
    }
  }

  const toolOwnerByIndex = new Map<number, number>();
  for (let j = 0; j < rows.length; j += 1) {
    const row = rows[j]!;
    if (row.role !== "tool") continue;
    const callId = row.toolCallId?.trim() ?? "";
    if (!callId) continue;
    for (let i = j - 1; i >= 0; i -= 1) {
      if (assistantCallIdsByIndex.get(i)?.has(callId)) {
        toolOwnerByIndex.set(j, i);
        break;
      }
    }
  }

  let splitIndex = rows.length - keepCount;
  while (splitIndex > 0) {
    let earliestCrossingOwner = splitIndex;
    for (const [toolIdx, ownerIdx] of toolOwnerByIndex.entries()) {
      if (toolIdx >= splitIndex && ownerIdx < earliestCrossingOwner) {
        earliestCrossingOwner = ownerIdx;
      }
    }
    if (earliestCrossingOwner < splitIndex) {
      splitIndex = earliestCrossingOwner;
      continue;
    }
    if (rows[splitIndex]?.role === "tool") {
      splitIndex -= 1;
      continue;
    }
    break;
  }

  if (splitIndex <= 0) {
    return null;
  }

  const olderRows = rows.slice(0, splitIndex);
  const keptRows = rows.slice(splitIndex);
  const summaryThroughMessageId = olderRows[olderRows.length - 1]!.id;
  return {
    olderRows,
    keptRows,
    summaryThroughMessageId,
  };
}
