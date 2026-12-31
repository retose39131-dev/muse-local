import {
  selfImprovementSettingsUpdateSchema,
  type SelfImprovementRunDto,
  type SelfImprovementSettingsDto,
  type SelfImprovementSettingsUpdateRequest,
  type SelfImprovementTaskKind,
  type SelfImprovementTrigger,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";
import { isTaskKind, newRunId, summarizeRun, toRunResultDto } from "./dto.js";
import {
  assertNotAborted,
  executeSelfImprovementTask,
  linkAbortController,
} from "./execution.js";
import type { SelfImprovementLoopDeps } from "./loops.js";
import {
  clampIntervalMinutes,
  DEFAULT_SWEEP_INTERVAL_MS,
  startSweepTimer,
} from "./schedule.js";
import { SelfImprovementStore } from "./store.js";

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

export class SelfImprovementService {
  private readonly deps: SelfImprovementServiceOptions;
  private readonly clock: () => Date;
  private readonly store: SelfImprovementStore;
  private timer: ReturnType<typeof setInterval> | null = null;
  private activeController: AbortController | null = null;
  private running = false;
  private closed = false;

  constructor(options: SelfImprovementServiceOptions) {
    this.deps = options;
    this.clock = options.clock ?? (() => new Date());
    this.store = new SelfImprovementStore(
      options.db,
      clampIntervalMinutes(options.defaultIntervalMinutes),
    );
    this.timer = startSweepTimer(
      options.sweepIntervalMs ?? DEFAULT_SWEEP_INTERVAL_MS,
      () => {
        void this.tick().catch(() => {});
      },
    );
  }

  getSettings(): SelfImprovementSettingsDto {
    return this.store.getSettings(this.clock().getTime());
  }

  updateSettings(
    patch: SelfImprovementSettingsUpdateRequest,
  ): SelfImprovementSettingsDto {
    const parsed = selfImprovementSettingsUpdateSchema.safeParse(patch);
    if (!parsed.success) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid self-improvement settings",
      );
    }
    return this.store.updateSettings(parsed.data, this.clock().getTime());
  }

  listRuns(limit = 30): SelfImprovementRunDto[] {
    return this.store.listRuns(limit);
  }

  getRun(id: string): SelfImprovementRunDto {
    const run = this.store.getRun(id);
    if (!run) {
      throw new AppError(
        404,
        "SELF_IMPROVEMENT_RUN_NOT_FOUND",
        `Self-improvement run ${id} was not found`,
      );
    }
    return run;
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
    return this.store.finalizeRun(id, status, summary, details, error, completedAtMs);
  }

  private recordSkippedRun(
    trigger: SelfImprovementTrigger,
    nowMs: number,
    summary: string,
    reason: string,
    shouldAdvanceSchedule: boolean,
  ): SelfImprovementRunDto {
    const dto = this.store.recordSkippedRun(
      trigger,
      nowMs,
      summary,
      reason,
      shouldAdvanceSchedule,
    );
    this.deps.realtime?.broadcast({ type: "self_improvement.updated", run: dto });
    return dto;
  }

  private async executeRun(
    input: SelfImprovementRunInput & { overrideNow?: Date },
  ): Promise<SelfImprovementRunDto> {
    if (this.closed) {
      throw new AppError(
        409,
        "SELF_IMPROVEMENT_CLOSED",
        "Self-improvement service is closed",
      );
    }
    const trigger: SelfImprovementTrigger = input.trigger ?? "manual";
    const startedAtMs = (input.overrideNow ?? this.clock()).getTime();
    if (this.running) {
      if (trigger === "scheduled") {
        return this.recordSkippedRun(
          trigger,
          startedAtMs,
          "Skipped: another self-improvement run is already in progress",
          "already_running",
          false,
        );
      }
      throw new AppError(
        409,
        "SELF_IMPROVEMENT_ALREADY_RUNNING",
        "A self-improvement run is already in progress",
      );
    }

    const enabledTasks = this.store.enabledTasks(startedAtMs);
    const selectedTasks =
      input.tasks !== undefined
        ? [...new Set(input.tasks.filter(isTaskKind))]
        : enabledTasks;
    if (selectedTasks.length === 0) {
      return this.recordSkippedRun(trigger, startedAtMs, "Skipped: no self-improvement tasks are enabled", "no_enabled_tasks", true);
    }

    const id = newRunId();
    const overrideNow = input.overrideNow;
    const runClock = overrideNow ? () => overrideNow : this.clock;
    this.store.insertRunningRun(id, trigger, selectedTasks, startedAtMs);

    const { controller, detach } = linkAbortController(input.signal);
    this.running = true;
    this.activeController = controller;

    const details: Record<string, unknown> = {};
    let finalStatus: "completed" | "failed" = "completed";
    let finalSummary = "";
    let finalError: string | null = null;
    let completedAtMs = startedAtMs;
    let finalized: SelfImprovementRunDto | null = null;

    try {
      for (const task of selectedTasks) {
        assertNotAborted(controller);
        details[task] = await executeSelfImprovementTask(task, this.deps, runClock, controller.signal);
        assertNotAborted(controller);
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
      detach();
      if (this.activeController === controller) {
        this.activeController = null;
      }
      this.running = false;
    }

    if (finalized) {
      this.deps.realtime?.broadcast({ type: "self_improvement.updated", run: finalized });
      return finalized;
    }
    return toRunResultDto({
      id,
      trigger,
      tasks: selectedTasks,
      status: finalStatus,
      summary: finalSummary,
      details,
      error: finalError,
      startedAtMs,
      completedAtMs,
    });
  }

  runNow(input: SelfImprovementRunInput = {}): Promise<SelfImprovementRunDto> {
    return this.executeRun(input);
  }

  cancelActiveRun(): void {
    this.activeController?.abort(new Error("Self-improvement run cancelled"));
  }

  recoverOrphans(): number {
    return this.store.recoverOrphanRuns(this.clock().getTime());
  }

  resetState(): void {
    this.cancelActiveRun();
    this.store.resetState(this.clock().getTime());
  }

  async tick(now: Date = this.clock()): Promise<SelfImprovementRunDto | null> {
    if (this.closed || this.running) return null;
    const nowMs = now.getTime();
    if (!this.store.isDue(nowMs)) return null;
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
