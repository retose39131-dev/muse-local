import { asc, desc, eq, sql } from "drizzle-orm";
import type {
  ActivitiesResponse,
  ActivityDto,
  ActivityGroupDto,
  ArtifactDto,
  BrowserStateDto,
  RunDetailResponse,
  RunDto,
  RunStepDetailDto,
  SubagentDetailDto,
} from "@muse/shared";
import type { ArtifactService } from "../artifacts/service.js";
import type { BrowserSessionService } from "../browser/service.js";
import type { MuseDatabase } from "../db/client.js";
import { runSubagents, runs, threads } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { ActivitySummarizer } from "./activity-summarizer.js";
import {
  extractPublishedArtifactId,
  parseBrowserSnapshot,
} from "./presentation.js";
import {
  parseModelStepDetail,
  resolveRunKind,
  toStepDto,
  toSubagentDto,
  type RunRow,
  type RunStepRow,
} from "./run-model.js";
import type { RunStepLedger } from "./run-step-ledger.js";

export interface RunDetailProjectorOptions {
  db: MuseDatabase;
  activitySummarizer: Pick<ActivitySummarizer, "activityDto">;
  runSteps: Pick<RunStepLedger, "list">;
  artifacts?: Pick<ArtifactService, "list">;
  browserSession?: Pick<BrowserSessionService, "getState">;
  getRunRow: (runId: string) => RunRow | undefined;
  toRunDto: (row: RunRow) => RunDto;
  ensureMainThread: () => void;
}

export class RunDetailProjector {
  private readonly db: MuseDatabase;
  private readonly activitySummarizer: RunDetailProjectorOptions["activitySummarizer"];
  private readonly runSteps: RunDetailProjectorOptions["runSteps"];
  private readonly artifacts?: Pick<ArtifactService, "list">;
  private readonly browserSession?: Pick<BrowserSessionService, "getState">;
  private readonly getRunRow: (runId: string) => RunRow | undefined;
  private readonly toRunDto: (row: RunRow) => RunDto;
  private readonly ensureMainThread: () => void;

  constructor(options: RunDetailProjectorOptions) {
    this.db = options.db;
    this.activitySummarizer = options.activitySummarizer;
    this.runSteps = options.runSteps;
    this.artifacts = options.artifacts;
    this.browserSession = options.browserSession;
    this.getRunRow = options.getRunRow;
    this.toRunDto = options.toRunDto;
    this.ensureMainThread = options.ensureMainThread;
  }

  listActivities(
    filter: { threadId?: string; limit?: number } = {},
  ): ActivitiesResponse {
    this.ensureMainThread();
    const limit = Math.min(200, Math.max(1, filter.limit ?? 100));
    const rows = filter.threadId
      ? this.db
          .select()
          .from(runs)
          .where(eq(runs.threadId, filter.threadId))
          .orderBy(desc(runs.createdAt), desc(sql`runs.rowid`))
          .limit(limit)
          .all()
      : this.db
          .select()
          .from(runs)
          .orderBy(desc(runs.createdAt), desc(sql`runs.rowid`))
          .limit(limit)
          .all();
    const threadTitles = new Map(
      this.db
        .select({ id: threads.id, title: threads.title })
        .from(threads)
        .all()
        .map((row) => [row.id, row.title]),
    );
    const groups = new Map<string, ActivityDto[]>();
    for (const row of rows) {
      const createdAt = new Date(row.createdAt);
      const date = createdAt.toISOString().slice(0, 10);
      const activity = this.activitySummarizer.activityDto(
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

  async getRunDetail(runId: string): Promise<RunDetailResponse> {
    const row = this.getRunRow(runId);
    if (!row) {
      throw new AppError(404, "RUN_NOT_FOUND", `Run ${runId} was not found`);
    }
    const stepRows = this.runSteps.list(runId);
    const runArtifacts = this.artifacts
      ? this.artifacts
          .list({ threadId: row.threadId })
          .filter((artifact) => artifact.runId === runId)
      : [];
    const artifactById = new Map(runArtifacts.map((item) => [item.id, item]));
    const detailStep = (step: RunStepRow): RunStepDetailDto => {
      const base = toStepDto(step);
      const matchedArtifacts: ArtifactDto[] = [];
      const artifactId = extractPublishedArtifactId(step.output);
      if (artifactId) {
        const artifact = artifactById.get(artifactId);
        if (artifact) matchedArtifacts.push(artifact);
      }
      const isModelStep = base.kind === "model";
      const modelDetail = isModelStep
        ? parseModelStepDetail(step.detail)
        : null;
      const reasoning = modelDetail?.reasoning ?? null;
      const summaryText = modelDetail?.textPreview ?? null;
      const toolCalls = modelDetail?.toolCalls ?? [];
      const toolCallSummary =
        toolCalls.length > 0
          ? toolCalls
              .map((call) =>
                call.argumentsSummary
                  ? `${call.name} ${call.argumentsSummary}`
                  : call.name,
              )
              .join("\n")
          : null;
      const hasVisibleContent = modelDetail?.hasVisibleContent ?? false;
      const isEmptyModelTurn =
        isModelStep && !reasoning && !hasVisibleContent;
      return {
        ...base,
        artifacts: matchedArtifacts,
        browserSnapshot: parseBrowserSnapshot(step.output),
        reasoning,
        summaryText,
        toolCallSummary,
        toolCalls,
        hasVisibleContent,
        isEmptyModelTurn,
      };
    };
    const mainSteps = stepRows
      .filter((step) => step.subagentIndex === null)
      .map(detailStep);
    const subagentRows = this.db
      .select()
      .from(runSubagents)
      .where(eq(runSubagents.runId, runId))
      .orderBy(asc(runSubagents.subagentIndex))
      .all();
    const subagentBucket = new Map<number, RunStepRow[]>();
    for (const step of stepRows) {
      if (step.subagentIndex === null) continue;
      const bucket = subagentBucket.get(step.subagentIndex);
      if (bucket) bucket.push(step);
      else subagentBucket.set(step.subagentIndex, [step]);
    }
    const subagents: SubagentDetailDto[] = subagentRows.map((subagent) => ({
      ...toSubagentDto(subagent),
      steps: (subagentBucket.get(subagent.subagentIndex) ?? []).map(detailStep),
    }));
    let browser: BrowserStateDto | null = null;
    if (this.browserSession) {
      try {
        browser = await this.browserSession.getState();
      } catch {
        browser = null;
      }
    }
    const run = this.toRunDto(row);
    return {
      run,
      runId: row.id,
      threadId: row.threadId,
      title: run.title,
      activitySummary: run.activitySummary,
      statusPhrase: run.statusPhrase,
      summary: run.summary,
      status: run.status,
      routineId: row.routineId,
      runKind: resolveRunKind(row.runKind, row.routineId),
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      createdAt: run.createdAt,
      startedAt: run.startedAt,
      completedAt: run.completedAt,
      mainSteps,
      subagents,
      artifacts: runArtifacts,
      browser,
    };
  }
}
