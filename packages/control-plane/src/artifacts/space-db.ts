import { existsSync, mkdirSync, statSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Worker } from "node:worker_threads";
import Database from "better-sqlite3";
import { MAX_SPACE_SCHEMA_SQL_CHARS } from "@muse/shared";
import { AppError } from "../errors.js";
import type {
  SpaceDbWorkerRequest,
  SpaceDbWorkerResponse,
} from "./space-db-worker.js";

export const SAFE_ARTIFACT_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export const DEFAULT_MAX_OPEN_SPACE_DBS = 16;
export const DEFAULT_MAX_SPACE_DB_BYTES = 16 * 1024 * 1024;
export const DEFAULT_MAX_SPACE_DB_ROWS = 500;
export const DEFAULT_SPACE_DB_QUERY_TIMEOUT_MS = 1_500;

const MAX_SERIALIZED_RESULT_BYTES = 4 * 1024 * 1024;
const FORBIDDEN_VDBE_OPCODES: ReadonlySet<string> = new Set([
  "Attach",
  "VOpen",
  "VCreate",
]);

const FORBIDDEN_KEYWORDS: ReadonlySet<string> = new Set([
  "ATTACH",
  "DETACH",
  "PRAGMA",
  "VACUUM",
  "LOAD_EXTENSION",
  "ZEROBLOB",
  "RANDOMBLOB",
  "TEMP",
  "TEMPORARY",
]);

const FORBIDDEN_QUOTED_FUNCTIONS: ReadonlySet<string> = new Set([
  "LOAD_EXTENSION",
  "ZEROBLOB",
  "RANDOMBLOB",
]);

const WRITE_VERBS: ReadonlySet<string> = new Set([
  "INSERT",
  "UPDATE",
  "DELETE",
  "REPLACE",
  "DROP",
  "ALTER",
  "CREATE",
]);

const PROTECTED_SQLITE_SCHEMA_TABLES: ReadonlySet<string> = new Set([
  "sqlite_master",
  "sqlite_schema",
  "sqlite_temp_master",
  "sqlite_temp_schema",
]);

const FORBIDDEN_TEMP_SCHEMA_TABLES: ReadonlySet<string> = new Set([
  "sqlite_temp_master",
  "sqlite_temp_schema",
]);

type SqlToken =
  | { kind: "word"; value: string; upper: string }
  | { kind: "ident"; value: string }
  | { kind: "string"; value: string }
  | { kind: "number"; value: string }
  | { kind: "punct"; value: string };

interface ExplainRow {
  opcode: string;
  p3: number;
}

export interface SpaceDbManagerOptions {
  maxOpenHandles?: number;
  maxDbBytes?: number;
  maxRows?: number;
  queryTimeoutMs?: number;
}

export interface SpaceDbRunResult {
  changes: number;
  lastInsertRowid: number | string;
}

function readDoubledQuote(
  sql: string,
  start: number,
  quote: string,
  label: string,
): { value: string; next: number } {
  let j = start + 1;
  let value = "";
  while (j < sql.length) {
    if (sql[j] === quote) {
      if (sql[j + 1] === quote) {
        value += quote;
        j += 2;
        continue;
      }
      return { value, next: j + 1 };
    }
    value += sql[j];
    j += 1;
  }
  throw new AppError(400, "SPACE_SQL_INVALID", `Unterminated ${label}`);
}

