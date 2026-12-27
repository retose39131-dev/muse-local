import { and, desc, eq, gte, lt, sql, type SQL } from "drizzle-orm";
import {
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
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { threads, usageRecords } from "../db/schema.js";
import { AppError } from "../errors.js";
import {
  UsageBudgetLedger,
  type BudgetRunEvaluation,
} from "./usage-budget.js";
import {
  buildThreadTokenStatus,
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  isUsageRole,
  normalizeTotals,
  toRecordDto,
  toTotalsDto,
  toUsd,
  usageSumCalls as sumCalls,
  usageSumCost as sumCost,
  usageSumInput as sumInput,
  usageSumOutput as sumOutput,
  utcDayEnd,
  utcDayKey,
  utcDayStart,
  utcMonthEnd,
  utcMonthKey,
  utcMonthStart,
  type ThreadTokenStatus,
} from "./usage-window.js";

export type {
  BudgetExceededKind,
  BudgetLimitCheck,
  BudgetRunEvaluation,
} from "./usage-budget.js";
export { DEFAULT_CONTEXT_WINDOW_TOKENS };
export type { ThreadTokenStatus } from "./usage-window.js";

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

/**
 * Control Plane-owned metering and budget authority. Every cloud model call is
 * recorded here and every Run step asks this service for a hard-limit verdict
 * before contacting a provider, so Sandbox code can never bypass or edit spend
 * ceilings.
 */
export class UsageService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly budget: UsageBudgetLedger;

  constructor(options: UsageServiceOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.budget = new UsageBudgetLedger(options);
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  getBudgetSettings(): BudgetSettingsDto {
    return this.budget.getBudgetSettings();
  }

  updateBudgetSettings(
    request: BudgetSettingsUpdateRequest,
  ): BudgetSettingsDto {
    return this.budget.updateBudgetSettings(request);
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

  private totalsWhere(where: SQL | undefined) {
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

  countModelSteps(runId: string): number {
    return this.budget.countModelSteps(runId);
  }

  runCostMicros(runId: string): number {
    return this.budget.runCostMicros(runId);
  }

  evaluateRunBudget(
    runId: string,
    now: Date = this.clock(),
  ): BudgetRunEvaluation {
    return this.budget.evaluateRunBudget(runId, now);
  }

  /**
   * Global guardrail for background model work that is not tied to a specific
   * Run step (for example Memory distillation).
   */
  isOverGlobalBudget(now: Date = this.clock()): boolean {
    return this.budget.isOverGlobalBudget(now);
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
    this.budget.relaxRunBudget(runId, request, now);
    return this.budget.getBudgetSettings();
  }

  getThreadTokenStatus(threadId: string): ThreadTokenStatus {
    return buildThreadTokenStatus(this.db, threadId);
  }

  getOverview(now: Date = this.clock()): UsageOverviewResponse {
    const limits = this.budget.getLimits();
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
    const byDay: UsageByDayDto[] = this.db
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
      .all()
      .map((row) => ({
        date: row.date,
        ...toTotalsDto(normalizeTotals(row)),
      }));

    const byModel: UsageByModelDto[] = this.db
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
      .all()
      .map((row) => ({
        provider: row.provider,
        model: row.model,
        ...toTotalsDto(normalizeTotals(row)),
      }))
      .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);

    const byRole: UsageByRoleDto[] = this.db
      .select({
        role: usageRecords.role,
        inputTokens: sumInput,
        outputTokens: sumOutput,
        costMicros: sumCost,
        calls: sumCalls,
      })
      .from(usageRecords)
      .groupBy(usageRecords.role)
      .all()
      .map((row) => ({
        role: isUsageRole(row.role) ? row.role : ("reasoning" as const),
        ...toTotalsDto(normalizeTotals(row)),
      }))
      .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);

    const threadTitles = new Map(
      this.db
        .select({ id: threads.id, title: threads.title })
        .from(threads)
        .all()
        .map((row) => [row.id, row.title]),
    );
    const byThread: UsageByThreadDto[] = this.db
      .select({
        threadId: usageRecords.threadId,
        inputTokens: sumInput,
        outputTokens: sumOutput,
        costMicros: sumCost,
        calls: sumCalls,
      })
      .from(usageRecords)
      .groupBy(usageRecords.threadId)
      .all()
      .map((row) => ({
        threadId: row.threadId,
        threadTitle:
          row.threadId !== null ? (threadTitles.get(row.threadId) ?? null) : null,
        ...toTotalsDto(normalizeTotals(row)),
      }))
      .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);

    const byRoutine: UsageByRoutineDto[] = this.db
      .select({
        routineId: usageRecords.routineId,
        inputTokens: sumInput,
        outputTokens: sumOutput,
        costMicros: sumCost,
        calls: sumCalls,
      })
      .from(usageRecords)
      .groupBy(usageRecords.routineId)
      .all()
      .filter((row) => row.routineId !== null)
      .map((row) => ({
        routineId: row.routineId,
        ...toTotalsDto(normalizeTotals(row)),
      }))
      .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);

    const dailyLimitMicros = limits.dailyBudgetMicros;
    const monthlyLimitMicros = limits.monthlyBudgetMicros;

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
