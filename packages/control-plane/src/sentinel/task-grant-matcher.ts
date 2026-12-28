import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { MuseDatabase } from "../db/client.js";
import { sentinelApprovals } from "../db/schema.js";
import { parseApprovalParams } from "./approval-presenter.js";
import {
  normalizeAction,
  type NormalizedAction,
  type SentinelAction,
} from "./policy.js";

export function taskActionMatches(
  granted: NormalizedAction,
  requested: NormalizedAction,
): boolean {
  if (granted.kind !== requested.kind) return false;
  if (granted.target.toLowerCase() !== requested.target.toLowerCase()) {
    return false;
  }
  if (granted.method.toLowerCase() !== requested.method.toLowerCase()) {
    return false;
  }
  if (granted.host && requested.host && granted.host !== requested.host) {
    return false;
  }
  if (requested.kind === "http") {
    if ((granted.path ?? null) !== (requested.path ?? null)) return false;
  } else if (granted.kind === "tool") {
    if ((granted.path ?? null) !== (requested.path ?? null)) return false;
  }
  return true;
}

export function hasTaskScopedApprovalGrant(
  db: MuseDatabase,
  runId: string,
  action: SentinelAction,
): boolean {
  const rows = db
    .select()
    .from(sentinelApprovals)
    .where(
      and(
        eq(sentinelApprovals.runId, runId),
        inArray(sentinelApprovals.status, ["approved", "edited"]),
        or(
          eq(sentinelApprovals.decisionScope, "task"),
          and(
            isNull(sentinelApprovals.decisionScope),
            eq(sentinelApprovals.remember, true),
            isNull(sentinelApprovals.policyId),
          ),
        ),
      ),
    )
    .all();
  if (rows.length === 0) return false;
  const normalized = normalizeAction(action);
  return rows.some((row) => {
    const editedParams = parseApprovalParams(row.editedParams);
    const params = editedParams ?? parseApprovalParams(row.params) ?? {};
    let target = row.target;
    let method = row.method;
    let path = row.path;
    if (row.actionKind === "tool" && editedParams) {
      // Derive the edited tool path from the effective parameters instead of
      // trusting the pre-edit path persisted on the approval row.
      path = null;
    }
    if (row.actionKind === "http" && editedParams) {
      if (typeof params.url === "string") {
        try {
          const url = new URL(params.url);
          target = url.hostname.toLowerCase();
          path = url.pathname || "/";
        } catch {
          // Keep the stored target/path when the edited URL is malformed.
        }
      }
      if (typeof params.method === "string") {
        method = params.method;
      }
    }
    const granted = normalizeAction({
      kind: row.actionKind as SentinelAction["kind"],
      target,
      method,
      path,
      params,
    });
    return taskActionMatches(granted, normalized);
  });
}
