import { and, eq } from "drizzle-orm";
import {
  formatSentinelReason,
  SENTINEL_PROXY_TOOL_NAME,
  type ApprovalDecisionRequest,
  type ApprovalDecisionScope,
  type ApprovalDto,
  type ApprovalRevokeResponse,
  type BudgetRelaxRequest,
  type RunDto,
} from "@muse/shared";
import type { AgentToolRegistry } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import { runs } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SentinelService } from "../sentinel/service.js";
import {
  normalizeAction,
  type SentinelAction,
} from "../sentinel/policy.js";
import {
  buildProxyActionFromParams,
  proxyApprovalParamsSchema,
} from "../sentinel/proxy-params.js";
import type {
  BudgetExceededKind,
  UsageService,
} from "../usage/service.js";
import { createAbortError } from "./run-model.js";
import type { RunRow, RunTerminalStatus } from "./run-model.js";

function isProxyApprovalRecord(approval: ApprovalDto): boolean {
  return (
    approval.toolName === SENTINEL_PROXY_TOOL_NAME &&
    approval.actionKind === "http"
  );
}

function approvalToAction(approval: ApprovalDto): SentinelAction {
  const params = approval.editedParams ?? approval.params;
  if (isProxyApprovalRecord(approval)) {
    try {
      return buildProxyActionFromParams(params);
    } catch {
      // Fall back to the stored HTTP summary below.
    }
  }
  return {
    kind: approval.actionKind,
    target: approval.target,
    method: approval.method,
    path: approval.path,
    params,
  };
}

export interface ApprovalCoordinatorOptions {
  db: MuseDatabase;
  clock: () => Date;
  realtime: RealtimeHub;
  sentinel: SentinelService;
  tools: AgentToolRegistry;
  usage: UsageService;
  approvalTimeoutMs: number;
  sweepIntervalMs: number;
  getRunRow: (runId: string) => RunRow | undefined;
  toRunDto: (row: RunRow) => RunDto;
  emitRunTerminal: (
    runId: string,
    details: {
      status: RunTerminalStatus;
      budgetKind?: BudgetExceededKind | null;
    },
  ) => void;
  scheduleRun: (runId: string) => void;
}

export class ApprovalCoordinator {
  readonly approvalTimeoutMs: number;
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;
  private readonly realtime: RealtimeHub;
  private readonly sentinel: SentinelService;
  private readonly tools: AgentToolRegistry;
  private readonly usage: UsageService;
  private readonly getRunRow: (runId: string) => RunRow | undefined;
  private readonly toRunDto: (row: RunRow) => RunDto;
  private readonly emitRunTerminal: ApprovalCoordinatorOptions["emitRunTerminal"];
  private readonly scheduleRun: (runId: string) => void;
  private readonly approvalWaiters = new Map<
    string,
    (approval: ApprovalDto | null) => void
  >();
  private readonly approvalSweepTimer: ReturnType<typeof setInterval> | null =
    null;

