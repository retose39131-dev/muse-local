import type {
  ApprovalHistoryFilter,
  ApprovalStatus,
  AuditLogEntryDto,
  AuditLogListResponse,
  PolicyDto,
  PolicyEffect,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { ApprovalService } from "./approval-service.js";
import { AuditService, type AuditContext, type AuditQuery } from "./audit-service.js";
import { PassthroughService } from "./passthrough-service.js";
import { evaluatePolicy, type PolicyDecision, type SentinelAction } from "./policy.js";
import { PolicyService } from "./policy-service.js";
import { StandInTokenService } from "./standin-service.js";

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
  }

  get dbHandle(): MuseDatabase {
    return this.db;
  }

  nowMs(): number {
    return this.clock().getTime();
  }

  evaluate(action: SentinelAction): PolicyDecision {
    return evaluatePolicy(action, this.policies.list(), {
      ...(this.connectorDefaultEffect
        ? { connectorDefaultEffect: this.connectorDefaultEffect }
        : {}),
    });
  }

  evaluateAndAudit(
    action: SentinelAction,
    context: EvaluateAndAuditContext,
  ): { decision: PolicyDecision; audit: AuditLogEntryDto } {
    const decision = this.evaluate(action);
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

  listPolicies(): PolicyDto[] {
    return this.policies.list();
  }
}
