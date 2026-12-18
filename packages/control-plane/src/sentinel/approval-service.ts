import { randomUUID } from "node:crypto";
import { and, asc, eq, lte } from "drizzle-orm";
import type {
  ApprovalDto,
  ApprovalStatus,
  SentinelActionKind,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { sentinelApprovals } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { SentinelAction } from "./policy.js";

type ApprovalRow = typeof sentinelApprovals.$inferSelect;

function parseParams(raw: string | null): Record<string, unknown> | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Ignore malformed payloads.
  }
  return {};
}

function toDto(row: ApprovalRow): ApprovalDto {
  return {
    id: row.id,
    runId: row.runId,
    threadId: row.threadId,
    toolCallId: row.toolCallId,
    toolName: row.toolName,
    actionKind: row.actionKind as SentinelActionKind,
    target: row.target,
    method: row.method,
    path: row.path,
    params: parseParams(row.params) ?? {},
    editedParams: parseParams(row.editedParams),
    status: row.status as ApprovalStatus,
    feedback: row.feedback,
    remember: row.remember,
    policyId: row.policyId,
    createdAt: new Date(row.createdAt).toISOString(),
    expiresAt: new Date(row.expiresAt).toISOString(),
    decidedAt:
      row.decidedAt !== null ? new Date(row.decidedAt).toISOString() : null,
  };
}

export interface CreateApprovalInput {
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
  policyId?: string | null;
  decidedAt: number;
}

export interface ApprovalWaitOptions {
  signal?: AbortSignal;
}

export class ApprovalService {
  private readonly db: MuseDatabase;
  private readonly listeners = new Set<(approval: ApprovalDto) => void>();
  private readonly createdListeners = new Set<(approval: ApprovalDto) => void>();

  constructor(db: MuseDatabase) {
    this.db = db;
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

  private emitUpdated(approval: ApprovalDto): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(approval);
      } catch {
        // Listeners must not break approval persistence.
      }
    }
  }

  private emitCreated(approval: ApprovalDto): void {
    for (const listener of [...this.createdListeners]) {
      try {
        listener(approval);
      } catch {
        // Listeners must not break approval persistence.
      }
    }
  }

  create(input: CreateApprovalInput): ApprovalDto {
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
      policyId: null,
      createdAt: input.createdAt,
      expiresAt: input.expiresAt,
      decidedAt: null,
    };
    this.db.insert(sentinelApprovals).values(row).run();
    const dto = toDto(row);
    this.emitCreated(dto);
    return dto;
  }

  get(id: string): ApprovalDto | null {
    const row = this.db
      .select()
      .from(sentinelApprovals)
      .where(eq(sentinelApprovals.id, id))
      .get();
    return row ? toDto(row) : null;
  }

  list(filter: {
    status?: ApprovalStatus;
    threadId?: string;
    runId?: string;
  } = {}): ApprovalDto[] {
    const conditions = [];
    if (filter.status) {
      conditions.push(eq(sentinelApprovals.status, filter.status));
    }
    if (filter.threadId) {
      conditions.push(eq(sentinelApprovals.threadId, filter.threadId));
    }
    if (filter.runId) {
      conditions.push(eq(sentinelApprovals.runId, filter.runId));
    }
    return this.db
      .select()
      .from(sentinelApprovals)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(sentinelApprovals.createdAt), asc(sentinelApprovals.id))
      .all()
      .map(toDto);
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
    this.emitUpdated(updated);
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
    this.emitUpdated(updated);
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

  expireDue(now: number): ApprovalDto[] {
    const due = this.db
      .select()
      .from(sentinelApprovals)
      .where(
        and(
          eq(sentinelApprovals.status, "pending"),
          lte(sentinelApprovals.expiresAt, now),
        ),
      )
      .all();
    const expired: ApprovalDto[] = [];
    for (const row of due) {
      const updated = this.db
        .update(sentinelApprovals)
        .set({ status: "expired", decidedAt: now })
        .where(
          and(
            eq(sentinelApprovals.id, row.id),
            eq(sentinelApprovals.status, "pending"),
          ),
        )
        .run();
      if (updated.changes > 0) {
        const dto = this.get(row.id);
        if (dto) {
          expired.push(dto);
          this.emitUpdated(dto);
        }
      }
    }
    return expired;
  }

  cancelPendingForRun(runId: string, now: number): ApprovalDto[] {
    const pending = this.db
      .select()
      .from(sentinelApprovals)
      .where(
        and(
          eq(sentinelApprovals.runId, runId),
          eq(sentinelApprovals.status, "pending"),
        ),
      )
      .all();
    const cancelled: ApprovalDto[] = [];
    for (const row of pending) {
      const updated = this.db
        .update(sentinelApprovals)
        .set({ status: "cancelled", decidedAt: now })
        .where(
          and(
            eq(sentinelApprovals.id, row.id),
            eq(sentinelApprovals.status, "pending"),
          ),
        )
        .run();
      if (updated.changes > 0) {
        const dto = this.get(row.id);
        if (dto) {
          cancelled.push(dto);
          this.emitUpdated(dto);
        }
      }
    }
    return cancelled;
  }
}
