import { AppError } from "../errors.js";
import {
  readDoubledSqlQuote,
  type SqlToken,
} from "../db/sql-guard-helpers.js";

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

function spaceSqlInvalid(message: string): never {
  throw new AppError(400, "SPACE_SQL_INVALID", message);
}

export function splitRawSqlStatements(sql: string): string[] {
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
      const parsed = readDoubledSqlQuote(sql, i, ch, "literal", spaceSqlInvalid);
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

export function validateSpaceSqlStatementTokens(
  tokens: readonly SqlToken[],
): void {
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
