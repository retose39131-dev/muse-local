import { randomUUID } from "node:crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import {
  FORGET_DOMAINS,
  FORGET_PLAN_STATUSES,
  MAIN_THREAD_ID,
  SYSTEM_FILE_NAMES,
  type ForgetConfirmRequest,
  type ForgetDomain,
  type ForgetDomainCounts,
  type ForgetPlanCreateRequest,
  type ForgetPlanDto,
  type ForgetPlanStatus,
  type ForgetTargetItem,
} from "@muse/shared";
import type { ArtifactService } from "../artifacts/service.js";
import type { ChatOrchestrator } from "../chat/orchestrator.js";
import type { MuseDatabase } from "../db/client.js";
import {
  artifacts, eventHooks, feedPosts, forgetPlans, goals, ideas, memories,
  messages, routines, runs, systemFiles, threadContextState, threads,
} from "../db/schema.js";
import { AppError } from "../errors.js";
import type { EventHookService } from "../event-hooks/service.js";
import type { FeedService } from "../feed/service.js";
import type { GoalService } from "../goals/service.js";
import type { IdeasService } from "../ideas/service.js";
import type { MemoryService } from "../memory/service.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { RoutineService } from "../routines/service.js";
import type { SandboxClientLike } from "../sandbox/client.js";
import type { SystemFilesService } from "../system-files/service.js";

export const DEFAULT_FORGET_PLAN_TTL_MS = 15 * 60_000;
const DEFAULT_MAX_PER_DOMAIN = 50;
const MAX_PER_DOMAIN_LIMIT = 100;
const MAX_SNIPPET_LENGTH = 160;
const MAX_SANDBOX_SYSTEM_FILES_SCAN = 200;
const CORE_SYSTEM_FILE_SET = new Set(SYSTEM_FILE_NAMES.map((n) => n.toLowerCase()));
const EXCLUDED_SANDBOX_SYSTEM_FILE_ROOTS = new Set(["artifacts", "spaces", "hooks"]);
const EXECUTION_ORDER: readonly ForgetDomain[] = [
  "artifacts", "event_hooks", "routines", "goals", "feed",
  "ideas", "memories", "system_files", "messages", "threads",
];

type ForgetPlanRow = typeof forgetPlans.$inferSelect;
type Candidate = { id: string; label: string; snippetSource: string; fields: ReadonlyArray<string | null | undefined> };

export interface ForgetServiceOptions {
  db: MuseDatabase;
  memory: Pick<MemoryService, "delete">;
  goals: Pick<GoalService, "delete">;
  feed: Pick<FeedService, "delete">;
  ideas: Pick<IdeasService, "delete">;
  routines: Pick<RoutineService, "delete">;
  eventHooks?: Pick<EventHookService, "delete">;
  artifacts: Pick<ArtifactService, "delete">;
  systemFiles?: Pick<SystemFilesService, "getCoreContentSync">;
  sandboxClient?: SandboxClientLike;
  chat?: Pick<ChatOrchestrator, "deleteThread"> & Partial<Pick<ChatOrchestrator, "deleteMessage">>;
  realtime?: Pick<RealtimeHub, "broadcast">;
  clock?: () => Date;
  planTtlMs?: number;
}

export type CreateForgetPlanInput = ForgetPlanCreateRequest & {
  threadId?: string | null;
  runId?: string | null;
};

interface ForgetResultPayload {
  deletedCounts: Partial<ForgetDomainCounts>;
  totalDeleted: number;
}

function isForgetDomain(value: string): value is ForgetDomain {
  return (FORGET_DOMAINS as readonly string[]).includes(value);
}

function isForgetPlanStatus(value: string): value is ForgetPlanStatus {
  return (FORGET_PLAN_STATUSES as readonly string[]).includes(value);
}

function normalizeWorkspaceFilePath(filePath: string): string {
  return filePath.trim().replace(/\\/g, "/").replace(/^(?:\.\/|\/)+/, "");
}

