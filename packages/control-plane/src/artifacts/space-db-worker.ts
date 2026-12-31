import { mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { parentPort } from "node:worker_threads";
import Database from "better-sqlite3";

const MAX_SERIALIZED_RESULT_BYTES = 4 * 1024 * 1024;
const FORBIDDEN_VDBE_OPCODES = new Set(["Attach", "VOpen", "VCreate"]);

interface ExplainRow {
  opcode: string;
  p3: number;
}

export interface SpaceDbWorkerRequest {
  id: number;
  op: "query" | "get" | "run" | "exec" | "close" | "closeAll";
  dbPath?: string;
  sql?: string;
  statements?: string[];
  params?: unknown;
  maxOpenHandles: number;
  maxDbBytes: number;
  maxRows: number;
  deadlineMs: number;
}

export interface SpaceDbWorkerResponse {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: {
    status: number;
    code: string;
    message: string;
  };
}

class WorkerSqlError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const handles = new Map<string, Database.Database>();

function fileSizeOrZero(filePath: string): number {
  try {
    return statSync(filePath).size;
  } catch {
    return 0;
  }
}

function assertDbSizeWithinLimit(
  dbPath: string,
  maxDbBytes: number,
  strictGreater = false,
): void {
  const totalBytes = fileSizeOrZero(dbPath) + fileSizeOrZero(`${dbPath}-wal`);
  if (strictGreater ? totalBytes > maxDbBytes : totalBytes >= maxDbBytes) {
    throw new WorkerSqlError(
      413,
      "SPACE_DB_TOO_LARGE",
      `Space database exceeds maximum size of ${maxDbBytes} bytes`,
    );
  }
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
    if (FORBIDDEN_VDBE_OPCODES.has(row.opcode)) {
      throw new WorkerSqlError(
        400,
        "SPACE_SQL_FORBIDDEN",
        `SQL operation "${row.opcode}" is not permitted in Space databases`,
      );
    }
    if (
      (row.opcode === "OpenRead" || row.opcode === "OpenWrite") &&
      row.p3 !== 0
    ) {
      throw new WorkerSqlError(
        400,
        "SPACE_SQL_FORBIDDEN",
        "Accessing non-main SQLite databases is not permitted in Space databases",
      );
    }
  }
}

function openHandle(
  dbPath: string,
  maxOpenHandles: number,
  maxDbBytes: number,
): Database.Database {
  const existing = handles.get(dbPath);
  if (existing) {
    handles.delete(dbPath);
    if (existing.open) {
      const pageSize = Number(existing.pragma("page_size", { simple: true })) || 4096;
      const maxPages = Math.max(1, Math.floor(maxDbBytes / pageSize));
      existing.pragma(`max_page_count = ${maxPages}`);
      handles.set(dbPath, existing);
      return existing;
    }
  }

  while (handles.size >= maxOpenHandles) {
    const oldestKey = handles.keys().next().value;
    if (oldestKey === undefined) break;
    const oldestHandle = handles.get(oldestKey);
    handles.delete(oldestKey);
    if (oldestHandle?.open) {
      try {
        oldestHandle.close();
      } catch {
        // Best-effort LRU close.
      }
    }
  }

  mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 3000");
  const pageSize = Number(db.pragma("page_size", { simple: true })) || 4096;
  const maxPages = Math.max(1, Math.floor(maxDbBytes / pageSize));
  db.pragma(`max_page_count = ${maxPages}`);
  handles.set(dbPath, db);
  return db;
}

function checkpointAndVerifySize(
  db: Database.Database,
  dbPath: string,
  maxDbBytes: number,
): void {
  if (!db.inTransaction) {
    try {
      db.pragma("wal_checkpoint(TRUNCATE)");
    } catch {
      // Best-effort checkpoint if busy.
    }
  }
  assertDbSizeWithinLimit(dbPath, maxDbBytes, true);
}

function mapSqliteError(error: unknown, maxDbBytes: number): {
  status: number;
  code: string;
  message: string;
} {
  if (error instanceof WorkerSqlError) {
    return { status: error.status, code: error.code, message: error.message };
  }
  if (error instanceof Error) {
    const errCode =
      "code" in error && typeof (error as { code?: unknown }).code === "string"
        ? (error as { code: string }).code
        : "";
    if (errCode === "SQLITE_FULL" || /database or disk is full/i.test(error.message)) {
      return {
        status: 413,
        code: "SPACE_DB_TOO_LARGE",
        message: `Space database exceeds maximum size of ${maxDbBytes} bytes`,
      };
    }
    return {
      status: 400,
      code: errCode || "SPACE_SQL_ERROR",
      message: error.message,
    };
  }
  return {
    status: 500,
    code: "SPACE_SQL_ERROR",
    message: String(error),
  };
}

function closeHandle(dbPath: string): void {
  const handle = handles.get(dbPath);
  if (!handle) return;
  handles.delete(dbPath);
  if (handle.open) {
    try {
      handle.close();
    } catch {
      // Ignore close errors.
    }
  }
}

