import { createHash } from "node:crypto";
import { SYSTEM_FILE_NAMES, type MemoryDto } from "@muse/shared";
import type { SandboxClientLike } from "../sandbox/client.js";
import { detectPromptInjection } from "../sentinel/prompt-injection.js";
import { parseSkillFrontmatter, type SkillDocument, type SkillSummary } from "../skills/service.js";

export const MAX_MEMORY_DELETIONS_PER_RUN = 50;
export const MAX_DOSSIERS_PER_RUN = 20;
export const MAX_SKILLS_REVIEWED_PER_RUN = 20;
const MAX_DOSSIER_SLUG_LENGTH = 48;
const MAX_REPORTED_SKILL_NAME_LENGTH = 80;
const NON_ASCII_RE = /[^\x00-\x7F]/;

const GROUP_PREFIX_RE = /^(?:group|team|团队|群组|小组)\s*[:：]\s*(.+)$/i;
const PERSON_PREFIX_RE = /^(?:person|contact|relationship|联系人|人物|关系)\s*[:：]\s*(.+)$/i;
const GROUP_CATEGORIES = new Set(["group", "team"]);
const PERSON_CATEGORIES = new Set(["person", "contact", "relationship"]);
const SAFE_DOSSIER_PATH_RE = /^(?:people|groups)\/[a-z0-9][a-z0-9-]{0,47}\.md$/;
const FRONTMATTER_BLOCK_RE = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;

const FORBIDDEN_DOSSIER_SLUGS = new Set<string>(
  SYSTEM_FILE_NAMES.flatMap((name) => {
    const base = name.replace(/\.md$/i, "").toLowerCase();
    const hyphen = base.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    return [base, hyphen, `${hyphen}-md`];
  }),
);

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

function checkAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const err = new Error("The operation was aborted");
  err.name = "AbortError";
  throw err;
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  return signal?.aborted === true || (error instanceof Error && error.name === "AbortError");
}

function parseTimestamp(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function stripControlChars(value: string): string {
  return value
    .replace(/[\r\n\t]+/g, " ")
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1F\x7F]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeReportedSkillName(rawName: string, fallbackId: string): string {
  const safeFallback =
    stripControlChars(fallbackId).slice(0, MAX_REPORTED_SKILL_NAME_LENGTH) || "unknown-skill";
  const cleaned = stripControlChars(rawName);
  if (!cleaned) return safeFallback;
  if (detectPromptInjection(rawName).detected || detectPromptInjection(cleaned).detected) {
    return safeFallback;
  }
  return cleaned.slice(0, MAX_REPORTED_SKILL_NAME_LENGTH).trim() || safeFallback;
}

export function normalizeMemoryContent(content: string): string {
  const normalized = content
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[\s.!?,;:。！？，；：、…~]+$/g, "")
    .trim();
  return normalized || content.trim().toLowerCase();
}

function compareMemoryPriority(a: MemoryDto, b: MemoryDto): number {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
  return (
    parseTimestamp(b.updatedAt) - parseTimestamp(a.updatedAt) ||
    parseTimestamp(b.createdAt) - parseTimestamp(a.createdAt) ||
    b.id - a.id
  );
}

export async function runMemoryConsolidationLoop(deps: {
  memory: SelfImprovementMemoryLike;
  systemFiles?: SelfImprovementSystemFilesLike;
  signal?: AbortSignal;
}): Promise<MemoryConsolidationResult> {
  checkAborted(deps.signal);
  const all = deps.memory.list();
  const sorted = [...all].sort(compareMemoryPriority);
  const seenByCategory = new Set<string>();
  const seenExact = new Set<string>();
  let deduplicated = 0;

  for (const item of sorted) {
    checkAborted(deps.signal);
    const normalized = normalizeMemoryContent(item.content);
    const exact = item.content.trim().replace(/\s+/g, " ");
    const categoryKey = `${String(item.category).toLowerCase()}\0${normalized}`;
    if (seenByCategory.has(categoryKey) || seenExact.has(exact)) {
      if (deduplicated < MAX_MEMORY_DELETIONS_PER_RUN) {
        deps.memory.delete(item.id);
        deduplicated += 1;
      }
      continue;
    }
    seenByCategory.add(categoryKey);
    seenExact.add(exact);
  }

  if (deduplicated > 0) {
    if (typeof deps.systemFiles?.syncMemoryMarkdown === "function") {
      await deps.systemFiles.syncMemoryMarkdown();
    } else if (typeof deps.memory.syncMemoryMarkdown === "function") {
      await deps.memory.syncMemoryMarkdown();
    }
  }
  return { scanned: all.length, deduplicated, kept: all.length - deduplicated };
}