export function isCoreSystemFilePath(filePath: string): boolean {
  const normalized = normalizeWorkspaceFilePath(filePath);
  if (!normalized) return true;
  const base = normalized.split("/").pop() ?? normalized;
  return CORE_SYSTEM_FILE_SET.has(normalized.toLowerCase()) || CORE_SYSTEM_FILE_SET.has(base.toLowerCase());
}

function isEligibleSandboxSystemFilePath(filePath: string): boolean {
  const normalized = normalizeWorkspaceFilePath(filePath);
  if (!normalized || isCoreSystemFilePath(normalized)) return false;
  const segments = normalized.split("/");
  if (
    segments.some(
      (segment) =>
        !segment || segment === "." || segment === ".." || segment.startsWith("."),
    )
  ) {
    return false;
  }
  if (EXCLUDED_SANDBOX_SYSTEM_FILE_ROOTS.has(segments[0]!.toLowerCase())) {
    return false;
  }
  const lower = normalized.toLowerCase();
  return lower.endsWith(".md") || lower.endsWith(".txt");
}

function isSandboxNotFoundError(error: unknown): boolean {
  if (isNotFoundError(error)) return true;
  if (typeof error !== "object" || error === null) return false;
  const status = "status" in error ? (error as { status?: unknown }).status : undefined;
  const code = "code" in error ? (error as { code?: unknown }).code : undefined;
  return (
    status === 404 ||
    code === "NOT_FOUND" ||
    code === "ENOENT" ||
    code === "SANDBOX_NOT_CONFIGURED"
  );
}

function baseName(filePath: string): string {
  return filePath.replace(/\\/g, "/").split("/").pop() || filePath;
}

function emptyCounts(): ForgetDomainCounts {
  return {
    memories: 0, threads: 0, messages: 0, system_files: 0, artifacts: 0,
    goals: 0, feed: 0, ideas: 0, routines: 0, event_hooks: 0,
  };
}

function matchesAny(needle: string, fields: ReadonlyArray<string | null | undefined>): boolean {
  return fields.some((field) => Boolean(field && field.toLowerCase().includes(needle)));
}

function buildSnippet(raw: string, needle: string): string {
  const compact = raw.replace(/\s+/g, " ").trim();
  if (compact.length <= MAX_SNIPPET_LENGTH) return compact;
  const idx = compact.toLowerCase().indexOf(needle);
  if (idx === -1) return `${compact.slice(0, MAX_SNIPPET_LENGTH - 1)}…`;
  const start = Math.max(0, idx - 40);
  const end = Math.min(compact.length, start + MAX_SNIPPET_LENGTH);
  return `${start > 0 ? "…" : ""}${compact.slice(start, end).trim()}${end < compact.length ? "…" : ""}`;
}

function parseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

function isNotFoundError(error: unknown): boolean {
  return error instanceof AppError && error.status === 404;
}

function deleteIgnoringNotFound(action: () => void): boolean {
  try { action(); return true; }
  catch (error) { if (isNotFoundError(error)) return false; throw error; }
}

function collectMatches<T>(
  rows: readonly T[],
  domain: ForgetDomain,
  needle: string,
  maxPerDomain: number,
  match: (row: T) => Candidate | null,
): ForgetTargetItem[] {
  const hits: ForgetTargetItem[] = [];
  for (const row of rows) {
    if (hits.length >= maxPerDomain) break;
    const candidate = match(row);
    if (!candidate || !matchesAny(needle, candidate.fields)) continue;
    hits.push({ domain, id: candidate.id, label: candidate.label, snippet: buildSnippet(candidate.snippetSource, needle) });
  }
  return hits;
}

