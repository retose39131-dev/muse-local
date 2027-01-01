import type Database from "better-sqlite3";
import {
  FORBIDDEN_SPACE_VDBE_OPCODES,
  MAX_SERIALIZED_RESULT_BYTES,
} from "./space-db-contract.js";
import {
  BoundedSqliteHandles,
  applySqliteMaxPageCount,
  checkpointSqliteWal,
  isSqliteFullError,
  sqliteSizeExceeded,
  sqliteTooLargeMessage,
} from "./space-db-sqlite-utils.js";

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

interface ExplainRow {
  opcode: string;
  p3: number;
}

export class WorkerSqlError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const handles = new BoundedSqliteHandles();

function assertDbSizeWithinLimit(
  dbPath: string,
  maxDbBytes: number,
  strictGreater = false,
): void {
  if (sqliteSizeExceeded(dbPath, maxDbBytes, strictGreater)) {
    throw new WorkerSqlError(
      413,
      "SPACE_DB_TOO_LARGE",
      sqliteTooLargeMessage(maxDbBytes),
    );
  }
}

export function normalizeSqlValue(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  return value;
}

export function bindParams(params: unknown): unknown[] {
  if (params === undefined) return [];
  if (Array.isArray(params)) {
    return params.map(normalizeSqlValue);
  }
  if (params !== null && typeof params === "object") {
    const bound: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(params)) {
      bound[key] = normalizeSqlValue(value);
    }
    return [bound];
  }
  return [normalizeSqlValue(params)];
}

function serializeBigInt(value: bigint): number | string {
  return value >= BigInt(Number.MIN_SAFE_INTEGER) &&
    value <= BigInt(Number.MAX_SAFE_INTEGER)
    ? Number(value)
    : value.toString();
}

export function serializeCellValue(value: unknown): unknown {
  if (typeof value === "bigint") {
    return serializeBigInt(value);
  }
  if (value instanceof Uint8Array || Buffer.isBuffer(value)) {
    return Buffer.from(value).toString("base64");
  }
  return value;
}

export function serializeRow(
  row: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = serializeCellValue(value);
  }
  return out;
}

function isExplainRow(value: unknown): value is ExplainRow {
  if (!value || typeof value !== "object") return false;
  if (!("opcode" in value) || typeof value.opcode !== "string") return false;
  return "p3" in value && typeof value.p3 === "number";
}

function isRowRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function verifyExplainVdbe(
  db: Database.Database,
  sql: string,
  bound: readonly unknown[] = [],
): void {
  const rows: unknown[] = db.prepare(`EXPLAIN ${sql}`).all(...bound);
  for (const row of rows) {
    if (!isExplainRow(row)) continue;
    if (FORBIDDEN_SPACE_VDBE_OPCODES.has(row.opcode)) {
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
  return handles.acquire(dbPath, {
    maxOpenHandles,
    maxDbBytes,
    resolveDbPath: () => dbPath,
    refreshExisting: (db) => applySqliteMaxPageCount(db, maxDbBytes),
  });
}

function checkpointAndVerifySize(
  db: Database.Database,
  dbPath: string,
  maxDbBytes: number,
): void {
  checkpointSqliteWal(db);
  assertDbSizeWithinLimit(dbPath, maxDbBytes, true);
}

export interface MappedSqliteError {
  status: number;
  code: string;
  message: string;
}

export function mapSqliteError(
  error: unknown,
  maxDbBytes: number,
): MappedSqliteError {
  if (error instanceof WorkerSqlError) {
    return { status: error.status, code: error.code, message: error.message };
  }
  if (error instanceof Error) {
    if (isSqliteFullError(error)) {
      return {
        status: 413,
        code: "SPACE_DB_TOO_LARGE",
        message: sqliteTooLargeMessage(maxDbBytes),
      };
    }
    const code =
      "code" in error && typeof error.code === "string" ? error.code : "";
    return {
      status: 400,
      code: code || "SPACE_SQL_ERROR",
      message: error.message,
    };
  }
  return {
    status: 500,
    code: "SPACE_SQL_ERROR",
    message: String(error),
  };
}

function executeQuery(
  db: Database.Database,
  dbPath: string,
  req: SpaceDbWorkerRequest,
  sql: string,
): unknown[] {
  const bound = bindParams(req.params);
  verifyExplainVdbe(db, sql, bound);
  const stmt = db.prepare(sql);
  if (!stmt.readonly) {
    assertDbSizeWithinLimit(dbPath, req.maxDbBytes);
  }
  const rows: Array<Record<string, unknown>> = [];
  let totalBytes = 0;
  for (const rawRow of stmt.iterate(...bound)) {
    if (Date.now() > req.deadlineMs) {
      throw new WorkerSqlError(
        503,
        "SPACE_DB_TIMEOUT",
        "Space database query timed out",
      );
    }
    if (!isRowRecord(rawRow)) continue;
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

function executeGet(
  db: Database.Database,
  dbPath: string,
  req: SpaceDbWorkerRequest,
  sql: string,
): Record<string, unknown> | null {
  const bound = bindParams(req.params);
  verifyExplainVdbe(db, sql, bound);
  const stmt = db.prepare(sql);
  if (!stmt.readonly) {
    assertDbSizeWithinLimit(dbPath, req.maxDbBytes);
  }
  const row = stmt.get(...bound);
  const serialized = isRowRecord(row) ? serializeRow(row) : null;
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

function executeRun(
  db: Database.Database,
  dbPath: string,
  req: SpaceDbWorkerRequest,
  sql: string,
): { changes: number; lastInsertRowid: number | string } {
  const bound = bindParams(req.params);
  assertDbSizeWithinLimit(dbPath, req.maxDbBytes);
  verifyExplainVdbe(db, sql, bound);
  const stmt = db.prepare(sql);
  const info = stmt.run(...bound);
  checkpointAndVerifySize(db, dbPath, req.maxDbBytes);
  const rowid = info.lastInsertRowid;
  return {
    changes: info.changes,
    lastInsertRowid:
      typeof rowid === "bigint" ? serializeBigInt(rowid) : rowid,
  };
}

function executeExec(
  db: Database.Database,
  dbPath: string,
  req: SpaceDbWorkerRequest,
): { ok: true } {
  const statements = req.statements ?? [];
  assertDbSizeWithinLimit(dbPath, req.maxDbBytes);
  const hasExplicitTx = statements.some((statement) =>
    /^\s*(?:BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(statement),
  );
  const runAll = () => {
    for (const statement of statements) {
      if (Date.now() > req.deadlineMs) {
        throw new WorkerSqlError(
          503,
          "SPACE_DB_TIMEOUT",
          "Space database exec timed out",
        );
      }
      verifyExplainVdbe(db, statement);
      db.exec(statement);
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

export function executeSpaceDbWorkerRequest(req: SpaceDbWorkerRequest): unknown {
  if (req.op === "closeAll") {
    handles.closeAll();
    return { ok: true };
  }
  if (req.op === "close") {
    if (req.dbPath) handles.close(req.dbPath, true);
    return { ok: true };
  }

  const dbPath = req.dbPath;
  if (!dbPath) {
    throw new WorkerSqlError(400, "INVALID_ARTIFACT_ID", "Missing dbPath");
  }

  const db = openHandle(dbPath, req.maxOpenHandles, req.maxDbBytes);
  const sql = req.sql ?? "";

  if (req.op === "query") {
    return executeQuery(db, dbPath, req, sql);
  }
  if (req.op === "get") {
    return executeGet(db, dbPath, req, sql);
  }
  if (req.op === "run") {
    return executeRun(db, dbPath, req, sql);
  }
  if (req.op === "exec") {
    return executeExec(db, dbPath, req);
  }
  throw new WorkerSqlError(
    400,
    "SPACE_SQL_INVALID",
    `Unknown worker op: ${String(req.op)}`,
  );
}
