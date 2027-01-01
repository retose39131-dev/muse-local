import type Database from "better-sqlite3";
import { tokenizeSql } from "../db/sql-guard-helpers.js";
import { MUSE_DB_MAX_SQL_LENGTH } from "./muse-db-constants.js";
import { validateMuseDbSqlStructure } from "./muse-db-sql-structure.js";

export { verifyMuseDbVdbeAllowlist } from "./muse-db-vdbe.js";

const FORBIDDEN_KEYWORDS: ReadonlySet<string> = new Set([
  "INSERT", "UPDATE", "DELETE", "REPLACE", "DROP", "ALTER", "CREATE",
  "ATTACH", "DETACH", "PRAGMA", "VACUUM", "REINDEX", "BEGIN", "COMMIT",
  "ROLLBACK", "SAVEPOINT", "RELEASE", "LOAD_EXTENSION",
  "RECURSIVE", "ZEROBLOB", "RANDOMBLOB",
]);

const FORBIDDEN_QUOTED_FUNCTIONS: ReadonlySet<string> = new Set([
  "LOAD_EXTENSION", "ZEROBLOB", "RANDOMBLOB",
]);

export function validateMuseDbSql(
  rawSql: string,
  sqlite?: Database.Database,
): string {
  if (typeof rawSql !== "string") {
    throw new Error("INVALID_SQL: SQL query must be a string");
  }
  if (rawSql.includes("\0")) {
    throw new Error("INVALID_SQL: SQL query must not contain null bytes");
  }
  const trimmed = rawSql.trim();
  if (trimmed.length === 0) {
    throw new Error("INVALID_SQL: SQL query must not be empty");
  }
  if (rawSql.length > MUSE_DB_MAX_SQL_LENGTH) {
    throw new Error(`INVALID_SQL: SQL query exceeds ${MUSE_DB_MAX_SQL_LENGTH} characters`);
  }

  const tokens = tokenizeSql(rawSql);
  if (tokens.length === 0) {
    throw new Error("INVALID_SQL: SQL query must contain a SELECT or WITH statement");
  }

  let effectiveLength = tokens.length;
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i]?.kind === "punct" && tokens[i]?.value === ";") {
      if (i !== tokens.length - 1) {
        throw new Error("MULTI_STATEMENT_NOT_ALLOWED: Only a single SQL statement is permitted");
      }
      effectiveLength = tokens.length - 1;
    }
  }
  if (effectiveLength === 0) {
    throw new Error("INVALID_SQL: SQL query must contain a SELECT or WITH statement");
  }

  const first = tokens[0]!;
  if (
    first.kind !== "word" ||
    (first.upper !== "SELECT" && first.upper !== "WITH")
  ) {
    throw new Error("READ_ONLY_SELECT_REQUIRED: Only SELECT or WITH read-only queries are allowed");
  }

  for (let i = 0; i < effectiveLength; i += 1) {
    const tok = tokens[i]!;
    if (tok.kind === "word" && FORBIDDEN_KEYWORDS.has(tok.upper)) {
      throw new Error(`FORBIDDEN_KEYWORD: SQL keyword "${tok.upper}" is not allowed`);
    }
    const next = tokens[i + 1];
    if (
      tok.kind === "ident" &&
      FORBIDDEN_QUOTED_FUNCTIONS.has(tok.value.toUpperCase()) &&
      next?.kind === "punct" &&
      next.value === "("
    ) {
      throw new Error(`FORBIDDEN_KEYWORD: SQL keyword "${tok.value.toUpperCase()}" is not allowed`);
    }
    if (
      (tok.kind === "word" && tok.upper === "EMBEDDING") ||
      (tok.kind === "ident" && tok.value.toLowerCase() === "embedding")
    ) {
      throw new Error('FORBIDDEN_COLUMN: Direct reference to "embedding" is not allowed');
    }
  }

  validateMuseDbSqlStructure(tokens, 0, effectiveLength, sqlite);
  return trimmed.endsWith(";") ? trimmed.slice(0, -1).trim() : trimmed;
}
