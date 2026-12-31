import { desc, eq } from "drizzle-orm";
import {
  type SelfImprovementRunDto,
  type SelfImprovementSettingsDto,
  type SelfImprovementSettingsUpdateRequest,
  type SelfImprovementTaskKind,
  type SelfImprovementTrigger,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { selfImprovementRuns, selfImprovementSettings } from "../db/schema.js";
import {
  enabledTasksFromSettings,
  newRunId,
  toRunDto,
  toSettingsDto,
  type RunRow,
  type SettingsRow,
} from "./dto.js";
import { computeNextRunAt, computeUpdatedNextRunAt } from "./schedule.js";

const INTERRUPTED_ERROR_MESSAGE = "Interrupted by Control Plane restart";

export class SelfImprovementStore {
  constructor(
    private readonly db: MuseDatabase,
    private readonly defaultIntervalMinutes: number,
  ) {}

  private selectSettingsRow(): SettingsRow | undefined {
    return this.db
      .select()
      .from(selfImprovementSettings)
      .where(eq(selfImprovementSettings.id, 1))
      .get();
  }

  private ensureSettingsRow(nowMs: number): SettingsRow {
    const existing = this.selectSettingsRow();
    if (existing) {
      if (existing.enabled && existing.nextRunAt === null) {
        const nextRunAt = computeNextRunAt(nowMs, existing.intervalMinutes);
        this.db
          .update(selfImprovementSettings)
          .set({ nextRunAt, updatedAt: nowMs })
          .where(eq(selfImprovementSettings.id, 1))
          .run();
        return { ...existing, nextRunAt, updatedAt: nowMs };
      }
      return existing;
    }

    const nextRunAt = computeNextRunAt(nowMs, this.defaultIntervalMinutes);
    this.db
      .insert(selfImprovementSettings)
      .values({
        id: 1,
        enabled: true,
        intervalMinutes: this.defaultIntervalMinutes,
        memoryConsolidationEnabled: true,
        peopleDossiersEnabled: true,
        feedIdeasCurationEnabled: true,
        skillReviewEnabled: true,
        lastRunAt: null,
        nextRunAt,
        updatedAt: nowMs,
      })
      .onConflictDoNothing()
      .run();
    const created = this.selectSettingsRow();
    if (!created) throw new Error("Unable to initialize self-improvement settings");
    return created;
  }

  private advanceSchedule(completedAtMs: number): void {
    const current = this.ensureSettingsRow(completedAtMs);
    const nextRunAt = current.enabled
      ? computeNextRunAt(completedAtMs, current.intervalMinutes)
      : null;
    this.db
      .update(selfImprovementSettings)
      .set({ lastRunAt: completedAtMs, nextRunAt, updatedAt: completedAtMs })
      .where(eq(selfImprovementSettings.id, 1))
      .run();
  }

  getSettings(nowMs: number): SelfImprovementSettingsDto {
    return toSettingsDto(this.ensureSettingsRow(nowMs));
  }

  enabledTasks(nowMs: number): SelfImprovementTaskKind[] {
    return enabledTasksFromSettings(this.ensureSettingsRow(nowMs));
  }

  updateSettings(
    data: SelfImprovementSettingsUpdateRequest,
    nowMs: number,
  ): SelfImprovementSettingsDto {
    const current = this.ensureSettingsRow(nowMs);
    const nextEnabled = data.enabled ?? current.enabled;
    const nextInterval = data.intervalMinutes ?? current.intervalMinutes;
    const nextRunAt = computeUpdatedNextRunAt({
      nowMs,
      currentEnabled: current.enabled,
      currentIntervalMinutes: current.intervalMinutes,
      currentNextRunAt: current.nextRunAt,
      nextEnabled,
      nextIntervalMinutes: nextInterval,
    });
    const nextValues = {
      enabled: nextEnabled,
      intervalMinutes: nextInterval,
      memoryConsolidationEnabled:
        data.memoryConsolidationEnabled ?? current.memoryConsolidationEnabled,
      peopleDossiersEnabled:
        data.peopleDossiersEnabled ?? current.peopleDossiersEnabled,
      feedIdeasCurationEnabled:
        data.feedIdeasCurationEnabled ?? current.feedIdeasCurationEnabled,
      skillReviewEnabled: data.skillReviewEnabled ?? current.skillReviewEnabled,
      lastRunAt: current.lastRunAt,
      nextRunAt,
      updatedAt: nowMs,
    };
    this.db
      .insert(selfImprovementSettings)
      .values({ id: 1, ...nextValues })
      .onConflictDoUpdate({ target: selfImprovementSettings.id, set: nextValues })
      .run();
    return toSettingsDto(this.ensureSettingsRow(nowMs));
  }

  listRuns(limit: number): SelfImprovementRunDto[] {
    const bounded = Math.min(200, Math.max(1, Math.trunc(limit || 30)));
    return this.db
      .select()
      .from(selfImprovementRuns)
      .orderBy(desc(selfImprovementRuns.startedAt), desc(selfImprovementRuns.id))
      .limit(bounded)
      .all()
      .map(toRunDto);
  }

  getRun(id: string): SelfImprovementRunDto | null {
    const row = this.db
      .select()
      .from(selfImprovementRuns)
      .where(eq(selfImprovementRuns.id, id))
      .get();
    return row ? toRunDto(row) : null;
  }

  insertRunningRun(
    id: string,
    trigger: SelfImprovementTrigger,
    tasks: readonly SelfImprovementTaskKind[],
    startedAtMs: number,
  ): void {
    this.db
      .insert(selfImprovementRuns)
      .values({
        id,
        trigger,
        tasksJson: JSON.stringify(tasks),
        status: "running",
        summary: null,
        detailsJson: "{}",
        error: null,
        startedAt: startedAtMs,
        completedAt: null,
      })
      .run();
  }

  finalizeRun(
    id: string,
    status: "completed" | "failed",
    summary: string,
    details: Record<string, unknown>,
    error: string | null,
    completedAtMs: number,
  ): SelfImprovementRunDto | null {
    const updated = this.db
      .update(selfImprovementRuns)
      .set({
        status,
        summary,
        detailsJson: JSON.stringify(details),
        error,
        completedAt: completedAtMs,
      })
      .where(eq(selfImprovementRuns.id, id))
      .returning()
      .get();
    if (!updated) return null;
    this.advanceSchedule(completedAtMs);
    return toRunDto(updated);
  }

  recordSkippedRun(
    trigger: SelfImprovementTrigger,
    nowMs: number,
    summary: string,
    reason: string,
    shouldAdvanceSchedule: boolean,
  ): SelfImprovementRunDto {
    const row = this.db
      .insert(selfImprovementRuns)
      .values({
        id: newRunId(),
        trigger,
        tasksJson: "[]",
        status: "skipped",
        summary,
        detailsJson: JSON.stringify({ skippedReason: reason }),
        error: null,
        startedAt: nowMs,
        completedAt: nowMs,
      })
      .returning()
      .get();
    if (shouldAdvanceSchedule) this.advanceSchedule(nowMs);
    return toRunDto(row);
  }

  recoverOrphanRuns(nowMs: number): number {
    const recovered = this.db
      .update(selfImprovementRuns)
      .set({
        status: "failed",
        summary: `Self-improvement run failed: ${INTERRUPTED_ERROR_MESSAGE}`,
        error: INTERRUPTED_ERROR_MESSAGE,
        completedAt: nowMs,
      })
      .where(eq(selfImprovementRuns.status, "running"))
      .returning({ id: selfImprovementRuns.id })
      .all();
    return recovered.length;
  }

  resetState(nowMs: number): void {
    this.db.transaction((tx) => {
      tx.delete(selfImprovementRuns).run();
      const existing = tx
        .select()
        .from(selfImprovementSettings)
        .where(eq(selfImprovementSettings.id, 1))
        .get();
      if (existing) {
        const nextRunAt = existing.enabled
          ? computeNextRunAt(nowMs, existing.intervalMinutes)
          : null;
        tx.update(selfImprovementSettings)
          .set({ lastRunAt: null, nextRunAt, updatedAt: nowMs })
          .where(eq(selfImprovementSettings.id, 1))
          .run();
      }
    });
  }

  isDue(nowMs: number): boolean {
    const settings = this.ensureSettingsRow(nowMs);
    return (
      settings.enabled &&
      settings.nextRunAt !== null &&
      nowMs >= settings.nextRunAt
    );
  }
}
