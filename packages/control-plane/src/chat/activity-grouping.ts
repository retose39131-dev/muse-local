import { desc, eq, sql } from "drizzle-orm";
import type {
  ActiveRunSummary,
  ActivitiesResponse,
  ActivityDto,
  ActivityGroupDto,
  RunStatus,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { runs, threads } from "../db/schema.js";
import type { RunRow } from "./run-model.js";

export interface ActivityGroupingInput {
  db: MuseDatabase;
  activityDto: (row: RunRow, threadTitle: string | null) => ActivityDto;
  filter?: { threadId?: string; limit?: number };
}

export interface ActiveRunSummaryRow {
  threadId: string;
  runId: string;
  status: string;
  statusPhrase: string | null;
  createdAt: number;
}

export function toActiveRunSummary(row: ActiveRunSummaryRow): ActiveRunSummary {
  return {
    threadId: row.threadId,
    runId: row.runId,
    status: row.status as RunStatus,
    statusPhrase: row.statusPhrase ?? null,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

/**
 * Groups Run activity rows into descending day buckets. Kept in one place so
 * both the orchestrator activity feed and Run detail projector share the same
 * ordering, filtering and limit semantics.
 */
export function groupActivitiesByDay(
  input: ActivityGroupingInput,
): ActivitiesResponse {
  const limit = Math.min(200, Math.max(1, input.filter?.limit ?? 100));
  const rows = input.filter?.threadId
    ? input.db
        .select()
        .from(runs)
        .where(eq(runs.threadId, input.filter.threadId))
        .orderBy(desc(runs.createdAt), desc(sql`runs.rowid`))
        .limit(limit)
        .all()
    : input.db
        .select()
        .from(runs)
        .orderBy(desc(runs.createdAt), desc(sql`runs.rowid`))
        .limit(limit)
        .all();
  const threadTitles = new Map(
    input.db
      .select({ id: threads.id, title: threads.title })
      .from(threads)
      .all()
      .map((row) => [row.id, row.title]),
  );
  const groups = new Map<string, ActivityDto[]>();
  for (const row of rows) {
    const date = new Date(row.createdAt).toISOString().slice(0, 10);
    const activity = input.activityDto(
      row,
      threadTitles.get(row.threadId) ?? null,
    );
    const bucket = groups.get(date);
    if (bucket) bucket.push(activity);
    else groups.set(date, [activity]);
  }
  const ordered: ActivityGroupDto[] = [...groups.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
    .map(([date, activities]) => ({ date, activities }));
  return { groups: ordered };
}
