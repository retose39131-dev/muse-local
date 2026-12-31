import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { ROUTINE_TOOL_NAMES, type RoutineDto } from "@muse/shared";
import type { AgentTool } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import { runs } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { SentinelAction } from "../sentinel/policy.js";
import type { RoutineService } from "./service.js";

export interface RoutineInspectorDeps {
  db?: MuseDatabase;
  routines: RoutineService;
}

export interface RoutineRunSummary {
  id: string;
  status: string;
  threadId: string;
  startedAt: string | null;
  completedAt: string | null;
  inputTokens: number;
  outputTokens: number;
  error: string | null;
}

export interface RoutineViewResult {
  routine: RoutineDto;
}

export interface RoutineRunsResult {
  routine: RoutineDto;
  runs: RoutineRunSummary[];
  count: number;
}

export interface RoutineSingleStatusResult {
  routine: RoutineDto;
  latestRun: RoutineRunSummary | null;
}

export interface RoutineAggregateStatusResult {
  total: number;
  enabled: number;
  paused: number;
  failing: number;
  routines: RoutineDto[];
}

export type RoutineStatusResult =
  | RoutineSingleStatusResult
  | RoutineAggregateStatusResult;

function isFailingRoutine(routine: RoutineDto): boolean {
  return (
    routine.consecutiveFailures > 0 ||
    routine.lastStatus === "failed" ||
    routine.pausedReason === "consecutive_failures"
  );
}

function fallbackRunSummary(routine: RoutineDto): RoutineRunSummary | null {
  if (!routine.lastRunId) return null;
  return {
    id: routine.lastRunId,
    status: routine.lastStatus ?? "unknown",
    threadId: routine.threadId,
    startedAt: routine.lastRunAt,
    completedAt: null,
    inputTokens: 0,
    outputTokens: 0,
    error: routine.lastError,
  };
}

function routineReadAction(
  method: string,
  params: Record<string, unknown>,
): SentinelAction {
  return {
    kind: "tool",
    target: "routine",
    method,
    access: "read",
    params,
  };
}

/**
 * Read-only inspection queries for Routines and their Run history, kept
 * outside RoutineService so the scheduler module stays focused on lifecycle
 * and dispatch.
 */
export class RoutineInspector {
  private readonly db?: MuseDatabase;
  private readonly routines: RoutineService;

  constructor(deps: RoutineInspectorDeps) {
    this.db = deps.db;
    this.routines = deps.routines;
  }

  private requireRoutine(routineId: string): RoutineDto {
    const routine = this.routines.get(routineId);
    if (!routine) {
      throw new AppError(
        404,
        "ROUTINE_NOT_FOUND",
        `Routine ${routineId} was not found`,
      );
    }
    return routine;
  }

  private queryRuns(routineId: string, limit: number): RoutineRunSummary[] {
    const clamped = Math.max(1, Math.min(50, Math.floor(limit)));
    if (!this.db) {
      const routine = this.requireRoutine(routineId);
      const summary = fallbackRunSummary(routine);
      return summary ? [summary] : [];
    }
    const rows = this.db
      .select({
        id: runs.id,
        status: runs.status,
        threadId: runs.threadId,
        startedAt: runs.startedAt,
        completedAt: runs.completedAt,
        inputTokens: runs.inputTokens,
        outputTokens: runs.outputTokens,
        error: runs.error,
      })
      .from(runs)
      .where(eq(runs.routineId, routineId))
      .orderBy(desc(runs.createdAt), desc(runs.id))
      .limit(clamped)
      .all();
    return rows.map((row) => ({
      id: row.id,
      status: row.status,
      threadId: row.threadId,
      startedAt:
        row.startedAt !== null ? new Date(row.startedAt).toISOString() : null,
      completedAt:
        row.completedAt !== null
          ? new Date(row.completedAt).toISOString()
          : null,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      error: row.error,
    }));
  }

  view(routineId: string): RoutineViewResult {
    return { routine: this.requireRoutine(routineId) };
  }

  listRuns(routineId: string, limit = 10): RoutineRunsResult {
    const routine = this.requireRoutine(routineId);
    const items = this.queryRuns(routineId, limit);
    return {
      routine,
      runs: items,
      count: items.length,
    };
  }

  status(routineId?: string): RoutineStatusResult {
    if (routineId) {
      const routine = this.requireRoutine(routineId);
      const recent = this.queryRuns(routineId, 1);
      return {
        routine,
        latestRun: recent[0] ?? null,
      };
    }
    const all = this.routines.list();
    let enabled = 0;
    let paused = 0;
    let failing = 0;
    for (const routine of all) {
      if (routine.enabled) enabled += 1;
      else paused += 1;
      if (isFailingRoutine(routine)) failing += 1;
    }
    return {
      total: all.length,
      enabled,
      paused,
      failing,
      routines: all,
    };
  }
}

export function createRoutineInspectTools(
  deps: RoutineInspectorDeps,
): AgentTool[] {
  const inspector = new RoutineInspector(deps);
  const idParams = z.object({
    routineId: z.string().trim().min(1).max(200),
  });
  const runsParams = z.object({
    routineId: z.string().trim().min(1).max(200),
    limit: z.number().int().min(1).max(50).optional(),
  });
  const statusParams = z.object({
    routineId: z.string().trim().min(1).max(200).optional(),
  });

  const viewTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${
      alias ? `Alias for ${ROUTINE_TOOL_NAMES.view}. ` : ""
    }Inspect a single Routine's full definition, including complete instruction, schedule, timezone, nextRunAt, failureThreshold, pausedReason, and lastError.`,
    paramsSchema: idParams,
    buildAction(params) {
      return routineReadAction("view", params);
    },
    async execute(params) {
      return inspector.view(String(params.routineId));
    },
  });

  const runsTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${
      alias ? `Alias for ${ROUTINE_TOOL_NAMES.runs}. ` : ""
    }List recent Runs triggered by a Routine ordered newest first (limit 1–50, default 10).`,
    paramsSchema: runsParams,
    buildAction(params) {
      return routineReadAction("runs", params);
    },
    async execute(params) {
      const limit =
        typeof params.limit === "number" ? params.limit : 10;
      return inspector.listRuns(String(params.routineId), limit);
    },
  });

  const statusTool = (name: string, alias = false): AgentTool => ({
    name,
    description: `${
      alias ? `Alias for ${ROUTINE_TOOL_NAMES.status}. ` : ""
    }Get status and latest Run summary for one Routine (when routineId is provided) or summary counts (total, enabled, paused, failing) across all Routines.`,
    paramsSchema: statusParams,
    buildAction(params) {
      return routineReadAction("status", params);
    },
    async execute(params) {
      const routineId =
        typeof params.routineId === "string" && params.routineId.trim()
          ? params.routineId.trim()
          : undefined;
      return inspector.status(routineId);
    },
  });

  return [
    viewTool(ROUTINE_TOOL_NAMES.view),
    runsTool(ROUTINE_TOOL_NAMES.runs),
    statusTool(ROUTINE_TOOL_NAMES.status),
    viewTool("cron_view", true),
    runsTool("cron_runs", true),
    statusTool("cron_status", true),
  ];
}