  constructor(options: ApprovalCoordinatorOptions) {
    this.db = options.db;
    this.clock = options.clock;
    this.realtime = options.realtime;
    this.sentinel = options.sentinel;
    this.tools = options.tools;
    this.usage = options.usage;
    this.approvalTimeoutMs = options.approvalTimeoutMs;
    this.getRunRow = options.getRunRow;
    this.toRunDto = options.toRunDto;
    this.emitRunTerminal = options.emitRunTerminal;
    this.scheduleRun = options.scheduleRun;
    if (options.sweepIntervalMs > 0) {
      const timer = setInterval(() => {
        this.expireDueApprovals();
      }, options.sweepIntervalMs);
      timer.unref?.();
      this.approvalSweepTimer = timer;
    }
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  resolveWaiter(approvalId: string, approval: ApprovalDto | null): void {
    const waiter = this.approvalWaiters.get(approvalId);
    if (!waiter) return;
    this.approvalWaiters.delete(approvalId);
    waiter(approval);
  }

  waitForApproval(approvalId: string): Promise<ApprovalDto | null> {
    const current = this.sentinel.approvals.get(approvalId);
    if (!current || current.status !== "pending") {
      return Promise.resolve(current);
    }
    return new Promise<ApprovalDto | null>((resolve) => {
      this.approvalWaiters.set(approvalId, (approval) => resolve(approval));
    });
  }

  /**
   * Waits while a sibling Sub-agent's approval holds the Run in
   * waiting_approval so concurrent tool calls resume instead of dropping
   * their pending tool result and corrupting the next model turn.
   */
  waitForApprovalPhase(
    runId: string,
    signal: AbortSignal,
  ): Promise<void> {
    const row = this.getRunRow(runId);
    if (!row || row.status !== "waiting_approval") {
      return Promise.resolve();
    }
    if (signal.aborted) return Promise.reject(createAbortError());
    return new Promise<void>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      let settled = false;
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        timer = null;
        signal.removeEventListener("abort", onAbort);
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(createAbortError());
      };
      const check = () => {
        if (settled) return;
        const current = this.getRunRow(runId);
        if (!current || current.status !== "waiting_approval") {
          settled = true;
          cleanup();
          resolve();
          return;
        }
        timer = setTimeout(check, 25);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      check();
    });
  }

  private publishApprovalDecision(approval: ApprovalDto): void {
    this.realtime.broadcast({
      type: "approval.updated",
      threadId: approval.threadId,
      runId: approval.runId,
      approval,
    });
    this.resolveWaiter(approval.id, approval);
  }

  decideApproval(
    approvalId: string,
    request: ApprovalDecisionRequest,
  ): ApprovalDto {
    const existing = this.sentinel.approvals.get(approvalId);
    if (!existing) {
      throw new AppError(
        404,
        "APPROVAL_NOT_FOUND",
        `Approval ${approvalId} was not found`,
      );
    }
    if (existing.status !== "pending") {
      throw new AppError(
        409,
        "APPROVAL_NOT_PENDING",
        `Approval ${approvalId} is already ${existing.status}`,
      );
    }
    const now = this.nowMs();
    if (new Date(existing.expiresAt).getTime() <= now) {
      this.expireDueApprovals();
      throw new AppError(
        409,
        "APPROVAL_EXPIRED",
        `Approval ${approvalId} has expired`,
      );
    }

    if (request.action === "deny") {
      const updated = this.sentinel.approvals.decide(approvalId, {
        status: "denied",
        feedback: request.feedback.trim(),
        remember: false,
        decidedAt: now,
      });
      this.publishApprovalDecision(updated);
      return updated;
    }

    const isProxyApproval = isProxyApprovalRecord(existing);
    const tool = isProxyApproval
      ? undefined
      : this.tools.get(existing.toolName);
    let effectiveParams = existing.params;
    let status: "approved" | "edited" = "approved";
    const legacyRemember = request.remember ?? false;

    if (request.action === "edit_approve") {
      if (tool) {
        const validation = this.tools.validate(existing.toolName, request.params);
        if (!validation.ok) {
          throw new AppError(
            400,
            "INVALID_APPROVAL_PARAMS",
            "Modified parameters failed validation",
            { issues: validation.issues },
          );
        }
        effectiveParams = validation.data;
        status = "edited";
      } else if (isProxyApproval) {
        const parsed = proxyApprovalParamsSchema.safeParse({
          ...existing.params,
          ...request.params,
        });
        if (!parsed.success) {
          throw new AppError(
            400,
            "INVALID_APPROVAL_PARAMS",
            "Modified parameters failed validation",
            {
              issues: parsed.error.issues.map((issue) => ({
                path: issue.path.join("."),
                message: issue.message,
              })),
            },
          );
        }
        effectiveParams = parsed.data;
        status = "edited";
      } else {
        throw new AppError(
          409,
          "TOOL_UNAVAILABLE",
          `Tool ${existing.toolName} is not available to validate modified parameters`,
        );
      }
    }

    const action = tool
      ? tool.buildAction(effectiveParams)
      : isProxyApproval
        ? buildProxyActionFromParams(effectiveParams)
        : approvalToAction(existing);
    const scope: ApprovalDecisionScope =
      request.scope ?? (legacyRemember ? "always" : "once");
    if (scope === "task" && existing.runId === null) {
      throw new AppError(
        400,
        "TASK_SCOPE_REQUIRES_RUN",
        "Allow for this task requires an approval bound to a Run",
      );
    }

    let policyId: string | null = null;
    if (scope === "always") {
      const policy = this.sentinel.policies.rememberAllowRule(action);
      policyId = policy.id;
    } else if (scope === "site") {
      this.sentinel.policies.assertRememberable(action, "site");
      const site =
        normalizeAction(action).host ??
        (existing.site ? existing.site.toLowerCase() : null);
      if (!site) {
        throw new AppError(
          400,
          "SITE_SCOPE_UNAVAILABLE",
          "Allow for this site requires an action targeting a website host",
        );
      }
      const policy = this.sentinel.policies.rememberSiteAllowRule(site);
      policyId = policy.id;
    }

    const updated = this.sentinel.approvals.decide(approvalId, {
      status,
      editedParams: status === "edited" ? effectiveParams : null,
      feedback: null,
      remember: scope !== "once",
      decisionScope: scope,
      policyId,
      decidedAt: now,
    });
    this.publishApprovalDecision(updated);
    return updated;
  }

  /**
   * Revokes the persistent always-allow Policy created by an Approval and
   * records the revocation in the Sentinel audit log.
   */
  revokeApprovalPolicy(approvalId: string): ApprovalRevokeResponse {
    const approval = this.sentinel.approvals.get(approvalId);
    if (!approval) {
      throw new AppError(
        404,
        "APPROVAL_NOT_FOUND",
        `Approval ${approvalId} was not found`,
      );
    }
    if (!approval.policyId) {
      throw new AppError(
        409,
        "NO_REVOCABLE_POLICY",
        `Approval ${approvalId} did not create a persistent Policy`,
      );
    }
    const policy = this.sentinel.policies.get(approval.policyId);
    let revoked = false;
    if (policy) {
      this.sentinel.policies.delete(approval.policyId);
      revoked = true;
    }
    const now = this.nowMs();
    const action = approvalToAction(approval);
    this.sentinel.audit.append(
      action,
      {
        effect: "deny",
        source: "rule",
        policyId: approval.policyId,
        policyName: policy?.name ?? "Revoked Policy",
        reason: formatSentinelReason("owner_revoked_policy", {
          policyId: approval.policyId,
          approvalId: approval.id,
        }),
        reasonCode: "owner_revoked_policy",
        reasonParams: {
          policyId: approval.policyId,
          approvalId: approval.id,
        },
      },
      {
        threadId: approval.threadId,
        runId: approval.runId,
        toolCallId: approval.toolCallId,
        toolName: approval.toolName,
        approvalId: approval.id,
        createdAt: now,
      },
    );
    const refreshed = this.sentinel.approvals.get(approvalId) ?? approval;
    this.realtime.broadcast({
      type: "approval.updated",
      threadId: refreshed.threadId,
      runId: refreshed.runId,
      approval: refreshed,
    });
    return {
      approval: refreshed,
      policyId: approval.policyId,
      revoked,
    };
  }

  /**
   * Expires every pending Approval whose deadline has passed and cancels the
   * suspended Run attached to it. Invoked both by the scheduler sweep and
   * exposed for deterministic Clock-driven tests.
   */
  expireDueApprovals(): ApprovalDto[] {
    const now = this.nowMs();
    const expired = this.sentinel.approvals.expireDue(now);
    for (const approval of expired) {
      const run = approval.runId ? this.getRunRow(approval.runId) : undefined;
      let cancelledRun = false;
      if (run && run.status === "waiting_approval") {
        const result = this.db
          .update(runs)
          .set({
            status: "cancelled",
            error: "Approval expired before the Owner responded",
            completedAt: now,
          })
          .where(eq(runs.id, run.id))
          .run();
        cancelledRun = result.changes > 0;
      }
      this.realtime.broadcast({
        type: "approval.updated",
        threadId: approval.threadId,
        runId: approval.runId,
        approval,
      });
      const updatedRun = approval.runId
        ? this.getRunRow(approval.runId)
        : undefined;
      if (updatedRun) {
        this.realtime.broadcast({
          type: "run.updated",
          threadId: updatedRun.threadId,
          run: this.toRunDto(updatedRun),
        });
      }
      if (cancelledRun && approval.runId) {
        this.emitRunTerminal(approval.runId, { status: "cancelled" });
      }
      this.resolveWaiter(approval.id, approval);
    }
    return expired;
  }

  relaxRunBudget(runId: string, request: BudgetRelaxRequest): RunDto {
    const row = this.getRunRow(runId);
    if (!row) {
      throw new AppError(404, "RUN_NOT_FOUND", `Run ${runId} was not found`);
    }
    if (row.status !== "budget_exceeded") {
      throw new AppError(
        409,
        "RUN_NOT_BUDGET_EXCEEDED",
        `Run ${runId} is ${row.status} and does not need a budget relaxation`,
      );
    }
    this.usage.relaxRunBudget(runId, request, this.clock());
    this.db
      .update(runs)
      .set({ status: "queued", error: null, completedAt: null })
      .where(and(eq(runs.id, runId), eq(runs.status, "budget_exceeded")))
      .run();
    const run = this.toRunDto(this.getRunRow(runId) ?? row);
    this.realtime.broadcast({
      type: "run.updated",
      threadId: row.threadId,
      run,
    });
    this.scheduleRun(runId);
    return run;
  }

  cancelPendingForRun(runId: string, now: number): ApprovalDto[] {
    const cancelled = this.sentinel.approvals.cancelPendingForRun(runId, now);
    for (const approval of cancelled) {
      this.realtime.broadcast({
        type: "approval.updated",
        threadId: approval.threadId,
        runId: approval.runId,
        approval,
      });
      this.resolveWaiter(approval.id, approval);
    }
    return cancelled;
  }

  close(): void {
    if (this.approvalSweepTimer) clearInterval(this.approvalSweepTimer);
    for (const [approvalId] of this.approvalWaiters) {
      this.resolveWaiter(approvalId, null);
    }
  }
}
