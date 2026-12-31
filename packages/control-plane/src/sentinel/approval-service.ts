import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, lte, ne, type SQL } from "drizzle-orm";
import {
  MCP_MANAGED_POLICY_DESCRIPTION,
  SENTINEL_PROXY_TOOL_NAME,
  type ApprovalDecisionScope,
  type ApprovalDto,
  type ApprovalHistoryFilter,
  type ApprovalStatus,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { sentinelApprovals, sentinelPolicies } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { SentinelAction } from "./policy.js";
import { projectApprovalDto, type ApprovalRow } from "./approval-presenter.js";
import {
  resolveApprovalProvenanceForCreate,
  type ApprovalProvenanceInput,
} from "./approval-provenance.js";

export { parseApprovalParams } from "./approval-presenter.js";

export interface CreateApprovalInput extends ApprovalProvenanceInput {
  runId: string | null;
  threadId: string | null;
  toolCallId: string | null;
  toolName: string;
  action: SentinelAction;
  createdAt: number;
  expiresAt: number;
}

export interface DecideApprovalPatch {
  status: ApprovalStatus;
  editedParams?: Record<string, unknown> | null;
  feedback?: string | null;
  remember?: boolean;
  decisionScope?: ApprovalDecisionScope;
  policyId?: string | null;
  decidedAt: number;
}

export interface ApprovalWaitOptions {
  signal?: AbortSignal;
}

function isPolicyActiveForApproval(
  policy: { effect: string; description: string | null } | undefined,
): boolean {
  return Boolean(policy && (policy.description !== MCP_MANAGED_POLICY_DESCRIPTION || policy.effect === "allow"));
}

export class ApprovalService {
  private readonly db: MuseDatabase;
  private readonly listeners = new Set<(approval: ApprovalDto) => void>();
  private readonly createdListeners = new Set<(approval: ApprovalDto) => void>();

  constructor(db: MuseDatabase) {
    this.db = db;
  }

  private toDto(row: ApprovalRow, policyRevoked?: boolean): ApprovalDto {
    if (policyRevoked === undefined && row.policyId) {
      const policy = this.db.select({ effect: sentinelPolicies.effect, description: sentinelPolicies.description })
        .from(sentinelPolicies).where(eq(sentinelPolicies.id, row.policyId)).get();
      policyRevoked = !isPolicyActiveForApproval(policy);
    }
    return projectApprovalDto(row, { policyRevoked: policyRevoked ?? false });
  }

  onUpdated(listener: (approval: ApprovalDto) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onCreated(listener: (approval: ApprovalDto) => void): () => void {
    this.createdListeners.add(listener);
    return () => {
      this.createdListeners.delete(listener);
    };
  }

  private emit(
    listeners: Set<(approval: ApprovalDto) => void>,
    approval: ApprovalDto,
  ): void {
    for (const listener of [...listeners]) {
      try {
        listener(approval);
      } catch {
        // Listeners must not break approval persistence.
      }
    }
  }

  create(input: CreateApprovalInput): ApprovalDto {
    const provenance = resolveApprovalProvenanceForCreate(this.db, input);
    const row: ApprovalRow = {
      id: randomUUID(),
      runId: input.runId,
      threadId: input.threadId,
      toolCallId: input.toolCallId,
      toolName: input.toolName,
      actionKind: input.action.kind,
      target: input.action.target,
      method: input.action.method,
      path: input.action.path ?? null,
      params: JSON.stringify(input.action.params ?? {}),
      editedParams: null,
      status: "pending",
      feedback: null,
      remember: false,
      decisionScope: "once",
      policyId: null,
      ...provenance,
      createdAt: input.createdAt,
      expiresAt: input.expiresAt,
      decidedAt: null,
    };
    this.db.insert(sentinelApprovals).values(row).run();
    const dto = this.toDto(row);
    this.emit(this.createdListeners, dto);
    return dto;
  }

  get(id: string): ApprovalDto | null {
    const row = this.db
      .select()
      .from(sentinelApprovals)
      .where(eq(sentinelApprovals.id, id))
      .get();
    return row ? this.toDto(row) : null;
  }

  list(filter: {
    status?: ApprovalStatus | ApprovalHistoryFilter;
    threadId?: string;
    runId?: string;
  } = {}): ApprovalDto[] {
    const conditions = [];
    const status = filter.status;
    const historyFilters = new Set<string>([
      "approved_once",
      "approved_task",
      "approved_site",
      "approved_always",
    ]);
    if (status && status !== "all") {
      if (status === "resolved") {
        conditions.push(ne(sentinelApprovals.status, "pending"));
      } else if (historyFilters.has(status)) {
        conditions.push(
          inArray(sentinelApprovals.status, ["approved", "edited"]),
        );
      } else {
        conditions.push(eq(sentinelApprovals.status, status));
      }
    }
    if (filter.threadId) conditions.push(eq(sentinelApprovals.threadId, filter.threadId));
    if (filter.runId) conditions.push(eq(sentinelApprovals.runId, filter.runId));
    const rows = this.db
      .select()
      .from(sentinelApprovals)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(sentinelApprovals.createdAt), asc(sentinelApprovals.id))
      .all();
    const policyIds = new Set(
      rows.flatMap((row) => (row.policyId ? [row.policyId] : [])),
    );
    const activePolicyIds = new Set<string>(
      policyIds.size === 0 ? [] : this.db
        .select({ id: sentinelPolicies.id, effect: sentinelPolicies.effect, description: sentinelPolicies.description })
        .from(sentinelPolicies).where(inArray(sentinelPolicies.id, [...policyIds])).all()
        .filter((policy) => isPolicyActiveForApproval(policy)).map((policy) => policy.id),
    );
    let approvals = rows.map((row) =>
      this.toDto(row, row.policyId !== null && !activePolicyIds.has(row.policyId)),
    );
    if (status && historyFilters.has(status)) {
      approvals = approvals.filter(
        (approval) => approval.decisionKind === status,
      );
    }
    return approvals;
  }

  decide(id: string, patch: DecideApprovalPatch): ApprovalDto {
    const result = this.db
      .update(sentinelApprovals)
      .set({
        status: patch.status,
        editedParams:
          patch.editedParams !== undefined
            ? patch.editedParams === null
              ? null
              : JSON.stringify(patch.editedParams)
            : undefined,
        feedback: patch.feedback !== undefined ? patch.feedback : undefined,
        remember:
          patch.remember !== undefined ? patch.remember : undefined,
        decisionScope:
          patch.decisionScope !== undefined
            ? patch.decisionScope
            : undefined,
        policyId:
          patch.policyId !== undefined ? patch.policyId : undefined,
        decidedAt: patch.decidedAt,
      })
      .where(
        and(
          eq(sentinelApprovals.id, id),
          eq(sentinelApprovals.status, "pending"),
        ),
      )
      .run();
    if (result.changes === 0) {
      throw new AppError(
        409,
        "APPROVAL_NOT_PENDING",
        `Approval ${id} is no longer pending`,
      );
    }
    const updated = this.get(id)!;
    this.emit(this.listeners, updated);
    return updated;
  }

  cancel(id: string, now: number): ApprovalDto | null {
    const existing = this.get(id);
    if (!existing) return null;
    if (existing.status !== "pending") return existing;
    const result = this.db
      .update(sentinelApprovals)
      .set({ status: "cancelled", decidedAt: now })
      .where(
        and(
          eq(sentinelApprovals.id, id),
          eq(sentinelApprovals.status, "pending"),
        ),
      )
      .run();
    if (result.changes === 0) return this.get(id) ?? null;
    const updated = this.get(id)!;
    this.emit(this.listeners, updated);
    return updated;
  }

  waitForDecision(
    id: string,
    options: ApprovalWaitOptions = {},
  ): Promise<ApprovalDto | null> {
    const current = this.get(id);
    if (!current) return Promise.resolve(null);
    if (current.status !== "pending") return Promise.resolve(current);
    if (options.signal?.aborted) return Promise.resolve(null);

    return new Promise<ApprovalDto | null>((resolve) => {
      let settled = false;
      const finish = (approval: ApprovalDto | null) => {
        if (settled) return;
        settled = true;
        unsubscribe();
        options.signal?.removeEventListener("abort", onAbort);
        resolve(approval);
      };
      const unsubscribe = this.onUpdated((approval) => {
        if (approval.id === id && approval.status !== "pending") {
          finish(approval);
        }
      });
      const onAbort = () => finish(null);
      options.signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  private closePending(condition: SQL, status: ApprovalStatus, now: number): ApprovalDto[] {
    const rows = this.db
      .select()
      .from(sentinelApprovals)
      .where(and(eq(sentinelApprovals.status, "pending"), condition))
      .all();
    const closed: ApprovalDto[] = [];
    for (const row of rows) {
      const updated = this.db
        .update(sentinelApprovals)
        .set({ status, decidedAt: now })
        .where(
          and(
            eq(sentinelApprovals.id, row.id),
            eq(sentinelApprovals.status, "pending"),
          ),
        )
        .run();
      const dto = updated.changes > 0 ? this.get(row.id) : null;
      if (!dto) continue;
      closed.push(dto);
      this.emit(this.listeners, dto);
    }
    return closed;
  }

  expireDue(now: number): ApprovalDto[] {
    return this.closePending(lte(sentinelApprovals.expiresAt, now), "expired", now);
  }

  cancelPendingForRun(runId: string, now: number): ApprovalDto[] {
    return this.closePending(eq(sentinelApprovals.runId, runId), "cancelled", now);
  }

  cancelPendingProxyForRun(runId: string, now: number): ApprovalDto[] {
    return this.closePending(
      and(
        eq(sentinelApprovals.runId, runId),
        eq(sentinelApprovals.toolName, SENTINEL_PROXY_TOOL_NAME),
      )!,
      "cancelled",
      now,
    );
  }
}
