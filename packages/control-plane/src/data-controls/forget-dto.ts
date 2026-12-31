import {
  FORGET_DOMAINS,
  FORGET_PLAN_STATUSES,
  type ForgetDomain,
  type ForgetDomainCounts,
  type ForgetPlanDto,
  type ForgetPlanStatus,
  type ForgetTargetItem,
} from "@muse/shared";
import type { forgetPlans } from "../db/schema.js";

export type ForgetPlanRow = typeof forgetPlans.$inferSelect;

export interface ForgetResultPayload {
  deletedCounts: Partial<ForgetDomainCounts>;
  totalDeleted: number;
}

export function isForgetDomain(value: string): value is ForgetDomain {
  return (FORGET_DOMAINS as readonly string[]).includes(value);
}

export function isForgetPlanStatus(value: string): value is ForgetPlanStatus {
  return (FORGET_PLAN_STATUSES as readonly string[]).includes(value);
}

export function parseForgetJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function emptyForgetCounts(): ForgetDomainCounts {
  return {
    memories: 0,
    threads: 0,
    messages: 0,
    system_files: 0,
    artifacts: 0,
    goals: 0,
    feed: 0,
    ideas: 0,
    routines: 0,
    event_hooks: 0,
  };
}

export function toForgetPlanDto(row: ForgetPlanRow): ForgetPlanDto {
  const domains = parseForgetJson<unknown[]>(row.domainsJson, []).filter(
    (domain): domain is ForgetDomain =>
      typeof domain === "string" && isForgetDomain(domain),
  );
  const targets = parseForgetJson<unknown[]>(row.targetsJson, []).filter(
    (item): item is ForgetTargetItem =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as ForgetTargetItem).domain === "string" &&
      isForgetDomain((item as ForgetTargetItem).domain) &&
      typeof (item as ForgetTargetItem).id === "string",
  );
  const counts = {
    ...emptyForgetCounts(),
    ...parseForgetJson<Partial<ForgetDomainCounts>>(row.countsJson, {}),
  };
  const result = parseForgetJson<ForgetResultPayload | null>(
    row.resultJson,
    null,
  );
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
    confirmedAt:
      row.confirmedAt !== null ? new Date(row.confirmedAt).toISOString() : null,
    deletedCounts: result?.deletedCounts ?? null,
    totalDeleted: result?.totalDeleted ?? null,
  };
}
