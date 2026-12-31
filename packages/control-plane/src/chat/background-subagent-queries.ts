import { and, desc, eq, inArray, type SQL } from "drizzle-orm";
import type { BackgroundSubagentStatus } from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import {
  backgroundSubagents,
  runs,
  threads,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import type { BackgroundSubagentRow } from "./background-subagent-contract.js";
import type { RunRow } from "./run-model.js";

export function getBackgroundSubagentRow(
  db: MuseDatabase,
  id: string,
): BackgroundSubagentRow | undefined {
  return db
    .select()
    .from(backgroundSubagents)
    .where(eq(backgroundSubagents.id, id))
    .get();
}

export function getBackgroundSubagentRowByWorkerRunId(
  db: MuseDatabase,
  workerRunId: string,
): BackgroundSubagentRow | undefined {
  return db
    .select()
    .from(backgroundSubagents)
    .where(eq(backgroundSubagents.workerRunId, workerRunId))
    .get();
}

export function getBackgroundRunRow(
  db: MuseDatabase,
  runId: string,
): RunRow | undefined {
  return db.select().from(runs).where(eq(runs.id, runId)).get();
}

export function assertBackgroundThreadExists(
  db: MuseDatabase,
  threadId: string,
): void {
  const thread = db
    .select({ id: threads.id })
    .from(threads)
    .where(eq(threads.id, threadId))
    .get();
  if (!thread) {
    throw new AppError(
      404,
      "THREAD_NOT_FOUND",
      `Thread ${threadId} was not found`,
    );
  }
}

export function listBackgroundSubagentRows(
  db: MuseDatabase,
  filter: {
    threadId?: string;
    status?: BackgroundSubagentStatus;
    limit?: number;
  } = {},
): BackgroundSubagentRow[] {
  const conditions: SQL[] = [];
  if (filter.threadId) {
    conditions.push(eq(backgroundSubagents.threadId, filter.threadId));
  }
  if (filter.status) {
    conditions.push(eq(backgroundSubagents.status, filter.status));
  }
  const limit = Math.min(100, Math.max(1, filter.limit ?? 50));
  return db
    .select()
    .from(backgroundSubagents)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(
      desc(backgroundSubagents.createdAt),
      desc(backgroundSubagents.updatedAt),
    )
    .limit(limit)
    .all();
}

export function listNonTerminalBackgroundSubagentRows(
  db: MuseDatabase,
  threadId?: string,
): BackgroundSubagentRow[] {
  const conditions: SQL[] = [
    inArray(backgroundSubagents.status, ["queued", "running"]),
  ];
  if (threadId !== undefined) {
    conditions.push(eq(backgroundSubagents.threadId, threadId));
  }
  return db
    .select()
    .from(backgroundSubagents)
    .where(and(...conditions))
    .all();
}
