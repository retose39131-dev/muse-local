import { Worker } from "node:worker_threads";
import { AppError } from "../errors.js";
import type { SpaceDbPoolLimits } from "./space-db-contract.js";
import type {
  SpaceDbWorkerRequest,
  SpaceDbWorkerResponse,
} from "./space-db-worker.js";

interface QueuedWorkerTask {
  req: Omit<
    SpaceDbWorkerRequest,
    | "id"
    | "deadlineMs"
    | "maxOpenHandles"
    | "maxDbBytes"
    | "maxRows"
  >;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

function resolveWorkerUrl(): URL {
  const currentUrl = import.meta.url;
  const workerFileName = currentUrl.endsWith(".ts")
    ? "space-db-worker.ts"
    : "space-db-worker.js";
  return new URL(`./${workerFileName}`, currentUrl);
}

function resolveWorkerExecArgv(workerUrl: URL): string[] {
  return workerUrl.pathname.endsWith(".ts") ? ["--import", "tsx"] : [];
}

/**
 * Owns the off-thread killable worker and its bounded FIFO task queue so
 * runaway Space queries cannot block the Control Plane event loop.
 */
export class SpaceDbWorkerPool {
  private readonly limits: SpaceDbPoolLimits;
  private worker: Worker | null = null;
  private nextWorkerReqId = 1;
  private workerQueue: QueuedWorkerTask[] = [];
  private activeWorkerTask: {
    id: number;
    timer: ReturnType<typeof setTimeout>;
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
  } | null = null;

  constructor(limits: SpaceDbPoolLimits) {
    this.limits = limits;
  }

  hasWorker(): boolean {
    return this.worker !== null;
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const workerUrl = resolveWorkerUrl();
    const worker = new Worker(workerUrl, {
      execArgv: resolveWorkerExecArgv(workerUrl),
      resourceLimits: { maxOldGenerationSizeMb: 64 },
    });
    worker.unref();

    worker.on("message", (msg: SpaceDbWorkerResponse) => {
      if (this.worker !== worker) return;
      const active = this.activeWorkerTask;
      if (!active || active.id !== msg.id) return;
      clearTimeout(active.timer);
      this.activeWorkerTask = null;
      if (msg.ok) {
        active.resolve(msg.result);
      } else {
        const err = msg.error;
        active.reject(
          new AppError(
            err?.status ?? 500,
            err?.code ?? "SPACE_SQL_ERROR",
            err?.message ?? "Space database query failed",
          ),
        );
      }
      this.pumpWorkerQueue();
    });

    const handleWorkerFailure = (reason: string) => {
      if (this.worker !== worker) return;
      this.worker = null;
      const active = this.activeWorkerTask;
      this.activeWorkerTask = null;
      if (active) {
        clearTimeout(active.timer);
        active.reject(
          new AppError(
            500,
            "SPACE_DB_WORKER_ERROR",
            `Space database worker failed: ${reason}`,
          ),
        );
      }
      this.pumpWorkerQueue();
    };

    worker.on("error", (error) => {
      handleWorkerFailure(error.message || "worker error");
    });
    worker.on("exit", (code) => {
      if (this.worker === worker) {
        handleWorkerFailure(`worker exited unexpectedly (code=${code})`);
      }
    });

    this.worker = worker;
    return worker;
  }

  private terminateCurrentWorker(): void {
    const dead = this.worker;
    this.worker = null;
    if (dead) {
      dead.unref();
      void dead.terminate().catch(() => undefined);
    }
  }

  private pumpWorkerQueue(): void {
    if (this.activeWorkerTask || this.workerQueue.length === 0) return;
    const task = this.workerQueue.shift()!;
    const id = this.nextWorkerReqId++;
    const worker = this.ensureWorker();
    const deadlineMs = Date.now() + this.limits.queryTimeoutMs;

    const timer = setTimeout(() => {
      if (this.activeWorkerTask?.id !== id) return;
      const timedOut = this.activeWorkerTask;
      this.activeWorkerTask = null;
      this.terminateCurrentWorker();
      timedOut.reject(
        new AppError(
          503,
          "SPACE_DB_TIMEOUT",
          `Space database query timed out after ${this.limits.queryTimeoutMs}ms`,
        ),
      );
      this.pumpWorkerQueue();
    }, this.limits.queryTimeoutMs);
    timer.unref?.();

    this.activeWorkerTask = {
      id,
      timer,
      resolve: task.resolve,
      reject: task.reject,
    };

    const payload: SpaceDbWorkerRequest = {
      ...task.req,
      maxOpenHandles: this.limits.maxOpenHandles,
      maxDbBytes: this.limits.maxDbBytes,
      maxRows: this.limits.maxRows,
      id,
      deadlineMs,
    };
    worker.postMessage(payload);
  }

  dispatch<T>(
    req: Omit<
      SpaceDbWorkerRequest,
      | "id"
      | "deadlineMs"
      | "maxOpenHandles"
      | "maxDbBytes"
      | "maxRows"
    >,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.workerQueue.push({
        req,
        resolve: (value: unknown) => {
          resolve(value as T);
        },
        reject,
      });
      this.pumpWorkerQueue();
    });
  }

  closeDb(dbPath: string): void {
    void this.dispatch({ op: "close", dbPath }).catch(() => undefined);
  }

  closeAll(): void {
    const active = this.activeWorkerTask;
    this.activeWorkerTask = null;
    if (active) {
      clearTimeout(active.timer);
      active.reject(
        new AppError(503, "SPACE_DB_CLOSED", "Space database manager closed"),
      );
    }
    while (this.workerQueue.length > 0) {
      const pending = this.workerQueue.shift()!;
      pending.reject(
        new AppError(503, "SPACE_DB_CLOSED", "Space database manager closed"),
      );
    }
    this.terminateCurrentWorker();
  }
}
