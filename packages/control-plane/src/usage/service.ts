import {
  and,
  desc,
  eq,
  gte,
  isNotNull,
  isNull,
  lt,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  DEFAULT_BUDGET_SETTINGS,
  USAGE_ROLES,
  estimateCostMicros,
  type BudgetRelaxRequest,
  type BudgetSettingsDto,
  type BudgetSettingsUpdateRequest,
  type UsageByDayDto,
  type UsageByModelDto,
  type UsageByRoleDto,
  type UsageByRoutineDto,
  type UsageByThreadDto,
  type UsageOverviewResponse,
  type UsageRecordDto,
  type UsageRole,
  type UsageTotalsDto,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import {
  budgetSettings,
  runBudgetOverrides,
  runSteps,
  runSubagents,
  runs,
  threads,
  usageRecords,
} from "../db/schema.js";
import { AppError } from "../errors.js";

type UsageRow = typeof usageRecords.$inferSelect;
type BudgetRow = typeof budgetSettings.$inferSelect;
type OverrideRow = typeof runBudgetOverrides.$inferSelect;

export interface UsageServiceOptions {
  db: MuseDatabase;
  clock: () => Date;
  defaultMaxSteps?: number;
}

export interface UsageRecordInput {
  provider: string;
  model: string;
  role: UsageRole;
  threadId?: string | null;
  runId?: string | null;
  routineId?: string | null;
  inputTokens: number;
  outputTokens: number;
  createdAt?: number;
}

export type BudgetExceededKind =
  | "max_steps"
  | "max_cost_run"
  | "daily_budget"
  | "monthly_budget";

export interface BudgetLimitCheck {
  current: number;
  limit: number;
  exceeded: boolean;
}

export interface BudgetRunEvaluation {
  steps: BudgetLimitCheck;
  runCost: BudgetLimitCheck;
  daily: BudgetLimitCheck;
  monthly: BudgetLimitCheck;
  exceeded: boolean;
  kind: BudgetExceededKind | null;
  message: string | null;
}

/**
 * Fallback context window used by `/status` because the provider model catalog
 * does not carry per-model context-window metadata. Context usage itself is
 * read from the latest completed model step's input token count.
 */
export const DEFAULT_CONTEXT_WINDOW_TOKENS = 200_000;

export interface ThreadTokenStatus {
  totalTokens: number;
  sessionTokens: number;
  subagentTokens: number;
  contextUsed: number;
  contextWindow: number;
  contextPercent: number;
  contextAvailable: number;
}

interface MicrosTotals {
  inputTokens: number;
  outputTokens: number;
  costMicros: number;
  calls: number;
}

function toMicros(usd: number): number {
  return Math.round(usd * 1_000_000);
}

function toUsd(micros: number): number {
  return micros / 1_000_000;
}

function formatUsdMicros(micros: number): string {
  return `$${toUsd(micros).toFixed(6)}`;
}

function utcDayStart(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function utcDayEnd(date: Date): number {
  return (
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() + 1,
    )
  );
}

function utcMonthStart(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

function utcMonthEnd(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

function utcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function utcMonthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

function isUsageRole(value: string): value is UsageRole {
  return (USAGE_ROLES as readonly string[]).includes(value);
}

function normalizeTotals(row:
  | {
      inputTokens: number | string | null;
      outputTokens: number | string | null;
      costMicros: number | string | null;
      calls: number | string | null;
    }
  | undefined): MicrosTotals {
  return {
    inputTokens: Number(row?.inputTokens ?? 0),
    outputTokens: Number(row?.outputTokens ?? 0),
    costMicros: Number(row?.costMicros ?? 0),
    calls: Number(row?.calls ?? 0),
  };
}

function toTotalsDto(totals: MicrosTotals): UsageTotalsDto {
  return {
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    costUsd: toUsd(totals.costMicros),
    calls: totals.calls,
  };
}

function toRecordDto(row: UsageRow): UsageRecordDto {
  return {
    id: row.id,
    provider: row.provider,
    model: row.model,
    role: isUsageRole(row.role) ? row.role : "reasoning",
    threadId: row.threadId,
    runId: row.runId,
    routineId: row.routineId,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    costUsd: toUsd(row.costMicros),
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

const sumInput = sql<number>`coalesce(sum(${usageRecords.inputTokens}), 0)`;
const sumOutput = sql<number>`coalesce(sum(${usageRecords.outputTokens}), 0)`;
const sumCost = sql<number>`coalesce(sum(${usageRecords.costMicros}), 0)`;
const sumCalls = sql<number>`count(*)`;

/**
 * Control Plane-owned metering and budget authority. Every cloud model call is
 * recorded here and every Run step asks this service for a hard-limit verdict
 * before contacting a provider, so Sandbox code can never bypass or edit spend
 * ceilings.
 */
export class UsageService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly defaultMaxSteps?: number;

  constructor(options: UsageServiceOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.defaultMaxSteps = options.defaultMaxSteps;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private getBudgetRow(): BudgetRow {
    const existing = this.db
      .select()
      .from(budgetSettings)
      .where(eq(budgetSettings.id, 1))
      .get();
    if (existing) return existing;
    const now = this.nowMs();
    this.db
      .insert(budgetSettings)
      .values({
        id: 1,
        maxStepsPerRun:
          this.defaultMaxSteps ?? DEFAULT_BUDGET_SETTINGS.maxStepsPerRun,
        maxCostPerRunMicros: toMicros(
          DEFAULT_BUDGET_SETTINGS.maxCostPerRunUsd,
        ),
        dailyBudgetMicros: toMicros(DEFAULT_BUDGET_SETTINGS.dailyBudgetUsd),
        monthlyBudgetMicros: toMicros(
          DEFAULT_BUDGET_SETTINGS.monthlyBudgetUsd,
        ),
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();
    const created = this.db
      .select()
      .from(budgetSettings)
      .where(eq(budgetSettings.id, 1))
      .get();
    if (!created) throw new Error("Unable to initialize budget settings");
    return created;
  }

  getBudgetSettings(): BudgetSettingsDto {
    const row = this.getBudgetRow();
    return {
      maxStepsPerRun: row.maxStepsPerRun,
      maxCostPerRunUsd: toUsd(row.maxCostPerRunMicros),
      dailyBudgetUsd: toUsd(row.dailyBudgetMicros),
      monthlyBudgetUsd: toUsd(row.monthlyBudgetMicros),
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }

  updateBudgetSettings(
    request: BudgetSettingsUpdateRequest,
  ): BudgetSettingsDto {
    const current = this.getBudgetRow();
    const now = this.nowMs();
    this.db
      .update(budgetSettings)
      .set({
        maxStepsPerRun: request.maxStepsPerRun ?? current.maxStepsPerRun,
        maxCostPerRunMicros:
          request.maxCostPerRunUsd !== undefined
            ? toMicros(request.maxCostPerRunUsd)
            : current.maxCostPerRunMicros,
        dailyBudgetMicros:
          request.dailyBudgetUsd !== undefined
            ? toMicros(request.dailyBudgetUsd)
            : current.dailyBudgetMicros,
        monthlyBudgetMicros:
          request.monthlyBudgetUsd !== undefined
            ? toMicros(request.monthlyBudgetUsd)
            : current.monthlyBudgetMicros,
        updatedAt: now,
      })
      .where(eq(budgetSettings.id, 1))
      .run();
    return this.getBudgetSettings();
  }

  record(input: UsageRecordInput): UsageRecordDto {
    const now = input.createdAt ?? this.nowMs();
    const inputTokens = Math.max(0, Math.round(input.inputTokens));
    const outputTokens = Math.max(0, Math.round(input.outputTokens));
    const costMicros = estimateCostMicros(
      input.provider,
      input.model,
      inputTokens,
      outputTokens,
    );
    const row = this.db
      .insert(usageRecords)
      .values({
        provider: input.provider,
        model: input.model,
        role: input.role,
        threadId: input.threadId ?? null,
        runId: input.runId ?? null,
        routineId: input.routineId ?? null,
        inputTokens,
        outputTokens,
        costMicros,
        createdAt: now,
      })
      .returning()
      .get();
    return toRecordDto(row);
  }

  listRecords(
    filter: {
      role?: string;
      threadId?: string;
      runId?: string;
      limit?: number;
    } = {},
  ): UsageRecordDto[] {
    const conditions: SQL[] = [];
    if (filter.role) {
      if (!isUsageRole(filter.role)) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          `Unsupported usage role: ${filter.role}`,
        );
      }
      conditions.push(eq(usageRecords.role, filter.role));
    }
    if (filter.threadId) {
      conditions.push(eq(usageRecords.threadId, filter.threadId));
    }
    if (filter.runId) {
      conditions.push(eq(usageRecords.runId, filter.runId));
    }
    const limit = Math.min(500, Math.max(1, filter.limit ?? 100));
    return this.db
      .select()
      .from(usageRecords)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(usageRecords.createdAt), desc(usageRecords.id))
      .limit(limit)
      .all()
      .map(toRecordDto);
  }

  private totalsWhere(where: SQL | undefined): MicrosTotals {
    const row = this.db
      .select({
        inputTokens: sumInput,
        outputTokens: sumOutput,
        costMicros: sumCost,
        calls: sumCalls,
      })
      .from(usageRecords)
      .where(where)
      .get();
    return normalizeTotals(row);
  }

  private daySpendMicros(date: Date): number {
    return this.totalsWhere(
      and(
        gte(usageRecords.createdAt, utcDayStart(date)),
        lt(usageRecords.createdAt, utcDayEnd(date)),
      ),
    ).costMicros;
  }

  private monthSpendMicros(date: Date): number {
    return this.totalsWhere(
      and(
        gte(usageRecords.createdAt, utcMonthStart(date)),
        lt(usageRecords.createdAt, utcMonthEnd(date)),
      ),
    ).costMicros;
  }

  countModelSteps(runId: string): number {
    const row = this.db
      .select({ count: sql<number>`count(*)` })
      .from(runSteps)
      .where(
        and(
          eq(runSteps.runId, runId),
          eq(runSteps.kind, "model"),
          eq(runSteps.status, "completed"),
        ),
      )
      .get();
    return Number(row?.count ?? 0);
  }

  runCostMicros(runId: string): number {
    return this.totalsWhere(eq(usageRecords.runId, runId)).costMicros;
  }

  private getOverride(runId: string): OverrideRow | undefined {
    return this.db
      .select()
      .from(runBudgetOverrides)
      .where(eq(runBudgetOverrides.runId, runId))
      .get();
  }

  private evaluateWithOverride(
    runId: string,
    override: OverrideRow | undefined,
    now: Date,
  ): BudgetRunEvaluation {
    const budget = this.getBudgetRow();
    const maxSteps = override?.maxSteps ?? budget.maxStepsPerRun;
    const maxCostMicros =
      override?.maxCostMicros ?? budget.maxCostPerRunMicros;
    const dailyLimitMicros =
      override?.dailyBudgetMicros ?? budget.dailyBudgetMicros;
    const monthlyLimitMicros =
      override?.monthlyBudgetMicros ?? budget.monthlyBudgetMicros;

    const currentSteps = this.countModelSteps(runId);
    const currentRunCost = this.runCostMicros(runId);
    const dailySpent = this.daySpendMicros(now);
    const monthlySpent = this.monthSpendMicros(now);

    const steps: BudgetLimitCheck = {
      current: currentSteps,
      limit: maxSteps,
      exceeded: currentSteps >= maxSteps,
    };
    const runCost: BudgetLimitCheck = {
      current: currentRunCost,
      limit: maxCostMicros,
      exceeded: currentRunCost >= maxCostMicros,
    };
    const daily: BudgetLimitCheck = {
      current: dailySpent,
      limit: dailyLimitMicros,
      exceeded: dailySpent >= dailyLimitMicros,
    };
    const monthly: BudgetLimitCheck = {
      current: monthlySpent,
      limit: monthlyLimitMicros,
      exceeded: monthlySpent >= monthlyLimitMicros,
    };

    let kind: BudgetExceededKind | null = null;
    let message: string | null = null;
    if (steps.exceeded) {
      kind = "max_steps";
      message = `Per-Run step limit reached (${currentSteps}/${maxSteps} reasoning steps). Temporarily raise the limit to continue.`;
    } else if (runCost.exceeded) {
      kind = "max_cost_run";
      message = `Per-Run cost limit reached (${formatUsdMicros(currentRunCost)} of ${formatUsdMicros(maxCostMicros)}). Temporarily raise the limit to continue.`;
    } else if (daily.exceeded) {
      kind = "daily_budget";
      message = `Daily budget limit reached (${formatUsdMicros(dailySpent)} of ${formatUsdMicros(dailyLimitMicros)}). Temporarily raise the limit to continue.`;
    } else if (monthly.exceeded) {
      kind = "monthly_budget";
      message = `Monthly budget limit reached (${formatUsdMicros(monthlySpent)} of ${formatUsdMicros(monthlyLimitMicros)}). Temporarily raise the limit to continue.`;
    }

    return {
      steps,
      runCost,
      daily,
      monthly,
      exceeded: kind !== null,
      kind,
      message,
    };
  }

  evaluateRunBudget(
    runId: string,
    now: Date = this.clock(),
  ): BudgetRunEvaluation {
    return this.evaluateWithOverride(runId, this.getOverride(runId), now);
  }

  /**
   * Global guardrail for background model work that is not tied to a specific
   * Run step (for example Memory distillation).
   */
  isOverGlobalBudget(now: Date = this.clock()): boolean {
    const budget = this.getBudgetRow();
    return (
      this.daySpendMicros(now) >= budget.dailyBudgetMicros ||
      this.monthSpendMicros(now) >= budget.monthlyBudgetMicros
    );
  }

  /**
   * Applies a temporary per-Run override. Any limit currently blocking the
   * Run is automatically raised for this Run unless the Owner provided an
   * explicit replacement threshold.
   */
  relaxRunBudget(
    runId: string,
    request: BudgetRelaxRequest,
    now: Date = this.clock(),
  ): BudgetSettingsDto {
    const existing = this.getOverride(runId);
    const evaluation = this.evaluateWithOverride(runId, existing, now);

    let maxSteps = existing?.maxSteps ?? null;
    let maxCostMicros = existing?.maxCostMicros ?? null;
    let dailyBudgetMicros = existing?.dailyBudgetMicros ?? null;
    let monthlyBudgetMicros = existing?.monthlyBudgetMicros ?? null;

    if (request.maxSteps !== undefined) {
      maxSteps = request.maxSteps;
    } else if (evaluation.steps.exceeded) {
      maxSteps = Math.max(
        evaluation.steps.limit * 2,
        evaluation.steps.current + 1,
      );
    }

    if (request.maxCostPerRunUsd !== undefined) {
      maxCostMicros = toMicros(request.maxCostPerRunUsd);
    } else if (evaluation.runCost.exceeded) {
      maxCostMicros = Math.max(
        evaluation.runCost.limit * 2,
        evaluation.runCost.current * 2,
        evaluation.runCost.current + 1,
      );
    }

    if (request.dailyBudgetUsd !== undefined) {
      dailyBudgetMicros = toMicros(request.dailyBudgetUsd);
    } else if (evaluation.daily.exceeded) {
      dailyBudgetMicros = Math.max(
        evaluation.daily.limit * 2,
        evaluation.daily.current * 2,
        evaluation.daily.current + 1,
      );
    }

    if (request.monthlyBudgetUsd !== undefined) {
      monthlyBudgetMicros = toMicros(request.monthlyBudgetUsd);
    } else if (evaluation.monthly.exceeded) {
      monthlyBudgetMicros = Math.max(
        evaluation.monthly.limit * 2,
        evaluation.monthly.current * 2,
        evaluation.monthly.current + 1,
      );
    }

    this.db
      .insert(runBudgetOverrides)
      .values({
        runId,
        maxSteps,
        maxCostMicros,
        dailyBudgetMicros,
        monthlyBudgetMicros,
        createdAt: now.getTime(),
        updatedAt: now.getTime(),
      })
      .onConflictDoUpdate({
        target: runBudgetOverrides.runId,
        set: {
          maxSteps,
          maxCostMicros,
          dailyBudgetMicros,
          monthlyBudgetMicros,
          updatedAt: now.getTime(),
        },
      })
      .run();

    const relaxed = this.evaluateRunBudget(runId, now);
    if (relaxed.exceeded) {
      throw new AppError(
        400,
        "BUDGET_STILL_EXCEEDED",
        relaxed.message ?? "Temporary budget override is still too low",
      );
    }
    return this.getBudgetSettings();
  }

  getThreadTokenStatus(threadId: string): ThreadTokenStatus {
    const total = normalizeTotals(
      this.db
        .select({
          inputTokens: sumInput,
          outputTokens: sumOutput,
          costMicros: sumCost,
          calls: sumCalls,
        })
        .from(usageRecords)
        .get(),
    );
    const session = normalizeTotals(
      this.db
        .select({
          inputTokens: sumInput,
          outputTokens: sumOutput,
          costMicros: sumCost,
          calls: sumCalls,
        })
        .from(usageRecords)
        .where(eq(usageRecords.threadId, threadId))
        .get(),
    );
    const subagentRow = this.db
      .select({
        inputTokens: sql<number>`coalesce(sum(${runSubagents.inputTokens}), 0)`,
        outputTokens: sql<number>`coalesce(sum(${runSubagents.outputTokens}), 0)`,
      })
      .from(runSubagents)
      .innerJoin(runs, eq(runSubagents.runId, runs.id))
      .where(eq(runs.threadId, threadId))
      .get();
    const latestStep = this.db
      .select({ inputTokens: runSteps.inputTokens })
      .from(runSteps)
      .innerJoin(runs, eq(runSteps.runId, runs.id))
      .where(
        and(
          eq(runs.threadId, threadId),
          eq(runSteps.kind, "model"),
          isNull(runSteps.subagentIndex),
          isNotNull(runSteps.inputTokens),
        ),
      )
      .orderBy(desc(runSteps.id))
      .limit(1)
      .get();
    const contextWindow = DEFAULT_CONTEXT_WINDOW_TOKENS;
    const contextUsed = Math.max(0, Number(latestStep?.inputTokens ?? 0));
    const contextPercent =
      contextWindow > 0
        ? Math.min(100, (contextUsed / contextWindow) * 100)
        : 100;
    return {
      totalTokens: total.inputTokens + total.outputTokens,
      sessionTokens: session.inputTokens + session.outputTokens,
      subagentTokens:
        Number(subagentRow?.inputTokens ?? 0) +
        Number(subagentRow?.outputTokens ?? 0),
      contextUsed,
      contextWindow,
      contextPercent,
      contextAvailable: Math.max(0, contextWindow - contextUsed),
    };
  }

  getOverview(now: Date = this.clock()): UsageOverviewResponse {
    const budgetRow = this.getBudgetRow();
    const totals = this.totalsWhere(undefined);
    const todayTotals = this.totalsWhere(
      and(
        gte(usageRecords.createdAt, utcDayStart(now)),
        lt(usageRecords.createdAt, utcDayEnd(now)),
      ),
    );
    const monthTotals = this.totalsWhere(
      and(
        gte(usageRecords.createdAt, utcMonthStart(now)),
        lt(usageRecords.createdAt, utcMonthEnd(now)),
      ),
    );

    const dayExpr = sql<string>`strftime('%Y-%m-%d', ${usageRecords.createdAt} / 1000, 'unixepoch')`;
    const byDayRows = this.db
      .select({
        date: dayExpr,
        inputTokens: sumInput,
        outputTokens: sumOutput,
        costMicros: sumCost,
        calls: sumCalls,
      })
      .from(usageRecords)
      .groupBy(dayExpr)
      .orderBy(desc(dayExpr))
      .all();
    const byDay: UsageByDayDto[] = byDayRows.map((row) => ({
      date: row.date,
      ...toTotalsDto(normalizeTotals(row)),
    }));

    const byModelRows = this.db
      .select({
        provider: usageRecords.provider,
        model: usageRecords.model,
        inputTokens: sumInput,
        outputTokens: sumOutput,
        costMicros: sumCost,
        calls: sumCalls,
      })
      .from(usageRecords)
      .groupBy(usageRecords.provider, usageRecords.model)
      .all();
    const byModel: UsageByModelDto[] = byModelRows
      .map((row) => ({
        provider: row.provider,
        model: row.model,
        ...toTotalsDto(normalizeTotals(row)),
      }))
      .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);

    const byRoleRows = this.db
      .select({
        role: usageRecords.role,
        inputTokens: sumInput,
        outputTokens: sumOutput,
        costMicros: sumCost,
        calls: sumCalls,
      })
      .from(usageRecords)
      .groupBy(usageRecords.role)
      .all();
    const byRole: UsageByRoleDto[] = byRoleRows
      .map((row) => ({
        role: isUsageRole(row.role) ? row.role : ("reasoning" as const),
        ...toTotalsDto(normalizeTotals(row)),
      }))
      .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);

    const byThreadRows = this.db
      .select({
        threadId: usageRecords.threadId,
        inputTokens: sumInput,
        outputTokens: sumOutput,
        costMicros: sumCost,
        calls: sumCalls,
      })
      .from(usageRecords)
      .groupBy(usageRecords.threadId)
      .all();
    const threadTitles = new Map(
      this.db
        .select({ id: threads.id, title: threads.title })
        .from(threads)
        .all()
        .map((row) => [row.id, row.title]),
    );
    const byThread: UsageByThreadDto[] = byThreadRows
      .map((row) => ({
        threadId: row.threadId,
        threadTitle:
          row.threadId !== null ? (threadTitles.get(row.threadId) ?? null) : null,
        ...toTotalsDto(normalizeTotals(row)),
      }))
      .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);

    const byRoutineRows = this.db
      .select({
        routineId: usageRecords.routineId,
        inputTokens: sumInput,
        outputTokens: sumOutput,
        costMicros: sumCost,
        calls: sumCalls,
      })
      .from(usageRecords)
      .groupBy(usageRecords.routineId)
      .all();
    const byRoutine: UsageByRoutineDto[] = byRoutineRows
      .filter((row) => row.routineId !== null)
      .map((row) => ({
        routineId: row.routineId,
        ...toTotalsDto(normalizeTotals(row)),
      }))
      .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);

    const dailyLimitMicros = budgetRow.dailyBudgetMicros;
    const monthlyLimitMicros = budgetRow.monthlyBudgetMicros;

    return {
      budget: this.getBudgetSettings(),
      totals: toTotalsDto(totals),
      today: {
        date: utcDayKey(now),
        ...toTotalsDto(todayTotals),
        limitUsd: toUsd(dailyLimitMicros),
        ratio:
          dailyLimitMicros > 0
            ? todayTotals.costMicros / dailyLimitMicros
            : 1,
        exceeded: todayTotals.costMicros >= dailyLimitMicros,
      },
      month: {
        month: utcMonthKey(now),
        ...toTotalsDto(monthTotals),
        limitUsd: toUsd(monthlyLimitMicros),
        ratio:
          monthlyLimitMicros > 0
            ? monthTotals.costMicros / monthlyLimitMicros
            : 1,
        exceeded: monthTotals.costMicros >= monthlyLimitMicros,
      },
      byDay,
      byModel,
      byRole,
      byThread,
      byRoutine,
    };
  }
}
