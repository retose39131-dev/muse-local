import { and, eq, gte, lt, sql, type SQL } from "drizzle-orm";
import {
  DEFAULT_BUDGET_SETTINGS,
  type BudgetRelaxRequest,
  type BudgetSettingsDto,
  type BudgetSettingsUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import {
  budgetSettings,
  runBudgetOverrides,
  runSteps,
  usageRecords,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import {
  formatUsdMicros,
  toMicros,
  toUsd,
  utcDayEnd,
  utcDayStart,
  utcMonthEnd,
  utcMonthStart,
} from "./usage-window.js";

type BudgetRow = typeof budgetSettings.$inferSelect;
type OverrideRow = typeof runBudgetOverrides.$inferSelect;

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

export interface BudgetLimits {
  maxStepsPerRun: number;
  maxCostPerRunMicros: number;
  dailyBudgetMicros: number;
  monthlyBudgetMicros: number;
}

export interface RunBudgetOverride {
  maxSteps: number | null;
  maxCostMicros: number | null;
  dailyBudgetMicros: number | null;
  monthlyBudgetMicros: number | null;
}

export interface BudgetUsageSnapshot {
  steps: number;
  runCostMicros: number;
  dailySpendMicros: number;
  monthlySpendMicros: number;
}

export interface UsageBudgetLedgerOptions {
  db: MuseDatabase;
  clock: () => Date;
  defaultMaxSteps?: number;
}

export function mergeBudgetLimits(
  base: BudgetLimits,
  override: RunBudgetOverride | undefined,
): BudgetLimits {
  return {
    maxStepsPerRun: override?.maxSteps ?? base.maxStepsPerRun,
    maxCostPerRunMicros: override?.maxCostMicros ?? base.maxCostPerRunMicros,
    dailyBudgetMicros: override?.dailyBudgetMicros ?? base.dailyBudgetMicros,
    monthlyBudgetMicros:
      override?.monthlyBudgetMicros ?? base.monthlyBudgetMicros,
  };
}

function limitCheck(current: number, limit: number): BudgetLimitCheck {
  return { current, limit, exceeded: current >= limit };
}

export function evaluateBudgetLimits(
  limits: BudgetLimits,
  usage: BudgetUsageSnapshot,
): BudgetRunEvaluation {
  const steps = limitCheck(usage.steps, limits.maxStepsPerRun);
  const runCost = limitCheck(
    usage.runCostMicros,
    limits.maxCostPerRunMicros,
  );
  const daily = limitCheck(
    usage.dailySpendMicros,
    limits.dailyBudgetMicros,
  );
  const monthly = limitCheck(
    usage.monthlySpendMicros,
    limits.monthlyBudgetMicros,
  );

  let kind: BudgetExceededKind | null = null;
  let message: string | null = null;
  if (steps.exceeded) {
    kind = "max_steps";
    message = `Per-Run step limit reached (${usage.steps}/${limits.maxStepsPerRun} reasoning steps). Temporarily raise the limit to continue.`;
  } else if (runCost.exceeded) {
    kind = "max_cost_run";
    message = `Per-Run cost limit reached (${formatUsdMicros(usage.runCostMicros)} of ${formatUsdMicros(limits.maxCostPerRunMicros)}). Temporarily raise the limit to continue.`;
  } else if (daily.exceeded) {
    kind = "daily_budget";
    message = `Daily budget limit reached (${formatUsdMicros(usage.dailySpendMicros)} of ${formatUsdMicros(limits.dailyBudgetMicros)}). Temporarily raise the limit to continue.`;
  } else if (monthly.exceeded) {
    kind = "monthly_budget";
    message = `Monthly budget limit reached (${formatUsdMicros(usage.monthlySpendMicros)} of ${formatUsdMicros(limits.monthlyBudgetMicros)}). Temporarily raise the limit to continue.`;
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

export function resolveRelaxedOverride(
  existing: RunBudgetOverride | undefined,
  evaluation: BudgetRunEvaluation,
  request: BudgetRelaxRequest,
): RunBudgetOverride {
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

  return {
    maxSteps,
    maxCostMicros,
    dailyBudgetMicros,
    monthlyBudgetMicros,
  };
}

const sumCost = sql<number>`coalesce(sum(${usageRecords.costMicros}), 0)`;

/**
 * Budget ledger: owns persistent budget settings, per-Run spend/step reads,
 * temporary per-Run overrides, and the hard-limit verdict surface used by
 * UsageService and the orchestrator.
 */
export class UsageBudgetLedger {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly defaultMaxSteps?: number;

  constructor(options: UsageBudgetLedgerOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.defaultMaxSteps = options.defaultMaxSteps;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  getBudgetRow(): BudgetRow {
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

  getLimits(): BudgetLimits {
    const row = this.getBudgetRow();
    return {
      maxStepsPerRun: row.maxStepsPerRun,
      maxCostPerRunMicros: row.maxCostPerRunMicros,
      dailyBudgetMicros: row.dailyBudgetMicros,
      monthlyBudgetMicros: row.monthlyBudgetMicros,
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

  private totalsCost(where: SQL | undefined): number {
    const row = this.db
      .select({ costMicros: sumCost })
      .from(usageRecords)
      .where(where)
      .get();
    return Number(row?.costMicros ?? 0);
  }

  daySpendMicros(date: Date): number {
    return this.totalsCost(
      and(
        gte(usageRecords.createdAt, utcDayStart(date)),
        lt(usageRecords.createdAt, utcDayEnd(date)),
      ),
    );
  }

  monthSpendMicros(date: Date): number {
    return this.totalsCost(
      and(
        gte(usageRecords.createdAt, utcMonthStart(date)),
        lt(usageRecords.createdAt, utcMonthEnd(date)),
      ),
    );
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
    return this.totalsCost(eq(usageRecords.runId, runId));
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
    const limits = mergeBudgetLimits(this.getLimits(), override);
    return evaluateBudgetLimits(limits, {
      steps: this.countModelSteps(runId),
      runCostMicros: this.runCostMicros(runId),
      dailySpendMicros: this.daySpendMicros(now),
      monthlySpendMicros: this.monthSpendMicros(now),
    });
  }

  evaluateRunBudget(
    runId: string,
    now: Date = this.clock(),
  ): BudgetRunEvaluation {
    return this.evaluateWithOverride(runId, this.getOverride(runId), now);
  }

  isOverGlobalBudget(now: Date = this.clock()): boolean {
    const budget = this.getBudgetRow();
    return (
      this.daySpendMicros(now) >= budget.dailyBudgetMicros ||
      this.monthSpendMicros(now) >= budget.monthlyBudgetMicros
    );
  }

  relaxRunBudget(
    runId: string,
    request: BudgetRelaxRequest,
    now: Date = this.clock(),
  ): void {
    const existing = this.getOverride(runId);
    const evaluation = this.evaluateWithOverride(runId, existing, now);
    const override = resolveRelaxedOverride(existing, evaluation, request);
    this.db
      .insert(runBudgetOverrides)
      .values({
        runId,
        ...override,
        createdAt: now.getTime(),
        updatedAt: now.getTime(),
      })
      .onConflictDoUpdate({
        target: runBudgetOverrides.runId,
        set: {
          ...override,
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
  }
}
