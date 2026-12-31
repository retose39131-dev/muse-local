import { existsSync, mkdirSync, statSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Worker } from "node:worker_threads";
import Database from "better-sqlite3";
import { AppError } from "../errors.js";
import type {
  SpaceDbWorkerRequest,
  SpaceDbWorkerResponse,
} from "./space-db-worker.js";
import {
  SAFE_ARTIFACT_ID_RE,
  type SpaceDbPoolLimits,
} from "./space-db-contract.js";

function fileSizeOrZero(filePath: string): number {
  try {
    return statSync(filePath).size;
  } catch {
    return 0;
  }
}

/**
 * Owns the LRU bounded map of open main-thread SQLite handles and enforces
 * artifact path containment plus database file-size caps.
 */
export class SpaceDbHandlePool {
  private readonly spacesRoot: string;
  private readonly maxOpenHandles: number;
  private readonly maxDbBytes: number;
  private readonly handles = new Map<string, Database.Database>();

  constructor(dataDir: string, maxOpenHandles: number, maxDbBytes: number) {
    this.spacesRoot = path.resolve(dataDir, "spaces");
    this.maxOpenHandles = maxOpenHandles;
    this.maxDbBytes = maxDbBytes;
  }

  resolvePaths(artifactId: string): { spaceDir: string; dbPath: string } {
    if (!SAFE_ARTIFACT_ID_RE.test(artifactId)) {
      throw new AppError(
        400,
        "INVALID_ARTIFACT_ID",
        "Invalid Artifact identifier",
      );
    }
    const spaceDir = path.resolve(this.spacesRoot, artifactId);
    const dbPath = path.resolve(spaceDir, "app.db");
    if (
      !spaceDir.startsWith(`${this.spacesRoot}${path.sep}`) ||
      !dbPath.startsWith(`${spaceDir}${path.sep}`)
    ) {
      throw new AppError(
        400,
        "INVALID_ARTIFACT_ID",
        "Invalid Artifact identifier",
      );
    }
    return { spaceDir, dbPath };
  }

  assertDbSizeWithinLimit(artifactId: string, strictGreater = false): void {
    const { dbPath } = this.resolvePaths(artifactId);
    const totalBytes =
      fileSizeOrZero(dbPath) + fileSizeOrZero(`${dbPath}-wal`);
    if (strictGreater ? totalBytes > this.maxDbBytes : totalBytes >= this.maxDbBytes) {
      throw new AppError(
        413,
        "SPACE_DB_TOO_LARGE",
        `Space database exceeds maximum size of ${this.maxDbBytes} bytes`,
      );
    }
  }

  checkpointAndVerifySize(db: Database.Database, artifactId: string): void {
    if (!db.inTransaction) {
      try {
        db.pragma("wal_checkpoint(TRUNCATE)");
      } catch {
        // Best-effort checkpoint if busy.
      }
    }
    this.assertDbSizeWithinLimit(artifactId, true);
  }

  rethrowMappedWriteError(error: unknown): never {
    if (error instanceof AppError) throw error;
    if (error instanceof Error) {
      const errCode =
        "code" in error && typeof error.code === "string" ? error.code : "";
      if (
        errCode === "SQLITE_FULL" ||
        /database or disk is full/i.test(error.message)
      ) {
        throw new AppError(
          413,
          "SPACE_DB_TOO_LARGE",
          `Space database exceeds maximum size of ${this.maxDbBytes} bytes`,
        );
      }
    }
    throw error;
  }

  openHandle(artifactId: string): Database.Database {
    const existing = this.handles.get(artifactId);
    if (existing) {
      this.handles.delete(artifactId);
      if (existing.open) {
        this.handles.set(artifactId, existing);
        return existing;
      }
    }

    const { spaceDir, dbPath } = this.resolvePaths(artifactId);
    while (this.handles.size >= this.maxOpenHandles) {
      const oldestKey = this.handles.keys().next().value;
      if (oldestKey === undefined) break;
      const oldestHandle = this.handles.get(oldestKey);
      this.handles.delete(oldestKey);
      if (oldestHandle?.open) {
        try {
          oldestHandle.close();
        } catch {
          // Best-effort LRU close.
        }
      }
    }

    mkdirSync(spaceDir, { recursive: true });
    const db = new Database(dbPath);
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    db.pragma("busy_timeout = 3000");
    const pageSize = Number(db.pragma("page_size", { simple: true })) || 4096;
    const maxPages = Math.max(1, Math.floor(this.maxDbBytes / pageSize));
    db.pragma(`max_page_count = ${maxPages}`);
    this.handles.set(artifactId, db);
    return db;
  }

  hasDb(artifactId: string): boolean {
    if (!SAFE_ARTIFACT_ID_RE.test(artifactId)) return false;
    const { dbPath } = this.resolvePaths(artifactId);
    return existsSync(dbPath);
  }

  closeHandle(artifactId: string): void {
    const handle = this.handles.get(artifactId);
    if (!handle) return;
    this.handles.delete(artifactId);
    if (handle.open) {
      handle.close();
    }
  }

  closeAll(): void {
    for (const handle of this.handles.values()) {
      if (handle.open) {
        try {
          handle.close();
        } catch {
          // Best-effort shutdown close.
        }
      }
    }
    this.handles.clear();
  }

  async removeDir(artifactId: string): Promise<void> {
    if (!SAFE_ARTIFACT_ID_RE.test(artifactId)) return;
    const { spaceDir } = this.resolvePaths(artifactId);
    this.closeHandle(artifactId);
    await fs.rm(spaceDir, { recursive: true, force: true });
  }

  async removeRoot(): Promise<void> {
    await fs.rm(this.spacesRoot, { recursive: true, force: true });
  }
}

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
    const worker = new Worker(resolveWorkerUrl(), {
      execArgv: [],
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
