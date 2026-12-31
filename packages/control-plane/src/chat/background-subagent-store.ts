import type {
  BackgroundSubagentDto,
  BackgroundSubagentStatus,
  RunDto,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";
import {
  toBackgroundSubagentDto,
  toBackgroundWorkerRunDto,
} from "./background-subagent-dto.js";
import type { BackgroundSubagentRow } from "./background-subagent-contract.js";
import {
  cancelSubagentRowsInDb,
  cancelWorkerRunRowsInDb,
  finalizeWorkerRunRows,
  insertQueuedBackgroundSubagentRow,
  recoverOrphanSubagentRows,
  setHandoffRunIdRow,
  startWorkerRunRows,
  updateStatusPhraseRows,
  updateTokensRows,
  type InsertQueuedBackgroundSubagentInput,
} from "./background-subagent-mutations.js";
import {
  assertBackgroundThreadExists,
  getBackgroundRunRow,
  getBackgroundSubagentRow,
  getBackgroundSubagentRowByWorkerRunId,
  listBackgroundSubagentRows,
  listNonTerminalBackgroundSubagentRows,
} from "./background-subagent-queries.js";
import type { RunRow } from "./run-model.js";
import type { RunStepLedger } from "./run-step-ledger.js";

export {
  BACKGROUND_SUBAGENT_DENIED_TOOLS,
  TERMINAL_BACKGROUND_SUBAGENT_STATUSES,
  clampBackgroundSummary,
  deriveBackgroundLabel,
  validateSpawnFields,
} from "./background-subagent-contract.js";
export type {
  BackgroundSubagentRow,
  NormalizedSpawnFields,
} from "./background-subagent-contract.js";

export interface BackgroundSubagentStoreOptions {
  db: MuseDatabase;
  realtime: Pick<RealtimeHub, "broadcast">;
  runSteps: Pick<RunStepLedger, "list">;
}

/**
 * Persistence, DTO projection, and realtime broadcast layer for background
 * Sub-agents and their detached worker Run rows.
 */
export class BackgroundSubagentStore {
  private readonly db: MuseDatabase;
  private readonly realtime: Pick<RealtimeHub, "broadcast">;
  private readonly runSteps: Pick<RunStepLedger, "list">;

  constructor(options: BackgroundSubagentStoreOptions) {
    this.db = options.db;
    this.realtime = options.realtime;
    this.runSteps = options.runSteps;
  }

  getRow(id: string): BackgroundSubagentRow | undefined {
    return getBackgroundSubagentRow(this.db, id);
  }

  getRowByWorkerRunId(workerRunId: string): BackgroundSubagentRow | undefined {
    return getBackgroundSubagentRowByWorkerRunId(this.db, workerRunId);
  }

  getRunRow(runId: string): RunRow | undefined {
    return getBackgroundRunRow(this.db, runId);
  }

  assertThreadExists(threadId: string): void {
    assertBackgroundThreadExists(this.db, threadId);
  }

  toDto(row: BackgroundSubagentRow): BackgroundSubagentDto {
    return toBackgroundSubagentDto(row);
  }

  toWorkerRunDto(row: RunRow): RunDto {
    return toBackgroundWorkerRunDto(row, this.runSteps);
  }

  broadcastSubagent(row: BackgroundSubagentRow): BackgroundSubagentDto {
    const subagent = this.toDto(row);
    this.realtime.broadcast({
      type: "background_subagent.updated",
      threadId: row.threadId,
      subagent,
    });
    return subagent;
  }

  broadcastWorkerRun(workerRunId: string): void {
    const row = this.getRunRow(workerRunId);
    if (!row) return;
    this.realtime.broadcast({
      type: "run.updated",
      threadId: row.threadId,
      run: this.toWorkerRunDto(row),
    });
  }

  insertQueued(input: InsertQueuedBackgroundSubagentInput): BackgroundSubagentDto {
    const inserted = insertQueuedBackgroundSubagentRow(this.db, input);
    return this.broadcastSubagent(inserted);
  }

  list(
    filter: {
      threadId?: string;
      status?: BackgroundSubagentStatus;
      limit?: number;
    } = {},
  ): BackgroundSubagentDto[] {
    return listBackgroundSubagentRows(this.db, filter).map((row) =>
      this.toDto(row),
    );
  }

  get(id: string): BackgroundSubagentDto {
    const row = this.getRow(id);
    if (!row) {
      throw new AppError(
        404,
        "SUBAGENT_NOT_FOUND",
        `Background Sub-agent ${id} was not found`,
      );
    }
    return this.toDto(row);
  }

  listNonTerminal(threadId?: string): BackgroundSubagentRow[] {
    return listNonTerminalBackgroundSubagentRows(this.db, threadId);
  }

  startWorkerRun(
    row: BackgroundSubagentRow,
    workerRunId: string,
    startPhrase: string,
    startedAt: number,
  ): void {
    const runningRow = startWorkerRunRows(
      this.db,
      row,
      workerRunId,
      startPhrase,
      startedAt,
    );
    this.broadcastWorkerRun(workerRunId);
    if (runningRow) this.broadcastSubagent(runningRow);
  }

  updateStatusPhrase(
    id: string,
    workerRunId: string,
    phrase: string,
    now: number,
  ): void {
    const updated = updateStatusPhraseRows(
      this.db,
      id,
      workerRunId,
      phrase,
      now,
    );
    if (updated) {
      this.broadcastWorkerRun(workerRunId);
      this.broadcastSubagent(updated);
    }
  }

  updateTokens(
    id: string,
    workerRunId: string,
    inputTokens: number,
    outputTokens: number,
    now: number,
  ): void {
    const updatedBg = updateTokensRows(
      this.db,
      id,
      workerRunId,
      inputTokens,
      outputTokens,
      now,
    );
    this.broadcastWorkerRun(workerRunId);
    if (updatedBg) this.broadcastSubagent(updatedBg);
  }

  finalizeWorkerRun(input: {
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
  }): BackgroundSubagentDto | null {
    const doneRow = finalizeWorkerRunRows(this.db, input);
    this.broadcastWorkerRun(input.workerRunId);
    return doneRow ? this.broadcastSubagent(doneRow) : null;
  }

  cancelWorkerRunsInDb(
    workerRunIds: readonly string[],
    statusPhrase: string,
    reason: string,
    now: number,
  ): void {
    cancelWorkerRunRowsInDb(this.db, workerRunIds, statusPhrase, reason, now);
  }

  cancelSubagentsInDb(
    ids: readonly string[],
    statusPhrase: string,
    reason: string,
    now: number,
  ): void {
    cancelSubagentRowsInDb(this.db, ids, statusPhrase, reason, now);
  }

  setHandoffRunId(id: string, handoffRunId: string, now: number): void {
    const updated = setHandoffRunIdRow(this.db, id, handoffRunId, now);
    if (updated) {
      this.broadcastSubagent(updated);
    }
  }

  recoverOrphans(now: number): number {
    return recoverOrphanSubagentRows(this.db, now);
  }
}
