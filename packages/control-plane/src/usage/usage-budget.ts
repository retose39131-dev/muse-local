import { and, eq, gte, lt, sql, type SQL } from "drizzle-orm";
import {
  DEFAULT_BUDGET_SETTINGS,
  type BudgetRelaxRequest,
  type BudgetSettingsDto,
  type BudgetSettingsUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { budgetSettings, runBudgetOverrides, runSteps, usageRecords } from "../db/schema.js";
import { AppError } from "../errors.js";
import {
  evaluateBudgetLimits,
  mergeBudgetLimits,
  resolveRelaxedOverride,
  type BudgetLimits,
  type BudgetRunEvaluation,
} from "./usage-budget-evaluator.js";
import { toMicros, toUsd, utcDayEnd, utcDayStart, utcMonthEnd, utcMonthStart } from "./usage-window.js";

export {
  evaluateBudgetLimits,
  mergeBudgetLimits,
  resolveRelaxedOverride,
  type BudgetExceededKind,
  type BudgetLimitCheck,
  type BudgetLimits,
  type BudgetRunEvaluation,
  type BudgetUsageSnapshot,
  type RunBudgetOverride,
} from "./usage-budget-evaluator.js";

type BudgetRow = typeof budgetSettings.$inferSelect;
type OverrideRow = typeof runBudgetOverrides.$inferSelect;

export interface UsageBudgetLedgerOptions {
  db: MuseDatabase;
  clock: () => Date;
  defaultMaxSteps?: number;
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
    const existing = this.db.select().from(budgetSettings).where(eq(budgetSettings.id, 1)).get();
    if (existing) return existing;
    const now = this.nowMs();
    this.db
      .insert(budgetSettings)
      .values({
        id: 1,
        maxStepsPerRun: this.defaultMaxSteps ?? DEFAULT_BUDGET_SETTINGS.maxStepsPerRun,
        maxCostPerRunMicros: toMicros(DEFAULT_BUDGET_SETTINGS.maxCostPerRunUsd),
        dailyBudgetMicros: toMicros(DEFAULT_BUDGET_SETTINGS.dailyBudgetUsd),
        monthlyBudgetMicros: toMicros(DEFAULT_BUDGET_SETTINGS.monthlyBudgetUsd),
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();
    const created = this.db.select().from(budgetSettings).where(eq(budgetSettings.id, 1)).get();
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
        updatedAt: this.nowMs(),
      })
      .where(eq(budgetSettings.id, 1))
      .run();
    return this.getBudgetSettings();
  }

  private totalsCost(where: SQL | undefined): number {
    const row = this.db.select({ costMicros: sumCost }).from(usageRecords).where(where).get();
    return Number(row?.costMicros ?? 0);
  }

  daySpendMicros(date: Date): number {
    return this.totalsCost(
      and(gte(usageRecords.createdAt, utcDayStart(date)), lt(usageRecords.createdAt, utcDayEnd(date))),
    );
  }

  monthSpendMicros(date: Date): number {
    return this.totalsCost(
      and(gte(usageRecords.createdAt, utcMonthStart(date)), lt(usageRecords.createdAt, utcMonthEnd(date))),
    );
  }

  countModelSteps(runId: string): number {
    const row = this.db
      .select({ count: sql<number>`count(*)` })
      .from(runSteps)
      .where(and(eq(runSteps.runId, runId), eq(runSteps.kind, "model"), eq(runSteps.status, "completed")))
      .get();
    return Number(row?.count ?? 0);
  }

  runCostMicros(runId: string): number {
    return this.totalsCost(eq(usageRecords.runId, runId));
  }

  private getOverride(runId: string): OverrideRow | undefined {
    return this.db.select().from(runBudgetOverrides).where(eq(runBudgetOverrides.runId, runId)).get();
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
    const nowMs = now.getTime();
    this.db
      .insert(runBudgetOverrides)
      .values({ runId, ...override, createdAt: nowMs, updatedAt: nowMs })
      .onConflictDoUpdate({
        target: runBudgetOverrides.runId,
        set: { ...override, updatedAt: nowMs },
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
