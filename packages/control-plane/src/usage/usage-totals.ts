import { sql } from "drizzle-orm";
import { usageRecords } from "../db/schema.js";

export const usageTotalsSelect = {
  inputTokens: sql<number>`coalesce(sum(${usageRecords.inputTokens}), 0)`,
  outputTokens: sql<number>`coalesce(sum(${usageRecords.outputTokens}), 0)`,
  costMicros: sql<number>`coalesce(sum(${usageRecords.costMicros}), 0)`,
  calls: sql<number>`count(*)`,
};

export const DEFAULT_CONTEXT_WINDOW_TOKENS = 200_000;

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
