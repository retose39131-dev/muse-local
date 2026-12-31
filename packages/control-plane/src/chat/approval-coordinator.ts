import { eq } from "drizzle-orm";
import type {
  ApprovalDecisionRequest,
  ApprovalDenyAllRequest,
  ApprovalDenyAllResponse,
  ApprovalDto,
  ApprovalRevokeResponse,
  BudgetRelaxRequest,
  RunDto,
} from "@muse/shared";
import type { AgentToolRegistry } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import { runs } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { RealtimeHub } from "../realtime/hub.js";
import type { SentinelAction } from "../sentinel/policy.js";
import {
  cascadeApproveMatchingSiblings,
  denyPendingApprovals,
} from "../sentinel/approval-cascade.js";
import type { SentinelService } from "../sentinel/service.js";
import type {
  BudgetExceededKind,
  UsageService,
} from "../usage/service.js";
import {
  applyBudgetRelaxation, approvalToAction, isProxyApprovalRecord,
  resolveApprovalDecision, revokeApprovalPolicyEffects,
} from "./approval-decision-effects.js";
import { createAbortError, type RunRow, type RunTerminalStatus } from "./run-model.js";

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
    string, { resolve: (approval: ApprovalDto | null) => void; runId: string | null; resumeOnExpiry: boolean }
  >();
  private readonly approvalSweepTimer: ReturnType<typeof setInterval> | null = null;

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
    waiter.resolve(approval);
  }

  waitForApproval(
    approvalId: string,
    options?: { resumeOnExpiry?: boolean },
  ): Promise<ApprovalDto | null> {
    const current = this.sentinel.approvals.get(approvalId);
    if (!current || current.status !== "pending") return Promise.resolve(current);
    return new Promise<ApprovalDto | null>((resolve) => {
      this.approvalWaiters.set(approvalId, {
        resolve, runId: current.runId, resumeOnExpiry: options?.resumeOnExpiry === true,
      });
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

  private resolveApprovalAction(approval: ApprovalDto): SentinelAction {
    if (!isProxyApprovalRecord(approval)) {
      const tool = this.tools.get(approval.toolName);
      if (tool) {
        try {
          return tool.buildAction(approval.editedParams ?? approval.params);
        } catch {
          // Fall back to stored summary action below.
        }
      }
    }
    return approvalToAction(approval);
  }

  decideApproval(
    approvalId: string,
    request: ApprovalDecisionRequest,
  ): ApprovalDto {
    const existing = this.sentinel.approvals.get(approvalId);
    if (!existing) {
      throw new AppError(404, "APPROVAL_NOT_FOUND", `Approval ${approvalId} was not found`);
    }
    if (existing.status !== "pending") {
      throw new AppError(409, "APPROVAL_NOT_PENDING", `Approval ${approvalId} is already ${existing.status}`);
    }
    const now = this.nowMs();
    if (new Date(existing.expiresAt).getTime() <= now) {
      this.expireDueApprovals();
      throw new AppError(409, "APPROVAL_EXPIRED", `Approval ${approvalId} has expired`);
    }
    const { updated, cascaded } = this.db.transaction(() => {
      const patch = resolveApprovalDecision({
        sentinel: this.sentinel,
        tools: this.tools,
        approval: existing,
        request,
      });
      const decided = this.sentinel.approvals.decide(approvalId, { ...patch, decidedAt: now });
      const siblings = cascadeApproveMatchingSiblings({
        sentinel: this.sentinel,
        decided,
        now,
        resolveAction: (approval) => this.resolveApprovalAction(approval),
      });
      return { updated: decided, cascaded: siblings };
    });
    this.publishApprovalDecision(updated);
    for (const sibling of cascaded) this.publishApprovalDecision(sibling);
    return updated;
  }

  denyAllPendingApprovals(
    request: ApprovalDenyAllRequest = {},
  ): ApprovalDenyAllResponse {
    this.expireDueApprovals();
    const now = this.nowMs();
    const denied = this.db.transaction(() =>
      denyPendingApprovals({ sentinel: this.sentinel, request, now }),
    );
    for (const approval of denied) this.publishApprovalDecision(approval);
    return { denied, count: denied.length };
  }

  /**
   * Revokes the persistent always-allow Policy created by an Approval and
   * records the revocation in the Sentinel audit log.
   */
  revokeApprovalPolicy(approvalId: string): ApprovalRevokeResponse {
    const approval = this.sentinel.approvals.get(approvalId);
    if (!approval) {
      throw new AppError(404, "APPROVAL_NOT_FOUND", `Approval ${approvalId} was not found`);
    }
    if (!approval.policyId) {
      throw new AppError(409, "NO_REVOCABLE_POLICY", `Approval ${approvalId} did not create a persistent Policy`);
    }
    const policyId = approval.policyId;
    const { revoked } = revokeApprovalPolicyEffects({
      sentinel: this.sentinel,
      approval,
      policyId,
      now: this.nowMs(),
    });
    const refreshed = this.sentinel.approvals.get(approvalId) ?? approval;
    this.realtime.broadcast({
      type: "approval.updated",
      threadId: refreshed.threadId,
      runId: refreshed.runId,
      approval: refreshed,
    });
    return { approval: refreshed, policyId, revoked };
  }

  /**
   * Expires every pending Approval whose deadline has passed. Live Runs
   * waiting with resumeOnExpiry receive the expired decision so the model can
   * recover gracefully; orphaned waiting_approval Runs are cancelled.
   */
  expireDueApprovals(): ApprovalDto[] {
    const now = this.nowMs();
    const expired = this.sentinel.approvals.expireDue(now);
    const liveResumeRuns = new Set<string>();
    for (const waiter of this.approvalWaiters.values()) {
      if (waiter.resumeOnExpiry && waiter.runId) liveResumeRuns.add(waiter.runId);
    }
    for (const approval of expired) {
      const run = approval.runId ? this.getRunRow(approval.runId) : undefined;
      const resumesLive = Boolean(
        run && run.status === "waiting_approval" &&
        (this.approvalWaiters.get(approval.id)?.resumeOnExpiry === true || liveResumeRuns.has(run.id)),
      );
      let cancelledRun = false;
      if (run && run.status === "waiting_approval" && !resumesLive) {
        const result = this.db
          .update(runs)
          .set({ status: "cancelled", error: "Approval expired before the Owner responded", completedAt: now })
          .where(eq(runs.id, run.id))
          .run();
        cancelledRun = result.changes > 0;
      }
      this.publishApprovalDecision(approval);
      if (resumesLive) continue;
      const updatedRun = approval.runId ? this.getRunRow(approval.runId) : undefined;
      if (updatedRun) {
        this.realtime.broadcast({ type: "run.updated", threadId: updatedRun.threadId, run: this.toRunDto(updatedRun) });
      }
      if (cancelledRun && approval.runId) this.emitRunTerminal(approval.runId, { status: "cancelled" });
    }
    return expired;
  }

  relaxRunBudget(runId: string, request: BudgetRelaxRequest): RunDto {
    const row = this.getRunRow(runId);
    if (!row) throw new AppError(404, "RUN_NOT_FOUND", `Run ${runId} was not found`);
    if (row.status !== "budget_exceeded") {
      throw new AppError(409, "RUN_NOT_BUDGET_EXCEEDED", `Run ${runId} is ${row.status} and does not need a budget relaxation`);
    }
    applyBudgetRelaxation({ db: this.db, usage: this.usage, clock: this.clock, runId, request });
    const run = this.toRunDto(this.getRunRow(runId) ?? row);
    this.realtime.broadcast({ type: "run.updated", threadId: row.threadId, run });
    this.scheduleRun(runId);
    return run;
  }

  cancelPendingForRun(runId: string, now: number): ApprovalDto[] {
    const cancelled = this.sentinel.approvals.cancelPendingForRun(runId, now);
    for (const approval of cancelled) this.publishApprovalDecision(approval);
    return cancelled;
  }

  cancelPendingProxyForRun(runId: string, now: number): ApprovalDto[] {
    const cancelled = this.sentinel.approvals.cancelPendingProxyForRun(runId, now);
    for (const approval of cancelled) this.publishApprovalDecision(approval);
    return cancelled;
  }

  close(): void {
    if (this.approvalSweepTimer) clearInterval(this.approvalSweepTimer);
    for (const [approvalId] of this.approvalWaiters) {
      this.resolveWaiter(approvalId, null);
    }
  }
}
