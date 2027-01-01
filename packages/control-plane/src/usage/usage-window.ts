import { sql } from "drizzle-orm";
import {
  USAGE_ROLES,
  type UsageRecordDto,
  type UsageRole,
  type UsageTotalsDto,
} from "@muse/shared";
import { usageRecords } from "../db/schema.js";
import type { MicrosTotals } from "./usage-totals.js";

export {
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  normalizeTotals,
} from "./usage-totals.js";
export type { MicrosTotals, TotalsInputRow } from "./usage-totals.js";
export {
  buildThreadTokenStatus,
  estimateFallbackContextTokens,
} from "./thread-token-status.js";
export type { ThreadTokenStatus } from "./thread-token-status.js";

export type UsageRow = typeof usageRecords.$inferSelect;

export const usageSumInput = sql<number>`coalesce(sum(${usageRecords.inputTokens}), 0)`;
export const usageSumOutput = sql<number>`coalesce(sum(${usageRecords.outputTokens}), 0)`;
export const usageSumCost = sql<number>`coalesce(sum(${usageRecords.costMicros}), 0)`;
export const usageSumCalls = sql<number>`count(*)`;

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
  return Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate() + 1,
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
