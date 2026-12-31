import { and, desc, eq, gt, isNotNull, isNull, or, sql } from "drizzle-orm";
import {
  USAGE_ROLES,
  type UsageRecordDto,
  type UsageRole,
  type UsageTotalsDto,
} from "@muse/shared";
import {
  CHARS_PER_TOKEN,
  COMPACTION_SUMMARY_PREFIX,
  getThreadClearBoundary,
  runAfterBoundarySql,
} from "../chat/thread-clear-boundary.js";
import type { MuseDatabase } from "../db/client.js";
import {
  messages,
  runSteps,
  runSubagents,
  runs,
  threadContextState,
  usageRecords,
} from "../db/schema.js";

const usageTotalsSelect = {
  inputTokens: sql<number>`coalesce(sum(${usageRecords.inputTokens}), 0)`,
  outputTokens: sql<number>`coalesce(sum(${usageRecords.outputTokens}), 0)`,
  costMicros: sql<number>`coalesce(sum(${usageRecords.costMicros}), 0)`,
  calls: sql<number>`count(*)`,
};

export type UsageRow = typeof usageRecords.$inferSelect;

export const usageSumInput = sql<number>`coalesce(sum(${usageRecords.inputTokens}), 0)`;
export const usageSumOutput = sql<number>`coalesce(sum(${usageRecords.outputTokens}), 0)`;
export const usageSumCost = sql<number>`coalesce(sum(${usageRecords.costMicros}), 0)`;
export const usageSumCalls = sql<number>`count(*)`;

export const DEFAULT_CONTEXT_WINDOW_TOKENS = 200_000;

