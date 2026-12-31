import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import {
  FORGET_DOMAINS,
  type ForgetDomain,
  type ForgetDomainCounts,
  type ForgetPlanDto,
  type ForgetTargetItem,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { forgetPlans } from "../db/schema.js";
import { AppError } from "../errors.js";
import {
  DEFAULT_MAX_PER_DOMAIN,
  MAX_PER_DOMAIN_LIMIT,
} from "./forget-candidates.js";
import {
  isForgetDomain,
  toForgetPlanDto,
  type ForgetPlanRow,
  type ForgetResultPayload,
} from "./forget-dto.js";

export interface ValidatedForgetPlanInput {
  query: string;
  domains: ForgetDomain[];
  maxPerDomain: number;
}

export function validateForgetPlanCreateInput(input: {
  query: string;
  domains?: readonly string[];
  maxPerDomain?: number;
}): ValidatedForgetPlanInput {
  const query = input.query.trim();
  if (!query || query.length > 500) {
    throw new AppError(400, "VALIDATION_ERROR", "Query is required");
  }
  const rawDomains = input.domains ?? [...FORGET_DOMAINS];
  if (!Array.isArray(rawDomains) || rawDomains.length === 0) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "At least one forget domain is required",
    );
  }
  const domains: ForgetDomain[] = [];
  for (const domain of rawDomains) {
    if (!isForgetDomain(domain)) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `Invalid forget domain: ${String(domain)}`,
      );
    }
    if (!domains.includes(domain)) domains.push(domain);
  }
  const maxPerDomain = input.maxPerDomain ?? DEFAULT_MAX_PER_DOMAIN;
  if (
    !Number.isInteger(maxPerDomain) ||
    maxPerDomain < 1 ||
    maxPerDomain > MAX_PER_DOMAIN_LIMIT
  ) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `maxPerDomain must be an integer between 1 and ${MAX_PER_DOMAIN_LIMIT}`,
    );
  }
  return { query, domains, maxPerDomain };
}

export function buildForgetPlanRow(
  input: {
    query: string;
    domains: ForgetDomain[];
    targets: ForgetTargetItem[];
    counts: ForgetDomainCounts;
    threadId?: string | null;
    runId?: string | null;
  },
  nowMs: number,
  planTtlMs: number,
): ForgetPlanRow {
  return {
    id: `forget_${randomUUID()}`,
    threadId: input.threadId?.trim() || null,
    runId: input.runId?.trim() || null,
    query: input.query,
    domainsJson: JSON.stringify(input.domains),
    targetsJson: JSON.stringify(input.targets),
    countsJson: JSON.stringify(input.counts),
    status: "pending",
    expiresAt: nowMs + planTtlMs,
    createdAt: nowMs,
    confirmedAt: null,
    resultJson: null,
  };
}

export function insertForgetPlanRow(
  db: MuseDatabase,
  row: ForgetPlanRow,
): void {
  db.insert(forgetPlans).values(row).run();
}

export function listForgetPlanRows(
  db: MuseDatabase,
  limit: number,
): ForgetPlanRow[] {
  return db
    .select()
    .from(forgetPlans)
    .orderBy(desc(forgetPlans.createdAt), desc(forgetPlans.id))
    .limit(limit)
    .all();
}

export function requireForgetPlanRow(
  db: MuseDatabase,
  planId: string,
): ForgetPlanRow {
  const row = db
    .select()
    .from(forgetPlans)
    .where(eq(forgetPlans.id, planId))
    .get();
  if (!row) {
    throw new AppError(
      404,
      "FORGET_PLAN_NOT_FOUND",
      `Forget plan ${planId} was not found`,
    );
  }
  return row;
}

export function expireForgetPlanIfDue(
  db: MuseDatabase,
  row: ForgetPlanRow,
  clockNow: () => number,
  broadcast?: (plan: ForgetPlanDto) => void,
): ForgetPlanRow {
  if (row.status === "pending" && clockNow() >= row.expiresAt) {
    db.update(forgetPlans)
      .set({ status: "expired" })
      .where(eq(forgetPlans.id, row.id))
      .run();
    const updated = { ...row, status: "expired" };
    if (broadcast) broadcast(toForgetPlanDto(updated));
    return updated;
  }
  return row;
}

export function requirePendingForgetPlanRow(
  db: MuseDatabase,
  planId: string,
  verb: string,
  clockNow: () => number,
  broadcast?: (plan: ForgetPlanDto) => void,
): ForgetPlanRow {
  const row = expireForgetPlanIfDue(
    db,
    requireForgetPlanRow(db, planId),
    clockNow,
    broadcast,
  );
  if (row.status === "expired") {
    throw new AppError(
      409,
      "FORGET_PLAN_EXPIRED",
      `Forget plan ${planId} has expired`,
    );
  }
  if (row.status !== "pending") {
    throw new AppError(
      409,
      "FORGET_PLAN_NOT_PENDING",
      `Forget plan ${planId} is ${row.status} and cannot be ${verb}`,
    );
  }
  return row;
}

export function markForgetPlanCancelled(
  db: MuseDatabase,
  planId: string,
): void {
  db.update(forgetPlans)
    .set({ status: "cancelled" })
    .where(eq(forgetPlans.id, planId))
    .run();
}

export function persistForgetPlanResultJson(
  db: MuseDatabase,
  planId: string,
  payload: ForgetResultPayload,
): void {
  db.update(forgetPlans)
    .set({ resultJson: JSON.stringify(payload) })
    .where(eq(forgetPlans.id, planId))
    .run();
}

export function markForgetPlanConfirmed(
  db: MuseDatabase,
  planId: string,
  confirmedAt: number,
  payload: ForgetResultPayload,
): void {
  db.update(forgetPlans)
    .set({
      status: "confirmed",
      confirmedAt,
      resultJson: JSON.stringify(payload),
    })
    .where(eq(forgetPlans.id, planId))
    .run();
}
