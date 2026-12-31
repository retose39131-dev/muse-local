import type Database from "better-sqlite3";
import {
  tokenizeSql,
  type SqlToken,
} from "../db/sql-guard-helpers.js";
import {
  MUSE_DB_ALLOWED_TABLES,
  MUSE_DB_MAX_SQL_LENGTH,
} from "./muse-db-constants.js";

const FORBIDDEN_KEYWORDS: ReadonlySet<string> = new Set([
  "INSERT", "UPDATE", "DELETE", "REPLACE", "DROP", "ALTER", "CREATE",
  "ATTACH", "DETACH", "PRAGMA", "VACUUM", "REINDEX", "BEGIN", "COMMIT",
  "ROLLBACK", "SAVEPOINT", "RELEASE", "LOAD_EXTENSION",
  "RECURSIVE", "ZEROBLOB", "RANDOMBLOB",
]);

const FORBIDDEN_QUOTED_FUNCTIONS: ReadonlySet<string> = new Set([
  "LOAD_EXTENSION", "ZEROBLOB", "RANDOMBLOB",
]);

const FROM_ARG_FUNCTIONS: ReadonlySet<string> = new Set([
  "TRIM", "SUBSTRING", "EXTRACT",
]);

const FORBIDDEN_SYSTEM_TABLES: ReadonlySet<string> = new Set([
  "sqlite_master", "sqlite_schema", "sqlite_temp_master",
  "sqlite_temp_schema", "sqlite_sequence",
]);

const FROM_CLAUSE_TERMINATORS: ReadonlySet<string> = new Set([
  "WHERE", "GROUP", "HAVING", "WINDOW", "ORDER", "LIMIT", "OFFSET",
  "UNION", "INTERSECT", "EXCEPT",
]);

const JOIN_MODIFIERS: ReadonlySet<string> = new Set([
  "NATURAL", "LEFT", "RIGHT", "FULL", "INNER", "CROSS", "OUTER", "JOIN",
]);

interface VdbeInstructionRow {
  opcode: string;
  p1: number;
  p2: number;
  p3: number;
  p4: unknown;
  p5?: number;
}

function isWord(token: SqlToken | undefined, upper: string): boolean {
  return token?.kind === "word" && token.upper === upper;
}

function isPunct(token: SqlToken | undefined, value: string): boolean {
  return token?.kind === "punct" && token.value === value;
}

function isIdentToken(
  token: SqlToken | undefined,
): token is { kind: "word"; value: string; upper: string } | { kind: "ident"; value: string } {
  return token?.kind === "word" || token?.kind === "ident";
}

function isJoinStart(tokens: readonly SqlToken[], start: number, end: number): boolean {
  let k = start;
  while (k < end) {
    const tok = tokens[k];
    if (!tok || tok.kind !== "word" || !JOIN_MODIFIERS.has(tok.upper)) return false;
    if (tok.upper === "JOIN") return true;
    k += 1;
  }
  return false;
}