export interface ThreadTokenStatus {
  totalTokens: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  sessionTokens: number;
  sessionMainInputTokens: number;
  sessionMainOutputTokens: number;
  subagentTokens: number;
  subagentInputTokens: number;
  subagentOutputTokens: number;
  sessionAggregateInputTokens: number;
  sessionAggregateOutputTokens: number;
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

function estimateFallbackContextTokens(
  db: MuseDatabase,
  threadId: string,
  boundaryId: number,
  summary: string | null,
): number {
  let chars = 0;
  const trimmedSummary = summary?.trim() ?? "";
  if (trimmedSummary.length > 0) {
    chars += `${COMPACTION_SUMMARY_PREFIX}${trimmedSummary}`.length;
  }
  const rows = db
    .select({
      content: messages.content,
      toolCalls: messages.toolCalls,
      toolName: messages.toolName,
      toolCallId: messages.toolCallId,
    })
    .from(messages)
    .where(
      and(
        eq(messages.threadId, threadId),
        gt(messages.id, boundaryId),
        isNull(messages.command),
      ),
    )
    .all();
  for (const row of rows) {
    chars +=
      row.content.length +
      (row.toolCalls?.length ?? 0) +
      (row.toolName?.length ?? 0) +
      (row.toolCallId?.length ?? 0);
  }
  return chars > 0 ? Math.ceil(chars / CHARS_PER_TOKEN) : 0;
}

export function buildThreadTokenStatus(
  db: MuseDatabase,
  threadId: string,
): ThreadTokenStatus {
  const contextState = db
    .select({
      clearedAfterMessageId: threadContextState.clearedAfterMessageId,
      summary: threadContextState.summary,
      summaryThroughMessageId: threadContextState.summaryThroughMessageId,
      updatedAt: threadContextState.updatedAt,
    })
    .from(threadContextState)
    .where(eq(threadContextState.threadId, threadId))
    .get();
  const clearBoundary = getThreadClearBoundary(db, threadId);

  const total = normalizeTotals(
    db.select(usageTotalsSelect).from(usageRecords).get(),
  );

  const session = normalizeTotals(
    clearBoundary
      ? db
          .select(usageTotalsSelect)
          .from(usageRecords)
          .leftJoin(runs, eq(usageRecords.runId, runs.id))
          .where(
            and(
              eq(usageRecords.threadId, threadId),
              or(
                and(
                  isNotNull(usageRecords.runId),
                  runAfterBoundarySql(
                    clearBoundary.clearedAfterMessageId,
                    clearBoundary.clearedAt,
                  ),
                ),
                and(
                  isNull(usageRecords.runId),
                  gt(usageRecords.createdAt, clearBoundary.clearedAt),
                ),
              ),
            ),
          )
          .get()
      : db
          .select(usageTotalsSelect)
          .from(usageRecords)
          .where(eq(usageRecords.threadId, threadId))
          .get(),
  );

  const subagentBoundaryFilter = clearBoundary
    ? and(
        eq(runs.threadId, threadId),
        runAfterBoundarySql(
          clearBoundary.clearedAfterMessageId,
          clearBoundary.clearedAt,
        ),
      )
    : eq(runs.threadId, threadId);

  const fgSubagentRow = db
    .select({
      inputTokens: sql<number>`coalesce(sum(${runSubagents.inputTokens}), 0)`,
      outputTokens: sql<number>`coalesce(sum(${runSubagents.outputTokens}), 0)`,
    })
    .from(runSubagents)
    .innerJoin(runs, eq(runSubagents.runId, runs.id))
    .where(and(subagentBoundaryFilter, sql`${runs.runKind} != 'subagent'`))
    .get();

  const bgSubagentTableRow = db
    .select({
      inputTokens: sql<number>`coalesce(sum(${runSubagents.inputTokens}), 0)`,
      outputTokens: sql<number>`coalesce(sum(${runSubagents.outputTokens}), 0)`,
    })
    .from(runSubagents)
    .innerJoin(runs, eq(runSubagents.runId, runs.id))
    .where(and(subagentBoundaryFilter, eq(runs.runKind, "subagent")))
    .get();

  const bgSubagentUsageRow = db
    .select({
      inputTokens: sql<number>`coalesce(sum(${usageRecords.inputTokens}), 0)`,
      outputTokens: sql<number>`coalesce(sum(${usageRecords.outputTokens}), 0)`,
    })
    .from(usageRecords)
    .innerJoin(runs, eq(usageRecords.runId, runs.id))
    .where(
      and(
        eq(usageRecords.threadId, threadId),
        eq(runs.runKind, "subagent"),
        ...(clearBoundary
          ? [
              runAfterBoundarySql(
                clearBoundary.clearedAfterMessageId,
                clearBoundary.clearedAt,
              ),
            ]
          : []),
      ),
    )
    .get();

  const summaryThroughMessageId = contextState?.summaryThroughMessageId ?? 0;
  const clearedId = clearBoundary?.clearedAfterMessageId ?? 0;
  const contextBoundaryId = Math.max(clearedId, summaryThroughMessageId);
  const contextBoundaryAt = contextState?.updatedAt ?? 0;
  const isCompactionBoundary = summaryThroughMessageId > clearedId;

  const latestStepConditions = [
    eq(runs.threadId, threadId),
    eq(runSteps.kind, "model"),
    isNull(runSteps.subagentIndex),
    isNotNull(runSteps.inputTokens),
  ];
  if (contextBoundaryId > 0) {
    if (isCompactionBoundary) {
      latestStepConditions.push(
        runAfterBoundarySql(contextBoundaryId, contextBoundaryAt),
        sql`coalesce(${runSteps.completedAt}, ${runSteps.startedAt}) >= ${contextBoundaryAt}`,
      );
    } else {
      latestStepConditions.push(
        runAfterBoundarySql(
          contextBoundaryId,
          clearBoundary?.clearedAt ?? contextBoundaryAt,
        ),
      );
    }
  }
  const latestStep = db
    .select({ inputTokens: runSteps.inputTokens })
    .from(runSteps)
    .innerJoin(runs, eq(runSteps.runId, runs.id))
    .where(and(...latestStepConditions))
    .orderBy(desc(runSteps.id))
    .limit(1)
    .get();

  const contextWindow = DEFAULT_CONTEXT_WINDOW_TOKENS;
  const contextUsed = latestStep
    ? Math.max(0, Number(latestStep.inputTokens ?? 0))
    : contextBoundaryId > 0
      ? estimateFallbackContextTokens(
          db,
          threadId,
          contextBoundaryId,
          contextState?.summary ?? null,
        )
      : 0;
  const contextPercent =
    contextWindow > 0
      ? Math.min(100, (contextUsed / contextWindow) * 100)
      : 100;
  const fgSubagentInput = Number(fgSubagentRow?.inputTokens ?? 0);
  const fgSubagentOutput = Number(fgSubagentRow?.outputTokens ?? 0);
  const bgSubagentInput = Math.max(
    Number(bgSubagentTableRow?.inputTokens ?? 0),
    Number(bgSubagentUsageRow?.inputTokens ?? 0),
  );
  const bgSubagentOutput = Math.max(
    Number(bgSubagentTableRow?.outputTokens ?? 0),
    Number(bgSubagentUsageRow?.outputTokens ?? 0),
  );
  const subagentInputTokens = fgSubagentInput + bgSubagentInput;
  const subagentOutputTokens = fgSubagentOutput + bgSubagentOutput;
  const sessionMainInputTokens = Math.max(
    0,
    session.inputTokens - subagentInputTokens,
  );
  const sessionMainOutputTokens = Math.max(
    0,
    session.outputTokens - subagentOutputTokens,
  );
  const sessionAggregateInputTokens =
    sessionMainInputTokens + subagentInputTokens;
  const sessionAggregateOutputTokens =
    sessionMainOutputTokens + subagentOutputTokens;
  return {
    totalTokens: total.inputTokens + total.outputTokens,
    totalInputTokens: total.inputTokens,
    totalOutputTokens: total.outputTokens,
    sessionTokens: session.inputTokens + session.outputTokens,
    sessionMainInputTokens,
    sessionMainOutputTokens,
    subagentTokens: subagentInputTokens + subagentOutputTokens,
    subagentInputTokens,
    subagentOutputTokens,
    sessionAggregateInputTokens,
    sessionAggregateOutputTokens,
    contextUsed,
    contextWindow,
    contextPercent,
    contextAvailable: Math.max(0, contextWindow - contextUsed),
  };
}