function tokenizeSql(sql: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  let i = 0;
  const n = sql.length;

  while (i < n) {
    const ch = sql[i]!;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === "-" && sql[i + 1] === "-") {
      i += 2;
      while (i < n && sql[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && sql[i + 1] === "*") {
      const close = sql.indexOf("*/", i + 2);
      if (close === -1) {
        throw new AppError(
          400,
          "SPACE_SQL_INVALID",
          "Unterminated block comment",
        );
      }
      i = close + 2;
      continue;
    }
    if ((ch === "x" || ch === "X") && sql[i + 1] === "'") {
      const close = sql.indexOf("'", i + 2);
      if (close === -1) {
        throw new AppError(
          400,
          "SPACE_SQL_INVALID",
          "Unterminated blob literal",
        );
      }
      tokens.push({ kind: "string", value: sql.slice(i + 2, close) });
      i = close + 1;
      continue;
    }
    if (ch === "'") {
      const parsed = readDoubledQuote(sql, i, "'", "string literal");
      tokens.push({ kind: "string", value: parsed.value });
      i = parsed.next;
      continue;
    }
    if (ch === '"' || ch === "`") {
      const parsed = readDoubledQuote(sql, i, ch, "quoted identifier");
      tokens.push({ kind: "ident", value: parsed.value });
      i = parsed.next;
      continue;
    }
    if (ch === "[") {
      const close = sql.indexOf("]", i + 1);
      if (close === -1) {
        throw new AppError(
          400,
          "SPACE_SQL_INVALID",
          "Unterminated bracketed identifier",
        );
      }
      tokens.push({ kind: "ident", value: sql.slice(i + 1, close) });
      i = close + 1;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[0-9._eExXa-fA-F]/.test(sql[j]!)) j += 1;
      tokens.push({ kind: "number", value: sql.slice(i, j) });
      i = j;
      continue;
    }
    if (/[A-Za-z_\u0080-\uffff]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$\u0080-\uffff]/.test(sql[j]!)) j += 1;
      const value = sql.slice(i, j);
      tokens.push({ kind: "word", value, upper: value.toUpperCase() });
      i = j;
      continue;
    }
    tokens.push({ kind: "punct", value: ch });
    i += 1;
  }
  return tokens;
}

function splitStatements(tokens: readonly SqlToken[]): SqlToken[][] {
  const statements: SqlToken[][] = [];
  let current: SqlToken[] = [];
  for (const tok of tokens) {
    if (tok.kind === "punct" && tok.value === ";") {
      if (current.length > 0) {
        statements.push(current);
        current = [];
      }
      continue;
    }
    current.push(tok);
  }
  if (current.length > 0) {
    statements.push(current);
  }
  return statements;
}

