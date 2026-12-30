import { asc, eq } from "drizzle-orm";
import type {
  ActivitiesResponse,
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
import { runSubagents } from "../db/schema.js";
import { AppError } from "../errors.js";
import { groupActivitiesByDay } from "./activity-projector.js";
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
    return groupActivitiesByDay({
      db: this.db,
      activityDto: (row, threadTitle) =>
        this.activitySummarizer.activityDto(row, threadTitle),
      filter,
    });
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
        isModelStep &&
        base.status === "completed" &&
        !reasoning &&
        !hasVisibleContent &&
        !summaryText &&
        !base.error;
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
