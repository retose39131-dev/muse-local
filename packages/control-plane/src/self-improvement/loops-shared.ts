import type { MemoryDto } from "@muse/shared";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { SkillDocument, SkillSummary } from "../skills/service.js";

export interface SelfImprovementMemoryLike {
  list(): MemoryDto[];
  delete(id: number): void;
  syncMemoryMarkdown?: () => void | Promise<void>;
}

export interface SelfImprovementSystemFilesLike {
  syncMemoryMarkdown?: () => void | Promise<void>;
}

export interface SelfImprovementUsageLike {
  evaluateBudget?: () => { exceeded?: boolean; dailyExceeded?: boolean; monthlyExceeded?: boolean };
  isOverGlobalBudget?: (now?: Date) => boolean;
  getOverview?: (now?: Date) => { today?: { exceeded?: boolean }; month?: { exceeded?: boolean } };
}

export interface SelfImprovementModelsLike {
  hasConfiguredRoute?: (role: "reasoning") => boolean;
  resolveRoute?: (role: "reasoning") => unknown;
  getRoute?: (role: "reasoning") => { configured: boolean };
}

export interface SelfImprovementIdeasLike {
  generate(input?: { count?: number }): Promise<{ generated?: number; ideas?: unknown[] } | number | void>;
}

export type SelfImprovementRegenerateFeedFn = (input?: {
  count?: number;
  signal?: AbortSignal;
}) => Promise<{ generated?: number; posts?: unknown[] } | number | void>;

export interface SelfImprovementSkillsLike {
  list(signal?: AbortSignal): Promise<SkillSummary[]>;
  read(id: string, signal?: AbortSignal): Promise<SkillDocument | null>;
}

export interface SelfImprovementLoopDeps {
  memory: SelfImprovementMemoryLike;
  systemFiles?: SelfImprovementSystemFilesLike;
  sandboxClient?: SandboxClientLike;
  skills?: SelfImprovementSkillsLike;
  ideas?: SelfImprovementIdeasLike;
  regenerateFeed?: SelfImprovementRegenerateFeedFn;
  models?: SelfImprovementModelsLike;
  usage?: SelfImprovementUsageLike;
}

export interface MemoryConsolidationResult {
  scanned: number;
  deduplicated: number;
  kept: number;
}

export interface PeopleDossiersResult {
  updatedFiles: string[];
  skippedReason?: string;
}

export interface FeedIdeasCurationResult {
  ideasGenerated: number;
  feedGenerated: number;
  skipped?: boolean;
  reason?: string;
  errors?: string[];
}

export interface FlaggedSkillReport {
  name: string;
  path: string;
  issues: string[];
}

export interface SkillReviewResult {
  reviewedCount: number;
  healthyCount: number;
  flagged: FlaggedSkillReport[];
}

export function checkAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const err = new Error("The operation was aborted");
  err.name = "AbortError";
  throw err;
}

export function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  return signal?.aborted === true || (error instanceof Error && error.name === "AbortError");
}