function splitRawSqlStatements(sql: string): string[] {
  const out: string[] = [];
  let start = 0;
  let i = 0;
  const n = sql.length;

  while (i < n) {
    const ch = sql[i]!;
    if (ch === "-" && sql[i + 1] === "-") {
      i += 2;
      while (i < n && sql[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && sql[i + 1] === "*") {
      const close = sql.indexOf("*/", i + 2);
      if (close === -1) break;
      i = close + 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const parsed = readDoubledQuote(sql, i, ch, "literal");
      i = parsed.next;
      continue;
    }
    if (ch === "[") {
      const close = sql.indexOf("]", i + 1);
      if (close === -1) break;
      i = close + 1;
      continue;
    }
    if (ch === ";") {
      const chunk = sql.slice(start, i).trim();
      if (chunk.length > 0) out.push(chunk);
      start = i + 1;
    }
    i += 1;
  }
  const tail = sql.slice(start).trim();
  if (tail.length > 0) out.push(tail);
  return out;
}

function findMatchingParen(tokens: readonly SqlToken[], openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    if (tok.kind === "punct" && tok.value === "(") {
      depth += 1;
    } else if (tok.kind === "punct" && tok.value === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function tokenIdentifierLower(tok: SqlToken | undefined): string | null {
  if (!tok) return null;
  if (tok.kind === "word" || tok.kind === "ident") {
    return tok.value.toLowerCase();
  }
  return null;
}

/**
 * Validates every `WITH` clause (including nested CTEs and optional-RECURSIVE
 * SQLite syntax) and rejects any self-recursive or mutually-recursive CTE.
 */
function validateWithClauseAt(tokens: readonly SqlToken[], withIndex: number): void {
  let cursor = withIndex + 1;
  const first = tokens[cursor];
  if (first?.kind === "word" && first.upper === "RECURSIVE") {
    throw new AppError(
      400,
      "SPACE_SQL_FORBIDDEN",
      "WITH RECURSIVE queries are not permitted in Space databases",
    );
  }

  const ctes: Array<{ name: string; body: readonly SqlToken[] }> = [];

  while (cursor < tokens.length) {
    const name = tokenIdentifierLower(tokens[cursor]);
    if (!name) {
      throw new AppError(
        400,
        "SPACE_SQL_FORBIDDEN",
        "Malformed WITH clause is not permitted in Space databases",
      );
    }
    cursor += 1;

    // Optional column list: cte_name(col1, col2)
    if (tokens[cursor]?.kind === "punct" && tokens[cursor]!.value === "(") {
      const closeCols = findMatchingParen(tokens, cursor);
      if (closeCols === -1) {
        throw new AppError(
          400,
          "SPACE_SQL_INVALID",
          "Unterminated CTE column list",
        );
      }
      cursor = closeCols + 1;
    }

    const asTok = tokens[cursor];
    if (!asTok || asTok.kind !== "word" || asTok.upper !== "AS") {
      throw new AppError(
        400,
        "SPACE_SQL_FORBIDDEN",
        "Malformed WITH clause is not permitted in Space databases",
      );
    }
    cursor += 1;

    // Optional [NOT] MATERIALIZED
    const maybeNot = tokens[cursor];
    if (maybeNot?.kind === "word" && maybeNot.upper === "NOT") {
      cursor += 1;
    }
    const maybeMaterialized = tokens[cursor];
    if (
      maybeMaterialized?.kind === "word" &&
      maybeMaterialized.upper === "MATERIALIZED"
    ) {
      cursor += 1;
    }

    if (tokens[cursor]?.kind !== "punct" || tokens[cursor]!.value !== "(") {
      throw new AppError(
        400,
        "SPACE_SQL_FORBIDDEN",
        "Malformed WITH clause is not permitted in Space databases",
      );
    }
    const closeBody = findMatchingParen(tokens, cursor);
    if (closeBody === -1) {
      throw new AppError(
        400,
        "SPACE_SQL_INVALID",
        "Unterminated CTE body",
      );
    }
    const body = tokens.slice(cursor + 1, closeBody);
    ctes.push({ name, body });
    cursor = closeBody + 1;

    if (tokens[cursor]?.kind === "punct" && tokens[cursor]!.value === ",") {
      cursor += 1;
      continue;
    }
    break;
  }

  for (let i = 0; i < ctes.length; i += 1) {
    const disallowed = new Set<string>();
    for (let j = i; j < ctes.length; j += 1) {
      disallowed.add(ctes[j]!.name);
    }
    const cte = ctes[i]!;
    for (const bodyTok of cte.body) {
      const ref = tokenIdentifierLower(bodyTok);
      if (ref && disallowed.has(ref)) {
        throw new AppError(
          400,
          "SPACE_SQL_FORBIDDEN",
          `Recursive CTE "${cte.name}" is not permitted in Space databases`,
        );
      }
    }
  }
}

function validateStatementTokens(tokens: readonly SqlToken[]): void {
  let hasWriteVerb = false;
  let referencesProtectedSchema = false;

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    const next = tokens[i + 1];

    if (tok.kind === "word" || tok.kind === "ident") {
      const lower = tok.value.toLowerCase();
      if (/^pragma_/i.test(tok.value)) {
        throw new AppError(
          400,
          "SPACE_SQL_FORBIDDEN",
          `SQL pragma table-valued function "${tok.value}" is not permitted in Space databases`,
        );
      }
      if (lower === "temp" && next?.kind === "punct" && next.value === ".") {
        throw new AppError(
          400,
          "SPACE_SQL_FORBIDDEN",
          "Accessing the temp schema is not permitted in Space databases",
        );
      }
      if (FORBIDDEN_TEMP_SCHEMA_TABLES.has(lower)) {
        throw new AppError(
          400,
          "SPACE_SQL_FORBIDDEN",
          `Accessing "${tok.value}" is not permitted in Space databases`,
        );
      }
      if (PROTECTED_SQLITE_SCHEMA_TABLES.has(lower)) {
        referencesProtectedSchema = true;
      }
    }

    if (tok.kind === "word") {
      if (FORBIDDEN_KEYWORDS.has(tok.upper)) {
        throw new AppError(
          400,
          "SPACE_SQL_FORBIDDEN",
          `SQL keyword "${tok.upper}" is not permitted in Space databases`,
        );
      }
      if (
        tok.upper === "VIRTUAL" &&
        next?.kind === "word" &&
        next.upper === "TABLE"
      ) {
        throw new AppError(
          400,
          "SPACE_SQL_FORBIDDEN",
          "CREATE VIRTUAL TABLE is not permitted in Space databases",
        );
      }
      if (tok.upper === "WITH") {
        validateWithClauseAt(tokens, i);
      }
      if (WRITE_VERBS.has(tok.upper)) {
        hasWriteVerb = true;
      }
    } else if (tok.kind === "ident") {
      const upper = tok.value.toUpperCase();
      if (
        FORBIDDEN_QUOTED_FUNCTIONS.has(upper) &&
        next?.kind === "punct" &&
        next.value === "("
      ) {
        throw new AppError(
          400,
          "SPACE_SQL_FORBIDDEN",
          `SQL function "${upper}" is not permitted in Space databases`,
        );
      }
    }
  }

  if (hasWriteVerb && referencesProtectedSchema) {
    throw new AppError(
      400,
      "SPACE_SQL_FORBIDDEN",
      "Direct modification of sqlite_master/sqlite_schema is not permitted",
    );
  }
}

export function validateSpaceSql(
  rawSql: string,
  options: { allowMultiStatement: boolean },
): string {
  if (typeof rawSql !== "string") {
    throw new AppError(400, "SPACE_SQL_INVALID", "SQL must be a string");
  }
  if (rawSql.includes("\0")) {
    throw new AppError(
      400,
      "SPACE_SQL_INVALID",
      "SQL must not contain null bytes",
    );
  }
  if (rawSql.length > MAX_SPACE_SCHEMA_SQL_CHARS) {
    throw new AppError(
      400,
      "SPACE_SQL_INVALID",
      `SQL exceeds maximum length of ${MAX_SPACE_SCHEMA_SQL_CHARS} characters`,
    );
  }
  const trimmed = rawSql.trim();
  if (trimmed.length === 0) {
    throw new AppError(400, "SPACE_SQL_INVALID", "SQL must not be empty");
  }

  const tokens = tokenizeSql(rawSql);
  if (tokens.length === 0) {
    throw new AppError(400, "SPACE_SQL_INVALID", "SQL must contain a statement");
  }

  if (!options.allowMultiStatement) {
    for (let i = 0; i < tokens.length; i += 1) {
      const tok = tokens[i]!;
      if (tok.kind === "punct" && tok.value === ";" && i !== tokens.length - 1) {
        throw new AppError(
          400,
          "SPACE_SQL_MULTI_STATEMENT",
          "Multi-statement SQL is only permitted in exec/initSchema",
        );
      }
    }
  }

  const statements = splitStatements(tokens);
  if (statements.length === 0) {
    throw new AppError(400, "SPACE_SQL_INVALID", "SQL must contain a statement");
  }
  if (!options.allowMultiStatement && statements.length > 1) {
    throw new AppError(
      400,
      "SPACE_SQL_MULTI_STATEMENT",
      "Multi-statement SQL is only permitted in exec/initSchema",
    );
  }

  for (const statement of statements) {
    validateStatementTokens(statement);
  }

  return trimmed;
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

function serializeRow(
  row: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = serializeCellValue(value);
  }
  return out;
}

function fileSizeOrZero(filePath: string): number {
  try {
    return statSync(filePath).size;
  } catch {
    return 0;
  }
}

function verifyExplainVdbe(
  db: Database.Database,
  sql: string,
  bound: readonly unknown[] = [],
): void {
  const rows = db.prepare(`EXPLAIN ${sql}`).all(...bound) as ExplainRow[];
  for (const row of rows) {
    if (FORBIDDEN_VDBE_OPCODES.has(row.opcode)) {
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

function resolveWorkerUrl(): URL {
  const currentUrl = import.meta.url;
  const workerFileName = currentUrl.endsWith(".ts")
    ? "space-db-worker.ts"
    : "space-db-worker.js";
  return new URL(`./${workerFileName}`, currentUrl);
}

interface QueuedWorkerTask {
  req: Omit<SpaceDbWorkerRequest, "id" | "deadlineMs">;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

/**
 * Manages per-Space isolated SQLite databases stored under
 * `<dataDir>/spaces/<artifactId>/app.db` with strict path containment,
 * LRU open-handle bounding, SQL & VDBE escape guards, row/size caps, and
 * off-thread killable worker execution for async Space actions.
 */
export class SpaceDbManager {
  private readonly spacesRoot: string;
  private readonly maxOpenHandles: number;
  private readonly maxDbBytes: number;
  private readonly maxRows: number;
  private readonly queryTimeoutMs: number;
  private readonly handles = new Map<string, Database.Database>();

  private worker: Worker | null = null;
  private nextWorkerReqId = 1;
  private workerQueue: QueuedWorkerTask[] = [];
  private activeWorkerTask: {
    id: number;
    timer: ReturnType<typeof setTimeout>;
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
  } | null = null;

  constructor(dataDir: string, options: SpaceDbManagerOptions = {}) {
    this.spacesRoot = path.resolve(dataDir, "spaces");
    this.maxOpenHandles = Math.max(
      1,
      Math.floor(options.maxOpenHandles ?? DEFAULT_MAX_OPEN_SPACE_DBS),
    );
    this.maxDbBytes = Math.max(
      1,
      Math.floor(options.maxDbBytes ?? DEFAULT_MAX_SPACE_DB_BYTES),
    );
    this.maxRows = Math.max(
      1,
      Math.floor(options.maxRows ?? DEFAULT_MAX_SPACE_DB_ROWS),
    );
    this.queryTimeoutMs = Math.max(
      25,
      Math.floor(options.queryTimeoutMs ?? DEFAULT_SPACE_DB_QUERY_TIMEOUT_MS),
    );
  }

  private resolvePaths(artifactId: string): { spaceDir: string; dbPath: string } {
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

  private assertDbSizeWithinLimit(
    artifactId: string,
    strictGreater = false,
  ): void {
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

  private checkpointAndVerifySize(
    db: Database.Database,
    artifactId: string,
  ): void {
    if (!db.inTransaction) {
      try {
        db.pragma("wal_checkpoint(TRUNCATE)");
      } catch {
        // Best-effort checkpoint if busy.
      }
    }
    this.assertDbSizeWithinLimit(artifactId, true);
  }

  private rethrowMappedWriteError(error: unknown): never {
    if (error instanceof AppError) throw error;
    if (error instanceof Error) {
      const errCode =
        "code" in error && typeof (error as { code?: unknown }).code === "string"
          ? (error as { code: string }).code
          : "";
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

  private openHandle(artifactId: string): Database.Database {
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
    const deadlineMs = Date.now() + this.queryTimeoutMs;

    const timer = setTimeout(() => {
      if (this.activeWorkerTask?.id !== id) return;
      const timedOut = this.activeWorkerTask;
      this.activeWorkerTask = null;
      this.terminateCurrentWorker();
      timedOut.reject(
        new AppError(
          503,
          "SPACE_DB_TIMEOUT",
          `Space database query timed out after ${this.queryTimeoutMs}ms`,
        ),
      );
      this.pumpWorkerQueue();
    }, this.queryTimeoutMs);
    timer.unref?.();

    this.activeWorkerTask = {
      id,
      timer,
      resolve: task.resolve,
      reject: task.reject,
    };

    const payload: SpaceDbWorkerRequest = {
      ...task.req,
      id,
      deadlineMs,
    };
    worker.postMessage(payload);
  }

  private dispatchWorker<T>(
    req: Omit<SpaceDbWorkerRequest, "id" | "deadlineMs">,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.workerQueue.push({
        req,
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      this.pumpWorkerQueue();
    });
  }

  hasDb(artifactId: string): boolean {
    if (!SAFE_ARTIFACT_ID_RE.test(artifactId)) return false;
    const { dbPath } = this.resolvePaths(artifactId);
    return existsSync(dbPath);
  }

  initSchema(artifactId: string, schemaSql: string): void {
    this.exec(artifactId, schemaSql);
  }

  async initSchemaAsync(artifactId: string, schemaSql: string): Promise<void> {
    await this.execAsync(artifactId, schemaSql);
  }

  query(
    artifactId: string,
    sql: string,
    params?: unknown,
  ): Array<Record<string, unknown>> {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: false });
    const db = this.openHandle(artifactId);
    const bound = bindParams(params);
    verifyExplainVdbe(db, cleanSql, bound);
    const stmt = db.prepare(cleanSql);
    if (!stmt.readonly) {
      this.assertDbSizeWithinLimit(artifactId);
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
        this.checkpointAndVerifySize(db, artifactId);
      }
      return rows;
    } catch (error) {
      this.rethrowMappedWriteError(error);
    }
  }

  async queryAsync(
    artifactId: string,
    sql: string,
    params?: unknown,
  ): Promise<Array<Record<string, unknown>>> {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: false });
    const { dbPath } = this.resolvePaths(artifactId);
    return await this.dispatchWorker<Array<Record<string, unknown>>>({
      op: "query",
      dbPath,
      sql: cleanSql,
      params,
      maxOpenHandles: this.maxOpenHandles,
      maxDbBytes: this.maxDbBytes,
      maxRows: this.maxRows,
    });
  }

  get(
    artifactId: string,
    sql: string,
    params?: unknown,
  ): Record<string, unknown> | null {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: false });
    const db = this.openHandle(artifactId);
    const bound = bindParams(params);
    verifyExplainVdbe(db, cleanSql, bound);
    const stmt = db.prepare(cleanSql);
    if (!stmt.readonly) {
      this.assertDbSizeWithinLimit(artifactId);
    }
    try {
      const row = stmt.get(...bound) as Record<string, unknown> | undefined;
      const serialized = row ? serializeRow(row) : null;
      if (!stmt.readonly) {
        this.checkpointAndVerifySize(db, artifactId);
      }
      return serialized;
    } catch (error) {
      this.rethrowMappedWriteError(error);
    }
  }

  async getAsync(
    artifactId: string,
    sql: string,
    params?: unknown,
  ): Promise<Record<string, unknown> | null> {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: false });
    const { dbPath } = this.resolvePaths(artifactId);
    return await this.dispatchWorker<Record<string, unknown> | null>({
      op: "get",
      dbPath,
      sql: cleanSql,
      params,
      maxOpenHandles: this.maxOpenHandles,
      maxDbBytes: this.maxDbBytes,
      maxRows: this.maxRows,
    });
  }

  run(
    artifactId: string,
    sql: string,
    params?: unknown,
  ): SpaceDbRunResult {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: false });
    this.assertDbSizeWithinLimit(artifactId);
    const db = this.openHandle(artifactId);
    const bound = bindParams(params);
    verifyExplainVdbe(db, cleanSql, bound);
    const stmt = db.prepare(cleanSql);
    try {
      const info = stmt.run(...bound);
      this.checkpointAndVerifySize(db, artifactId);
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
      this.rethrowMappedWriteError(error);
    }
  }

  async runAsync(
    artifactId: string,
    sql: string,
    params?: unknown,
  ): Promise<SpaceDbRunResult> {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: false });
    const { dbPath } = this.resolvePaths(artifactId);
    return await this.dispatchWorker<SpaceDbRunResult>({
      op: "run",
      dbPath,
      sql: cleanSql,
      params,
      maxOpenHandles: this.maxOpenHandles,
      maxDbBytes: this.maxDbBytes,
      maxRows: this.maxRows,
    });
  }

  exec(artifactId: string, sql: string): void {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: true });
    this.assertDbSizeWithinLimit(artifactId);
    const db = this.openHandle(artifactId);
    const statements = splitRawSqlStatements(cleanSql);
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
      this.checkpointAndVerifySize(db, artifactId);
    } catch (error) {
      this.rethrowMappedWriteError(error);
    }
  }

  async execAsync(artifactId: string, sql: string): Promise<void> {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: true });
    const { dbPath } = this.resolvePaths(artifactId);
    const statements = splitRawSqlStatements(cleanSql);
    await this.dispatchWorker({
      op: "exec",
      dbPath,
      statements,
      maxOpenHandles: this.maxOpenHandles,
      maxDbBytes: this.maxDbBytes,
      maxRows: this.maxRows,
    });
  }

  close(artifactId: string): void {
    const handle = this.handles.get(artifactId);
    if (handle) {
      this.handles.delete(artifactId);
      if (handle.open) {
        handle.close();
      }
    }
    if (this.worker && SAFE_ARTIFACT_ID_RE.test(artifactId)) {
      const { dbPath } = this.resolvePaths(artifactId);
      void this.dispatchWorker({
        op: "close",
        dbPath,
        maxOpenHandles: this.maxOpenHandles,
        maxDbBytes: this.maxDbBytes,
        maxRows: this.maxRows,
      }).catch(() => undefined);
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

  async remove(artifactId: string): Promise<void> {
    if (!SAFE_ARTIFACT_ID_RE.test(artifactId)) return;
    const { spaceDir, dbPath } = this.resolvePaths(artifactId);
    const handle = this.handles.get(artifactId);
    if (handle) {
      this.handles.delete(artifactId);
      if (handle.open) handle.close();
    }
    if (this.worker) {
      await this.dispatchWorker({
        op: "close",
        dbPath,
        maxOpenHandles: this.maxOpenHandles,
        maxDbBytes: this.maxDbBytes,
        maxRows: this.maxRows,
      }).catch(() => undefined);
    }
    await fs.rm(spaceDir, { recursive: true, force: true });
  }

  async removeAll(): Promise<void> {
    this.closeAll();
    await fs.rm(this.spacesRoot, { recursive: true, force: true });
  }
}
