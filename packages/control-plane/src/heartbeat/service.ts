import type { ChatOrchestrator } from "../chat/orchestrator.js";
import type { SystemFilesService } from "../system-files/service.js";

export const DEFAULT_HEARTBEAT_INTERVAL_MS = 30 * 60 * 1000;
export const DEFAULT_HEARTBEAT_SWEEP_INTERVAL_MS = 60 * 1000;

export function extractHeartbeatChecklistItems(markdown: string): string[] {
  const withoutComments = markdown.replace(/<!--[\s\S]*?-->/g, "");
  return withoutComments
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      if (/^#{1,6}(\s|$)/.test(line)) return false;
      if (/^(-{3,}|\*{3,}|_{3,}|={3,})$/.test(line)) return false;
      if (/^<!--|-->$/.test(line)) return false;
      return true;
    });
}

export interface HeartbeatTickResult {
  checked: boolean;
  triggered: boolean;
  skipped: boolean;
  reason: "not_due" | "empty" | "active_run" | "closed" | "error" | null;
  runId: string | null;
  nextCheckAt: string;
}

export interface HeartbeatServiceOptions {
  clock?: () => Date;
  systemFiles: SystemFilesService;
  orchestrator: ChatOrchestrator;
  intervalMs?: number;
  sweepIntervalMs?: number;
}

export class HeartbeatService {
  private readonly clock: () => Date;
  private readonly systemFiles: SystemFilesService;
  private readonly orchestrator: ChatOrchestrator;
  private readonly intervalMs: number;
  private readonly timer: ReturnType<typeof setInterval> | null;
  private nextCheckAt: number;
  private closed = false;

  constructor(options: HeartbeatServiceOptions) {
    this.clock = options.clock ?? (() => new Date());
    this.systemFiles = options.systemFiles;
    this.orchestrator = options.orchestrator;
    this.intervalMs = Math.max(
      1,
      options.intervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS,
    );
    this.nextCheckAt = this.clock().getTime() + this.intervalMs;
    const sweepMs =
      options.sweepIntervalMs ?? DEFAULT_HEARTBEAT_SWEEP_INTERVAL_MS;
    if (sweepMs > 0) {
      this.timer = setInterval(() => {
        this.tick();
      }, sweepMs);
      this.timer.unref?.();
    } else {
      this.timer = null;
    }
  }

  getNextCheckAt(): string {
    return new Date(this.nextCheckAt).toISOString();
  }

  tick(now: Date = this.clock()): HeartbeatTickResult {
    if (this.closed) {
      return {
        checked: false,
        triggered: false,
        skipped: true,
        reason: "closed",
        runId: null,
        nextCheckAt: this.getNextCheckAt(),
      };
    }
    const nowMs = now.getTime();
    if (nowMs < this.nextCheckAt) {
      return {
        checked: false,
        triggered: false,
        skipped: true,
        reason: "not_due",
        runId: null,
        nextCheckAt: this.getNextCheckAt(),
      };
    }
    if (this.orchestrator.hasActiveRun("main")) {
      return {
        checked: true,
        triggered: false,
        skipped: true,
        reason: "active_run",
        runId: null,
        nextCheckAt: this.getNextCheckAt(),
      };
    }
    this.nextCheckAt = nowMs + this.intervalMs;
    const content = this.systemFiles
      .getCoreContentSync("HEARTBEAT.md")
      .trim();
    const items = extractHeartbeatChecklistItems(content);
    if (items.length === 0) {
      return {
        checked: true,
        triggered: false,
        skipped: true,
        reason: "empty",
        runId: null,
        nextCheckAt: this.getNextCheckAt(),
      };
    }
    let runId: string;
    try {
      const run = this.orchestrator.startHeartbeatRun({
        instruction:
          "请逐项检查 HEARTBEAT.md 中的巡检清单，执行需要处理的行动；只有出现实质结果或需要主人关注的事项时才在回复中汇报。",
        content,
      });
      runId = run.id;
    } catch {
      // Model not configured or Run creation failed: stay quiet until next slot.
      return {
        checked: true,
        triggered: false,
        skipped: true,
        reason: "error",
        runId: null,
        nextCheckAt: this.getNextCheckAt(),
      };
    }
    return {
      checked: true,
      triggered: true,
      skipped: false,
      reason: null,
      runId,
      nextCheckAt: this.getNextCheckAt(),
    };
  }

  check(now: Date = this.clock()): HeartbeatTickResult {
    return this.tick(now);
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
  }
}
