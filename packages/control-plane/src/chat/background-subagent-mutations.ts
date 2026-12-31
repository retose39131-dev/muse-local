import { and, eq, inArray } from "drizzle-orm";
import type {
  BackgroundSubagentHandoffMode,
  BackgroundSubagentKind,
  BackgroundSubagentStatus,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import {
  backgroundSubagents,
  runs,
  runSubagents,
} from "../db/schema.js";
import type { BackgroundSubagentRow } from "./background-subagent-contract.js";
import { getBackgroundSubagentRow } from "./background-subagent-queries.js";

export interface InsertQueuedBackgroundSubagentInput {
  id: string;
  threadId: string;
  parentRunId: string | null;
  label: string;
  task: string;
  kind: BackgroundSubagentKind;
  handoffMode: BackgroundSubagentHandoffMode;
  now: number;
}

export function insertQueuedBackgroundSubagentRow(
  db: MuseDatabase,
  input: InsertQueuedBackgroundSubagentInput,
): BackgroundSubagentRow {
  return db
    .insert(backgroundSubagents)
    .values({
      id: input.id,
      threadId: input.threadId,
      parentRunId: input.parentRunId,
      workerRunId: null,
      label: input.label,
      task: input.task,
      kind: input.kind,
      status: "queued",
      statusPhrase: "排队中…",
      summary: null,
      resultJson: null,
      error: null,
      inputTokens: 0,
      outputTokens: 0,
      handoffMode: input.handoffMode,
      handoffRunId: null,
      createdAt: input.now,
      startedAt: null,
      completedAt: null,
      updatedAt: input.now,
    })
    .returning()
    .get();
}

export function startWorkerRunRows(
  db: MuseDatabase,
  row: BackgroundSubagentRow,
  workerRunId: string,
  startPhrase: string,
  startedAt: number,
): BackgroundSubagentRow | undefined {
  db.insert(runs)
    .values({
      id: workerRunId,
      threadId: row.threadId,
      status: "running",
      title: row.label,
      activitySummary: null,
      statusPhrase: startPhrase,
      summary: null,
      triggerMessageId: null,
      routineId: null,
      eventHookId: null,
      runKind: "subagent",
      error: null,
      inputTokens: 0,
      outputTokens: 0,
      createdAt: startedAt,
      startedAt,
      completedAt: null,
    })
    .run();
  db.insert(runSubagents)
    .values({
      runId: workerRunId,
      subagentIndex: 1,
      label: row.label,
      task: row.task,
      status: "running",
      statusPhrase: startPhrase,
      summary: null,
      inputTokens: 0,
      outputTokens: 0,
      startedAt,
      completedAt: null,
    })
    .run();
  return db
    .update(backgroundSubagents)
    .set({
      workerRunId,
      status: "running",
      statusPhrase: startPhrase,
      startedAt,
      updatedAt: startedAt,
    })
    .where(eq(backgroundSubagents.id, row.id))
    .returning()
    .get();
}

export function updateStatusPhraseRows(
  db: MuseDatabase,
  id: string,
  workerRunId: string,
  phrase: string,
  now: number,
): BackgroundSubagentRow | null {
  const trimmed = phrase.trim();
  if (!trimmed) return null;
  db.update(runs)
    .set({ statusPhrase: trimmed })
    .where(and(eq(runs.id, workerRunId), eq(runs.status, "running")))
    .run();
  db.update(runSubagents)
    .set({ statusPhrase: trimmed })
    .where(
      and(
        eq(runSubagents.runId, workerRunId),
        eq(runSubagents.subagentIndex, 1),
        eq(runSubagents.status, "running"),
      ),
    )
    .run();
  return (
    db
      .update(backgroundSubagents)
      .set({ statusPhrase: trimmed, updatedAt: now })
      .where(
        and(
          eq(backgroundSubagents.id, id),
          eq(backgroundSubagents.status, "running"),
        ),
      )
      .returning()
      .get() ?? null
  );
}

export function updateTokensRows(
  db: MuseDatabase,
  id: string,
  workerRunId: string,
  inputTokens: number,
  outputTokens: number,
  now: number,
): BackgroundSubagentRow | undefined {
  db.update(runs)
    .set({ inputTokens, outputTokens })
    .where(eq(runs.id, workerRunId))
    .run();
  db.update(runSubagents)
    .set({ inputTokens, outputTokens })
    .where(
      and(
        eq(runSubagents.runId, workerRunId),
        eq(runSubagents.subagentIndex, 1),
      ),
    )
    .run();
  return db
    .update(backgroundSubagents)
    .set({ inputTokens, outputTokens, updatedAt: now })
    .where(eq(backgroundSubagents.id, id))
    .returning()
    .get();
}

export function finalizeWorkerRunRows(
  db: MuseDatabase,
  input: {
    id: string;
    workerRunId: string;
    status: BackgroundSubagentStatus;
    statusPhrase: string;
    summary: string | null;
    resultValue: unknown;
    error: string | null;
    inputTokens: number;
    outputTokens: number;
    completedAt: number;
  },
): BackgroundSubagentRow | null {
  const latestBeforeFinalize = getBackgroundSubagentRow(db, input.id);
  if (latestBeforeFinalize?.status === "cancelled") {
    return null;
  }
  db.update(runs)
    .set({
      status: input.status,
      statusPhrase: input.statusPhrase,
      summary: input.summary,
      error: input.error,
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      completedAt: input.completedAt,
    })
    .where(eq(runs.id, input.workerRunId))
    .run();
  db.update(runSubagents)
    .set({
      status: input.status,
      statusPhrase: input.statusPhrase,
      summary: input.summary,
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      completedAt: input.completedAt,
    })
    .where(
      and(
        eq(runSubagents.runId, input.workerRunId),
        eq(runSubagents.subagentIndex, 1),
      ),
    )
    .run();
  return (
    db
      .update(backgroundSubagents)
      .set({
        status: input.status,
        statusPhrase: input.statusPhrase,
        summary: input.summary,
        resultJson:
          input.resultValue !== null && input.resultValue !== undefined
            ? JSON.stringify(input.resultValue)
            : null,
        error: input.error,
        inputTokens: input.inputTokens,
        outputTokens: input.outputTokens,
        completedAt: input.completedAt,
        updatedAt: input.completedAt,
      })
      .where(eq(backgroundSubagents.id, input.id))
      .returning()
      .get() ?? null
  );
}

export function cancelWorkerRunRowsInDb(
  db: MuseDatabase,
  workerRunIds: readonly string[],
  statusPhrase: string,
  reason: string,
  now: number,
): void {
  if (workerRunIds.length === 0) return;
  db.update(runs)
    .set({
      status: "cancelled",
      statusPhrase,
      error: reason,
      completedAt: now,
    })
    .where(
      and(
        inArray(runs.id, [...workerRunIds]),
        inArray(runs.status, ["queued", "running"]),
      ),
    )
    .run();
  db.update(runSubagents)
    .set({
      status: "cancelled",
      statusPhrase,
      completedAt: now,
    })
    .where(
      and(
        inArray(runSubagents.runId, [...workerRunIds]),
        eq(runSubagents.status, "running"),
      ),
    )
    .run();
}

export function cancelSubagentRowsInDb(
  db: MuseDatabase,
  ids: readonly string[],
  statusPhrase: string,
  reason: string,
  now: number,
): void {
  if (ids.length === 0) return;
  db.update(backgroundSubagents)
    .set({
      status: "cancelled",
      statusPhrase,
      error: reason,
      completedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        inArray(backgroundSubagents.id, [...ids]),
        inArray(backgroundSubagents.status, ["queued", "running"]),
      ),
    )
    .run();
}

export function setHandoffRunIdRow(
  db: MuseDatabase,
  id: string,
  handoffRunId: string,
  now: number,
): BackgroundSubagentRow | undefined {
  return db
    .update(backgroundSubagents)
    .set({ handoffRunId, updatedAt: now })
    .where(eq(backgroundSubagents.id, id))
    .returning()
    .get();
}

export function recoverOrphanSubagentRows(
  db: MuseDatabase,
  now: number,
): number {
  const reason = "Interrupted when Control Plane restarted";
  const phrase = "控制面重启，已取消";
  return db.transaction(() => {
    const stale = db
      .select({
        id: backgroundSubagents.id,
        workerRunId: backgroundSubagents.workerRunId,
      })
      .from(backgroundSubagents)
      .where(inArray(backgroundSubagents.status, ["queued", "running"]))
      .all();
    if (stale.length === 0) return 0;

    cancelSubagentRowsInDb(
      db,
      stale.map((item) => item.id),
      phrase,
      reason,
      now,
    );
    const workerRunIds = stale
      .map((item) => item.workerRunId)
      .filter(
        (value): value is string =>
          typeof value === "string" && value.length > 0,
      );
    cancelWorkerRunRowsInDb(db, workerRunIds, phrase, reason, now);
    return stale.length;
  });
}
