import { asc, eq, sql } from "drizzle-orm";
import type { MuseDatabase } from "../db/client.js";
import { runSteps } from "../db/schema.js";
import type { RealtimeHub } from "../realtime/hub.js";
import { resolveStepIconKind } from "./presentation.js";
import {
  toStepDto,
  type InsertRunStepInput,
  type RunRow,
  type RunStepRow,
  type UpdateRunStepPatch,
} from "./run-model.js";

export interface RunStepLedgerOptions {
  db: MuseDatabase;
  realtime: RealtimeHub;
  getRunRow: (runId: string) => RunRow | undefined;
}

export class RunStepLedger {
  private readonly db: MuseDatabase;
  private readonly realtime: RealtimeHub;
  private readonly getRunRow: (runId: string) => RunRow | undefined;
  private readonly stepIndexAllocators = new Map<string, number>();

  constructor(options: RunStepLedgerOptions) {
    this.db = options.db;
    this.realtime = options.realtime;
    this.getRunRow = options.getRunRow;
  }

  list(runId: string): RunStepRow[] {
    return this.db
      .select()
      .from(runSteps)
      .where(eq(runSteps.runId, runId))
      .orderBy(asc(runSteps.stepIndex), asc(runSteps.id))
      .all();
  }

  private dbNextStepIndex(runId: string): number {
    const row = this.db
      .select({ max: sql<number>`coalesce(max(${runSteps.stepIndex}), -1)` })
      .from(runSteps)
      .where(eq(runSteps.runId, runId))
      .get();
    return Number(row?.max ?? -1) + 1;
  }

  peekNextStepIndex(runId: string): number {
    const dbNext = this.dbNextStepIndex(runId);
    const reserved = this.stepIndexAllocators.get(runId) ?? 0;
    return Math.max(dbNext, reserved);
  }

  /**
   * Synchronously reserves the next monotonically increasing step index for a
   * Run. Concurrent Sub-agents share this allocator so interleaved step
   * inserts can never duplicate or regress step order.
   */
  private allocateStepIndex(runId: string): number {
    const next = this.peekNextStepIndex(runId);
    this.stepIndexAllocators.set(runId, next + 1);
    return next;
  }

  insert(input: InsertRunStepInput): RunStepRow {
    const stepIndex = this.allocateStepIndex(input.runId);
    return this.db
      .insert(runSteps)
      .values({
        runId: input.runId,
        stepIndex,
        kind: input.kind,
        status: input.status,
        provider: input.provider,
        model: input.model,
        toolName: input.toolName ?? null,
        inputTokens: input.inputTokens ?? null,
        outputTokens: input.outputTokens ?? null,
        detail: input.detail,
        output: input.output ?? null,
        error: input.error ?? null,
        subagentIndex: input.subagentIndex ?? null,
        subagentLabel: input.subagentLabel ?? null,
        iconKind:
          input.iconKind ??
          resolveStepIconKind(input.kind, input.toolName ?? null),
        startedAt: input.startedAt,
        completedAt: input.completedAt ?? null,
      })
      .returning()
      .get();
  }

  update(stepId: number, patch: UpdateRunStepPatch): RunStepRow | null {
    this.db
      .update(runSteps)
      .set(patch)
      .where(eq(runSteps.id, stepId))
      .run();
    return (
      this.db.select().from(runSteps).where(eq(runSteps.id, stepId)).get() ??
      null
    );
  }

  emit(step: RunStepRow): void {
    const row = this.getRunRow(step.runId);
    if (!row) return;
    this.realtime.broadcast({
      type: "run.step",
      threadId: row.threadId,
      runId: step.runId,
      step: toStepDto(step),
    });
  }

  clear(runId: string): void {
    this.stepIndexAllocators.delete(runId);
  }
}
