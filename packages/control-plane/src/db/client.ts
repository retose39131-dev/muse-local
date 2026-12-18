import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema.js";

export type MuseDatabase = BetterSQLite3Database<typeof schema>;

export interface DatabaseHandle {
  sqlite: Database.Database;
  db: MuseDatabase;
  close: () => void;
}

const MIGRATION_CANDIDATES = [
  fileURLToPath(new URL("../../drizzle", import.meta.url)),
  fileURLToPath(new URL("../drizzle", import.meta.url)),
];

export const DEFAULT_MIGRATIONS_FOLDER =
  MIGRATION_CANDIDATES.find((candidate) => existsSync(candidate)) ??
  MIGRATION_CANDIDATES[0]!;

export interface OpenDatabaseOptions {
  dbPath: string;
  migrationsFolder?: string;
}

export function openDatabase(options: OpenDatabaseOptions): DatabaseHandle {
  const { dbPath, migrationsFolder = DEFAULT_MIGRATIONS_FOLDER } = options;

  if (dbPath !== ":memory:") {
    mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }

  const sqlite = new Database(dbPath);
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  if (dbPath !== ":memory:") {
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("synchronous = NORMAL");
  }

  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder });

  return {
    sqlite,
    db,
    close: () => {
      if (sqlite.open) sqlite.close();
    },
  };
}
