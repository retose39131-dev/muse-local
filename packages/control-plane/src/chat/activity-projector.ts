import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  ACTIVITY_RUN_STATUSES,
  ACTIVE_RUN_STATUSES,
  MAIN_THREAD_ID,
  type ActiveRunSummary,
  type ActivitiesResponse,
  type ActivityDto,
  type ActivityGroupDto,
  type AttachmentDto,
  type MainChatStateResponse,
  type RunDto,
  type RunStatus,
} from "@muse/shared";
import type { ArtifactService } from "../artifacts/service.js";
import type { MuseDatabase } from "../db/client.js";
import { runs, threads } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SentinelService } from "../sentinel/service.js";
import type { AttachmentService } from "./attachment-service.js";
import type { ActivitySummarizer } from "./activity-summarizer.js";
import { resolveRunKind, toStepDto, type RunRow } from "./run-model.js";
import type { RunStepLedger } from "./run-step-ledger.js";
import type { ThreadStore } from "./thread-store.js";

export interface ActivityGroupingInput {
  db: MuseDatabase;
  activityDto: (row: RunRow, threadTitle: string | null) => ActivityDto;
  filter?: { threadId?: string; limit?: number };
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

type ActivitySummarizerPort = Pick<
  ActivitySummarizer,
  | "activityDto"
  | "activitySummaryForRun"
  | "latestAssistantSummary"
  | "summaryForRun"
  | "titleForRun"
>;

type ActivityThreadStorePort = Pick<
  ThreadStore,
  | "getThreadRow"
  | "listDisplayMessages"
  | "requireThreadRow"
  | "serializeMessage"
  | "threadDto"
>;

export interface ActivityProjectorOptions {
  db: MuseDatabase;
  realtime: RealtimeHub;
  activitySummarizer: ActivitySummarizerPort;
  runSteps: Pick<RunStepLedger, "list">;
  threadStore: ActivityThreadStorePort;
  sentinel: Pick<SentinelService, "listApprovals">;
  attachments?: Pick<AttachmentService, "listByMessageIds">;
  artifacts?: Pick<ArtifactService, "list">;
  getRunRow: (runId: string) => RunRow | undefined;
  ensureMainThread: () => void;
}

/**
 * Read-side projection module for Runs, Thread state and the activity feed.
 * Separates DTO formation and broadcast projections from the live Run execution
 * loop in ChatOrchestrator.
 */
export class ActivityProjector {
  private readonly db: MuseDatabase;
  private readonly realtime: RealtimeHub;
  private readonly activitySummarizer: ActivitySummarizerPort;
  private readonly runSteps: ActivityProjectorOptions["runSteps"];
  private readonly threadStore: ActivityThreadStorePort;
  private readonly sentinel: ActivityProjectorOptions["sentinel"];
  private readonly attachments?: ActivityProjectorOptions["attachments"];
  private readonly artifacts?: ActivityProjectorOptions["artifacts"];
  private readonly getRunRow: (runId: string) => RunRow | undefined;
  private readonly ensureMainThread: () => void;

  constructor(options: ActivityProjectorOptions) {
    this.db = options.db;
    this.realtime = options.realtime;
    this.activitySummarizer = options.activitySummarizer;
    this.runSteps = options.runSteps;
    this.threadStore = options.threadStore;
    this.sentinel = options.sentinel;
    this.attachments = options.attachments;
    this.artifacts = options.artifacts;
    this.getRunRow = options.getRunRow;
    this.ensureMainThread = options.ensureMainThread;
  }

  toRunDto(row: RunRow): RunDto {
    const title = this.activitySummarizer.titleForRun(row);
    return {
      id: row.id,
      threadId: row.threadId,
      title,
      activitySummary:
        this.activitySummarizer.activitySummaryForRun(row, title),
      statusPhrase: row.statusPhrase ?? null,
      summary: this.activitySummarizer.summaryForRun(row),
      status: row.status as RunStatus,
      triggerMessageId: row.triggerMessageId,
      routineId: row.routineId,
      runKind: resolveRunKind(row.runKind, row.routineId),
      error: row.error,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      createdAt: new Date(row.createdAt).toISOString(),
      startedAt:
        row.startedAt !== null ? new Date(row.startedAt).toISOString() : null,
      completedAt:
        row.completedAt !== null
          ? new Date(row.completedAt).toISOString()
          : null,
      steps: this.runSteps.list(row.id).map(toStepDto),
    };
  }

