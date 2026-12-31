import {
  checkAborted,
  isAbortError,
  type FeedIdeasCurationResult,
  type SelfImprovementIdeasLike,
  type SelfImprovementModelsLike,
  type SelfImprovementRegenerateFeedFn,
  type SelfImprovementUsageLike,
} from "./loops-shared.js";

export {
  MAX_MEMORY_DELETIONS_PER_RUN,
  normalizeMemoryContent,
  runMemoryConsolidationLoop,
} from "./loops-memory.js";
export {
  MAX_DOSSIERS_PER_RUN,
  MAX_SKILLS_REVIEWED_PER_RUN,
  runPeopleDossiersLoop,
  runSkillReviewLoop,
  sanitizeDossierSlug,
} from "./loops-skills.js";
export type {
  FeedIdeasCurationResult,
  FlaggedSkillReport,
  MemoryConsolidationResult,
  PeopleDossiersResult,
  SelfImprovementIdeasLike,
  SelfImprovementLoopDeps,
  SelfImprovementMemoryLike,
  SelfImprovementModelsLike,
  SelfImprovementRegenerateFeedFn,
  SelfImprovementSkillsLike,
  SelfImprovementSystemFilesLike,
  SelfImprovementUsageLike,
  SkillReviewResult,
} from "./loops-shared.js";

function isBudgetExceeded(usage: SelfImprovementUsageLike | undefined, now: Date): boolean {
  if (!usage) return false;
  if (typeof usage.evaluateBudget === "function") {
    const res = usage.evaluateBudget();
    return Boolean(res?.exceeded || res?.dailyExceeded || res?.monthlyExceeded);
  }
  if (typeof usage.isOverGlobalBudget === "function") return Boolean(usage.isOverGlobalBudget(now));
  if (typeof usage.getOverview === "function") {
    const overview = usage.getOverview(now);
    return Boolean(overview?.today?.exceeded || overview?.month?.exceeded);
  }
  return false;
}

function isReasoningModelConfigured(models: SelfImprovementModelsLike | undefined): boolean {
  if (!models) return false;
  if (typeof models.hasConfiguredRoute === "function") return models.hasConfiguredRoute("reasoning");
  if (typeof models.resolveRoute === "function") {
    try {
      models.resolveRoute("reasoning");
      return true;
    } catch {
      return false;
    }
  }
  return typeof models.getRoute === "function" ? Boolean(models.getRoute("reasoning")?.configured) : false;
}

function extractGeneratedCount(value: unknown, listField: "ideas" | "posts"): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, Math.trunc(value));
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    if (typeof rec.generated === "number" && Number.isFinite(rec.generated)) return Math.max(0, Math.trunc(rec.generated));
    if (Array.isArray(rec[listField])) return rec[listField].length;
  }
  return 0;
}

export async function runFeedIdeasCurationLoop(deps: {
  usage?: SelfImprovementUsageLike;
  models?: SelfImprovementModelsLike;
  ideas?: SelfImprovementIdeasLike;
  regenerateFeed?: SelfImprovementRegenerateFeedFn;
  clock?: () => Date;
  signal?: AbortSignal;
}): Promise<FeedIdeasCurationResult> {
  checkAborted(deps.signal);
  const now = deps.clock?.() ?? new Date();
  if (isBudgetExceeded(deps.usage, now)) {
    return { ideasGenerated: 0, feedGenerated: 0, skipped: true, reason: "budget_exceeded" };
  }
  if (!isReasoningModelConfigured(deps.models)) {
    return { ideasGenerated: 0, feedGenerated: 0, skipped: true, reason: "model_not_configured" };
  }

  let ideasGenerated = 0;
  let feedGenerated = 0;
  const errors: string[] = [];

  if (deps.ideas) {
    checkAborted(deps.signal);
    try {
      ideasGenerated = extractGeneratedCount(await deps.ideas.generate({ count: 2 }), "ideas");
    } catch (error) {
      if (isAbortError(error, deps.signal)) throw error;
      errors.push(`ideas: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (deps.regenerateFeed) {
    checkAborted(deps.signal);
    try {
      const feedInput = deps.signal ? { count: 2, signal: deps.signal } : { count: 2 };
      feedGenerated = extractGeneratedCount(await deps.regenerateFeed(feedInput), "posts");
    } catch (error) {
      if (isAbortError(error, deps.signal)) throw error;
      errors.push(`feed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { ideasGenerated, feedGenerated, ...(errors.length > 0 ? { errors } : {}) };
}