function toDto(row: ForgetPlanRow): ForgetPlanDto {
  const domains = parseJson<unknown[]>(row.domainsJson, []).filter(
    (d): d is ForgetDomain => typeof d === "string" && isForgetDomain(d),
  );
  const targets = parseJson<unknown[]>(row.targetsJson, []).filter(
    (item): item is ForgetTargetItem =>
      Boolean(item) && typeof item === "object" &&
      typeof (item as ForgetTargetItem).domain === "string" &&
      isForgetDomain((item as ForgetTargetItem).domain) &&
      typeof (item as ForgetTargetItem).id === "string",
  );
  const counts = { ...emptyCounts(), ...parseJson<Partial<ForgetDomainCounts>>(row.countsJson, {}) };
  const result = parseJson<ForgetResultPayload | null>(row.resultJson, null);
  return {
    id: row.id,
    threadId: row.threadId,
    runId: row.runId,
    query: row.query,
    domains,
    targets,
    counts,
    totalCount: targets.length,
    status: isForgetPlanStatus(row.status) ? row.status : "pending",
    expiresAt: new Date(row.expiresAt).toISOString(),
    createdAt: new Date(row.createdAt).toISOString(),
    confirmedAt: row.confirmedAt !== null ? new Date(row.confirmedAt).toISOString() : null,
    deletedCounts: result?.deletedCounts ?? null,
    totalDeleted: result?.totalDeleted ?? null,
  };
}

export class ForgetService {
  private readonly db: MuseDatabase;
  private readonly memory: Pick<MemoryService, "delete">;
  private readonly goals: Pick<GoalService, "delete">;
  private readonly feed: Pick<FeedService, "delete">;
  private readonly ideas: Pick<IdeasService, "delete">;
  private readonly routines: Pick<RoutineService, "delete">;
  private readonly eventHooks?: Pick<EventHookService, "delete">;
  private readonly artifacts: Pick<ArtifactService, "delete">;
  private readonly sandboxClient?: SandboxClientLike;
  private readonly chat?: Pick<ChatOrchestrator, "deleteThread"> & Partial<Pick<ChatOrchestrator, "deleteMessage">>;
  private readonly realtime?: Pick<RealtimeHub, "broadcast">;
  private readonly clock: () => Date;
  private readonly planTtlMs: number;
  private readonly inFlightPlans = new Set<string>();