  getRunDto(runId: string): RunDto {
    const row = this.getRunRow(runId);
    if (!row) {
      throw new AppError(404, "RUN_NOT_FOUND", `Run ${runId} was not found`);
    }
    return this.toRunDto(row);
  }

  getActiveRunRow(threadId: string): RunRow | undefined {
    return this.db
      .select()
      .from(runs)
      .where(
        and(
          eq(runs.threadId, threadId),
          inArray(runs.status, [...ACTIVE_RUN_STATUSES]),
        ),
      )
      .orderBy(desc(sql`runs.rowid`))
      .get();
  }

  getLatestRunRow(threadId: string): RunRow | undefined {
    return this.db
      .select()
      .from(runs)
      .where(eq(runs.threadId, threadId))
      .orderBy(desc(sql`runs.rowid`))
      .get();
  }

  listActiveRunSummaries(): ActiveRunSummary[] {
    this.ensureMainThread();
    return this.db
      .select({
        threadId: runs.threadId,
        runId: runs.id,
        status: runs.status,
        statusPhrase: runs.statusPhrase,
        createdAt: runs.createdAt,
      })
      .from(runs)
      .where(inArray(runs.status, [...ACTIVITY_RUN_STATUSES]))
      .orderBy(desc(runs.createdAt))
      .all()
      .map((row) => ({
        threadId: row.threadId,
        runId: row.runId,
        status: row.status as RunStatus,
        statusPhrase: row.statusPhrase ?? null,
        createdAt: new Date(row.createdAt).toISOString(),
      }));
  }

  getMainChatState(): MainChatStateResponse {
    this.ensureMainThread();
    return this.getThreadState(MAIN_THREAD_ID);
  }

  getThreadState(threadId: string): MainChatStateResponse {
    this.ensureMainThread();
    const row = this.threadStore.requireThreadRow(threadId);
    const activeRow = this.getActiveRunRow(threadId);
    const latestRow = this.getLatestRunRow(threadId);
    const attachmentMap = this.attachments
      ? this.attachments.listByMessageIds(threadId)
      : new Map<number, AttachmentDto[]>();
    return {
      thread: this.threadStore.threadDto(row),
      messages: this.threadStore.listDisplayMessages(threadId).map((message) =>
        this.threadStore.serializeMessage(
          message,
          attachmentMap.get(message.id) ?? [],
        ),
      ),
      activeRun: activeRow ? this.toRunDto(activeRow) : null,
      latestRun: latestRow ? this.toRunDto(latestRow) : null,
      approvals: this.sentinel.listApprovals({ threadId }),
      artifacts: this.artifacts ? this.artifacts.list({ threadId }) : [],
    };
  }

  hasActiveRun(threadId: string): boolean {
    this.ensureMainThread();
    return this.getActiveRunRow(threadId) !== undefined;
  }

  listActivities(
    filter: { threadId?: string; limit?: number } = {},
  ): ActivitiesResponse {
    this.ensureMainThread();
    return groupActivitiesByDay({
      db: this.db,
      activityDto: (row, threadTitle) =>
        this.activitySummarizer.activityDto(row, threadTitle),
      filter,
    });
  }

  emitRunUpdated(runId: string): void {
    const row = this.getRunRow(runId);
    if (!row) return;
    this.realtime.broadcast({
      type: "run.updated",
      threadId: row.threadId,
      run: this.toRunDto(row),
    });
  }

  emitActivityUpdated(runId: string): void {
    const row = this.getRunRow(runId);
    if (!row) return;
    const thread = this.threadStore.getThreadRow(row.threadId);
    this.realtime.broadcast({
      type: "activity.updated",
      threadId: row.threadId,
      activity: this.activitySummarizer.activityDto(
        row,
        thread?.title ?? null,
      ),
    });
  }
}