function closeAllHandles(): void {
  for (const handle of handles.values()) {
    if (handle.open) {
      try {
        handle.close();
      } catch {
        // Best-effort shutdown close.
      }
    }
  }
  handles.clear();
}

function executeRequest(req: SpaceDbWorkerRequest): unknown {
  if (req.op === "closeAll") {
    closeAllHandles();
    return { ok: true };
  }
  if (req.op === "close") {
    if (req.dbPath) closeHandle(req.dbPath);
    return { ok: true };
  }

  const dbPath = req.dbPath;
  if (!dbPath) {
    throw new WorkerSqlError(400, "INVALID_ARTIFACT_ID", "Missing dbPath");
  }

  const db = openHandle(dbPath, req.maxOpenHandles, req.maxDbBytes);

  if (req.op === "query") {
    const sql = req.sql ?? "";
    const bound = bindParams(req.params);
    verifyExplainVdbe(db, sql, bound);
    const stmt = db.prepare(sql);
    if (!stmt.readonly) {
      assertDbSizeWithinLimit(dbPath, req.maxDbBytes);
    }
    const rows: Array<Record<string, unknown>> = [];
    let totalBytes = 0;
    for (const rawRow of stmt.iterate(
      ...bound,
    ) as IterableIterator<Record<string, unknown>>) {
      if (Date.now() > req.deadlineMs) {
        throw new WorkerSqlError(
          503,
          "SPACE_DB_TIMEOUT",
          "Space database query timed out",
        );
      }
      const serialized = serializeRow(rawRow);
      totalBytes += Buffer.byteLength(JSON.stringify(serialized), "utf8");
      if (totalBytes > MAX_SERIALIZED_RESULT_BYTES) {
        throw new WorkerSqlError(
          413,
          "SPACE_DB_RESULT_TOO_LARGE",
          `Space database query result exceeds maximum of ${MAX_SERIALIZED_RESULT_BYTES} bytes`,
        );
      }
      rows.push(serialized);
      if (rows.length >= req.maxRows) break;
    }
    if (!stmt.readonly) {
      checkpointAndVerifySize(db, dbPath, req.maxDbBytes);
    }
    return rows;
  }

  if (req.op === "get") {
    const sql = req.sql ?? "";
    const bound = bindParams(req.params);
    verifyExplainVdbe(db, sql, bound);
    const stmt = db.prepare(sql);
    if (!stmt.readonly) {
      assertDbSizeWithinLimit(dbPath, req.maxDbBytes);
    }
    const row = stmt.get(...bound) as Record<string, unknown> | undefined;
    const serialized = row ? serializeRow(row) : null;
    if (
      serialized &&
      Buffer.byteLength(JSON.stringify(serialized), "utf8") >
        MAX_SERIALIZED_RESULT_BYTES
    ) {
      throw new WorkerSqlError(
        413,
        "SPACE_DB_RESULT_TOO_LARGE",
        `Space database query result exceeds maximum of ${MAX_SERIALIZED_RESULT_BYTES} bytes`,
      );
    }
    if (!stmt.readonly) {
      checkpointAndVerifySize(db, dbPath, req.maxDbBytes);
    }
    return serialized;
  }

  if (req.op === "run") {
    const sql = req.sql ?? "";
    const bound = bindParams(req.params);
    assertDbSizeWithinLimit(dbPath, req.maxDbBytes);
    verifyExplainVdbe(db, sql, bound);
    const stmt = db.prepare(sql);
    const info = stmt.run(...bound);
    checkpointAndVerifySize(db, dbPath, req.maxDbBytes);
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
  }

  if (req.op === "exec") {
    const statements = req.statements ?? [];
    assertDbSizeWithinLimit(dbPath, req.maxDbBytes);
    const hasExplicitTx = statements.some((s) =>
      /^\s*(?:BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(s),
    );
    const runAll = () => {
      for (const stmtSql of statements) {
        if (Date.now() > req.deadlineMs) {
          throw new WorkerSqlError(
            503,
            "SPACE_DB_TIMEOUT",
            "Space database exec timed out",
          );
        }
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
    checkpointAndVerifySize(db, dbPath, req.maxDbBytes);
    return { ok: true };
  }

  throw new WorkerSqlError(400, "SPACE_SQL_INVALID", `Unknown worker op: ${String(req.op)}`);
}

if (parentPort) {
  parentPort.on("message", (req: SpaceDbWorkerRequest) => {
    try {
      const result = executeRequest(req);
      const response: SpaceDbWorkerResponse = { id: req.id, ok: true, result };
      parentPort!.postMessage(response);
    } catch (error) {
      const response: SpaceDbWorkerResponse = {
        id: req.id,
        ok: false,
        error: mapSqliteError(error, req.maxDbBytes),
      };
      parentPort!.postMessage(response);
    }
  });
}
