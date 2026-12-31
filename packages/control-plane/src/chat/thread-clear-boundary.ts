import { and, eq, gt, isNull, or, sql, type SQL } from "drizzle-orm";
import type { MuseDatabase } from "../db/client.js";
import { messages, runs, threadContextState } from "../db/schema.js";

export const CHARS_PER_TOKEN = 3.5;

export const COMPACTION_SUMMARY_PREFIX =
  "Conversation summary of earlier context:\n";

export interface ThreadClearBoundary {
  clearedAfterMessageId: number;
  clearedAt: number;
}

export function getThreadClearBoundary(
  db: MuseDatabase,
  threadId: string,
): ThreadClearBoundary | null {
  const state = db
    .select({
      clearedAfterMessageId: threadContextState.clearedAfterMessageId,
      updatedAt: threadContextState.updatedAt,
    })
    .from(threadContextState)
    .where(eq(threadContextState.threadId, threadId))
    .get();
  if (
    state?.clearedAfterMessageId === null ||
    state?.clearedAfterMessageId === undefined
  ) {
    return null;
  }
  const clearRow = db
    .select({ createdAt: messages.createdAt })
    .from(messages)
    .where(eq(messages.id, state.clearedAfterMessageId))
    .get();
  return {
    clearedAfterMessageId: state.clearedAfterMessageId,
    clearedAt: clearRow?.createdAt ?? state.updatedAt,
  };
}

/**
 * Matches Runs that started after a Thread message boundary (`clearedAfterMessageId`
 * or `summaryThroughMessageId`). Uses `triggerMessageId` when present (immune to
 * same-millisecond clocks) and falls back to `runs.createdAt` or post-boundary
 * messages for triggerless Runs (Routines, Event Hooks, detached Sub-agents).
 */
export function runAfterBoundarySql(
  boundaryId: number,
  boundaryAt: number,
): SQL {
  return or(
    gt(runs.triggerMessageId, boundaryId),
    and(
      isNull(runs.triggerMessageId),
      or(
        gt(runs.createdAt, boundaryAt),
        sql`exists (select 1 from messages m where m.run_id = ${runs.id} and m.id > ${boundaryId})`,
      ),
    ),
  )!;
}
