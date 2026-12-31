import type Database from "better-sqlite3";
import {
  MUSE_DB_DEFAULT_MAX_ROWS,
  MUSE_DB_MAX_BYTES,
  MUSE_DB_MAX_ROWS,
} from "./muse-db-constants.js";
import {
  validateMuseDbSql,
  verifyMuseDbVdbeAllowlist,
} from "./muse-db-guard.js";

export interface MuseDbQueryResult {
  columns: string[];
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  truncated: boolean;
}

function sanitizeCellValue(value: unknown, redactEmbedding: boolean): unknown {
  if (redactEmbedding && value !== null && value !== undefined) return "[redacted-vector]";
  if (value instanceof Uint8Array || Buffer.isBuffer(value)) {
    return `[binary ${value.byteLength} bytes]`;
  }
  return value;
}

function clampSingleRowForByteBudget(
  row: Record<string, unknown>,
  columns: readonly string[],
): Record<string, unknown> | null {
  const copy: Record<string, unknown> = { ...row };
  const keys = Object.keys(copy);
  const perFieldCap = Math.max(128, Math.floor((MUSE_DB_MAX_BYTES - 1_024) / Math.max(1, keys.length)));
  for (const key of keys) {
    const val = copy[key];
    if (typeof val === "string" && Buffer.byteLength(val, "utf8") > perFieldCap) {
      copy[key] = `${val.slice(0, Math.max(32, Math.floor(perFieldCap / 3)))}…[truncated]`;
    }
  }
  const probe: MuseDbQueryResult = { columns: [...columns], rows: [copy], rowCount: 1, truncated: true };
  return Buffer.byteLength(JSON.stringify(probe), "utf8") <= MUSE_DB_MAX_BYTES ? copy : null;
}

export function executeMuseDbQuery(
  sqlite: Database.Database,
  rawSql: string,
  options: { maxRows?: number } = {},
): MuseDbQueryResult {
  const cleanSql = validateMuseDbSql(rawSql, sqlite);
  const rowLimit = Math.max(
    1,
    Math.min(MUSE_DB_MAX_ROWS, Math.floor(options.maxRows ?? MUSE_DB_DEFAULT_MAX_ROWS)),
  );

  const prevQueryOnly = sqlite.pragma("query_only", { simple: true }) ? 1 : 0;
  sqlite.pragma("query_only = ON");
  try {
    verifyMuseDbVdbeAllowlist(sqlite, cleanSql);
    const stmt = sqlite.prepare(cleanSql);
    if (!stmt.readonly) {
      throw new Error("SQL_NOT_READONLY: Prepared SQLite statement is not read-only");
    }

    const columnNames: string[] = [];
    const seenColumns = new Set<string>();
    const embeddingColumns = new Set<string>();
    for (const col of stmt.columns()) {
      if (seenColumns.has(col.name)) {
        throw new Error(
          `DUPLICATE_COLUMN_NAME: Duplicate output column "${col.name}"; alias columns explicitly with AS`,
        );
      }
      seenColumns.add(col.name);
      columnNames.push(col.name);
      if (col.name.toLowerCase() === "embedding" || col.column?.toLowerCase() === "embedding") {
        embeddingColumns.add(col.name);
      }
    }

    const rows: Array<Record<string, unknown>> = [];
    let truncated = false;
    for (const rawRow of stmt.iterate() as IterableIterator<Record<string, unknown>>) {
      if (rows.length >= rowLimit) {
        truncated = true;
        break;
      }
      const sanitized: Record<string, unknown> = {};
      for (const colName of columnNames) {
        sanitized[colName] = sanitizeCellValue(rawRow[colName], embeddingColumns.has(colName));
      }
      rows.push(sanitized);
      const candidateBytes = Buffer.byteLength(
        JSON.stringify({ columns: columnNames, rows, rowCount: rows.length, truncated: false }),
        "utf8",
      );
      if (candidateBytes > MUSE_DB_MAX_BYTES) {
        rows.pop();
        truncated = true;
        if (rows.length === 0) {
          const clamped = clampSingleRowForByteBudget(sanitized, columnNames);
          if (clamped) rows.push(clamped);
        }
        break;
      }
    }

    return { columns: columnNames, rows, rowCount: rows.length, truncated };
  } finally {
    sqlite.pragma(`query_only = ${prevQueryOnly ? "ON" : "OFF"}`);
  }
}
