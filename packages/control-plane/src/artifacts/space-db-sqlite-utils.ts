import { mkdirSync, statSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

export function fileSizeOrZero(filePath: string): number {
  try {
    return statSync(filePath).size;
  } catch {
    return 0;
  }
}

export function sqliteDatabaseTotalBytes(dbPath: string): number {
  return fileSizeOrZero(dbPath) + fileSizeOrZero(`${dbPath}-wal`);
}

export function sqliteSizeExceeded(
  dbPath: string,
  maxDbBytes: number,
  strictGreater = false,
): boolean {
  const totalBytes = sqliteDatabaseTotalBytes(dbPath);
  return strictGreater ? totalBytes > maxDbBytes : totalBytes >= maxDbBytes;
}

export function sqliteTooLargeMessage(maxDbBytes: number): string {
  return `Space database exceeds maximum size of ${maxDbBytes} bytes`;
}

export function applySqliteMaxPageCount(
  db: Database.Database,
  maxDbBytes: number,
): void {
  const pageSize = Number(db.pragma("page_size", { simple: true })) || 4096;
  const maxPages = Math.max(1, Math.floor(maxDbBytes / pageSize));
  db.pragma(`max_page_count = ${maxPages}`);
}

export function applySqliteHandlePragmas(
  db: Database.Database,
  maxDbBytes: number,
): void {
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 3000");
  applySqliteMaxPageCount(db, maxDbBytes);
}

export function checkpointSqliteWal(db: Database.Database): void {
  if (db.inTransaction) return;
  try {
    db.pragma("wal_checkpoint(TRUNCATE)");
  } catch {
    // Best-effort checkpoint if busy.
  }
}

export function isSqliteFullError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code =
    "code" in error && typeof error.code === "string" ? error.code : "";
  return (
    code === "SQLITE_FULL" || /database or disk is full/i.test(error.message)
  );
}

export interface AcquireSqliteHandleOptions {
  maxOpenHandles: number;
  maxDbBytes: number;
  resolveDbPath: () => string;
  refreshExisting?: (db: Database.Database) => void;
}

export class BoundedSqliteHandles {
  private readonly handles = new Map<string, Database.Database>();

  acquire(
    key: string,
    options: AcquireSqliteHandleOptions,
  ): Database.Database {
    const existing = this.handles.get(key);
    if (existing) {
      this.handles.delete(key);
      if (existing.open) {
        options.refreshExisting?.(existing);
        this.handles.set(key, existing);
        return existing;
      }
    }

    const dbPath = options.resolveDbPath();
    this.evictToCapacity(options.maxOpenHandles);
    mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = new Database(dbPath);
    applySqliteHandlePragmas(db, options.maxDbBytes);
    this.handles.set(key, db);
    return db;
  }

  close(key: string, ignoreErrors = false): void {
    const handle = this.handles.get(key);
    if (!handle) return;
    this.handles.delete(key);
    if (!handle.open) return;
    try {
      handle.close();
    } catch (error) {
      if (!ignoreErrors) throw error;
    }
  }

  closeAll(): void {
    for (const handle of this.handles.values()) {
      if (!handle.open) continue;
      try {
        handle.close();
      } catch {
        // Best-effort shutdown close.
      }
    }
    this.handles.clear();
  }

  private evictToCapacity(maxOpenHandles: number): void {
    while (this.handles.size >= maxOpenHandles) {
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
  }
}