type DossierKind = "people" | "groups";

function classifyDossierMemory(memory: MemoryDto): { kind: DossierKind; remainder: string } | null {
  const trimmed = memory.content.trim();
  const groupMatch = GROUP_PREFIX_RE.exec(trimmed);
  if (groupMatch?.[1]) return { kind: "groups", remainder: groupMatch[1].trim() };
  const personMatch = PERSON_PREFIX_RE.exec(trimmed);
  if (personMatch?.[1]) return { kind: "people", remainder: personMatch[1].trim() };
  const category = String(memory.category).toLowerCase();
  if (GROUP_CATEGORIES.has(category)) return { kind: "groups", remainder: trimmed };
  if (PERSON_CATEGORIES.has(category)) return { kind: "people", remainder: trimmed };
  return null;
}

export function sanitizeDossierSlug(rawName: string, kind: DossierKind = "people"): string | null {
  const trimmed = rawName.trim();
  if (!trimmed || trimmed.startsWith(".") || trimmed.includes("..") || /[\\/\0]/.test(trimmed)) return null;
  const withoutMd = trimmed.replace(/\.md$/i, "").trim();
  const normalizedFullName = withoutMd.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
  const hasNonAscii = NON_ASCII_RE.test(withoutMd);
  const asciiSlug = withoutMd
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_DOSSIER_SLUG_LENGTH)
    .replace(/-+$/g, "");

  if (asciiSlug) {
    if (FORBIDDEN_DOSSIER_SLUGS.has(asciiSlug) || FORBIDDEN_DOSSIER_SLUGS.has(withoutMd.toLowerCase())) {
      return null;
    }
    if (!hasNonAscii) return asciiSlug;
    const suffix = createHash("sha256").update(normalizedFullName).digest("hex").slice(0, 8);
    const prefix = asciiSlug.slice(0, MAX_DOSSIER_SLUG_LENGTH - 9).replace(/-+$/g, "");
    return `${prefix || (kind === "groups" ? "group" : "person")}-${suffix}`;
  }
  if (!/[\p{L}\p{N}]/u.test(withoutMd)) return null;
  const hash = createHash("sha256").update(normalizedFullName).digest("hex").slice(0, 12);
  return `${kind === "groups" ? "group" : "person"}-${hash}`;
}