function findMatchingParen(tokens: readonly SqlToken[], openIndex: number, end: number): number {
  let depth = 0;
  for (let i = openIndex; i < end; i += 1) {
    if (isPunct(tokens[i], "(")) depth += 1;
    else if (isPunct(tokens[i], ")")) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  throw new Error("INVALID_SQL: Unbalanced parentheses");
}

function collectForbiddenCteNames(sqlite?: Database.Database): Set<string> {
  const blocked = new Set<string>(FORBIDDEN_SYSTEM_TABLES);
  if (!sqlite) return blocked;
  try {
    const rows = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')")
      .all() as Array<{ name: string }>;
    for (const row of rows) {
      const lower = row.name.toLowerCase();
      if (!MUSE_DB_ALLOWED_TABLES.has(lower)) blocked.add(lower);
    }
  } catch {
    // Ignore if sqlite_master is unavailable; static allowlist still enforces safety.
  }
  return blocked;
}

function assertAllowedTableRef(
  schema: string | null,
  table: string,
  ctes: ReadonlySet<string>,
): void {
  const tableLower = table.toLowerCase();
  if (schema !== null) {
    if (schema.toLowerCase() !== "main") {
      throw new Error(`FORBIDDEN_SCHEMA: Schema "${schema}" is not allowed`);
    }
    if (
      tableLower.startsWith("sqlite_") ||
      FORBIDDEN_SYSTEM_TABLES.has(tableLower) ||
      !MUSE_DB_ALLOWED_TABLES.has(tableLower)
    ) {
      throw new Error(`FORBIDDEN_TABLE: Table "${schema}.${table}" is not in the allowlist`);
    }
    return;
  }
  if (tableLower.startsWith("sqlite_") || FORBIDDEN_SYSTEM_TABLES.has(tableLower)) {
    throw new Error(`FORBIDDEN_TABLE: System table "${table}" is not allowed`);
  }
  if (!MUSE_DB_ALLOWED_TABLES.has(tableLower) && !ctes.has(tableLower)) {
    throw new Error(`FORBIDDEN_TABLE: Table "${table}" is not in the allowlist`);
  }
}

function isFromArgFunctionParen(
  tokens: readonly SqlToken[],
  openParenIndex: number,
): boolean {
  const prev = tokens[openParenIndex - 1];
  return (
    prev?.kind === "word" &&
    FROM_ARG_FUNCTIONS.has(prev.upper) &&
    !isPunct(tokens[openParenIndex - 2], ".")
  );
}

function parseFromClause(
  tokens: readonly SqlToken[],
  start: number,
  end: number,
  ctes: ReadonlySet<string>,
  forbiddenCteNames: ReadonlySet<string>,
): number {
  let i = start;
  while (i < end) {
    if (isPunct(tokens[i], "(")) {
      const close = findMatchingParen(tokens, i, end);
      const firstInner = tokens[i + 1];
      if (isWord(firstInner, "SELECT") || isWord(firstInner, "WITH")) {
        validateQueryTokens(tokens, i + 1, close, ctes, forbiddenCteNames);
      } else {
        parseFromClause(tokens, i + 1, close, ctes, forbiddenCteNames);
      }
      i = close + 1;
    } else if (isIdentToken(tokens[i])) {
      const first = tokens[i]!;
      let schema: string | null = null;
      let table: string;
      if (isPunct(tokens[i + 1], ".")) {
        const second = tokens[i + 2];
        if (!isIdentToken(second)) {
          throw new Error("INVALID_SQL: Expected table name after schema prefix");
        }
        schema = first.value;
        table = second.value;
        i += 3;
      } else {
        table = first.value;
        i += 1;
      }
      if (isPunct(tokens[i], "(")) {
        throw new Error(
          `FORBIDDEN_TABLE: Table-valued function "${schema ? `${schema}.` : ""}${table}()" is not allowed`,
        );
      }
      assertAllowedTableRef(schema, table, ctes);
    } else {
      throw new Error("INVALID_SQL: Expected table or subquery in FROM/JOIN clause");
    }

    const aliasTok = tokens[i];
    if (isWord(aliasTok, "AS")) {
      if (!isIdentToken(tokens[i + 1]) && tokens[i + 1]?.kind !== "string") {
        throw new Error("INVALID_SQL: Expected alias after AS");
      }
      i += 2;
    } else if (
      (isIdentToken(aliasTok) || aliasTok?.kind === "string") &&
      !(
        aliasTok.kind === "word" &&
        (FROM_CLAUSE_TERMINATORS.has(aliasTok.upper) ||
          isJoinStart(tokens, i, end) ||
          aliasTok.upper === "ON" ||
          aliasTok.upper === "USING" ||
          aliasTok.upper === "INDEXED" ||
          aliasTok.upper === "NOT")
      )
    ) {
      i += 1;
    }

    if (isWord(tokens[i], "INDEXED") && isWord(tokens[i + 1], "BY")) {
      i += 3;
    } else if (isWord(tokens[i], "NOT") && isWord(tokens[i + 1], "INDEXED")) {
      i += 2;
    }

    if (isWord(tokens[i], "ON") || isWord(tokens[i], "USING")) {
      i += 1;
      while (i < end) {
        const tok = tokens[i]!;
        if (isPunct(tok, "(")) {
          const close = findMatchingParen(tokens, i, end);
          validateQueryTokens(
            tokens,
            i + 1,
            close,
            ctes,
            forbiddenCteNames,
            isFromArgFunctionParen(tokens, i),
          );
          i = close + 1;
          continue;
        }
        const qualifiedMember = isPunct(tokens[i - 1], ".");
        if (
          isPunct(tok, ",") ||
          (!qualifiedMember && tok.kind === "word" && FROM_CLAUSE_TERMINATORS.has(tok.upper)) ||
          (!qualifiedMember && isJoinStart(tokens, i, end))
        ) {
          break;
        }
        i += 1;
      }
    }

    if (isPunct(tokens[i], ",")) {
      i += 1;
      continue;
    }
    if (isJoinStart(tokens, i, end)) {
      while (i < end) {
        const modTok = tokens[i];
        if (!modTok || modTok.kind !== "word" || !JOIN_MODIFIERS.has(modTok.upper)) break;
        const reachedJoin = modTok.upper === "JOIN";
        i += 1;
        if (reachedJoin) break;
      }
      continue;
    }
    break;
  }
  return i;
}

function validateQueryTokens(
  tokens: readonly SqlToken[],
  start: number,
  end: number,
  outerCtes: ReadonlySet<string>,
  forbiddenCteNames: ReadonlySet<string>,
  ignoreTopLevelFrom = false,
): void {
  const localCtes = new Set<string>(outerCtes);
  let i = start;

  if (isWord(tokens[i], "WITH")) {
    i += 1;
    let isRecursive = false;
    if (isWord(tokens[i], "RECURSIVE")) {
      isRecursive = true;
      i += 1;
    }
    while (i < end) {
      const nameTok = tokens[i];
      if (!isIdentToken(nameTok)) throw new Error("INVALID_SQL: Expected CTE name after WITH");
      const cteLower = nameTok.value.toLowerCase();
      if (cteLower.startsWith("sqlite_") || forbiddenCteNames.has(cteLower)) {
        throw new Error(`FORBIDDEN_CTE_NAME: CTE name "${nameTok.value}" is not permitted`);
      }
      i += 1;
      if (isPunct(tokens[i], "(")) i = findMatchingParen(tokens, i, end) + 1;
      if (!isWord(tokens[i], "AS")) {
        throw new Error(`INVALID_SQL: Expected AS after CTE "${nameTok.value}"`);
      }
      i += 1;
      if (isWord(tokens[i], "NOT") && isWord(tokens[i + 1], "MATERIALIZED")) i += 2;
      else if (isWord(tokens[i], "MATERIALIZED")) i += 1;
      if (!isPunct(tokens[i], "(")) {
        throw new Error(`INVALID_SQL: Expected CTE body for "${nameTok.value}"`);
      }
      const close = findMatchingParen(tokens, i, end);
      const bodyCtes = new Set<string>(localCtes);
      if (isRecursive) bodyCtes.add(cteLower);
      validateQueryTokens(tokens, i + 1, close, bodyCtes, forbiddenCteNames);
      localCtes.add(cteLower);
      i = close + 1;
      if (isPunct(tokens[i], ",")) {
        i += 1;
        continue;
      }
      break;
    }
  }

  while (i < end) {
    const tok = tokens[i]!;
    if (isPunct(tok, "(")) {
      const close = findMatchingParen(tokens, i, end);
      validateQueryTokens(
        tokens,
        i + 1,
        close,
        localCtes,
        forbiddenCteNames,
        isFromArgFunctionParen(tokens, i),
      );
      i = close + 1;
      continue;
    }
    if (isWord(tok, "FROM") && !ignoreTopLevelFrom) {
      i = parseFromClause(tokens, i + 1, end, localCtes, forbiddenCteNames);
      continue;
    }
    i += 1;
  }
}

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
    if (isPunct(tokens[i], ";")) {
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
  if (!isWord(first, "SELECT") && !isWord(first, "WITH")) {
    throw new Error("READ_ONLY_SELECT_REQUIRED: Only SELECT or WITH read-only queries are allowed");
  }

  for (let i = 0; i < effectiveLength; i += 1) {
    const tok = tokens[i]!;
    if (tok.kind === "word" && FORBIDDEN_KEYWORDS.has(tok.upper)) {
      throw new Error(`FORBIDDEN_KEYWORD: SQL keyword "${tok.upper}" is not allowed`);
    }
    if (
      tok.kind === "ident" &&
      FORBIDDEN_QUOTED_FUNCTIONS.has(tok.value.toUpperCase()) &&
      isPunct(tokens[i + 1], "(")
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

  validateQueryTokens(tokens, 0, effectiveLength, new Set(), collectForbiddenCteNames(sqlite));
  return trimmed.endsWith(";") ? trimmed.slice(0, -1).trim() : trimmed;
}

/**
 * Engine-level SQLite VDBE verification: compiles `EXPLAIN <sql>` and asserts
 * every cursor open targets only rootpages belonging to allowlisted tables
 * (or their indexes) in `main`, with zero writes or virtual table opens.
 */
export function verifyMuseDbVdbeAllowlist(
  sqlite: Database.Database,
  normalizedSql: string,
): Set<string> {
  const masterRows = sqlite
    .prepare("SELECT rootpage, tbl_name FROM sqlite_master WHERE rootpage > 1")
    .all() as Array<{ rootpage: number; tbl_name: string }>;
  const allowedRootPages = new Set<number>();
  const rootpageToTable = new Map<number, string>();
  for (const row of masterRows) {
    const tableLower = row.tbl_name.toLowerCase();
    rootpageToTable.set(row.rootpage, tableLower);
    if (MUSE_DB_ALLOWED_TABLES.has(tableLower)) {
      allowedRootPages.add(row.rootpage);
    }
  }

  const plan = sqlite
    .prepare(`EXPLAIN ${normalizedSql}`)
    .all() as VdbeInstructionRow[];
  const accessedTables = new Set<string>();
  for (const step of plan) {
    if (step.opcode === "OpenWrite") {
      throw new Error("SQL_NOT_READONLY: Write opcode OpenWrite is not permitted");
    }
    if (step.opcode === "VOpen") {
      throw new Error("FORBIDDEN_TABLE: Virtual tables and table-valued functions are not allowed");
    }
    if (step.opcode === "OpenRead" || step.opcode === "ReopenIdx") {
      if (step.p3 !== 0) {
        throw new Error(`FORBIDDEN_SCHEMA: Non-main database cursor (db=${step.p3}) is not allowed`);
      }
      if ((Number(step.p5 ?? 0) & 0x10) !== 0) {
        throw new Error("FORBIDDEN_TABLE: Indirect rootpage cursor access is not allowed");
      }
      if (step.p2 === 1 || !allowedRootPages.has(step.p2)) {
        const tableName =
          step.p2 === 1
            ? "sqlite_master"
            : (rootpageToTable.get(step.p2) ?? `rootpage:${step.p2}`);
        throw new Error(`FORBIDDEN_TABLE: Table "${tableName}" is not in the allowlist`);
      }
      const tableLower = rootpageToTable.get(step.p2);
      if (tableLower) accessedTables.add(tableLower);
    }
  }
  return accessedTables;
}
