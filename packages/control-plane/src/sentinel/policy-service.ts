import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import type {
  PolicyCreateRequest,
  PolicyDto,
  PolicyEffect,
  PolicyUpdateRequest,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { sentinelPolicies } from "../db/schema.js";
import { AppError } from "../errors.js";
import {
  classifyActionRisk,
  deriveRememberRule,
  type RememberRuleSpec,
  type SentinelAction,
} from "./policy.js";

type PolicyRow = typeof sentinelPolicies.$inferSelect;

function normalizeNullable(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function normalizeConstraintFields(input: {
  target?: string | null;
  connector?: string | null;
  action?: string | null;
  host?: string | null;
  method?: string | null;
  path?: string | null;
}): {
  target: string | null;
  connector: string | null;
  action: string | null;
  host: string | null;
  method: string | null;
  path: string | null;
} {
  return {
    target: normalizeNullable(input.target)?.toLowerCase() ?? null,
    connector: normalizeNullable(input.connector)?.toLowerCase() ?? null,
    action: normalizeNullable(input.action)?.toLowerCase() ?? null,
    host: normalizeNullable(input.host)?.toLowerCase() ?? null,
    method: normalizeNullable(input.method)?.toUpperCase() ?? null,
    path: normalizeNullable(input.path),
  };
}

function hasConstraint(fields: {
  target: string | null;
  connector: string | null;
  action: string | null;
  host: string | null;
  method: string | null;
  path: string | null;
}): boolean {
  return Boolean(
    fields.target ||
      fields.connector ||
      fields.action ||
      fields.host ||
      fields.method ||
      fields.path,
  );
}

function toDto(row: PolicyRow): PolicyDto {
  return {
    id: row.id,
    name: row.name,
    effect: row.effect as PolicyEffect,
    target: row.target,
    connector: row.connector,
    action: row.action,
    host: row.host,
    method: row.method,
    path: row.path,
    description: row.description,
    enabled: row.enabled,
    priority: row.priority,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

export class PolicyService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;

  constructor(db: MuseDatabase, options: { clock?: () => Date } = {}) {
    this.db = db;
    this.clock = options.clock ?? (() => new Date());
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  list(): PolicyDto[] {
    return this.db
      .select()
      .from(sentinelPolicies)
      .orderBy(
        asc(sentinelPolicies.priority),
        asc(sentinelPolicies.createdAt),
        asc(sentinelPolicies.id),
      )
      .all()
      .map(toDto);
  }

  get(id: string): PolicyDto | null {
    const row = this.db
      .select()
      .from(sentinelPolicies)
      .where(eq(sentinelPolicies.id, id))
      .get();
    return row ? toDto(row) : null;
  }

  private nextPriority(): number {
    const row = this.db
      .select({ max: sql<number | null>`max(${sentinelPolicies.priority})` })
      .from(sentinelPolicies)
      .get();
    return row?.max === null || row?.max === undefined ? 0 : row.max + 10;
  }

  create(input: PolicyCreateRequest): PolicyDto {
    const now = this.nowMs();
    const constraints = normalizeConstraintFields(input);
    if (!hasConstraint(constraints)) {
      throw new AppError(
        400,
        "POLICY_CONSTRAINT_REQUIRED",
        "A policy must constrain at least one match field",
      );
    }
    const row: PolicyRow = {
      id: randomUUID(),
      name: input.name.trim(),
      effect: input.effect,
      ...constraints,
      description: normalizeNullable(input.description),
      enabled: input.enabled ?? true,
      priority: input.priority ?? this.nextPriority(),
      createdAt: now,
      updatedAt: now,
    };
    this.db.insert(sentinelPolicies).values(row).run();
    return toDto(row);
  }

  update(id: string, input: PolicyUpdateRequest): PolicyDto {
    const existing = this.get(id);
    if (!existing) {
      throw new AppError(404, "POLICY_NOT_FOUND", `Policy ${id} was not found`);
    }
    const nextConstraints = normalizeConstraintFields({
      target: input.target !== undefined ? input.target : existing.target,
      connector: input.connector !== undefined ? input.connector : existing.connector,
      action: input.action !== undefined ? input.action : existing.action,
      host: input.host !== undefined ? input.host : existing.host,
      method: input.method !== undefined ? input.method : existing.method,
      path: input.path !== undefined ? input.path : existing.path,
    });
    if (!hasConstraint(nextConstraints)) {
      throw new AppError(
        400,
        "POLICY_CONSTRAINT_REQUIRED",
        "A policy must constrain at least one match field",
      );
    }
    const now = this.nowMs();
    this.db
      .update(sentinelPolicies)
      .set({
        name: input.name !== undefined ? input.name.trim() : existing.name,
        effect: input.effect ?? existing.effect,
        ...nextConstraints,
        description:
          input.description !== undefined
            ? normalizeNullable(input.description)
            : existing.description,
        enabled: input.enabled ?? existing.enabled,
        priority: input.priority ?? existing.priority,
        updatedAt: now,
      })
      .where(eq(sentinelPolicies.id, id))
      .run();
    return this.get(id)!;
  }

  delete(id: string): boolean {
    const result = this.db
      .delete(sentinelPolicies)
      .where(eq(sentinelPolicies.id, id))
      .run();
    if (result.changes === 0) {
      throw new AppError(404, "POLICY_NOT_FOUND", `Policy ${id} was not found`);
    }
    return true;
  }

  reorder(ids: string[]): PolicyDto[] {
    const existing = this.list();
    const known = new Set(existing.map((policy) => policy.id));
    const unique = new Set(ids);
    if (unique.size !== ids.length) {
      throw new AppError(400, "DUPLICATE_POLICY_ID", "Policy ids must be unique");
    }
    for (const id of ids) {
      if (!known.has(id)) {
        throw new AppError(404, "POLICY_NOT_FOUND", `Policy ${id} was not found`);
      }
    }
    const now = this.nowMs();
    const ordered = [...ids, ...existing.map((p) => p.id).filter((id) => !unique.has(id))];
    ordered.forEach((id, index) => {
      this.db
        .update(sentinelPolicies)
        .set({ priority: index, updatedAt: now })
        .where(eq(sentinelPolicies.id, id))
        .run();
    });
    return this.list();
  }

  assertRememberable(
    action: SentinelAction,
    scope: "always" | "site",
  ): void {
    const risk = classifyActionRisk(action);
    if (risk.riskLevel === "sensitive_write") {
      throw new AppError(
        400,
        "SENSITIVE_WRITE_NOT_REMEMBERABLE",
        `Sensitive Write (${risk.category}) approvals cannot be remembered as Always allow${scope === "site" ? " or for a site" : ""}`,
      );
    }
  }

  rememberSiteAllowRule(site: string): PolicyDto {
    const normalizedSite = site.trim().toLowerCase();
    const existing = this.db
      .select()
      .from(sentinelPolicies)
      .all()
      .find(
        (row) =>
          row.effect === "allow" &&
          row.enabled &&
          row.target === null &&
          row.connector === null &&
          row.action === null &&
          row.host === normalizedSite &&
          row.method === null &&
          row.path === null &&
          row.description === "Auto-created by Allow for this site",
      );
    if (existing) return toDto(existing);
    return this.create({
      name: `Remembered site: ${normalizedSite}`,
      effect: "allow",
      host: normalizedSite,
      description: "Auto-created by Allow for this site",
    });
  }

  rememberAllowRule(action: SentinelAction): PolicyDto {
    this.assertRememberable(action, "always");
    let spec: RememberRuleSpec;
    try {
      spec = deriveRememberRule(action);
    } catch (error) {
      throw new AppError(
        400,
        "REMEMBER_RULE_UNBOUNDED",
        error instanceof Error ? error.message : String(error),
      );
    }
    const constraints = normalizeConstraintFields(spec);
    const existing = this.db
      .select()
      .from(sentinelPolicies)
      .all()
      .find(
        (row) =>
          row.effect === "allow" &&
          row.enabled &&
          row.target === constraints.target &&
          row.connector === constraints.connector &&
          row.action === constraints.action &&
          row.host === constraints.host &&
          row.method === constraints.method &&
          row.path === constraints.path,
      );
    if (existing) return toDto(existing);
    return this.create({
      name: spec.name,
      effect: "allow",
      ...constraints,
      description: spec.description,
    });
  }
}
