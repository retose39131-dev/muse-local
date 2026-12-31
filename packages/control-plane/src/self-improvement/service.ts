import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import {
  SELF_IMPROVEMENT_RUN_STATUSES,
  SELF_IMPROVEMENT_TASKS,
  SELF_IMPROVEMENT_TRIGGERS,
  selfImprovementSettingsUpdateSchema,
  type SelfImprovementRunDto,
  type SelfImprovementRunStatus,
  type SelfImprovementSettingsDto,
  type SelfImprovementSettingsUpdateRequest,
  type SelfImprovementTaskKind,
  type SelfImprovementTrigger,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { selfImprovementRuns, selfImprovementSettings } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";
import {
  runFeedIdeasCurationLoop,
  runMemoryConsolidationLoop,
  runPeopleDossiersLoop,
  runSkillReviewLoop,
  type FeedIdeasCurationResult,
  type MemoryConsolidationResult,
  type PeopleDossiersResult,
  type SelfImprovementLoopDeps,
  type SkillReviewResult,
} from "./loops.js";

type SettingsRow = typeof selfImprovementSettings.$inferSelect;
type RunRow = typeof selfImprovementRuns.$inferSelect;

const DEFAULT_SWEEP_INTERVAL_MS = 60_000;
const DEFAULT_INTERVAL_MINUTES = 360;
const MIN_INTERVAL_MINUTES = 15;
const MAX_INTERVAL_MINUTES = 10_080;

export interface SelfImprovementServiceOptions extends SelfImprovementLoopDeps {
  db: MuseDatabase;
  clock?: () => Date;
  realtime?: Pick<RealtimeHub, "broadcast">;
  sweepIntervalMs?: number;
  defaultIntervalMinutes?: number;
}

export interface SelfImprovementRunInput {
  trigger?: SelfImprovementTrigger;
  tasks?: SelfImprovementTaskKind[];
  signal?: AbortSignal;
}

function clampIntervalMinutes(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_INTERVAL_MINUTES;
  return Math.min(MAX_INTERVAL_MINUTES, Math.max(MIN_INTERVAL_MINUTES, Math.trunc(value)));
}

function isTaskKind(value: unknown): value is SelfImprovementTaskKind {
  return typeof value === "string" && (SELF_IMPROVEMENT_TASKS as readonly string[]).includes(value);
}

function isoOrNull(ms: number | null): string | null {
  return ms !== null ? new Date(ms).toISOString() : null;
}

function newRunId(): string {
  return `si_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function toSettingsDto(row: SettingsRow): SelfImprovementSettingsDto {
  return {
    enabled: row.enabled,
    intervalMinutes: row.intervalMinutes,
    memoryConsolidationEnabled: row.memoryConsolidationEnabled,
    peopleDossiersEnabled: row.peopleDossiersEnabled,
    feedIdeasCurationEnabled: row.feedIdeasCurationEnabled,
    skillReviewEnabled: row.skillReviewEnabled,
    lastRunAt: isoOrNull(row.lastRunAt),
    nextRunAt: isoOrNull(row.nextRunAt),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

function toRunDto(row: RunRow): SelfImprovementRunDto {
  const parsedTasks = safeJsonParse(row.tasksJson);
  const parsedDetails = safeJsonParse(row.detailsJson);
  const tasks = Array.isArray(parsedTasks) ? parsedTasks.filter(isTaskKind) : [];
  const details =
    parsedDetails && typeof parsedDetails === "object" && !Array.isArray(parsedDetails)
      ? (parsedDetails as Record<string, unknown>)
      : {};
  const trigger = (SELF_IMPROVEMENT_TRIGGERS as readonly string[]).includes(row.trigger)
    ? (row.trigger as SelfImprovementTrigger)
    : "manual";
  const status = (SELF_IMPROVEMENT_RUN_STATUSES as readonly string[]).includes(row.status)
    ? (row.status as SelfImprovementRunStatus)
    : "failed";
  return {
    id: row.id,
    trigger,
    tasks,
    status,
    summary: row.summary,
    details,
    error: row.error,
    startedAt: new Date(row.startedAt).toISOString(),
    completedAt: isoOrNull(row.completedAt),
  };
}

function summarizeRun(tasks: readonly SelfImprovementTaskKind[], details: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const task of tasks) {
    const item = details[task];
    if (!item || typeof item !== "object") continue;
    if (task === "memory_consolidation") {
      const r = item as MemoryConsolidationResult;
      parts.push(`memory: deduped ${r.deduplicated}/${r.scanned}`);
    } else if (task === "people_dossiers") {
      const r = item as PeopleDossiersResult;
      parts.push(r.skippedReason ? `dossiers: skipped (${r.skippedReason})` : `dossiers: ${r.updatedFiles.length} updated`);
    } else if (task === "feed_ideas_curation") {
      const r = item as FeedIdeasCurationResult;
      parts.push(r.skipped ? `curation: skipped (${r.reason ?? "skipped"})` : `curation: ${r.ideasGenerated} ideas, ${r.feedGenerated} feed`);
    } else if (task === "skill_review") {
      const r = item as SkillReviewResult;
      parts.push(`skills: ${r.healthyCount}/${r.reviewedCount} healthy, ${r.flagged.length} flagged`);
    }
  }
  return parts.join("; ") || "Self-improvement run completed";
}

function enabledTasksFromSettings(row: SettingsRow): SelfImprovementTaskKind[] {
  return SELF_IMPROVEMENT_TASKS.filter((task) => {
    if (task === "memory_consolidation") return row.memoryConsolidationEnabled;
    if (task === "people_dossiers") return row.peopleDossiersEnabled;
    if (task === "feed_ideas_curation") return row.feedIdeasCurationEnabled;
    return row.skillReviewEnabled;
  });
}

export class SelfImprovementService {
  private readonly deps: SelfImprovementServiceOptions;
  private readonly clock: () => Date;
  private readonly defaultIntervalMinutes: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private activeController: AbortController | null = null;
  private running = false;
  private closed = false;

  constructor(options: SelfImprovementServiceOptions) {
    this.deps = options;
    this.clock = options.clock ?? (() => new Date());
    this.defaultIntervalMinutes = clampIntervalMinutes(options.defaultIntervalMinutes);

    const sweepMs = options.sweepIntervalMs ?? DEFAULT_SWEEP_INTERVAL_MS;
    if (sweepMs > 0) {
      this.timer = setInterval(() => {
        void this.tick().catch(() => {});
      }, sweepMs);
      this.timer.unref?.();
    }
  }

  private selectSettingsRow(): SettingsRow | undefined {
    return this.deps.db.select().from(selfImprovementSettings).where(eq(selfImprovementSettings.id, 1)).get();
  }

  private ensureSettingsRow(nowMs: number = this.clock().getTime()): SettingsRow {
    const existing = this.selectSettingsRow();
    if (existing) {
      if (existing.enabled && existing.nextRunAt === null) {
        const nextRunAt = nowMs + existing.intervalMinutes * 60_000;
        this.deps.db.update(selfImprovementSettings).set({ nextRunAt, updatedAt: nowMs }).where(eq(selfImprovementSettings.id, 1)).run();
        return { ...existing, nextRunAt, updatedAt: nowMs };
      }
      return existing;
    }

    const nextRunAt = nowMs + this.defaultIntervalMinutes * 60_000;
    this.deps.db
      .insert(selfImprovementSettings)
      .values({
        id: 1, enabled: true, intervalMinutes: this.defaultIntervalMinutes,
        memoryConsolidationEnabled: true, peopleDossiersEnabled: true,
        feedIdeasCurationEnabled: true, skillReviewEnabled: true,
        lastRunAt: null, nextRunAt, updatedAt: nowMs,
      })
      .onConflictDoNothing()
      .run();
    const created = this.selectSettingsRow();
    if (!created) throw new Error("Unable to initialize self-improvement settings");
    return created;
  }

  getSettings(): SelfImprovementSettingsDto {
    return toSettingsDto(this.ensureSettingsRow());
  }

  updateSettings(patch: SelfImprovementSettingsUpdateRequest): SelfImprovementSettingsDto {
    const parsed = selfImprovementSettingsUpdateSchema.safeParse(patch);
    if (!parsed.success) {
      throw new AppError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid self-improvement settings");
    }
    const nowMs = this.clock().getTime();
    const current = this.ensureSettingsRow(nowMs);
    const nextEnabled = parsed.data.enabled ?? current.enabled;
    const nextInterval = parsed.data.intervalMinutes ?? current.intervalMinutes;
    const nextRunAt = !nextEnabled
      ? null
      : !current.enabled || nextInterval !== current.intervalMinutes || current.nextRunAt === null
        ? nowMs + nextInterval * 60_000
        : current.nextRunAt;

    const nextValues = {
      enabled: nextEnabled,
      intervalMinutes: nextInterval,
      memoryConsolidationEnabled: parsed.data.memoryConsolidationEnabled ?? current.memoryConsolidationEnabled,
      peopleDossiersEnabled: parsed.data.peopleDossiersEnabled ?? current.peopleDossiersEnabled,
      feedIdeasCurationEnabled: parsed.data.feedIdeasCurationEnabled ?? current.feedIdeasCurationEnabled,
      skillReviewEnabled: parsed.data.skillReviewEnabled ?? current.skillReviewEnabled,
      lastRunAt: current.lastRunAt,
      nextRunAt,
      updatedAt: nowMs,
    };
    this.deps.db
      .insert(selfImprovementSettings)
      .values({ id: 1, ...nextValues })
      .onConflictDoUpdate({ target: selfImprovementSettings.id, set: nextValues })
      .run();
    return toSettingsDto(this.ensureSettingsRow(nowMs));
  }

  listRuns(limit = 30): SelfImprovementRunDto[] {
    const bounded = Math.min(200, Math.max(1, Math.trunc(limit || 30)));
    return this.deps.db
      .select()
      .from(selfImprovementRuns)
      .orderBy(desc(selfImprovementRuns.startedAt), desc(selfImprovementRuns.id))
      .limit(bounded)
      .all()
      .map(toRunDto);
  }

  getRun(id: string): SelfImprovementRunDto {
    const row = this.deps.db.select().from(selfImprovementRuns).where(eq(selfImprovementRuns.id, id)).get();
    if (!row) {
      throw new AppError(404, "SELF_IMPROVEMENT_RUN_NOT_FOUND", `Self-improvement run ${id} was not found`);
    }
    return toRunDto(row);
  }

  private advanceSchedule(completedAtMs: number): void {
    const current = this.ensureSettingsRow(completedAtMs);
    const nextRunAt = current.enabled ? completedAtMs + current.intervalMinutes * 60_000 : null;
    this.deps.db.update(selfImprovementSettings).set({ lastRunAt: completedAtMs, nextRunAt, updatedAt: completedAtMs }).where(eq(selfImprovementSettings.id, 1)).run();
  }

  private finalizeRun(
    id: string,
    status: "completed" | "failed",
    summary: string,
    details: Record<string, unknown>,
    error: string | null,
    completedAtMs: number,
  ): SelfImprovementRunDto | null {
    if (this.closed) return null;
    const updated = this.deps.db
      .update(selfImprovementRuns)
      .set({ status, summary, detailsJson: JSON.stringify(details), error, completedAt: completedAtMs })
      .where(eq(selfImprovementRuns.id, id))
      .returning()
      .get();
    if (!updated) return null;
    this.advanceSchedule(completedAtMs);
    return toRunDto(updated);
  }

  private recordSkippedRun(
    trigger: SelfImprovementTrigger,
    nowMs: number,
    summary: string,
    reason: string,
    shouldAdvanceSchedule: boolean,
  ): SelfImprovementRunDto {
    const row = this.deps.db
      .insert(selfImprovementRuns)
      .values({
        id: newRunId(), trigger, tasksJson: "[]", status: "skipped", summary,
        detailsJson: JSON.stringify({ skippedReason: reason }), error: null, startedAt: nowMs, completedAt: nowMs,
      })
      .returning()
      .get();
    if (shouldAdvanceSchedule) this.advanceSchedule(nowMs);
    const dto = toRunDto(row);
    this.deps.realtime?.broadcast({ type: "self_improvement.updated", run: dto });
    return dto;
  }

  private async executeTask(task: SelfImprovementTaskKind, clock: () => Date, signal?: AbortSignal): Promise<unknown> {
    if (task === "memory_consolidation") {
      return runMemoryConsolidationLoop({ memory: this.deps.memory, systemFiles: this.deps.systemFiles, signal });
    }
    if (task === "people_dossiers") {
      return runPeopleDossiersLoop({ memory: this.deps.memory, sandboxClient: this.deps.sandboxClient, clock, signal });
    }
    if (task === "feed_ideas_curation") {
      return runFeedIdeasCurationLoop({
        usage: this.deps.usage, models: this.deps.models,
        ideas: this.deps.ideas, regenerateFeed: this.deps.regenerateFeed, clock, signal,
      });
    }
    return runSkillReviewLoop({ skills: this.deps.skills, signal });
  }

  private async executeRun(input: SelfImprovementRunInput & { overrideNow?: Date }): Promise<SelfImprovementRunDto> {
    if (this.closed) {
      throw new AppError(409, "SELF_IMPROVEMENT_CLOSED", "Self-improvement service is closed");
    }
    const trigger: SelfImprovementTrigger = input.trigger ?? "manual";
    const startedAtMs = (input.overrideNow ?? this.clock()).getTime();
    if (this.running) {
      if (trigger === "scheduled") {
        return this.recordSkippedRun(trigger, startedAtMs, "Skipped: another self-improvement run is already in progress", "already_running", false);
      }
      throw new AppError(409, "SELF_IMPROVEMENT_ALREADY_RUNNING", "A self-improvement run is already in progress");
    }

    const settings = this.ensureSettingsRow(startedAtMs);
    const selectedTasks = input.tasks !== undefined ? [...new Set(input.tasks.filter(isTaskKind))] : enabledTasksFromSettings(settings);
    if (selectedTasks.length === 0) {
      return this.recordSkippedRun(trigger, startedAtMs, "Skipped: no self-improvement tasks are enabled", "no_enabled_tasks", true);
    }

    const id = newRunId();
    const runClock = input.overrideNow ? () => input.overrideNow! : this.clock;
    this.deps.db
      .insert(selfImprovementRuns)
      .values({
        id, trigger, tasksJson: JSON.stringify(selectedTasks), status: "running",
        summary: null, detailsJson: "{}", error: null, startedAt: startedAtMs, completedAt: null,
      })
      .run();

    const controller = new AbortController();
    let onExternalAbort: (() => void) | null = null;
    if (input.signal) {
      if (input.signal.aborted) {
        controller.abort(input.signal.reason);
      } else {
        onExternalAbort = () => controller.abort(input.signal?.reason);
        input.signal.addEventListener("abort", onExternalAbort, { once: true });
      }
    }

    this.running = true;
    this.activeController = controller;

    const details: Record<string, unknown> = {};
    let finalStatus: "completed" | "failed" = "completed";
    let finalSummary = "";
    let finalError: string | null = null;
    let completedAtMs = startedAtMs;
    let finalized: SelfImprovementRunDto | null = null;

    const assertNotAborted = () => {
      if (!controller.signal.aborted) return;
      const abortErr = new Error("The operation was aborted");
      abortErr.name = "AbortError";
      throw abortErr;
    };

    try {
      for (const task of selectedTasks) {
        assertNotAborted();
        details[task] = await this.executeTask(task, runClock, controller.signal);
        assertNotAborted();
      }
      finalStatus = "completed";
      finalSummary = summarizeRun(selectedTasks, details);
      completedAtMs = runClock().getTime();
      finalized = this.finalizeRun(id, finalStatus, finalSummary, details, null, completedAtMs);
    } catch (error) {
      finalStatus = "failed";
      finalError = error instanceof Error ? error.message : String(error);
      finalSummary = `Self-improvement run failed: ${finalError}`;
      completedAtMs = runClock().getTime();
      finalized = this.finalizeRun(id, finalStatus, finalSummary, details, finalError, completedAtMs);
    } finally {
      if (input.signal && onExternalAbort) {
        input.signal.removeEventListener("abort", onExternalAbort);
      }
      if (this.activeController === controller) {
        this.activeController = null;
      }
      this.running = false;
    }

    if (finalized) {
      this.deps.realtime?.broadcast({ type: "self_improvement.updated", run: finalized });
      return finalized;
    }
    return {
      id,
      trigger,
      tasks: selectedTasks,
      status: finalStatus,
      summary: finalSummary,
      details,
      error: finalError,
      startedAt: new Date(startedAtMs).toISOString(),
      completedAt: new Date(completedAtMs).toISOString(),
    };
  }

  runNow(input: SelfImprovementRunInput = {}): Promise<SelfImprovementRunDto> {
    return this.executeRun(input);
  }

  cancelActiveRun(): void {
    this.activeController?.abort(new Error("Self-improvement run cancelled"));
  }

  recoverOrphans(): number {
    const nowMs = this.clock().getTime();
    const errorMessage = "Interrupted by Control Plane restart";
    const recovered = this.deps.db
      .update(selfImprovementRuns)
      .set({
        status: "failed",
        summary: `Self-improvement run failed: ${errorMessage}`,
        error: errorMessage,
        completedAt: nowMs,
      })
      .where(eq(selfImprovementRuns.status, "running"))
      .returning({ id: selfImprovementRuns.id })
      .all();
    return recovered.length;
  }

  resetState(): void {
    this.cancelActiveRun();
    const nowMs = this.clock().getTime();
    this.deps.db.transaction((tx) => {
      tx.delete(selfImprovementRuns).run();
      const existing = tx
        .select()
        .from(selfImprovementSettings)
        .where(eq(selfImprovementSettings.id, 1))
        .get();
      if (existing) {
        const nextRunAt = existing.enabled ? nowMs + existing.intervalMinutes * 60_000 : null;
        tx.update(selfImprovementSettings)
          .set({ lastRunAt: null, nextRunAt, updatedAt: nowMs })
          .where(eq(selfImprovementSettings.id, 1))
          .run();
      }
    });
  }

  async tick(now: Date = this.clock()): Promise<SelfImprovementRunDto | null> {
    if (this.closed || this.running) return null;
    const nowMs = now.getTime();
    const settings = this.ensureSettingsRow(nowMs);
    if (!settings.enabled || settings.nextRunAt === null || nowMs < settings.nextRunAt) return null;
    return this.executeRun({ trigger: "scheduled", overrideNow: now });
  }

  close(): void {
    this.closed = true;
    this.cancelActiveRun();
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
