import { and, desc, eq, gte, like, lte, type SQL } from "drizzle-orm";
import {
  SENTINEL_REASON_CODES,
  type AuditLogEntryDto,
  type AuditLogListResponse,
  type AuditSource,
  type ApprovalStatus,
  type PolicyEffect,
  type SentinelActionKind,
  type SentinelReasonCode,
  type SentinelReasonParams,
} from "@muse/shared";
import type { MuseDatabase } from "../db/client.js";
import { sentinelApprovals, sentinelAuditLogs } from "../db/schema.js";
import type { PolicyDecision, SentinelAction } from "./policy.js";

export interface AuditContext {
  threadId: string | null;
  runId: string | null;
  toolCallId: string | null;
  toolName: string | null;
  approvalId?: string | null;
  createdAt?: number;
}

export interface AuditQuery {
  from?: number;
  to?: number;
  runId?: string;
  target?: string;
  decision?: PolicyEffect;
  threadId?: string;
  limit?: number;
  offset?: number;
}

function toAuditSource(raw: string): AuditSource {
  if (raw === "rule") return "rule";
  if (raw === "security") return "security";
  return "default";
}

function toReasonCode(raw: string | null): SentinelReasonCode | null {
  if (!raw) return null;
  return (SENTINEL_REASON_CODES as readonly string[]).includes(raw)
    ? (raw as SentinelReasonCode)
    : null;
}

function parseReasonParams(raw: string | null): SentinelReasonParams | null {
  if (!raw) return null;
  const parsed = safeParseParams(raw);
  const params: SentinelReasonParams = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value === "string") params[key] = value;
  }
  return Object.keys(params).length > 0 ? params : null;
}

function safeParseParams(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fall through to an empty payload.
  }
  return {};
}

export class AuditService {
  private readonly db: MuseDatabase;
  private readonly clock: () => Date;

  constructor(db: MuseDatabase, options: { clock?: () => Date } = {}) {
    this.db = db;
    this.clock = options.clock ?? (() => new Date());
  }

  append(
    action: SentinelAction,
    decision: PolicyDecision,
    context: AuditContext,
  ): AuditLogEntryDto {
    const createdAt = context.createdAt ?? this.clock().getTime();
    const inserted = this.db
      .insert(sentinelAuditLogs)
      .values({
        createdAt,
        threadId: context.threadId,
        runId: context.runId,
        toolCallId: context.toolCallId,
        toolName: context.toolName,
        actionKind: action.kind,
        target: action.target,
        method: action.method,
        path: action.path ?? null,
        params: JSON.stringify(action.params ?? {}),
        decision: decision.effect,
        source: decision.source,
        policyId: decision.policyId,
        policyName: decision.policyName,
        reason: decision.reason,
        reasonCode: decision.reasonCode ?? null,
        reasonParams: decision.reasonParams
          ? JSON.stringify(decision.reasonParams)
          : null,
        approvalId: context.approvalId ?? null,
      })
      .returning()
      .get();
    return {
      id: inserted.id,
      createdAt: new Date(inserted.createdAt).toISOString(),
      threadId: inserted.threadId,
      runId: inserted.runId,
      toolCallId: inserted.toolCallId,
      toolName: inserted.toolName,
      actionKind: inserted.actionKind as SentinelActionKind,
      target: inserted.target,
      method: inserted.method,
      path: inserted.path,
      params: safeParseParams(inserted.params),
      decision: inserted.decision as PolicyEffect,
      source: toAuditSource(inserted.source),
      policyId: inserted.policyId,
      policyName: inserted.policyName,
      reason: inserted.reason,
      reasonCode: toReasonCode(inserted.reasonCode),
      reasonParams: parseReasonParams(inserted.reasonParams),
      approvalId: inserted.approvalId,
      approvalStatus: null,
      approvalFeedback: null,
    };
  }

  list(query: AuditQuery = {}): AuditLogListResponse {
    const conditions: SQL[] = [];
    if (query.from !== undefined) {
      conditions.push(gte(sentinelAuditLogs.createdAt, query.from));
    }
    if (query.to !== undefined) {
      conditions.push(lte(sentinelAuditLogs.createdAt, query.to));
    }
    if (query.runId) {
      conditions.push(like(sentinelAuditLogs.runId, `%${query.runId}%`));
    }
    if (query.target) {
      conditions.push(like(sentinelAuditLogs.target, `%${query.target}%`));
    }
    if (query.decision) {
      conditions.push(eq(sentinelAuditLogs.decision, query.decision));
    }
    if (query.threadId) {
      conditions.push(eq(sentinelAuditLogs.threadId, query.threadId));
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
    const offset = Math.max(query.offset ?? 0, 0);

    const rows = this.db
      .select({
        log: sentinelAuditLogs,
        approvalStatus: sentinelApprovals.status,
        approvalFeedback: sentinelApprovals.feedback,
      })
      .from(sentinelAuditLogs)
      .leftJoin(
        sentinelApprovals,
        eq(sentinelAuditLogs.approvalId, sentinelApprovals.id),
      )
      .where(where)
      .orderBy(desc(sentinelAuditLogs.createdAt), desc(sentinelAuditLogs.id))
      .limit(limit)
      .offset(offset)
      .all();

    const totalRow = this.db
      .select({ count: sentinelAuditLogs.id })
      .from(sentinelAuditLogs)
      .where(where)
      .all();

    return {
      total: totalRow.length,
      entries: rows.map(({ log, approvalStatus, approvalFeedback }) => ({
        id: log.id,
        createdAt: new Date(log.createdAt).toISOString(),
        threadId: log.threadId,
        runId: log.runId,
        toolCallId: log.toolCallId,
        toolName: log.toolName,
        actionKind: log.actionKind as SentinelActionKind,
        target: log.target,
        method: log.method,
        path: log.path,
        params: safeParseParams(log.params),
        decision: log.decision as PolicyEffect,
        source: toAuditSource(log.source),
        policyId: log.policyId,
        policyName: log.policyName,
        reason: log.reason,
        reasonCode: toReasonCode(log.reasonCode),
        reasonParams: parseReasonParams(log.reasonParams),
        approvalId: log.approvalId,
        approvalStatus: (approvalStatus as ApprovalStatus | null) ?? null,
        approvalFeedback: approvalFeedback ?? null,
      })),
    };
  }
}
