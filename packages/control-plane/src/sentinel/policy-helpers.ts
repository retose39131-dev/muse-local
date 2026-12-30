import {
  MCP_MANAGED_POLICY_DESCRIPTION,
  type PolicyCreateRequest,
  type PolicyDto,
  type PolicyEffect,
  type PolicyUpdateRequest,
} from "@muse/shared";
import { sentinelPolicies } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { RememberRuleSpec } from "./policy.js";

export type PolicyRow = typeof sentinelPolicies.$inferSelect;

export interface PolicyConstraintInput {
  target?: string | null;
  connector?: string | null;
  action?: string | null;
  host?: string | null;
  method?: string | null;
  path?: string | null;
}

export interface PolicyConstraintFields {
  target: string | null;
  connector: string | null;
  action: string | null;
  host: string | null;
  method: string | null;
  path: string | null;
}

export const SITE_ALLOW_DESCRIPTION = "Auto-created by Allow for this site";

export function normalizeNullable(
  value: string | null | undefined,
): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function normalizeConstraintFields(
  input: PolicyConstraintInput,
): PolicyConstraintFields {
  return {
    target: normalizeNullable(input.target)?.toLowerCase() ?? null,
    connector: normalizeNullable(input.connector)?.toLowerCase() ?? null,
    action: normalizeNullable(input.action)?.toLowerCase() ?? null,
    host: normalizeNullable(input.host)?.toLowerCase() ?? null,
    method: normalizeNullable(input.method)?.toUpperCase() ?? null,
    path: normalizeNullable(input.path),
  };
}

export function hasConstraint(fields: PolicyConstraintFields): boolean {
  return Boolean(
    fields.target ||
      fields.connector ||
      fields.action ||
      fields.host ||
      fields.method ||
      fields.path,
  );
}

export function assertPolicyHasConstraint(
  fields: PolicyConstraintFields,
): void {
  if (!hasConstraint(fields)) {
    throw new AppError(
      400,
      "POLICY_CONSTRAINT_REQUIRED",
      "A policy must constrain at least one match field",
    );
  }
}

export function mergePolicyConstraints(
  existing: PolicyDto,
  input: PolicyUpdateRequest,
): PolicyConstraintFields {
  return normalizeConstraintFields({
    target: input.target !== undefined ? input.target : existing.target,
    connector:
      input.connector !== undefined ? input.connector : existing.connector,
    action: input.action !== undefined ? input.action : existing.action,
    host: input.host !== undefined ? input.host : existing.host,
    method: input.method !== undefined ? input.method : existing.method,
    path: input.path !== undefined ? input.path : existing.path,
  });
}

export function toPolicyDto(row: PolicyRow): PolicyDto {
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

export function matchesSiteAllowPolicy(
  row: PolicyRow,
  normalizedSite: string,
): boolean {
  return (
    row.effect === "allow" &&
    row.enabled &&
    row.target === null &&
    row.connector === null &&
    row.action === null &&
    row.host === normalizedSite &&
    row.method === null &&
    row.path === null &&
    row.description === SITE_ALLOW_DESCRIPTION
  );
}

export function matchesPolicyConstraints(
  row: PolicyRow,
  constraints: PolicyConstraintFields,
): boolean {
  return (
    row.target === constraints.target &&
    row.connector === constraints.connector &&
    row.action === constraints.action &&
    row.host === constraints.host &&
    row.method === constraints.method &&
    row.path === constraints.path
  );
}

export function matchesAllowPolicyConstraints(
  row: PolicyRow,
  constraints: PolicyConstraintFields,
): boolean {
  return row.effect === "allow" && row.enabled && matchesPolicyConstraints(row, constraints);
}

export function findUpgradeableManagedMcpAskPolicy(
  rows: readonly PolicyRow[],
  constraints: PolicyConstraintFields,
): PolicyRow | null {
  return (
    rows.find(
      (row) =>
        row.description === MCP_MANAGED_POLICY_DESCRIPTION &&
        row.effect === "ask" &&
        row.enabled &&
        matchesPolicyConstraints(row, constraints),
    ) ?? null
  );
}

export function buildRememberedSitePolicyRequest(
  normalizedSite: string,
): PolicyCreateRequest {
  return {
    name: `Remembered site: ${normalizedSite}`,
    effect: "allow",
    host: normalizedSite,
    description: SITE_ALLOW_DESCRIPTION,
  };
}

export function buildRememberedPolicySpec(spec: RememberRuleSpec): {
  constraints: PolicyConstraintFields;
  request: PolicyCreateRequest;
} {
  const constraints = normalizeConstraintFields(spec);
  return {
    constraints,
    request: {
      name: spec.name,
      effect: "allow",
      ...constraints,
      description: spec.description,
    },
  };
}
