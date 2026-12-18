import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, isNull, lte, ne } from "drizzle-orm";
import type {
  ApprovalDecisionKind,
  ApprovalDto,
  ApprovalHistoryFilter,
  ApprovalIconKind,
  ApprovalStatus,
  SentinelActionKind,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { sentinelApprovals, sentinelPolicies } from "../db/schema.js";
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

function approvalIconKind(row: ApprovalRow): ApprovalIconKind {
  const target = row.target.toLowerCase();
  const toolName = row.toolName.toLowerCase();
  const method = row.method.toLowerCase();
  if (row.actionKind === "http") return "web";
  if (target.includes("gmail") || toolName.includes("gmail")) return "gmail";
  if (
    target.includes("calendar") ||
    toolName.includes("calendar")
  ) {
    return "calendar";
  }
  if (
    target.includes("mcp") ||
    toolName.startsWith("mcp_") ||
    toolName.startsWith("mcporter_")
  ) {
    return "mcp";
  }
  if (
    toolName.includes("sandbox_run_command") ||
    toolName.includes("shell") ||
    method.includes("shell") ||
    method.includes("exec")
  ) {
    return "shell";
  }
  if (row.actionKind === "tool") return "tool";
  return "connector";
}

function truncateText(value: string, maxLength: number): string {
  const collapsed = value.replace(/\s+/g, " ").trim();
  if (collapsed.length <= maxLength) return collapsed;
  return `${collapsed.slice(0, maxLength - 1)}…`;
}

function approvalHumanTitle(
  row: ApprovalRow,
  iconKind: ApprovalIconKind,
): string {
  const target = row.target;
  const lowerTarget = target.toLowerCase();
  const method = row.method.toLowerCase();
  if (row.actionKind === "http") {
    return `把信息分享给 ${target}`;
  }
  if (row.actionKind === "connector") {
    if (iconKind === "gmail") {
      if (method.includes("send")) return "用 Gmail 发送邮件";
      if (method.includes("draft")) return "在 Gmail 中保存草稿";
      if (method.includes("delete") || method.includes("trash")) {
        return "删除 Gmail 邮件";
      }
      return "读取 Gmail 邮件";
    }
    if (iconKind === "calendar") {
      if (method.includes("create")) return "在日历中创建日程";
      if (method.includes("update") || method.includes("edit")) {
        return "修改日历日程";
      }
      if (method.includes("delete")) return "删除日历日程";
      return "读取日历";
    }
    if (iconKind === "mcp") {
      return `调用 MCP 工具 ${row.toolName}`;
    }
    return `允许 Muse 使用 ${lowerTarget}`;
  }
  if (row.actionKind === "tool") {
    if (iconKind === "shell") return "在沙箱终端运行命令";
    if (iconKind === "mcp") return `调用 MCP 工具 ${row.toolName}`;
    return `运行工具 ${row.toolName}`;
  }
  return `允许 Muse 执行 ${row.method}`;
}

function approvalHumanDescription(
  row: ApprovalRow,
  params: Record<string, unknown>,
  iconKind: ApprovalIconKind,
): string {
  const stringParam = (key: string): string | null =>
    typeof params[key] === "string" && params[key].trim().length > 0
      ? params[key].trim()
      : null;
  if (row.actionKind === "http") {
    return `Phoenix 想要向 ${row.target}${row.path ?? ""} 发送 ${row.method} 请求。`;
  }
  if (row.actionKind === "connector") {
    if (iconKind === "gmail") {
      const to = stringParam("to") ?? stringParam("recipient");
      const subject = stringParam("subject") ?? stringParam("query");
      const parts = [`Phoenix 想要使用 Gmail ${row.method}`];
      if (to) parts.push(`，收件人：${to}`);
      if (subject) parts.push(`，主题：${truncateText(subject, 120)}`);
      return `${parts.join("")}。`;
    }
    if (iconKind === "calendar") {
      const summary =
        stringParam("summary") ?? stringParam("title") ?? stringParam("query");
      return summary
        ? `Phoenix 想要使用日历 ${row.method}，主题：${truncateText(summary, 120)}。`
        : `Phoenix 想要使用日历 ${row.method}。`;
    }
    if (iconKind === "mcp") {
      return `Phoenix 想要调用 MCP 工具 ${row.toolName}。`;
    }
    return `Phoenix 想要使用连接器 ${row.target} 执行 ${row.method}。`;
  }
  if (row.actionKind === "tool") {
    if (iconKind === "shell") {
      const command = stringParam("command");
      return command
        ? `Phoenix 想要在沙箱终端执行命令：${truncateText(command, 160)}。`
        : "Phoenix 想要在沙箱终端执行命令。";
    }
    return `Phoenix 想要调用工具 ${row.toolName}。`;
  }
  return `Phoenix 想要执行 ${row.method}（目标 ${row.target}）。`;
}

function approvalDecisionKind(row: ApprovalRow): ApprovalDecisionKind {
  if (row.status === "pending") return "pending";
  if (row.status === "denied") return "denied";
  if (row.status === "expired") return "expired";
  if (row.status === "cancelled") return "cancelled";
  if (row.status === "approved" || row.status === "edited") {
    if (row.remember && row.policyId) return "approved_always";
    if (row.remember) return "approved_task";
    return "approved_once";
  }
  return "pending";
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

  private toDto(row: ApprovalRow): ApprovalDto {
    const params = parseParams(row.params) ?? {};
    const editedParams = parseParams(row.editedParams);
    const effectiveParams = editedParams ?? params;
    const iconKind = approvalIconKind(row);
    let policyRevoked = false;
    if (row.policyId) {
      const policy = this.db
        .select({ id: sentinelPolicies.id })
        .from(sentinelPolicies)
        .where(eq(sentinelPolicies.id, row.policyId))
        .get();
      policyRevoked = policy === undefined;
    }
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
      params,
      editedParams,
      status: row.status as ApprovalStatus,
      decisionKind: approvalDecisionKind(row),
      decision: approvalDecisionKind(row),
      feedback: row.feedback,
      remember: row.remember,
      policyId: row.policyId,
      policyRevoked,
      humanTitle: approvalHumanTitle(row, iconKind),
      humanDescription: approvalHumanDescription(
        row,
        effectiveParams,
        iconKind,
      ),
      iconKind,
      createdAt: new Date(row.createdAt).toISOString(),
      expiresAt: new Date(row.expiresAt).toISOString(),
      decidedAt:
        row.decidedAt !== null ? new Date(row.decidedAt).toISOString() : null,
    };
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
    const dto = this.toDto(row);
    this.emitCreated(dto);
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
    if (status && status !== "all") {
      if (status === "resolved") {
        conditions.push(ne(sentinelApprovals.status, "pending"));
      } else if (status === "approved_once") {
        conditions.push(
          inArray(sentinelApprovals.status, ["approved", "edited"]),
          eq(sentinelApprovals.remember, false),
        );
      } else if (status === "approved_always") {
        conditions.push(
          inArray(sentinelApprovals.status, ["approved", "edited"]),
          eq(sentinelApprovals.remember, true),
          isNotNull(sentinelApprovals.policyId),
        );
      } else if (status === "approved_task") {
        conditions.push(
          inArray(sentinelApprovals.status, ["approved", "edited"]),
          eq(sentinelApprovals.remember, true),
          isNull(sentinelApprovals.policyId),
        );
      } else {
        conditions.push(eq(sentinelApprovals.status, status));
      }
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
      .map((row) => this.toDto(row));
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
