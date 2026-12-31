import type Database from "better-sqlite3";
import { AppError } from "../errors.js";
import {
  FORBIDDEN_SPACE_VDBE_OPCODES,
  MAX_SERIALIZED_RESULT_BYTES,
  type SpaceDbRunResult,
} from "./space-db-contract.js";
import type { SpaceDbHandlePool, SpaceDbWorkerPool } from "./space-db-pool.js";

interface ExplainRow {
  opcode: string;
  p3: number;
}

function normalizeSqlValue(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  return value;
}

function bindParams(params: unknown): unknown[] {
  if (params === undefined) return [];
  if (Array.isArray(params)) {
    return params.map(normalizeSqlValue);
  }
  if (params !== null && typeof params === "object") {
    const bound: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(params as Record<string, unknown>)) {
      bound[key] = normalizeSqlValue(val);
    }
    return [bound];
  }
  return [normalizeSqlValue(params)];
}

function serializeCellValue(value: unknown): unknown {
  if (typeof value === "bigint") {
    return value >= BigInt(Number.MIN_SAFE_INTEGER) &&
      value <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(value)
      : value.toString();
  }
  if (value instanceof Uint8Array || Buffer.isBuffer(value)) {
    return Buffer.from(value).toString("base64");
  }
  return value;
}

function serializeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = serializeCellValue(value);
  }
  return out;
}

function verifyExplainVdbe(
  db: Database.Database,
  sql: string,
  bound: readonly unknown[] = [],
): void {
  const rows = db.prepare(`EXPLAIN ${sql}`).all(...bound) as ExplainRow[];
  for (const row of rows) {
    if (FORBIDDEN_SPACE_VDBE_OPCODES.has(row.opcode)) {
      throw new AppError(
        400,
        "SPACE_SQL_FORBIDDEN",
        `SQL operation "${row.opcode}" is not permitted in Space databases`,
      );
    }
    if (
      (row.opcode === "OpenRead" || row.opcode === "OpenWrite") &&
      row.p3 !== 0
    ) {
      throw new AppError(
        400,
        "SPACE_SQL_FORBIDDEN",
        "Accessing non-main SQLite databases is not permitted in Space databases",
      );
    }
  }
}

/**
 * Executes validated Space SQL against main-thread handles or the off-thread
 * worker pool while preserving row, byte, transaction, and VDBE bounds.
 */
export class SpaceDbQueryExecutor {
  constructor(
    private readonly handles: SpaceDbHandlePool,
    private readonly workers: SpaceDbWorkerPool,
    private readonly maxRows: number,
  ) {}

  query(
    artifactId: string,
    cleanSql: string,
    params?: unknown,
  ): Array<Record<string, unknown>> {
    const db = this.handles.openHandle(artifactId);
    const bound = bindParams(params);
    verifyExplainVdbe(db, cleanSql, bound);
    const stmt = db.prepare(cleanSql);
    if (!stmt.readonly) {
      this.handles.assertDbSizeWithinLimit(artifactId);
    }
    const rows: Array<Record<string, unknown>> = [];
    let totalBytes = 0;
    try {
      for (const rawRow of stmt.iterate(
        ...bound,
      ) as IterableIterator<Record<string, unknown>>) {
        const serialized = serializeRow(rawRow);
        totalBytes += Buffer.byteLength(JSON.stringify(serialized), "utf8");
        if (totalBytes > MAX_SERIALIZED_RESULT_BYTES) {
          throw new AppError(
            413,
            "SPACE_DB_RESULT_TOO_LARGE",
            `Space database query result exceeds maximum of ${MAX_SERIALIZED_RESULT_BYTES} bytes`,
          );
        }
        rows.push(serialized);
        if (rows.length >= this.maxRows) break;
      }
      if (!stmt.readonly) {
        this.handles.checkpointAndVerifySize(db, artifactId);
      }
      return rows;
    } catch (error) {
      this.handles.rethrowMappedWriteError(error);
    }
  }

