/**
 * Shared, dependency-free SQL lexer/tokenizer primitives for read-only SQL
 * guards across Space databases and `muse_db`.
 */
export type SqlToken =
  | { kind: "word"; value: string; upper: string }
  | { kind: "ident"; value: string }
  | { kind: "string"; value: string }
  | { kind: "number"; value: string }
  | { kind: "punct"; value: string };

export type SqlTokenizeErrorHandler = (message: string) => never;

function defaultSqlTokenizeError(message: string): never {
  throw new Error(`INVALID_SQL: ${message}`);
}

export function readDoubledSqlQuote(
  sql: string,
  start: number,
  quote: string,
  label: string,
  onError: SqlTokenizeErrorHandler = defaultSqlTokenizeError,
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
  return onError(`Unterminated ${label}`);
}

export function tokenizeSql(
  sql: string,
  options: { onError?: SqlTokenizeErrorHandler } = {},
): SqlToken[] {
  const onError = options.onError ?? defaultSqlTokenizeError;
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
        return onError("Unterminated block comment");
      }
      i = close + 2;
      continue;
    }
    if ((ch === "x" || ch === "X") && sql[i + 1] === "'") {
      const close = sql.indexOf("'", i + 2);
      if (close === -1) {
        return onError("Unterminated blob literal");
      }
      tokens.push({ kind: "string", value: sql.slice(i + 2, close) });
      i = close + 1;
      continue;
    }
    if (ch === "'") {
      const parsed = readDoubledSqlQuote(
        sql,
        i,
        "'",
        "string literal",
        onError,
      );
      tokens.push({ kind: "string", value: parsed.value });
      i = parsed.next;
      continue;
    }
    if (ch === '"' || ch === "`") {
      const parsed = readDoubledSqlQuote(
        sql,
        i,
        ch,
        "quoted identifier",
        onError,
      );
      tokens.push({ kind: "ident", value: parsed.value });
      i = parsed.next;
      continue;
    }
    if (ch === "[") {
      const close = sql.indexOf("]", i + 1);
      if (close === -1) {
        return onError("Unterminated bracketed identifier");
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

export function splitSqlStatements(
  tokens: readonly SqlToken[],
): SqlToken[][] {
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
