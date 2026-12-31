import { randomUUID } from "node:crypto";
import {
  SELF_IMPROVEMENT_RUN_STATUSES,
  SELF_IMPROVEMENT_TASKS,
  SELF_IMPROVEMENT_TRIGGERS,
  type SelfImprovementRunDto,
  type SelfImprovementRunStatus,
  type SelfImprovementSettingsDto,
  type SelfImprovementTaskKind,
  type SelfImprovementTrigger,
} from "@muse/shared";
import { selfImprovementRuns, selfImprovementSettings } from "../db/schema.js";
import type {
  FeedIdeasCurationResult,
  MemoryConsolidationResult,
  PeopleDossiersResult,
  SkillReviewResult,
} from "./loops.js";

export type SettingsRow = typeof selfImprovementSettings.$inferSelect;
export type RunRow = typeof selfImprovementRuns.$inferSelect;

export function isTaskKind(value: unknown): value is SelfImprovementTaskKind {
  return typeof value === "string" && (SELF_IMPROVEMENT_TASKS as readonly string[]).includes(value);
}

function isoOrNull(ms: number | null): string | null {
  return ms !== null ? new Date(ms).toISOString() : null;
}

export function newRunId(): string {
  return `si_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function toSettingsDto(row: SettingsRow): SelfImprovementSettingsDto {
  return {
    enabled: row.enabled,
    intervalMinutes: row.intervalMinutes,
    memoryConsolidationEnabled: row.memoryConsolidationEnabled,
    peopleDossiersEnabled: row.peopleDossiersEnabled,
    feedIdeasCurationEnabled: row.feedIdeasCurationEnabled,
    skillReviewEnabled: row.skillReviewEnabled,
    lastRunAt: isoOrNull(row.lastRunAt),
    nextRunAt: isoOrNull(row.nextRunAt),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export function toRunDto(row: RunRow): SelfImprovementRunDto {
  const parsedTasks = safeJsonParse(row.tasksJson);
  const parsedDetails = safeJsonParse(row.detailsJson);
  const tasks = Array.isArray(parsedTasks) ? parsedTasks.filter(isTaskKind) : [];
  const details =
    parsedDetails && typeof parsedDetails === "object" && !Array.isArray(parsedDetails)
      ? (parsedDetails as Record<string, unknown>)
      : {};
  const trigger = (SELF_IMPROVEMENT_TRIGGERS as readonly string[]).includes(row.trigger)
    ? (row.trigger as SelfImprovementTrigger)
    : "manual";
  const status = (SELF_IMPROVEMENT_RUN_STATUSES as readonly string[]).includes(row.status)
    ? (row.status as SelfImprovementRunStatus)
    : "failed";
  return {
    id: row.id,
    trigger,
    tasks,
    status,
    summary: row.summary,
    details,
    error: row.error,
    startedAt: new Date(row.startedAt).toISOString(),
    completedAt: isoOrNull(row.completedAt),
  };
}

export function toRunResultDto(input: {
  id: string;
  trigger: SelfImprovementTrigger;
  tasks: SelfImprovementTaskKind[];
  status: "completed" | "failed";
  summary: string;
  details: Record<string, unknown>;
  error: string | null;
  startedAtMs: number;
  completedAtMs: number;
}): SelfImprovementRunDto {
  return {
    id: input.id,
    trigger: input.trigger,
    tasks: input.tasks,
    status: input.status,
    summary: input.summary,
    details: input.details,
    error: input.error,
    startedAt: new Date(input.startedAtMs).toISOString(),
    completedAt: new Date(input.completedAtMs).toISOString(),
  };
}

export function summarizeRun(
  tasks: readonly SelfImprovementTaskKind[],
  details: Record<string, unknown>,
): string {
  const parts: string[] = [];
  for (const task of tasks) {
    const item = details[task];
    if (!item || typeof item !== "object") continue;
    if (task === "memory_consolidation") {
      const r = item as MemoryConsolidationResult;
      parts.push(`memory: deduped ${r.deduplicated}/${r.scanned}`);
    } else if (task === "people_dossiers") {
      const r = item as PeopleDossiersResult;
      parts.push(
        r.skippedReason
          ? `dossiers: skipped (${r.skippedReason})`
          : `dossiers: ${r.updatedFiles.length} updated`,
      );
    } else if (task === "feed_ideas_curation") {
      const r = item as FeedIdeasCurationResult;
      parts.push(
        r.skipped
          ? `curation: skipped (${r.reason ?? "skipped"})`
          : `curation: ${r.ideasGenerated} ideas, ${r.feedGenerated} feed`,
      );
    } else if (task === "skill_review") {
      const r = item as SkillReviewResult;
      parts.push(
        `skills: ${r.healthyCount}/${r.reviewedCount} healthy, ${r.flagged.length} flagged`,
      );
    }
  }
  return parts.join("; ") || "Self-improvement run completed";
}

export function enabledTasksFromSettings(row: SettingsRow): SelfImprovementTaskKind[] {
  return SELF_IMPROVEMENT_TASKS.filter((task) => {
    if (task === "memory_consolidation") return row.memoryConsolidationEnabled;
    if (task === "people_dossiers") return row.peopleDossiersEnabled;
    if (task === "feed_ideas_curation") return row.feedIdeasCurationEnabled;
    return row.skillReviewEnabled;
  });
}
