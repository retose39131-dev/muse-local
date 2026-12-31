import { eq } from "drizzle-orm";
import {
  PROTECTED_SYSTEM_FILE_NAMES,
  normalizeSystemFileName,
} from "@muse/shared";
import { classifyMuseDbTaintSource } from "../agent/muse-db-tool.js";
import type { MuseDatabase } from "../db/client.js";
import { runTaints } from "../db/schema.js";
import { normalizeAction, type SentinelAction } from "./policy.js";

export const RUN_TAINT_SOURCES = [
  "protected_system_file",
  "private_memory",
  "email_content",
  "prompt_injection_detected",
] as const;
export type RunTaintSource = (typeof RUN_TAINT_SOURCES)[number];

function systemFileNameFromAction(action: SentinelAction): string | null {
  for (const key of ["path", "name", "file", "fileName"]) {
    const value = action.params?.[key];
    if (typeof value === "string" && value.trim().length > 0) {
      const normalized = normalizeSystemFileName(value);
      if (normalized) return normalized;
    }
  }
  return action.path ? normalizeSystemFileName(action.path) : null;
}

function sqlReferencesTable(sql: string, tableName: string): boolean {
  const cleaned = sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:''|[^'])*'/g, " ");
  return new RegExp(`\\b${tableName}\\b`, "i").test(cleaned);
}

/**
 * Classifies whether a completed tool read touched data that must taint its
 * Run's egress decisions: protected System Files, private Memory or mailbox
 * content. Prompt-injection taint is marked by the tool execution scanner.
 */
export function classifyTaintSource(
  action: SentinelAction,
): RunTaintSource | null {
  const normalized = normalizeAction(action);
  if (normalized.kind === "tool") {
    const method = normalized.method.toLowerCase();
    if (method === "muse_db") {
      const sql = normalized.params.sql;
      if (typeof sql === "string") {
        const source = classifyMuseDbTaintSource(sql);
        if (source) return source;
        if (sqlReferencesTable(sql, "forget_plans")) return "private_memory";
        return null;
      }
    }
    const target = normalized.target.toLowerCase();
    if (target === "system_file" && normalized.access === "read") {
      const file = systemFileNameFromAction(action);
      if (
        file &&
        (PROTECTED_SYSTEM_FILE_NAMES as readonly string[]).includes(file)
      ) {
        return "protected_system_file";
      }
    }
    if (target === "memory" && normalized.access === "read") {
      return "private_memory";
    }
    if (method === "forget_plan") {
      const domains = normalized.params.domains;
      const excludesMemories =
        Array.isArray(domains) &&
        domains.length > 0 &&
        !domains.some(
          (domain) =>
            typeof domain === "string" && domain.trim().toLowerCase() === "memories",
        );
      if (!excludesMemories) return "private_memory";
    }
    if (method === "feed_regenerate") {
      return "private_memory";
    }
  }
  if (
    normalized.kind === "connector" &&
    normalized.connector === "gmail" &&
    normalized.access === "read"
  ) {
    return "email_content";
  }
  return null;
}

const MAX_TRACKED_RUNS = 1_000;

export interface RunTaintRecord {
  runId: string;
  sources: RunTaintSource[];
  taintedAt: number;
}

export class RunTaintService {
  private readonly runs = new Map<
    string,
    { sources: Set<RunTaintSource>; taintedAt: number }
  >();
  private readonly clock: () => Date;
  private readonly db?: MuseDatabase;

  constructor(options: { clock?: () => Date; db?: MuseDatabase } = {}) {
    this.clock = options.clock ?? (() => new Date());
    this.db = options.db;
  }

  private parseSources(raw: string): RunTaintSource[] {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const sources: RunTaintSource[] = [];
      for (const item of parsed) {
        if (
          typeof item === "string" &&
          (RUN_TAINT_SOURCES as readonly string[]).includes(item) &&
          !sources.includes(item as RunTaintSource)
        ) {
          sources.push(item as RunTaintSource);
        }
      }
      return sources;
    } catch {
      return [];
    }
  }

  private readPersisted(
    key: string,
  ): { sources: RunTaintSource[]; taintedAt: number } | null {
    if (!this.db) return null;
    const row = this.db
      .select()
      .from(runTaints)
      .where(eq(runTaints.runId, key))
      .get();
    if (!row) return null;
    return {
      sources: this.parseSources(row.sources),
      taintedAt: row.taintedAt,
    };
  }

  mark(runId: string, source: RunTaintSource): boolean {
    const key = runId.trim();
    if (!key) return false;
    if (this.db) {
      const existing = this.readPersisted(key);
      if (existing) {
        if (existing.sources.includes(source)) return false;
        this.db
          .update(runTaints)
          .set({ sources: JSON.stringify([...existing.sources, source]) })
          .where(eq(runTaints.runId, key))
          .run();
        return true;
      }
      this.db
        .insert(runTaints)
        .values({
          runId: key,
          sources: JSON.stringify([source]),
          taintedAt: this.clock().getTime(),
        })
        .run();
      return true;
    }
    const existing = this.runs.get(key);
    if (existing) {
      if (existing.sources.has(source)) return false;
      existing.sources.add(source);
      return true;
    }
    this.runs.set(key, {
      sources: new Set([source]),
      taintedAt: this.clock().getTime(),
    });
    if (this.runs.size > MAX_TRACKED_RUNS) {
      const oldest = this.runs.keys().next().value;
      if (oldest !== undefined) this.runs.delete(oldest);
    }
    return true;
  }

  isTainted(runId: string): boolean {
    const key = runId.trim();
    if (this.db) return this.readPersisted(key) !== null;
    return this.runs.has(key);
  }

  sources(runId: string): RunTaintSource[] {
    const key = runId.trim();
    if (this.db) return this.readPersisted(key)?.sources ?? [];
    const record = this.runs.get(key);
    return record ? [...record.sources] : [];
  }

  record(runId: string): RunTaintRecord | null {
    const key = runId.trim();
    if (this.db) {
      const persisted = this.readPersisted(key);
      if (!persisted) return null;
      return {
        runId: key,
        sources: persisted.sources,
        taintedAt: persisted.taintedAt,
      };
    }
    const record = this.runs.get(key);
    if (!record) return null;
    return {
      runId: key,
      sources: [...record.sources],
      taintedAt: record.taintedAt,
    };
  }

  clear(runId: string): void {
    const key = runId.trim();
    if (this.db) {
      this.db.delete(runTaints).where(eq(runTaints.runId, key)).run();
      return;
    }
    this.runs.delete(key);
  }
}
