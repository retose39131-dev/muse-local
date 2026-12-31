import { eq } from "drizzle-orm";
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
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { runs } from "../db/schema.js";
import { ApprovalService } from "./approval-service.js";
import { AuditService, type AuditContext, type AuditQuery } from "./audit-service.js";
import { PassthroughService } from "./passthrough-service.js";
import {
  evaluatePolicy,
  type PolicyDecision,
  type SentinelAction,
} from "./policy.js";
import { PolicyService } from "./policy-service.js";
import { SecuritySettingsService } from "./security-settings-service.js";
import {
  SentinelRunProxyAuth, type ProxyAuthCredentials, type ProxyTokenMeta,
} from "./proxy-run-auth.js";
import { runPolicySimulation } from "./sentinel-simulator.js";
import { StandInTokenService } from "./standin-service.js";
import { RunTaintService, type RunTaintSource } from "./taint.js";
import { hasTaskScopedApprovalGrant } from "./task-grant-matcher.js";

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

  issueRunProxyToken(runId: string, meta?: ProxyTokenMeta): ProxyAuthCredentials {
    return this.runProxyAuth.issue(runId, meta);
  }

  revokeRunProxyToken(runId: string): boolean {
    return this.runProxyAuth.revoke(runId);
  }

  get dbHandle(): MuseDatabase {
    return this.db;
  }

  runExists(runId: string): boolean {
    return this.runThreadId(runId) !== undefined;
  }

  /** Returns the owning threadId when the Run exists, or undefined if missing. */
  runThreadId(runId: string): string | undefined {
    const key = runId.trim();
    if (!key) return undefined;
    const row = this.db.select({ threadId: runs.threadId }).from(runs).where(eq(runs.id, key)).get();
    return row?.threadId;
  }

  isRunActive(runId: string): boolean {
    const key = runId.trim();
    if (!key) return false;
    if (this.runProxyAuth.hasEphemeralSession(key)) return true;
    const row = this.db.select({ status: runs.status }).from(runs).where(eq(runs.id, key)).get();
    return Boolean(row && (ACTIVITY_RUN_STATUSES as readonly string[]).includes(row.status));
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
    if (options.runId && hasTaskScopedApprovalGrant(this.db, options.runId, action)) {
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
    return runPolicySimulation(request, {
      getPersistedTaintSources: (runId) =>
        this.taint.record(runId)?.sources ?? null,
      evaluateWithResolvedTaint: (action, options) =>
        this.evaluateWithResolvedTaint(action, options),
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
