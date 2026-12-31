import { MAX_SPACE_SCHEMA_SQL_CHARS } from "@muse/shared";
import {
  splitSqlStatements,
  tokenizeSql,
} from "../db/sql-guard-helpers.js";
import { AppError } from "../errors.js";
import {
  DEFAULT_MAX_OPEN_SPACE_DBS,
  DEFAULT_MAX_SPACE_DB_BYTES,
  DEFAULT_MAX_SPACE_DB_ROWS,
  DEFAULT_SPACE_DB_QUERY_TIMEOUT_MS,
  SAFE_ARTIFACT_ID_RE,
  type SpaceDbManagerOptions,
  type SpaceDbRunResult,
} from "./space-db-contract.js";
import { SpaceDbHandlePool, SpaceDbWorkerPool } from "./space-db-pool.js";
import { SpaceDbQueryExecutor } from "./space-db-queries.js";
import {
  splitRawSqlStatements,
  validateSpaceSqlStatementTokens,
} from "./space-db-sql-guard.js";

export {
  DEFAULT_MAX_OPEN_SPACE_DBS,
  DEFAULT_MAX_SPACE_DB_BYTES,
  DEFAULT_MAX_SPACE_DB_ROWS,
  DEFAULT_SPACE_DB_QUERY_TIMEOUT_MS,
  SAFE_ARTIFACT_ID_RE,
} from "./space-db-contract.js";
export type {
  SpaceDbManagerOptions,
  SpaceDbRunResult,
} from "./space-db-contract.js";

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

  const tokens = tokenizeSql(rawSql, {
    onError: (message) => {
      throw new AppError(400, "SPACE_SQL_INVALID", message);
    },
  });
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

  const statements = splitSqlStatements(tokens);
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
    validateSpaceSqlStatementTokens(statement);
  }

  return trimmed;
}

/**
 * Manages per-Space isolated SQLite databases stored under
 * `<dataDir>/spaces/<artifactId>/app.db` with strict path containment,
 * LRU open-handle bounding, SQL & VDBE escape guards, row/size caps, and
 * off-thread killable worker execution for async Space actions.
 */
export class SpaceDbManager {
  private readonly handles: SpaceDbHandlePool;
  private readonly workers: SpaceDbWorkerPool;
  private readonly queries: SpaceDbQueryExecutor;

  constructor(dataDir: string, options: SpaceDbManagerOptions = {}) {
    const maxOpenHandles = Math.max(
      1,
      Math.floor(options.maxOpenHandles ?? DEFAULT_MAX_OPEN_SPACE_DBS),
    );
    const maxDbBytes = Math.max(
      1,
      Math.floor(options.maxDbBytes ?? DEFAULT_MAX_SPACE_DB_BYTES),
    );
    const maxRows = Math.max(
      1,
      Math.floor(options.maxRows ?? DEFAULT_MAX_SPACE_DB_ROWS),
    );
    const queryTimeoutMs = Math.max(
      25,
      Math.floor(options.queryTimeoutMs ?? DEFAULT_SPACE_DB_QUERY_TIMEOUT_MS),
    );

    this.handles = new SpaceDbHandlePool(dataDir, maxOpenHandles, maxDbBytes);
    this.workers = new SpaceDbWorkerPool({
      maxOpenHandles,
      maxDbBytes,
      maxRows,
      queryTimeoutMs,
    });
    this.queries = new SpaceDbQueryExecutor(this.handles, this.workers, maxRows);
  }

  hasDb(artifactId: string): boolean {
    return this.handles.hasDb(artifactId);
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
    return this.queries.query(artifactId, cleanSql, params);
  }

  async queryAsync(
    artifactId: string,
    sql: string,
    params?: unknown,
  ): Promise<Array<Record<string, unknown>>> {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: false });
    return await this.queries.queryAsync(artifactId, cleanSql, params);
  }

  get(
    artifactId: string,
    sql: string,
    params?: unknown,
  ): Record<string, unknown> | null {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: false });
    return this.queries.get(artifactId, cleanSql, params);
  }

  async getAsync(
    artifactId: string,
    sql: string,
    params?: unknown,
  ): Promise<Record<string, unknown> | null> {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: false });
    return await this.queries.getAsync(artifactId, cleanSql, params);
  }

  run(artifactId: string, sql: string, params?: unknown): SpaceDbRunResult {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: false });
    return this.queries.run(artifactId, cleanSql, params);
  }

  async runAsync(
    artifactId: string,
    sql: string,
    params?: unknown,
  ): Promise<SpaceDbRunResult> {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: false });
    return await this.queries.runAsync(artifactId, cleanSql, params);
  }

  exec(artifactId: string, sql: string): void {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: true });
    const statements = splitRawSqlStatements(cleanSql);
    this.queries.exec(artifactId, statements);
  }

  async execAsync(artifactId: string, sql: string): Promise<void> {
    const cleanSql = validateSpaceSql(sql, { allowMultiStatement: true });
    const statements = splitRawSqlStatements(cleanSql);
    await this.queries.execAsync(artifactId, statements);
  }

  close(artifactId: string): void {
    this.handles.closeHandle(artifactId);
    if (this.workers.hasWorker() && SAFE_ARTIFACT_ID_RE.test(artifactId)) {
      const { dbPath } = this.handles.resolvePaths(artifactId);
      this.workers.closeDb(dbPath);
    }
  }

  closeAll(): void {
    this.handles.closeAll();
    this.workers.closeAll();
  }

  async remove(artifactId: string): Promise<void> {
    if (!SAFE_ARTIFACT_ID_RE.test(artifactId)) return;
    const { dbPath } = this.handles.resolvePaths(artifactId);
    this.handles.closeHandle(artifactId);
    if (this.workers.hasWorker()) {
      this.workers.closeDb(dbPath);
    }
    await this.handles.removeDir(artifactId);
  }

  async removeAll(): Promise<void> {
    this.closeAll();
    await this.handles.removeRoot();
  }
}
