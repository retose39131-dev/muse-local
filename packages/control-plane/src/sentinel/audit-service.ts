import { and, desc, eq, gte, like, lte, sql, type SQL } from "drizzle-orm";
import {
  SENTINEL_REASON_CODES,
  type AuditLogEntryDto,
  type AuditLogListResponse,
  type AuditLogSummaryDto,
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
  source?: AuditSource;
  reasonCode?: SentinelReasonCode;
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
    return this.queryEntries(query, { defaultLimit: 50, maxLimit: 200 });
  }

  exportEntries(query: AuditQuery = {}): AuditLogListResponse {
    return this.queryEntries(query, { defaultLimit: 1000, maxLimit: 1000 });
  }

  private queryEntries(
    query: AuditQuery,
    window: { defaultLimit: number; maxLimit: number },
  ): AuditLogListResponse {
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
    if (query.source) {
      conditions.push(eq(sentinelAuditLogs.source, query.source));
    }
    if (query.reasonCode) {
      conditions.push(eq(sentinelAuditLogs.reasonCode, query.reasonCode));
    }
    if (query.threadId) {
      conditions.push(eq(sentinelAuditLogs.threadId, query.threadId));
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const limit = Math.min(
      Math.max(query.limit ?? window.defaultLimit, 1),
      window.maxLimit,
    );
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

    const summaryRow = this.db
      .select({
        total: sql<number>`count(*)`,
        allow: sql<number>`sum(case when ${sentinelAuditLogs.decision} = 'allow' then 1 else 0 end)`,
        ask: sql<number>`sum(case when ${sentinelAuditLogs.decision} = 'ask' then 1 else 0 end)`,
        deny: sql<number>`sum(case when ${sentinelAuditLogs.decision} = 'deny' then 1 else 0 end)`,
        security: sql<number>`sum(case when ${sentinelAuditLogs.source} = 'security' then 1 else 0 end)`,
        promptInjection: sql<number>`sum(case when ${sentinelAuditLogs.reasonCode} in ('prompt_injection_detected', 'prompt_injection_egress_requires_approval') then 1 else 0 end)`,
      })
      .from(sentinelAuditLogs)
      .where(where)
      .get();
    const summary: AuditLogSummaryDto = {
      total: Number(summaryRow?.total ?? 0),
      allow: Number(summaryRow?.allow ?? 0),
      ask: Number(summaryRow?.ask ?? 0),
      deny: Number(summaryRow?.deny ?? 0),
      security: Number(summaryRow?.security ?? 0),
      promptInjection: Number(summaryRow?.promptInjection ?? 0),
    };

    return {
      total: summary.total,
      summary,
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
