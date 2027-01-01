import { EVENT_HOOK_POLICY_DOMAIN, SENTINEL_PROXY_TOOL_NAME, type ApprovalDto } from "@muse/shared";
import type { RealtimeHub } from "../realtime/hub.js";
import type { PolicyDecision, SentinelAction } from "./policy.js";
import { actionPayloadIdentity, proxyApprovalCoalesceKey } from "./proxy-approval-params.js";
import type { SentinelService } from "./service.js";

export {
  buildProxyApprovalParams,
  resolveEditedProxyRequest,
} from "./proxy-approval-params.js";

export interface ProxyApprovalGateOptions {
  sentinel: SentinelService;
  realtime?: RealtimeHub;
  clock: () => Date;
  approvalTimeoutMs: number;
  appendAudit: (
    action: SentinelAction,
    decision: PolicyDecision,
    options?: { approvalId?: string | null; runId?: string | null },
  ) => void;
}

const ORPHAN_PROXY_APPROVAL_TTL_MS = 2 * 60 * 1000;

interface InFlightProxyApproval {
  key: string;
  approvalId: string;
  primaryUrl: string;
  primaryBody: string;
  waiters: number;
  sharedAbort: AbortController;
  decisionPromise: Promise<ApprovalDto | null>;
  settled: boolean;
}

/** Owns creating, coalescing, waiting on and cancelling Sentinel proxy Approvals. */
export class ProxyApprovalGate {
  private readonly sentinel: SentinelService;
  private readonly realtime?: RealtimeHub;
  private readonly clock: () => Date;
  private readonly approvalTimeoutMs: number;
  private readonly appendAudit: ProxyApprovalGateOptions["appendAudit"];
  private readonly inFlight = new Map<string, InFlightProxyApproval>();

  constructor(options: ProxyApprovalGateOptions) {
    this.sentinel = options.sentinel;
    this.realtime = options.realtime;
    this.clock = options.clock;
    this.approvalTimeoutMs = options.approvalTimeoutMs;
    this.appendAudit = options.appendAudit;
  }

  private nowMs(): number {
    return this.clock().getTime();
  }

  private releaseEntry(entry: InFlightProxyApproval): void {
    if (this.inFlight.get(entry.key) === entry) {
      this.inFlight.delete(entry.key);
    }
  }

