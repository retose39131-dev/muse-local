import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import {
  USAGE_ROLES,
  type UsageRecordDto,
  type UsageRole,
  type UsageTotalsDto,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import {
  runSteps,
  runSubagents,
  runs,
  usageRecords,
} from "../db/schema.js";

export type UsageRow = typeof usageRecords.$inferSelect;

export const usageSumInput = sql<number>`coalesce(sum(${usageRecords.inputTokens}), 0)`;
export const usageSumOutput = sql<number>`coalesce(sum(${usageRecords.outputTokens}), 0)`;
export const usageSumCost = sql<number>`coalesce(sum(${usageRecords.costMicros}), 0)`;
export const usageSumCalls = sql<number>`count(*)`;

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

export interface MicrosTotals {
  inputTokens: number;
  outputTokens: number;
  costMicros: number;
  calls: number;
}

export interface TotalsInputRow {
  inputTokens?: number | string | null;
  outputTokens?: number | string | null;
  costMicros?: number | string | null;
  calls?: number | string | null;
}

export function toMicros(usd: number): number {
  return Math.round(usd * 1_000_000);
}

export function toUsd(micros: number): number {
  return micros / 1_000_000;
}

export function formatUsdMicros(micros: number): string {
  return `$${toUsd(micros).toFixed(6)}`;
}

export function utcDayStart(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function utcDayEnd(date: Date): number {
  return (
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() + 1,
    )
  );
}

export function utcMonthStart(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

export function utcMonthEnd(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

export function utcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function utcMonthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

export function isUsageRole(value: string): value is UsageRole {
  return (USAGE_ROLES as readonly string[]).includes(value);
}

export function normalizeTotals(
  row: TotalsInputRow | undefined,
): MicrosTotals {
  return {
    inputTokens: Number(row?.inputTokens ?? 0),
    outputTokens: Number(row?.outputTokens ?? 0),
    costMicros: Number(row?.costMicros ?? 0),
    calls: Number(row?.calls ?? 0),
  };
}

export function toTotalsDto(totals: MicrosTotals): UsageTotalsDto {
  return {
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    costUsd: toUsd(totals.costMicros),
    calls: totals.calls,
  };
}

export function toRecordDto(row: UsageRow): UsageRecordDto {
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

export function buildThreadTokenStatus(
  db: MuseDatabase,
  threadId: string,
): ThreadTokenStatus {
  const total = normalizeTotals(
    db
      .select({
        inputTokens: usageSumInput,
        outputTokens: usageSumOutput,
        costMicros: usageSumCost,
        calls: usageSumCalls,
      })
      .from(usageRecords)
      .get(),
  );
  const session = normalizeTotals(
    db
      .select({
        inputTokens: usageSumInput,
        outputTokens: usageSumOutput,
        costMicros: usageSumCost,
        calls: usageSumCalls,
      })
      .from(usageRecords)
      .where(eq(usageRecords.threadId, threadId))
      .get(),
  );
  const subagentRow = db
    .select({
      inputTokens: sql<number>`coalesce(sum(${runSubagents.inputTokens}), 0)`,
      outputTokens: sql<number>`coalesce(sum(${runSubagents.outputTokens}), 0)`,
    })
    .from(runSubagents)
    .innerJoin(runs, eq(runSubagents.runId, runs.id))
    .where(eq(runs.threadId, threadId))
    .get();
  const latestStep = db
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
