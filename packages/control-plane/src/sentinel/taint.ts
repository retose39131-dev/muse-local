import {
  PROTECTED_SYSTEM_FILE_NAMES,
  normalizeSystemFileName,
} from "@muse/shared";
import { normalizeAction, type SentinelAction } from "./policy.js";

export const RUN_TAINT_SOURCES = [
  "protected_system_file",
  "private_memory",
  "email_content",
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

/**
 * Classifies whether a completed tool read touched data that must taint its
 * Run's egress decisions: protected System Files, private Memory or mailbox
 * content.
 */
export function classifyTaintSource(
  action: SentinelAction,
): RunTaintSource | null {
  const normalized = normalizeAction(action);
  if (normalized.kind === "tool") {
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

  constructor(options: { clock?: () => Date } = {}) {
    this.clock = options.clock ?? (() => new Date());
  }

  mark(runId: string, source: RunTaintSource): boolean {
    const key = runId.trim();
    if (!key) return false;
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
    return this.runs.has(runId.trim());
  }

  sources(runId: string): RunTaintSource[] {
    const record = this.runs.get(runId.trim());
    return record ? [...record.sources] : [];
  }

  record(runId: string): RunTaintRecord | null {
    const key = runId.trim();
    const record = this.runs.get(key);
    if (!record) return null;
    return {
      runId: key,
      sources: [...record.sources],
      taintedAt: record.taintedAt,
    };
  }

  clear(runId: string): void {
    this.runs.delete(runId.trim());
  }
}
