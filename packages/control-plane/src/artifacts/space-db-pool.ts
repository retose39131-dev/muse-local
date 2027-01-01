import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type Database from "better-sqlite3";
import { AppError } from "../errors.js";
import { SAFE_ARTIFACT_ID_RE } from "./space-db-contract.js";
import {
  BoundedSqliteHandles,
  checkpointSqliteWal,
  isSqliteFullError,
  sqliteSizeExceeded,
  sqliteTooLargeMessage,
} from "./space-db-sqlite-utils.js";

export { SpaceDbWorkerPool } from "./space-db-worker-pool.js";

/**
 * Owns the LRU bounded map of open main-thread SQLite handles and enforces
 * artifact path containment plus database file-size caps.
 */
export class SpaceDbHandlePool {
  private readonly spacesRoot: string;
  private readonly maxOpenHandles: number;
  private readonly maxDbBytes: number;
  private readonly handles = new BoundedSqliteHandles();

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
    if (sqliteSizeExceeded(dbPath, this.maxDbBytes, strictGreater)) {
      throw new AppError(
        413,
        "SPACE_DB_TOO_LARGE",
        sqliteTooLargeMessage(this.maxDbBytes),
      );
    }
  }

  checkpointAndVerifySize(db: Database.Database, artifactId: string): void {
    checkpointSqliteWal(db);
    this.assertDbSizeWithinLimit(artifactId, true);
  }

  rethrowMappedWriteError(error: unknown): never {
    if (error instanceof AppError) throw error;
    if (isSqliteFullError(error)) {
      throw new AppError(
        413,
        "SPACE_DB_TOO_LARGE",
        sqliteTooLargeMessage(this.maxDbBytes),
      );
    }
    throw error;
  }

  openHandle(artifactId: string): Database.Database {
    return this.handles.acquire(artifactId, {
      maxOpenHandles: this.maxOpenHandles,
      maxDbBytes: this.maxDbBytes,
      resolveDbPath: () => this.resolvePaths(artifactId).dbPath,
    });
  }

  hasDb(artifactId: string): boolean {
    if (!SAFE_ARTIFACT_ID_RE.test(artifactId)) return false;
    const { dbPath } = this.resolvePaths(artifactId);
    return existsSync(dbPath);
  }

  closeHandle(artifactId: string): void {
    this.handles.close(artifactId);
  }

  closeAll(): void {
    this.handles.closeAll();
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