  constructor(options: ForgetServiceOptions) {
    this.db = options.db;
    this.memory = options.memory;
    this.goals = options.goals;
    this.feed = options.feed;
    this.ideas = options.ideas;
    this.routines = options.routines;
    this.eventHooks = options.eventHooks;
    this.artifacts = options.artifacts;
    this.sandboxClient = options.sandboxClient;
    this.chat = options.chat;
    this.realtime = options.realtime;
    this.clock = options.clock ?? (() => new Date());
    this.planTtlMs = Math.max(1_000, Math.trunc(options.planTtlMs ?? DEFAULT_FORGET_PLAN_TTL_MS));
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private requireRow(planId: string): ForgetPlanRow {
    const row = this.db.select().from(forgetPlans).where(eq(forgetPlans.id, planId)).get();
    if (!row) throw new AppError(404, "FORGET_PLAN_NOT_FOUND", `Forget plan ${planId} was not found`);
    return row;
  }

  private expireIfDue(row: ForgetPlanRow, broadcast = false): ForgetPlanRow {
    if (row.status === "pending" && this.nowMs() >= row.expiresAt) {
      this.db.update(forgetPlans).set({ status: "expired" }).where(eq(forgetPlans.id, row.id)).run();
      const updated = { ...row, status: "expired" };
      if (broadcast) this.broadcastUpdated(toDto(updated));
      return updated;
    }
    return row;
  }

  private requirePendingRow(planId: string, verb: string): ForgetPlanRow {
    const row = this.expireIfDue(this.requireRow(planId), true);
    if (row.status === "expired") {
      throw new AppError(409, "FORGET_PLAN_EXPIRED", `Forget plan ${planId} has expired`);
    }
    if (row.status !== "pending") {
      throw new AppError(409, "FORGET_PLAN_NOT_PENDING", `Forget plan ${planId} is ${row.status} and cannot be ${verb}`);
    }
    return row;
  }

  private broadcastUpdated(plan: ForgetPlanDto): ForgetPlanDto {
    this.realtime?.broadcast({ type: "forget_plan.updated", plan });
    return plan;
  }

  private async scanSandboxSystemFiles(
    needle: string,
    maxRemaining: number,
    seenLowerPaths: ReadonlySet<string>,
  ): Promise<ForgetTargetItem[]> {
    if (
      maxRemaining <= 0 ||
      !this.sandboxClient?.isConfigured() ||
      !this.sandboxClient.glob
    ) {
      return [];
    }

    const candidates: string[] = [];
    const seenCandidates = new Set<string>(seenLowerPaths);
    for (const pattern of ["**/*.md", "**/*.txt"] as const) {
      try {
        const result = await this.sandboxClient.glob(pattern);
        for (const rawPath of result.matches) {
          const normalized = normalizeWorkspaceFilePath(rawPath);
          const lower = normalized.toLowerCase();
          if (seenCandidates.has(lower) || !isEligibleSandboxSystemFilePath(normalized)) {
            continue;
          }
          seenCandidates.add(lower);
          candidates.push(normalized);
        }
      } catch {
        // Best-effort scan when Sandbox is temporarily unreachable.
      }
    }
    candidates.sort();

    const hits: ForgetTargetItem[] = [];
    let scanned = 0;
    for (const filePath of candidates) {
      if (scanned >= MAX_SANDBOX_SYSTEM_FILES_SCAN || hits.length >= maxRemaining) {
        break;
      }
      scanned += 1;
      let content = "";
      try {
        const read = await this.sandboxClient.readFile(filePath);
        content = read.content;
      } catch {
        continue;
      }
      const name = baseName(filePath);
      if (!matchesAny(needle, [filePath, name, content])) continue;
      hits.push({
        domain: "system_files",
        id: filePath,
        label: name,
        snippet: buildSnippet(content || filePath, needle),
      });
    }
    return hits;
  }

  private async scanDomain(domain: ForgetDomain, needle: string, maxPerDomain: number): Promise<ForgetTargetItem[]> {
    switch (domain) {
      case "memories":
        return collectMatches(
          this.db.select().from(memories).orderBy(desc(memories.updatedAt), desc(memories.id)).all(),
          domain, needle, maxPerDomain,
          (r) => ({ id: String(r.id), label: `Memory #${r.id} (${r.category})`, snippetSource: r.content, fields: [r.content] }),
        );
      case "threads": {
        const summaries = new Map(
          this.db.select({ id: threadContextState.threadId, summary: threadContextState.summary }).from(threadContextState).all()
            .map((r) => [r.id, r.summary] as const),
        );
        return collectMatches(
          this.db.select().from(threads).orderBy(desc(threads.updatedAt), asc(threads.id)).all(),
          domain, needle, maxPerDomain,
          (r) => {
            if (r.id === MAIN_THREAD_ID || r.kind !== "side") return null;
            const summary = summaries.get(r.id) ?? null;
            const label = r.title?.trim() || "Side Chat";
            return { id: r.id, label, snippetSource: summary || label, fields: [r.title, summary] };
          },
        );
      }
      case "messages":
        return collectMatches(
          this.db.select().from(messages).orderBy(desc(messages.createdAt), desc(messages.id)).all(),
          domain, needle, maxPerDomain,
          (r) =>
            r.status === "streaming"
              ? null
              : { id: String(r.id), label: `Message #${r.id} (${r.threadId})`, snippetSource: r.content, fields: [r.content] },
        );
      case "system_files": {
        const dbHits = collectMatches(
          this.db.select().from(systemFiles).orderBy(asc(systemFiles.path)).all(),
          domain, needle, maxPerDomain,
          (r) => {
            if (isCoreSystemFilePath(r.path)) return null;
            const name = baseName(r.path);
            return { id: r.path, label: name, snippetSource: r.content || r.path, fields: [r.path, name, r.content] };
          },
        );
        if (dbHits.length >= maxPerDomain) return dbHits;
        const seenLower = new Set(dbHits.map((hit) => normalizeWorkspaceFilePath(hit.id).toLowerCase()));
        const sandboxHits = await this.scanSandboxSystemFiles(
          needle,
          maxPerDomain - dbHits.length,
          seenLower,
        );
        return [...dbHits, ...sandboxHits];
      }
      case "artifacts":
        return collectMatches(
          this.db.select().from(artifacts).orderBy(desc(artifacts.createdAt), asc(artifacts.id)).all(),
          domain, needle, maxPerDomain,
          (r) => ({ id: r.id, label: r.title || r.fileName, snippetSource: `${r.title} (${r.fileName})`, fields: [r.title, r.fileName, r.sourcePath] }),
        );
      case "goals":
        return collectMatches(
          this.db.select().from(goals).orderBy(desc(goals.updatedAt), asc(goals.id)).all(),
          domain, needle, maxPerDomain,
          (r) => ({ id: r.id, label: r.title, snippetSource: r.description || r.title, fields: [r.title, r.description] }),
        );
      case "feed":
        return collectMatches(
          this.db.select().from(feedPosts).orderBy(desc(feedPosts.createdAt), asc(feedPosts.id)).all(),
          domain, needle, maxPerDomain,
          (r) => ({ id: r.id, label: r.title, snippetSource: r.summary || r.content || r.title, fields: [r.title, r.content, r.summary, r.url, r.source, r.tags] }),
        );
      case "ideas":
        // Strictly read-only DB query: never trigger starter-idea seeding!
        return collectMatches(
          this.db.select().from(ideas).orderBy(desc(ideas.updatedAt), asc(ideas.id)).all(),
          domain, needle, maxPerDomain,
          (r) => ({ id: r.id, label: r.title, snippetSource: r.description || r.prompt || r.title, fields: [r.title, r.description, r.prompt] }),
        );
      case "routines":
        return collectMatches(
          this.db.select().from(routines).orderBy(desc(routines.createdAt), asc(routines.id)).all(),
          domain, needle, maxPerDomain,
          (r) => ({ id: r.id, label: r.name, snippetSource: r.instruction || r.name, fields: [r.name, r.instruction] }),
        );
      case "event_hooks":
        return collectMatches(
          this.db.select().from(eventHooks).orderBy(desc(eventHooks.createdAt), asc(eventHooks.id)).all(),
          domain, needle, maxPerDomain,
          (r) => ({ id: r.id, label: r.name, snippetSource: r.instruction || r.url || r.name, fields: [r.name, r.url, r.instruction, r.scriptPath] }),
        );
    }
  }

  async createPlan(input: CreateForgetPlanInput): Promise<ForgetPlanDto> {
    const query = input.query.trim();
    if (!query || query.length > 500) {
      throw new AppError(400, "VALIDATION_ERROR", "Query is required");
    }
    const rawDomains = input.domains ?? [...FORGET_DOMAINS];
    if (!Array.isArray(rawDomains) || rawDomains.length === 0) {
      throw new AppError(400, "VALIDATION_ERROR", "At least one forget domain is required");
    }
    const domains: ForgetDomain[] = [];
    for (const domain of rawDomains) {
      if (!isForgetDomain(domain)) {
        throw new AppError(400, "VALIDATION_ERROR", `Invalid forget domain: ${String(domain)}`);
      }
      if (!domains.includes(domain)) domains.push(domain);
    }
    const maxPerDomain = input.maxPerDomain ?? DEFAULT_MAX_PER_DOMAIN;
    if (!Number.isInteger(maxPerDomain) || maxPerDomain < 1 || maxPerDomain > MAX_PER_DOMAIN_LIMIT) {
      throw new AppError(400, "VALIDATION_ERROR", `maxPerDomain must be an integer between 1 and ${MAX_PER_DOMAIN_LIMIT}`);
    }

    const needle = query.toLowerCase();
    const counts = emptyCounts();
    const targets: ForgetTargetItem[] = [];
    for (const domain of domains) {
      const domainHits = await this.scanDomain(domain, needle, maxPerDomain);
      counts[domain] = domainHits.length;
      targets.push(...domainHits);
    }

    const now = this.nowMs();
    const row: ForgetPlanRow = {
      id: `forget_${randomUUID()}`,
      threadId: input.threadId?.trim() || null,
      runId: input.runId?.trim() || null,
      query,
      domainsJson: JSON.stringify(domains),
      targetsJson: JSON.stringify(targets),
      countsJson: JSON.stringify(counts),
      status: "pending",
      expiresAt: now + this.planTtlMs,
      createdAt: now,
      confirmedAt: null,
      resultJson: null,
    };
    this.db.insert(forgetPlans).values(row).run();
    return this.broadcastUpdated(toDto(row));
  }

  listPlans(limit = 50): ForgetPlanDto[] {
    const bounded = Math.min(Math.max(Math.trunc(limit), 1), 200);
    return this.db.select().from(forgetPlans)
      .orderBy(desc(forgetPlans.createdAt), desc(forgetPlans.id)).limit(bounded).all()
      .map((row) => toDto(this.expireIfDue(row)));
  }

  getPlan(planId: string): ForgetPlanDto {
    return toDto(this.expireIfDue(this.requireRow(planId)));
  }

  cancelPlan(planId: string): ForgetPlanDto {
    if (this.inFlightPlans.has(planId)) {
      throw new AppError(
        409,
        "FORGET_PLAN_IN_PROGRESS",
        `Forget plan ${planId} is already in progress`,
      );
    }
    this.inFlightPlans.add(planId);
    try {
      this.requirePendingRow(planId, "cancelled");
      this.db.update(forgetPlans).set({ status: "cancelled" }).where(eq(forgetPlans.id, planId)).run();
      return this.broadcastUpdated(this.getPlan(planId));
    } finally {
      this.inFlightPlans.delete(planId);
    }
  }

  private async deleteTarget(target: ForgetTargetItem): Promise<boolean> {
    switch (target.domain) {
      case "artifacts":
        try { await this.artifacts.delete(target.id); return true; }
        catch (error) {
          if (isNotFoundError(error)) return false;
          if (error instanceof AppError && error.code === "SANDBOX_NOT_CONFIGURED") {
            return this.db.delete(artifacts).where(eq(artifacts.id, target.id)).run().changes > 0;
          }
          throw error;
        }
      case "event_hooks":
        if (this.eventHooks) return deleteIgnoringNotFound(() => this.eventHooks!.delete(target.id));
        this.db.update(runs).set({ eventHookId: null }).where(eq(runs.eventHookId, target.id)).run();
        return this.db.delete(eventHooks).where(eq(eventHooks.id, target.id)).run().changes > 0;
      case "routines": return deleteIgnoringNotFound(() => this.routines.delete(target.id));
      case "goals": return deleteIgnoringNotFound(() => this.goals.delete(target.id));
      case "feed": return deleteIgnoringNotFound(() => this.feed.delete(target.id));
      case "ideas": return deleteIgnoringNotFound(() => this.ideas.delete(target.id));
      case "memories": {
        const memoryId = Number(target.id);
        return Number.isInteger(memoryId) && memoryId > 0 ? deleteIgnoringNotFound(() => this.memory.delete(memoryId)) : false;
      }
      case "system_files": {
        // Re-verify core System File boundary immediately before deleting.
        if (isCoreSystemFilePath(target.id)) return false;
        const dbDeleted =
          this.db.delete(systemFiles).where(eq(systemFiles.path, target.id)).run().changes > 0;
        let sandboxDeleted = false;
        if (
          this.sandboxClient?.isConfigured() &&
          this.sandboxClient.deleteFile &&
          isEligibleSandboxSystemFilePath(target.id)
        ) {
          try {
            const res = await this.sandboxClient.deleteFile(target.id);
            sandboxDeleted = res.deleted !== false;
          } catch (error) {
            if (!isSandboxNotFoundError(error)) throw error;
          }
        }
        return dbDeleted || sandboxDeleted;
      }
      case "messages": {
        const msgId = Number(target.id);
        if (!Number.isInteger(msgId) || msgId <= 0) return false;
        const existing = this.db
          .select({ id: messages.id, threadId: messages.threadId, status: messages.status })
          .from(messages)
          .where(eq(messages.id, msgId))
          .get();
        if (!existing || existing.status === "streaming") return false;
        if (this.chat?.deleteMessage) {
          try {
            this.chat.deleteMessage(existing.threadId, msgId);
            return true;
          } catch (error) {
            if (isNotFoundError(error) || (error instanceof AppError && error.code === "MESSAGE_STREAMING")) {
              return false;
            }
            throw error;
          }
        }
        this.db.update(messages).set({ replyToMessageId: null }).where(eq(messages.replyToMessageId, msgId)).run();
        const deleted = this.db.delete(messages).where(eq(messages.id, msgId)).run().changes > 0;
        if (deleted) this.realtime?.broadcast({ type: "thread.message.deleted", threadId: existing.threadId, messageId: msgId });
        return deleted;
      }
      case "threads": {
        // Re-verify Main Chat boundary immediately before deleting.
        if (target.id === MAIN_THREAD_ID) return false;
        if (this.chat?.deleteThread) {
          try { this.chat.deleteThread(target.id); return true; }
          catch (error) {
            if (isNotFoundError(error) || (error instanceof AppError && error.code === "MAIN_THREAD_IMMUTABLE")) return false;
            throw error;
          }
        }
        const deleted = this.db.delete(threads).where(and(eq(threads.id, target.id), eq(threads.kind, "side"))).run().changes > 0;
        if (deleted) this.realtime?.broadcast({ type: "thread.deleted", threadId: target.id });
        return deleted;
      }
    }
  }

  async confirmPlan(planId: string, input?: ForgetConfirmRequest): Promise<ForgetPlanDto> {
    if (this.inFlightPlans.has(planId)) {
      throw new AppError(
        409,
        "FORGET_PLAN_IN_PROGRESS",
        `Forget plan ${planId} is already in progress`,
      );
    }
    this.inFlightPlans.add(planId);
    try {
      const plan = toDto(this.requirePendingRow(planId, "confirmed"));
      if (input?.expectedTotalCount !== undefined && input.expectedTotalCount !== plan.totalCount) {
        throw new AppError(409, "FORGET_PLAN_COUNT_MISMATCH", `Expected ${input.expectedTotalCount} targets, but forget plan ${planId} has ${plan.totalCount}`);
      }

      const byDomain = new Map<ForgetDomain, ForgetTargetItem[]>();
      for (const target of plan.targets) {
        const bucket = byDomain.get(target.domain);
        if (bucket) bucket.push(target);
        else byDomain.set(target.domain, [target]);
      }

      const deletedCounts: Partial<ForgetDomainCounts> = {};
      for (const domain of plan.domains) {
        deletedCounts[domain] = plan.deletedCounts?.[domain] ?? 0;
      }
      let totalDeleted = plan.totalDeleted ?? 0;

      try {
        for (const domain of EXECUTION_ORDER) {
          const domainTargets = byDomain.get(domain);
          if (!domainTargets?.length) continue;
          const seen = new Set<string>();
          for (const target of domainTargets) {
            if (seen.has(target.id)) continue;
            seen.add(target.id);
            if (await this.deleteTarget(target)) {
              deletedCounts[domain] = (deletedCounts[domain] ?? 0) + 1;
              totalDeleted += 1;
            }
          }
        }
      } catch (error) {
        if (totalDeleted > 0) {
          const partialPayload: ForgetResultPayload = { deletedCounts, totalDeleted };
          this.db.update(forgetPlans)
            .set({ resultJson: JSON.stringify(partialPayload) })
            .where(eq(forgetPlans.id, planId)).run();
          this.broadcastUpdated(this.getPlan(planId));
        }
        throw error;
      }

      const resultPayload: ForgetResultPayload = { deletedCounts, totalDeleted };
      this.db.update(forgetPlans)
        .set({ status: "confirmed", confirmedAt: this.nowMs(), resultJson: JSON.stringify(resultPayload) })
        .where(eq(forgetPlans.id, planId)).run();
      return this.broadcastUpdated(this.getPlan(planId));
    } finally {
      this.inFlightPlans.delete(planId);
    }
  }
}
