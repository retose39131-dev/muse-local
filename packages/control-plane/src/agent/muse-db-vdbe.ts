import type Database from "better-sqlite3";
import { MUSE_DB_ALLOWED_TABLES } from "./muse-db-constants.js";

interface VdbeInstructionRow {
  opcode: string;
  p1: number;
  p2: number;
  p3: number;
  p4: unknown;
  p5?: number;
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
