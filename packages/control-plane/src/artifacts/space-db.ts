import { existsSync, mkdirSync, statSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import Database from "better-sqlite3";
import { MAX_SPACE_SCHEMA_SQL_CHARS } from "@muse/shared";
import { AppError } from "../errors.js";

export const SAFE_ARTIFACT_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export const DEFAULT_MAX_OPEN_SPACE_DBS = 16;
export const DEFAULT_MAX_SPACE_DB_BYTES = 16 * 1024 * 1024;
export const DEFAULT_MAX_SPACE_DB_ROWS = 500;

const FORBIDDEN_KEYWORDS: ReadonlySet<string> = new Set([
  "ATTACH",
  "DETACH",
  "PRAGMA",
  "VACUUM",
  "LOAD_EXTENSION",
  "ZEROBLOB",
  "RANDOMBLOB",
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

type SqlToken =
  | { kind: "word"; value: string; upper: string }
  | { kind: "ident"; value: string }
  | { kind: "string"; value: string }
  | { kind: "number"; value: string }
  | { kind: "punct"; value: string };

export interface SpaceDbManagerOptions {
  maxOpenHandles?: number;
  maxDbBytes?: number;
  maxRows?: number;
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

function validateStatementTokens(tokens: readonly SqlToken[]): void {
  let hasWriteVerb = false;
  let referencesProtectedSchema = false;

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    const next = tokens[i + 1];

    if (tok.kind === "word") {
      if (FORBIDDEN_KEYWORDS.has(tok.upper)) {
        throw new AppError(
          400,
          "SPACE_SQL_FORBIDDEN",
          `SQL keyword "${tok.upper}" is not permitted in Space databases`,
        );
      }
      if (
        tok.upper === "WITH" &&
        next?.kind === "word" &&
        next.upper === "RECURSIVE"
      ) {
        throw new AppError(
          400,
          "SPACE_SQL_FORBIDDEN",
          "WITH RECURSIVE queries are not permitted in Space databases",
        );
      }
      if (WRITE_VERBS.has(tok.upper)) {
        hasWriteVerb = true;
      }
      if (PROTECTED_SQLITE_SCHEMA_TABLES.has(tok.value.toLowerCase())) {
        referencesProtectedSchema = true;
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
      if (PROTECTED_SQLITE_SCHEMA_TABLES.has(tok.value.toLowerCase())) {
        referencesProtectedSchema = true;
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

/**
 * Manages per-Space isolated SQLite databases stored under
 * `<dataDir>/spaces/<artifactId>/app.db` with strict path containment,
 * LRU open-handle bounding, SQL escape guards, and row/size caps.
 */
export class SpaceDbManager {
  private readonly spacesRoot: string;
  private readonly maxOpenHandles: number;
  private readonly maxDbBytes: number;
  private readonly maxRows: number;
  private readonly handles = new Map<string, Database.Database>();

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

  private assertDbSizeWithinLimit(artifactId: string): void {
    const { dbPath } = this.resolvePaths(artifactId);
    const totalBytes =
      fileSizeOrZero(dbPath) + fileSizeOrZero(`${dbPath}-wal`);
    if (totalBytes >= this.maxDbBytes) {
      throw new AppError(
        413,
        "SPACE_DB_TOO_LARGE",
        `Space database exceeds maximum size of ${this.maxDbBytes} bytes`,
      );
    }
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
    if (this.maxDbBytes >= 65_536) {
      const pageSize = Number(db.pragma("page_size", { simple: true })) || 4096;
      const maxPages = Math.max(16, Math.floor(this.maxDbBytes / pageSize));
      db.pragma(`max_page_count = ${maxPages}`);
    }
    this.handles.set(artifactId, db);
    return db;
  }

  hasDb(artifactId: string): boolean {
    if (!SAFE_ARTIFACT_ID_RE.test(artifactId)) return false;
    const { dbPath } = this.resolvePaths(artifactId);
    return existsSync(dbPath);
  }

  initSchema(artifactId: string, schemaSql: string): void {
    this.exec(artifactId, schemaSql);
  }

  query(
    artifactId: string,
    sql: string,
    params?: unknown,
  ): Array<Record<string, unknown>> {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: false });
    const db = this.openHandle(artifactId);
    const stmt = db.prepare(cleanSql);
    if (!stmt.readonly) {
      this.assertDbSizeWithinLimit(artifactId);
    }
    const bound = bindParams(params);
    const rows: Array<Record<string, unknown>> = [];
    for (const rawRow of stmt.iterate(
      ...bound,
    ) as IterableIterator<Record<string, unknown>>) {
      rows.push(serializeRow(rawRow));
      if (rows.length >= this.maxRows) break;
    }
    return rows;
  }

  get(
    artifactId: string,
    sql: string,
    params?: unknown,
  ): Record<string, unknown> | null {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: false });
    const db = this.openHandle(artifactId);
    const stmt = db.prepare(cleanSql);
    if (!stmt.readonly) {
      this.assertDbSizeWithinLimit(artifactId);
    }
    const bound = bindParams(params);
    const row = stmt.get(...bound) as Record<string, unknown> | undefined;
    return row ? serializeRow(row) : null;
  }

  run(
    artifactId: string,
    sql: string,
    params?: unknown,
  ): SpaceDbRunResult {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: false });
    this.assertDbSizeWithinLimit(artifactId);
    const db = this.openHandle(artifactId);
    const stmt = db.prepare(cleanSql);
    const bound = bindParams(params);
    const info = stmt.run(...bound);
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

  exec(artifactId: string, sql: string): void {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: true });
    this.assertDbSizeWithinLimit(artifactId);
    const db = this.openHandle(artifactId);
    db.exec(cleanSql);
  }

  close(artifactId: string): void {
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

  async remove(artifactId: string): Promise<void> {
    if (!SAFE_ARTIFACT_ID_RE.test(artifactId)) return;
    const { spaceDir } = this.resolvePaths(artifactId);
    this.close(artifactId);
    await fs.rm(spaceDir, { recursive: true, force: true });
  }
}