  private waitForEntry(
    entry: InFlightProxyApproval,
    signal: AbortSignal,
  ): Promise<ApprovalDto | null> {
    if (signal.aborted) {
      const current = this.sentinel.approvals.get(entry.approvalId);
      if (current && current.status !== "pending") return Promise.resolve(current);
      return Promise.resolve(null);
    }
    entry.waiters += 1;
    return new Promise<ApprovalDto | null>((resolve) => {
      let done = false;
      const cleanup = () => {
        signal.removeEventListener("abort", onAbort);
      };
      const releaseWaiter = (cancelIfLast: boolean) => {
        entry.waiters = Math.max(0, entry.waiters - 1);
        if (cancelIfLast && entry.waiters === 0 && !entry.settled) {
          this.releaseEntry(entry);
          entry.sharedAbort.abort();
          const current = this.sentinel.approvals.get(entry.approvalId);
          if (current?.status === "pending") {
            const cancelled = this.sentinel.approvals.cancel(
              entry.approvalId,
              this.nowMs(),
            );
            if (cancelled && cancelled.status === "cancelled") {
              this.realtime?.broadcast({
                type: "approval.updated",
                threadId: cancelled.threadId,
                runId: cancelled.runId,
                approval: cancelled,
              });
            }
          }
        }
      };
      const onAbort = () => {
        if (done) return;
        done = true;
        cleanup();
        const current = this.sentinel.approvals.get(entry.approvalId);
        if (current && current.status !== "pending") {
          releaseWaiter(false);
          resolve(current);
          return;
        }
        releaseWaiter(true);
        resolve(null);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      void entry.decisionPromise.then((decided) => {
        if (done) return;
        done = true;
        cleanup();
        releaseWaiter(false);
        resolve(decided);
      });
    });
  }

  async createAndWaitForApproval(input: {
    action: SentinelAction;
    auditAction: SentinelAction;
    decision: PolicyDecision;
    signal: AbortSignal;
    runId: string | null;
  }): Promise<ApprovalDto | null> {
    if (input.signal.aborted) return null;
    const proxyMeta = this.sentinel.runProxyAuth.getMeta(input.runId);
    const isEventHookSession = proxyMeta?.sourceKind === "event_hook";
    const resolvedThreadId =
      !isEventHookSession && input.runId
        ? this.sentinel.runThreadId(input.runId)
        : undefined;
    const approvalRunId =
      !isEventHookSession && input.runId && resolvedThreadId !== undefined
        ? input.runId
        : null;
    const approvalThreadId = isEventHookSession
      ? (proxyMeta.threadId ?? null)
      : (resolvedThreadId ?? null);
    const coalesceScope = isEventHookSession
      ? (input.runId ?? proxyMeta.sourceId ?? "event_hook")
      : approvalRunId;
    const key = proxyApprovalCoalesceKey(coalesceScope, input.action);
    const identity = actionPayloadIdentity(input.action);

    const existing = this.inFlight.get(key);
    if (existing) {
      if (
        !existing.settled &&
        this.sentinel.approvals.get(existing.approvalId)?.status === "pending"
      ) {
        this.appendAudit(input.auditAction, input.decision, {
          approvalId: existing.approvalId,
          runId: input.runId,
        });
        const sharedDecision = await this.waitForEntry(existing, input.signal);
        if (
          sharedDecision?.status === "edited" &&
          (identity.url !== existing.primaryUrl ||
            identity.body !== existing.primaryBody)
        ) {
          // Never overwrite a coalesced waiter's distinct payload with the primary request's edited params.
          return this.createAndWaitForApproval(input);
        }
        return sharedDecision;
      }
      this.releaseEntry(existing);
    }

    const createdAt = this.nowMs();
    const ttlMs =
      approvalRunId === null
        ? Math.min(this.approvalTimeoutMs, ORPHAN_PROXY_APPROVAL_TTL_MS)
        : this.approvalTimeoutMs;
    const approvalParams: Record<string, unknown> = {
      ...(input.auditAction.params ?? {}),
    };
    if (
      approvalParams.client !== "browser" &&
      approvalParams.client !== "script"
    ) {
      delete approvalParams.client;
    }
    const approvalAction: SentinelAction = {
      ...input.auditAction,
      params: approvalParams,
    };
    const approval = this.sentinel.approvals.create({
      runId: approvalRunId,
      threadId: approvalThreadId,
      toolCallId: null,
      toolName: SENTINEL_PROXY_TOOL_NAME,
      action: approvalAction,
      ...(isEventHookSession
        ? {
            policyDomain: proxyMeta.policyDomain ?? EVENT_HOOK_POLICY_DOMAIN,
            sourceKind: "event_hook" as const,
            sourceId: proxyMeta.sourceId ?? null,
            sourceName: proxyMeta.sourceName ?? null,
          }
        : {}),
      createdAt,
      expiresAt: createdAt + ttlMs,
    });
    this.appendAudit(input.auditAction, input.decision, {
      approvalId: approval.id,
      runId: input.runId,
    });
    this.realtime?.broadcast({
      type: "approval.created",
      threadId: approvalThreadId,
      runId: approvalRunId,
      approval,
    });
    const sharedAbort = new AbortController();
    const decisionPromise = this.sentinel.approvals.waitForDecision(
      approval.id,
      { signal: sharedAbort.signal },
    );
    const entry: InFlightProxyApproval = {
      key,
      approvalId: approval.id,
      primaryUrl: identity.url,
      primaryBody: identity.body,
      waiters: 0,
      sharedAbort,
      decisionPromise,
      settled: false,
    };
    this.inFlight.set(key, entry);
    void decisionPromise.finally(() => {
      entry.settled = true;
      this.releaseEntry(entry);
    });
    return this.waitForEntry(entry, input.signal);
  }
}