export async function runPeopleDossiersLoop(deps: {
  memory: Pick<SelfImprovementMemoryLike, "list">;
  sandboxClient?: SandboxClientLike;
  clock?: () => Date;
  signal?: AbortSignal;
}): Promise<PeopleDossiersResult> {
  checkAborted(deps.signal);
  if (!deps.sandboxClient?.isConfigured()) {
    return { updatedFiles: [], skippedReason: "sandbox_not_configured" };
  }

  const grouped = new Map<string, { path: string; kind: DossierKind; title: string; entries: MemoryDto[] }>();
  for (const item of deps.memory.list()) {
    const classified = classifyDossierMemory(item);
    if (!classified) continue;
    const displayName = (classified.remainder.split(/\s+[-—–|]\s+|[—–|,:：()（）\r\n]/)[0] ?? "").trim();
    const slug = sanitizeDossierSlug(displayName, classified.kind);
    if (!slug) continue;
    const targetPath = `${classified.kind}/${slug}.md`;
    if (!SAFE_DOSSIER_PATH_RE.test(targetPath) || targetPath.includes("..")) continue;

    const existing = grouped.get(targetPath);
    if (existing) existing.entries.push(item);
    else if (grouped.size < MAX_DOSSIERS_PER_RUN) {
      grouped.set(targetPath, { path: targetPath, kind: classified.kind, title: displayName, entries: [item] });
    }
  }

  const updatedAtIso = (deps.clock?.() ?? new Date()).toISOString();
  const updatedFiles: string[] = [];
  for (const dossier of grouped.values()) {
    checkAborted(deps.signal);
    const cleanedTitle = stripControlChars(dossier.title);
    const safeTitle =
      !cleanedTitle || detectPromptInjection(dossier.title).detected || detectPromptInjection(cleanedTitle).detected
        ? dossier.kind === "groups"
          ? "Group Dossier"
          : "Person Dossier"
        : cleanedTitle;
    const notes = dossier.entries.map((entry) => {
      const detection = detectPromptInjection(entry.content);
      if (detection.detected) {
        return `- [${entry.category}] [Redacted: potential prompt injection detected (${detection.categories.join(", ")})]`;
      }
      return `- [${entry.category}] ${entry.content.replace(/\r?\n+/g, " ").trim()}`;
    });
    const markdown = [
      `# ${safeTitle}`,
      "",
      `- Type: ${dossier.kind === "groups" ? "Group" : "Person"}`,
      `- Updated: ${updatedAtIso}`,
      "",
      "## Notes",
      ...notes,
      "",
    ].join("\n");
    await deps.sandboxClient.writeFile(dossier.path, markdown, deps.signal ? { signal: deps.signal } : {});
    updatedFiles.push(dossier.path);
  }
  return { updatedFiles };
}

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

export async function runSkillReviewLoop(deps: {
  skills?: SelfImprovementSkillsLike;
  signal?: AbortSignal;
}): Promise<SkillReviewResult> {
  checkAborted(deps.signal);
  if (!deps.skills) return { reviewedCount: 0, healthyCount: 0, flagged: [] };

  const customSkills = (await deps.skills.list(deps.signal))
    .filter((skill) => skill.source === "custom")
    .slice(0, MAX_SKILLS_REVIEWED_PER_RUN);

  let reviewedCount = 0;
  let healthyCount = 0;
  const flagged: FlaggedSkillReport[] = [];

  for (const skill of customSkills) {
    checkAborted(deps.signal);
    reviewedCount += 1;
    let doc: SkillDocument | null = null;
    try {
      doc = (await deps.skills.read(skill.id, deps.signal)) ?? (await deps.skills.read(skill.path, deps.signal));
    } catch (error) {
      if (isAbortError(error, deps.signal)) throw error;
    }
    if (!doc) {
      flagged.push({
        name: sanitizeReportedSkillName(skill.name, skill.id),
        path: skill.path,
        issues: ["unreadable_skill_file"],
      });
      continue;
    }

    const issues: string[] = [];
    if (!FRONTMATTER_BLOCK_RE.test(doc.content)) {
      issues.push("missing_frontmatter");
    } else {
      const parsed = parseSkillFrontmatter(doc.content);
      if (!parsed.name?.trim()) issues.push("missing_frontmatter_name");
      if (!parsed.description?.trim()) issues.push("missing_frontmatter_description");
    }
    const contentDetection = detectPromptInjection(doc.content);
    const nameDetection = detectPromptInjection(doc.name);
    const mergedCategories = [
      ...new Set([...contentDetection.categories, ...nameDetection.categories]),
    ];
    if (mergedCategories.length > 0) {
      issues.push(`prompt_injection:${mergedCategories.join(",")}`);
    }

    if (issues.length > 0) {
      flagged.push({
        name: sanitizeReportedSkillName(doc.name, skill.id),
        path: doc.path,
        issues,
      });
    } else {
      healthyCount += 1;
    }
  }
  return { reviewedCount, healthyCount, flagged };
}