  async queryAsync(
    artifactId: string,
    cleanSql: string,
    params?: unknown,
  ): Promise<Array<Record<string, unknown>>> {
    const { dbPath } = this.handles.resolvePaths(artifactId);
    return await this.workers.dispatch<Array<Record<string, unknown>>>({
      op: "query",
      dbPath,
      sql: cleanSql,
      params,
    });
  }

  get(
    artifactId: string,
    cleanSql: string,
    params?: unknown,
  ): Record<string, unknown> | null {
    const db = this.handles.openHandle(artifactId);
    const bound = bindParams(params);
    verifyExplainVdbe(db, cleanSql, bound);
    const stmt = db.prepare(cleanSql);
    if (!stmt.readonly) {
      this.handles.assertDbSizeWithinLimit(artifactId);
    }
    try {
      const row = stmt.get(...bound) as Record<string, unknown> | undefined;
      const serialized = row ? serializeRow(row) : null;
      if (!stmt.readonly) {
        this.handles.checkpointAndVerifySize(db, artifactId);
      }
      return serialized;
    } catch (error) {
      this.handles.rethrowMappedWriteError(error);
    }
  }

  async getAsync(
    artifactId: string,
    cleanSql: string,
    params?: unknown,
  ): Promise<Record<string, unknown> | null> {
    const { dbPath } = this.handles.resolvePaths(artifactId);
    return await this.workers.dispatch<Record<string, unknown> | null>({
      op: "get",
      dbPath,
      sql: cleanSql,
      params,
    });
  }

  run(
    artifactId: string,
    cleanSql: string,
    params?: unknown,
  ): SpaceDbRunResult {
    this.handles.assertDbSizeWithinLimit(artifactId);
    const db = this.handles.openHandle(artifactId);
    const bound = bindParams(params);
    verifyExplainVdbe(db, cleanSql, bound);
    const stmt = db.prepare(cleanSql);
    try {
      const info = stmt.run(...bound);
      this.handles.checkpointAndVerifySize(db, artifactId);
      const rowid = info.lastInsertRowid;
      const lastInsertRowid =
        typeof rowid === "bigint"
          ? rowid >= BigInt(Number.MIN_SAFE_INTEGER) &&
            rowid <= BigInt(Number.MAX_SAFE_INTEGER)
            ? Number(rowid)
            : rowid.toString()
          : rowid;
      return {
        changes: info.changes,
        lastInsertRowid,
      };
    } catch (error) {
      this.handles.rethrowMappedWriteError(error);
    }
  }

  async runAsync(
    artifactId: string,
    cleanSql: string,
    params?: unknown,
  ): Promise<SpaceDbRunResult> {
    const { dbPath } = this.handles.resolvePaths(artifactId);
    return await this.workers.dispatch<SpaceDbRunResult>({
      op: "run",
      dbPath,
      sql: cleanSql,
      params,
    });
  }

  exec(artifactId: string, statements: readonly string[]): void {
    this.handles.assertDbSizeWithinLimit(artifactId);
    const db = this.handles.openHandle(artifactId);
    const hasExplicitTx = statements.some((s) =>
      /^\s*(?:BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(s),
    );
    try {
      const runAll = () => {
        for (const stmtSql of statements) {
          verifyExplainVdbe(db, stmtSql);
          db.exec(stmtSql);
        }
      };
      if (!hasExplicitTx && !db.inTransaction) {
        const tx = db.transaction(runAll);
        tx();
      } else {
        runAll();
      }
      this.handles.checkpointAndVerifySize(db, artifactId);
    } catch (error) {
      this.handles.rethrowMappedWriteError(error);
    }
  }

  async execAsync(
    artifactId: string,
    statements: readonly string[],
  ): Promise<void> {
    const { dbPath } = this.handles.resolvePaths(artifactId);
    await this.workers.dispatch({
      op: "exec",
      dbPath,
      statements: [...statements],
    });
  }
}
