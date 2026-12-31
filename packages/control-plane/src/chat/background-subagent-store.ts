import { and, desc, eq, inArray, type SQL } from "drizzle-orm";
import {
  BACKGROUND_SUBAGENT_HANDOFF_MODES,
  BACKGROUND_SUBAGENT_KINDS,
  MAX_BACKGROUND_SUBAGENT_LABEL_CHARS,
  MAX_BACKGROUND_SUBAGENT_TASK_CHARS,
  MAX_BACKGROUND_SUBAGENT_TIMEOUT_MS,
  type BackgroundSubagentDto,
  type BackgroundSubagentHandoffMode,
  type BackgroundSubagentKind,
  type BackgroundSubagentStatus,
  type RunDto,
  type RunStatus,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import {
  backgroundSubagents,
  runs,
  runSubagents,
  threads,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";
import { compactTaskLabel } from "./presentation.js";
import { resolveRunKind, toStepDto, type RunRow } from "./run-model.js";
import type { RunStepLedger } from "./run-step-ledger.js";

export type BackgroundSubagentRow = typeof backgroundSubagents.$inferSelect;

const DEFAULT_LABEL = "后台子智能体";
const MAX_SUMMARY_CHARS = 8_000;

export const TERMINAL_BACKGROUND_SUBAGENT_STATUSES =
  new Set<BackgroundSubagentStatus>(["completed", "failed", "cancelled"]);

/**
 * Tools strictly forbidden to background Sub-agents regardless of registry
 * metadata: prevents recursive Sub-agent spawning, Owner UI/message forgery,
 * and persistent background backdoor creation.
 */
export const BACKGROUND_SUBAGENT_DENIED_TOOLS: ReadonlySet<string> = new Set([
  "subagent_spawn",
  "spawn_subagent",
  "subagent_cancel",
  "browser_browse",
  "browser_deep_research",
  "present_options",
  "nothing_to_do",
  "muse_nothing_to_do",
  "react_to_user_message",
  "muse_react_to_user_message",
  "post_to_thread",
  "routine_create",
  "create_routine",
  "routine_run",
  "run_routine",
  "create_reminder",
  "event_hook_create",
  "create_event_hook",
  "event_hook_update",
  "forget_confirm",
  "credentials_check_api_access",
  "self_improvement_configure",
  "update_event_hook",
  "event_hook_delete",
  "delete_event_hook",
  "update_system_file",
]);

function parseResultJson(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function clampBackgroundSummary(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length > MAX_SUMMARY_CHARS
    ? `${trimmed.slice(0, MAX_SUMMARY_CHARS - 1)}…`
    : trimmed;
}

export function deriveBackgroundLabel(
  task: string,
  explicitLabel?: string,
): string {
  if (explicitLabel !== undefined) {
    const trimmed = explicitLabel.trim();
    if (trimmed.length > MAX_BACKGROUND_SUBAGENT_LABEL_CHARS) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `Background Sub-agent label exceeds ${MAX_BACKGROUND_SUBAGENT_LABEL_CHARS} characters`,
      );
    }
    if (trimmed.length > 0) return trimmed;
  }
  const compact = compactTaskLabel(task, 32).trim();
  if (!compact || compact === "执行任务") return DEFAULT_LABEL;
  return compact.slice(0, MAX_BACKGROUND_SUBAGENT_LABEL_CHARS);
}

export interface NormalizedSpawnFields {
  task: string;
  label: string;
  kind: BackgroundSubagentKind;
  handoffMode: BackgroundSubagentHandoffMode;
  timeoutMs: number;
}

export function validateSpawnFields(
  input: {
    task: string;
    label?: string;
    kind?: BackgroundSubagentKind;
    handoffMode?: BackgroundSubagentHandoffMode;
    timeoutMs?: number;
  },
  defaultTimeoutMs: number,
): NormalizedSpawnFields {
  const task = typeof input.task === "string" ? input.task.trim() : "";
  if (task.length < 1 || task.length > MAX_BACKGROUND_SUBAGENT_TASK_CHARS) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `Task must be between 1 and ${MAX_BACKGROUND_SUBAGENT_TASK_CHARS} characters`,
    );
  }
  const label = deriveBackgroundLabel(task, input.label);
  const kind = input.kind ?? "general";
  if (!(BACKGROUND_SUBAGENT_KINDS as readonly string[]).includes(kind)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `Unsupported background Sub-agent kind: ${String(kind)}`,
    );
  }
  const handoffMode = input.handoffMode ?? "followup_run";
  if (
    !(BACKGROUND_SUBAGENT_HANDOFF_MODES as readonly string[]).includes(
      handoffMode,
    )
  ) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `Unsupported handoff mode: ${String(handoffMode)}`,
    );
  }
  let timeoutMs = defaultTimeoutMs;
  if (input.timeoutMs !== undefined) {
    if (
      typeof input.timeoutMs !== "number" ||
      !Number.isInteger(input.timeoutMs) ||
      input.timeoutMs < 1 ||
      input.timeoutMs > MAX_BACKGROUND_SUBAGENT_TIMEOUT_MS
    ) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `timeoutMs must be an integer between 1 and ${MAX_BACKGROUND_SUBAGENT_TIMEOUT_MS}`,
      );
    }
    timeoutMs = input.timeoutMs;
  }
  return { task, label, kind, handoffMode, timeoutMs };
}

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
    return this.db
      .select()
      .from(backgroundSubagents)
      .where(eq(backgroundSubagents.id, id))
      .get();
  }

  getRowByWorkerRunId(workerRunId: string): BackgroundSubagentRow | undefined {
    return this.db
      .select()
      .from(backgroundSubagents)
      .where(eq(backgroundSubagents.workerRunId, workerRunId))
      .get();
  }

  getRunRow(runId: string): RunRow | undefined {
    return this.db.select().from(runs).where(eq(runs.id, runId)).get();
  }

  assertThreadExists(threadId: string): void {
    const thread = this.db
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

  toDto(row: BackgroundSubagentRow): BackgroundSubagentDto {
    return {
      id: row.id,
      threadId: row.threadId,
      parentRunId: row.parentRunId,
      workerRunId: row.workerRunId,
      label: row.label,
      task: row.task,
      kind: row.kind as BackgroundSubagentKind,
      status: row.status as BackgroundSubagentStatus,
      statusPhrase: row.statusPhrase ?? null,
      summary: row.summary ?? null,
      result: parseResultJson(row.resultJson),
      error: row.error ?? null,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      handoffMode: row.handoffMode as BackgroundSubagentHandoffMode,
      handoffRunId: row.handoffRunId ?? null,
      createdAt: new Date(row.createdAt).toISOString(),
      startedAt:
        row.startedAt !== null ? new Date(row.startedAt).toISOString() : null,
      completedAt:
        row.completedAt !== null
          ? new Date(row.completedAt).toISOString()
          : null,
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }

  toWorkerRunDto(row: RunRow): RunDto {
    return {
      id: row.id,
      threadId: row.threadId,
      title: row.title,
      activitySummary: row.activitySummary,
      statusPhrase: row.statusPhrase,
      summary: row.summary,
      status: row.status as RunStatus,
      triggerMessageId: row.triggerMessageId,
      routineId: row.routineId,
      eventHookId: row.eventHookId ?? null,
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

  insertQueued(input: {
    id: string;
    threadId: string;
    parentRunId: string | null;
    label: string;
    task: string;
    kind: BackgroundSubagentKind;
    handoffMode: BackgroundSubagentHandoffMode;
    now: number;
  }): BackgroundSubagentDto {
    const inserted = this.db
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
    return this.broadcastSubagent(inserted);
  }

  list(
    filter: {
      threadId?: string;
      status?: BackgroundSubagentStatus;
      limit?: number;
    } = {},
  ): BackgroundSubagentDto[] {
    const conditions: SQL[] = [];
    if (filter.threadId) {
      conditions.push(eq(backgroundSubagents.threadId, filter.threadId));
    }
    if (filter.status) {
      conditions.push(eq(backgroundSubagents.status, filter.status));
    }
    const limit = Math.min(100, Math.max(1, filter.limit ?? 50));
    return this.db
      .select()
      .from(backgroundSubagents)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(
        desc(backgroundSubagents.createdAt),
        desc(backgroundSubagents.updatedAt),
      )
      .limit(limit)
      .all()
      .map((row) => this.toDto(row));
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
    const conditions: SQL[] = [
      inArray(backgroundSubagents.status, ["queued", "running"]),
    ];
    if (threadId !== undefined) {
      conditions.push(eq(backgroundSubagents.threadId, threadId));
    }
    return this.db
      .select()
      .from(backgroundSubagents)
      .where(and(...conditions))
      .all();
  }

  startWorkerRun(
    row: BackgroundSubagentRow,
    workerRunId: string,
    startPhrase: string,
    startedAt: number,
  ): void {
    this.db
      .insert(runs)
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
    this.db
      .insert(runSubagents)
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
    const runningRow = this.db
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
    this.broadcastWorkerRun(workerRunId);
    if (runningRow) this.broadcastSubagent(runningRow);
  }

  updateStatusPhrase(
    id: string,
    workerRunId: string,
    phrase: string,
    now: number,
  ): void {
    const trimmed = phrase.trim();
    if (!trimmed) return;
    this.db
      .update(runs)
      .set({ statusPhrase: trimmed })
      .where(and(eq(runs.id, workerRunId), eq(runs.status, "running")))
      .run();
    this.db
      .update(runSubagents)
      .set({ statusPhrase: trimmed })
      .where(
        and(
          eq(runSubagents.runId, workerRunId),
          eq(runSubagents.subagentIndex, 1),
          eq(runSubagents.status, "running"),
        ),
      )
      .run();
    const updated = this.db
      .update(backgroundSubagents)
      .set({ statusPhrase: trimmed, updatedAt: now })
      .where(
        and(
          eq(backgroundSubagents.id, id),
          eq(backgroundSubagents.status, "running"),
        ),
      )
      .returning()
      .get();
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
    this.db
      .update(runs)
      .set({ inputTokens, outputTokens })
      .where(eq(runs.id, workerRunId))
      .run();
    this.db
      .update(runSubagents)
      .set({ inputTokens, outputTokens })
      .where(
        and(
          eq(runSubagents.runId, workerRunId),
          eq(runSubagents.subagentIndex, 1),
        ),
      )
      .run();
    const updatedBg = this.db
      .update(backgroundSubagents)
      .set({ inputTokens, outputTokens, updatedAt: now })
      .where(eq(backgroundSubagents.id, id))
      .returning()
      .get();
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
    const latestBeforeFinalize = this.getRow(input.id);
    if (latestBeforeFinalize?.status === "cancelled") {
      return null;
    }
    this.db
      .update(runs)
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
    this.db
      .update(runSubagents)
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
    const doneRow = this.db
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
      .get();
    this.broadcastWorkerRun(input.workerRunId);
    return doneRow ? this.broadcastSubagent(doneRow) : null;
  }

  cancelWorkerRunsInDb(
    workerRunIds: readonly string[],
    statusPhrase: string,
    reason: string,
    now: number,
  ): void {
    if (workerRunIds.length === 0) return;
    this.db
      .update(runs)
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
    this.db
      .update(runSubagents)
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

  cancelSubagentsInDb(
    ids: readonly string[],
    statusPhrase: string,
    reason: string,
    now: number,
  ): void {
    if (ids.length === 0) return;
    this.db
      .update(backgroundSubagents)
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

  setHandoffRunId(id: string, handoffRunId: string, now: number): void {
    const updated = this.db
      .update(backgroundSubagents)
      .set({ handoffRunId, updatedAt: now })
      .where(eq(backgroundSubagents.id, id))
      .returning()
      .get();
    if (updated) {
      this.broadcastSubagent(updated);
    }
  }

  recoverOrphans(now: number): number {
    const reason = "Interrupted when Control Plane restarted";
    const phrase = "控制面重启，已取消";
    return this.db.transaction(() => {
      const stale = this.db
        .select({
          id: backgroundSubagents.id,
          workerRunId: backgroundSubagents.workerRunId,
        })
        .from(backgroundSubagents)
        .where(inArray(backgroundSubagents.status, ["queued", "running"]))
        .all();
      if (stale.length === 0) return 0;

      this.cancelSubagentsInDb(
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
      this.cancelWorkerRunsInDb(workerRunIds, phrase, reason, now);
      return stale.length;
    });
  }
}
