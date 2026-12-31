import { and, eq, gt, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { ChatWidgetDto } from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { messages, runs, threadContextState } from "../db/schema.js";
import type { RunRow } from "./run-model.js";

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

export function isRunVisibleAfterClear(
  db: MuseDatabase,
  run: Pick<RunRow, "id" | "triggerMessageId" | "createdAt">,
  boundary: ThreadClearBoundary | null,
): boolean {
  if (!boundary) return true;
  if (run.triggerMessageId !== null) {
    return run.triggerMessageId > boundary.clearedAfterMessageId;
  }
  if (run.createdAt > boundary.clearedAt) return true;
  return (
    db
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.runId, run.id),
          gt(messages.id, boundary.clearedAfterMessageId),
        ),
      )
      .limit(1)
      .get() !== undefined
  );
}

export function filterPostClearThreadState(
  db: MuseDatabase,
  threadId: string,
  input: {
    activeRow: RunRow | undefined;
    latestRow: RunRow | undefined;
    widgets: ChatWidgetDto[];
  },
): {
  boundary: ThreadClearBoundary | null;
  latestRow: RunRow | undefined;
  widgets: ChatWidgetDto[];
} {
  const boundary = getThreadClearBoundary(db, threadId);
  if (!boundary) {
    return { boundary: null, latestRow: input.latestRow, widgets: input.widgets };
  }
  let latestRow = input.latestRow;
  if (
    latestRow &&
    (!input.activeRow || latestRow.id !== input.activeRow.id) &&
    !isRunVisibleAfterClear(db, latestRow, boundary)
  ) {
    latestRow = undefined;
  }
  const widgetRunIds = Array.from(
    new Set(
      input.widgets
        .filter(
          (widget) =>
            typeof widget.messageId !== "number" && Boolean(widget.runId),
        )
        .map((widget) => widget.runId!),
    ),
  );
  const runsById = new Map<
    string,
    Pick<RunRow, "id" | "triggerMessageId" | "createdAt">
  >();
  if (widgetRunIds.length > 0) {
    for (const row of db
      .select({
        id: runs.id,
        triggerMessageId: runs.triggerMessageId,
        createdAt: runs.createdAt,
      })
      .from(runs)
      .where(inArray(runs.id, widgetRunIds))
      .all()) {
      runsById.set(row.id, row);
    }
  }
  const widgets = input.widgets.filter((widget) => {
    if (typeof widget.messageId === "number") {
      return widget.messageId > boundary.clearedAfterMessageId;
    }
    if (widget.runId) {
      const widgetRun = runsById.get(widget.runId);
      if (widgetRun) {
        return isRunVisibleAfterClear(db, widgetRun, boundary);
      }
    }
    const createdMs = Date.parse(widget.createdAt);
    return Number.isFinite(createdMs) && createdMs > boundary.clearedAt;
  });
  return { boundary, latestRow, widgets };
}
