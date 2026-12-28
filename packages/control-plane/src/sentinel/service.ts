import { and, eq, inArray, isNull, or } from "drizzle-orm";
import {
  ACTIVITY_RUN_STATUSES,
  formatSentinelReason,
  type ApprovalHistoryFilter,
  type ApprovalStatus,
  type AuditLogEntryDto,
  type AuditLogListResponse,
  type PolicyDto,
  type PolicyEffect,
  type SentinelSimulateRequest,
  type SentinelSimulateResponse,
  type SentinelSimulateTaintMode,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { runs, sentinelApprovals } from "../db/schema.js";
import { ApprovalService, parseApprovalParams } from "./approval-service.js";
import { AuditService, type AuditContext, type AuditQuery } from "./audit-service.js";
import { PassthroughService } from "./passthrough-service.js";
import {
  evaluatePolicy,
  normalizeAction,
  type NormalizedAction,
  type PolicyDecision,
  type SentinelAction,
} from "./policy.js";
import { PolicyService } from "./policy-service.js";
import { SecuritySettingsService } from "./security-settings-service.js";
import {
  SentinelRunProxyAuth,
  type ProxyAuthCredentials,
} from "./proxy-run-auth.js";
import { StandInTokenService } from "./standin-service.js";
import { RunTaintService, type RunTaintSource } from "./taint.js";


function taskActionMatches(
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

const SIMULATED_TAINT_SOURCES: Record<
  SentinelSimulateTaintMode,
  readonly RunTaintSource[]
> = {
  none: [],
  sensitive_data: ["private_memory"],
  prompt_injection: ["prompt_injection_detected"],
};

function normalizeSimulatedHttpAction(
  rawTarget: string,
  rawPath: string | null,
): { target: string; path: string | null } {
  const trimmed = rawTarget.trim();
  const explicitPath = rawPath?.trim() || null;
  if (!trimmed.includes("://") && !trimmed.includes("/") && !trimmed.includes(":")) {
    return { target: trimmed, path: explicitPath };
  }
  const candidate = trimmed.includes("://") ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (!host) return { target: trimmed, path: explicitPath };
    const urlPath = parsed.pathname || "/";
    const derivedPath =
      explicitPath && explicitPath !== "/"
        ? explicitPath
        : urlPath !== "/"
          ? urlPath
          : (explicitPath ?? "/");
    return { target: host, path: derivedPath };
  } catch {
    return { target: trimmed, path: explicitPath };
  }
}

export interface EvaluateAndAuditContext extends AuditContext {
  approvalId?: string | null;
}

export interface SentinelServiceOptions {
  clock?: () => Date;
  connectorDefaultEffect?: (
    connector: string,
    access: "read" | "write",
  ) => PolicyEffect | null;
}

export class SentinelService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly connectorDefaultEffect?: SentinelServiceOptions["connectorDefaultEffect"];
  readonly policies: PolicyService;
  readonly audit: AuditService;
  readonly approvals: ApprovalService;
  readonly passthrough: PassthroughService;
  readonly standInTokens: StandInTokenService;
  readonly securitySettings: SecuritySettingsService;
  readonly taint: RunTaintService;
  readonly runProxyAuth: SentinelRunProxyAuth;

  constructor(db: MuseDatabase, options: SentinelServiceOptions = {}) {
    this.db = db;
    const clock = options.clock ?? (() => new Date());
    this.clock = clock;
    this.connectorDefaultEffect = options.connectorDefaultEffect;
    this.policies = new PolicyService(db, { clock });
    this.audit = new AuditService(db, { clock });
    this.approvals = new ApprovalService(db);
    this.passthrough = new PassthroughService(db, { clock });
    this.standInTokens = new StandInTokenService(db, { clock });
    this.securitySettings = new SecuritySettingsService({ db, clock });
    this.taint = new RunTaintService({ clock, db });
    this.runProxyAuth = new SentinelRunProxyAuth();
  }

  markRunTainted(runId: string, source: RunTaintSource): boolean {
    return this.taint.mark(runId, source);
  }

  isRunTainted(runId: string): boolean {
    return this.taint.isTainted(runId);
  }

  issueRunProxyToken(runId: string): ProxyAuthCredentials {
    return this.runProxyAuth.issue(runId);
  }

  revokeRunProxyToken(runId: string): boolean {
    return this.runProxyAuth.revoke(runId);
  }

  get dbHandle(): MuseDatabase {
    return this.db;
  }

  runExists(runId: string): boolean {
    const key = runId.trim();
    if (!key) return false;
    return Boolean(
      this.db.select({ id: runs.id }).from(runs).where(eq(runs.id, key)).get(),
    );
  }

  isRunActive(runId: string): boolean {
    const key = runId.trim();
    if (!key) return false;
    const row = this.db
      .select({ status: runs.status })
      .from(runs)
      .where(eq(runs.id, key))
      .get();
    if (!row) return false;
    return (
      row.status !== "budget_exceeded" &&
      (ACTIVITY_RUN_STATUSES as readonly string[]).includes(row.status)
    );
  }

  nowMs(): number {
    return this.clock().getTime();
  }

  private evaluateWithResolvedTaint(
    action: SentinelAction,
    options: {
      runId?: string | null;
      runTainted: boolean;
      runTaintSources: readonly RunTaintSource[];
    },
  ): PolicyDecision {
    const presets = this.securitySettings.getPresets();
    const decision = evaluatePolicy(action, this.policies.list(), {
      ...(this.connectorDefaultEffect
        ? { connectorDefaultEffect: this.connectorDefaultEffect }
        : {}),
      connectorPreset: presets.connectorDefault,
      networkPreset: presets.networkDefault,
      browserPermission: (key) => this.securitySettings.browserPermissionFor(key),
      runTainted: options.runTainted,
      runTaintSources: options.runTaintSources,
    });
    if (decision.effect === "deny") return decision;
    if (options.runId && this.hasTaskGrant(options.runId, action)) {
      return {
        effect: "allow",
        source: "default",
        policyId: null,
        policyName: null,
        reason: formatSentinelReason("task_scoped_approval", {
          runId: options.runId,
        }),
        reasonCode: "task_scoped_approval",
        reasonParams: { runId: options.runId },
      };
    }
    return decision;
  }

  evaluate(
    action: SentinelAction,
    options: {
      runId?: string | null;
      runTainted?: boolean;
      runTaintSources?: readonly RunTaintSource[];
    } = {},
  ): PolicyDecision {
    const taintRecord = options.runId
      ? this.taint.record(options.runId)
      : null;
    const runTaintSources = [
      ...new Set<RunTaintSource>([
        ...(taintRecord?.sources ?? []),
        ...(options.runTaintSources ?? []),
      ]),
    ];
    const runTainted = Boolean(
      options.runTainted ||
        taintRecord !== null ||
        runTaintSources.length > 0,
    );
    return this.evaluateWithResolvedTaint(action, {
      runId: options.runId,
      runTainted,
      runTaintSources,
    });
  }

  simulate(request: SentinelSimulateRequest): SentinelSimulateResponse {
    const taintMode = request.taintMode ?? "none";
    const simulatedSources = SIMULATED_TAINT_SOURCES[taintMode];
    const runId = request.runId?.trim() || null;
    const persisted = runId ? this.taint.record(runId) : null;
    const runTaintSources = [
      ...new Set<RunTaintSource>([
        ...(persisted?.sources ?? []),
        ...simulatedSources,
      ]),
    ];
    const runTainted = Boolean(persisted !== null || runTaintSources.length > 0);
    const cleanedPath = request.path?.trim() || null;
    const httpResolved =
      request.actionKind === "http"
        ? normalizeSimulatedHttpAction(request.target, cleanedPath)
        : { target: request.target.trim(), path: cleanedPath };
    const baseParams = request.params ?? {};
    const existingUrl =
      typeof baseParams.url === "string" && baseParams.url.trim().length > 0;
    let params = baseParams;
    if (
      request.actionKind === "tool" &&
      httpResolved.target.toLowerCase() === "browser" &&
      !existingUrl &&
      httpResolved.path
    ) {
      try {
        const parsed = new URL(httpResolved.path);
        if (parsed.protocol === "http:" || parsed.protocol === "https:") {
          params = { ...baseParams, url: httpResolved.path };
        }
      } catch {
        // Non-URL tool paths stay untouched.
      }
    }
    const action: SentinelAction = {
      kind: request.actionKind,
      target: httpResolved.target,
      method: request.method.trim(),
      path: httpResolved.path,
      params,
    };
    const normalized = normalizeAction(action);
    const decision = this.evaluateWithResolvedTaint(action, {
      runId,
      runTainted,
      runTaintSources,
    });
    return {
      decision: {
        effect: decision.effect,
        source: decision.source,
        policyId: decision.policyId,
        policyName: decision.policyName,
        reason: decision.reason,
        reasonCode: decision.reasonCode ?? null,
        reasonParams: decision.reasonParams ?? null,
      },
      normalizedAction: {
        kind: normalized.kind,
        target: normalized.target,
        method: normalized.method,
        path: normalized.path,
        host: normalized.host,
      },
      taintContext: {
        runTainted,
        taintMode,
        sources: runTaintSources,
      },
    };
  }

  private hasTaskGrant(runId: string, action: SentinelAction): boolean {
    const rows = this.db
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
      const params =
        editedParams ?? parseApprovalParams(row.params) ?? {};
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

  evaluateAndAudit(
    action: SentinelAction,
    context: EvaluateAndAuditContext,
  ): { decision: PolicyDecision; audit: AuditLogEntryDto } {
    const decision = this.evaluate(action, { runId: context.runId });
    const audit = this.audit.append(action, decision, context);
    return { decision, audit };
  }

  listApprovals(filter: {
    status?: ApprovalStatus | ApprovalHistoryFilter;
    threadId?: string;
    runId?: string;
  } = {}): ReturnType<ApprovalService["list"]> {
    return this.approvals.list(filter);
  }

  listAudit(query: AuditQuery = {}): AuditLogListResponse {
    return this.audit.list(query);
  }

  exportAudit(query: AuditQuery = {}): AuditLogListResponse {
    return this.audit.exportEntries(query);
  }

  listPolicies(): PolicyDto[] {
    return this.policies.list();
  }
}
