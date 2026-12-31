import {
  EVENT_HOOK_POLICY_DOMAIN,
  SENTINEL_PROXY_TOOL_NAME,
  type ApprovalDto,
} from "@muse/shared";
import type { RealtimeHub } from "../realtime/hub.js";
import type { PolicyDecision, SentinelAction, SentinelClientKind } from "./policy.js";
import {
  proxyApprovalParamsSchema,
  type ProxyApprovalParams,
} from "./proxy-params.js";
import { toHeaderMapRecord, type HeaderMap } from "./proxy-headers.js";
import {
  REDACTED_PLACEHOLDER,
  STANDIN_TOKEN_PLACEHOLDER,
  isRedactedAuditPlaceholder,
} from "./proxy-audit-sanitize.js";
import type { SentinelService } from "./service.js";
import type { EffectiveProxyRequest } from "./proxy-forwarder.js";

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

export function buildProxyApprovalParams(input: {
  url: URL;
  method: string;
  headers: HeaderMap;
  body: Buffer;
  client: SentinelClientKind;
  passthrough?: boolean;
}): ProxyApprovalParams {
  return {
    url: input.url.toString(),
    method: input.method.toUpperCase(),
    headers: input.headers,
    ...(input.body.length > 0 ? { body: input.body.toString("utf8") } : {}),
    client:
      input.client === "browser" || input.client === "script"
        ? input.client
        : undefined,
    ...(input.passthrough ? { passthrough: true } : {}),
  };
}

function toLowerHeaderLookup(raw: unknown): Map<string, string> {
  const map = new Map<string, string>();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return map;
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") {
      map.set(key.toLowerCase(), value);
    }
  }
  return map;
}

function restoreRedactedEditedParams(
  approvalParams: ProxyApprovalParams,
  decided: ApprovalDto,
): Record<string, unknown> {
  const edited: Record<string, unknown> = { ...(decided.editedParams ?? {}) };
  const stored = decided.params ?? {};

  if (
    typeof edited.url === "string" &&
    typeof stored.url === "string" &&
    edited.url === stored.url
  ) {
    edited.url = approvalParams.url;
  }
  if (
    typeof edited.body === "string" &&
    typeof stored.body === "string" &&
    edited.body === stored.body &&
    approvalParams.body !== undefined
  ) {
    edited.body = approvalParams.body;
  }
  if (
    edited.headers &&
    typeof edited.headers === "object" &&
    !Array.isArray(edited.headers)
  ) {
    const origHeaders = toLowerHeaderLookup(approvalParams.headers);
    const storedHeaders = toLowerHeaderLookup(stored.headers);
    const restoredHeaders: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(edited.headers)) {
      if (typeof value !== "string") {
        restoredHeaders[key] = value;
        continue;
      }
      const lower = key.toLowerCase();
      const origValue = origHeaders.get(lower);
      const storedValue = storedHeaders.get(lower);
      const unchangedSanitized =
        storedValue !== undefined &&
        value === storedValue &&
        (value.includes(STANDIN_TOKEN_PLACEHOLDER) ||
          value.includes(REDACTED_PLACEHOLDER) ||
          value.endsWith("…"));
      if (
        origValue !== undefined &&
        (isRedactedAuditPlaceholder(value) || unchangedSanitized)
      ) {
        restoredHeaders[key] = origValue;
      } else {
        restoredHeaders[key] = value;
      }
    }
    edited.headers = restoredHeaders;
  }
  if (edited.client === "unknown") {
    delete edited.client;
  }
  return edited;
}

export function resolveEditedProxyRequest(
  original: EffectiveProxyRequest,
  approvalParams: ProxyApprovalParams,
  decided: ApprovalDto,
): { ok: true; request: EffectiveProxyRequest } | { ok: false; message: string } {
  if (decided.status !== "edited" || !decided.editedParams) {
    return { ok: true, request: original };
  }
  const merged: Record<string, unknown> = {
    ...approvalParams,
    ...restoreRedactedEditedParams(approvalParams, decided),
  };
  const parsed = proxyApprovalParamsSchema.safeParse(merged);
  if (!parsed.success) {
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.message ?? "Invalid edited request parameters",
    };
  }
  let url: URL;
  try {
    url = new URL(parsed.data.url);
  } catch {
    return { ok: false, message: "Edited request URL is invalid" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, message: "Edited request URL must use http or https" };
  }
  return {
    ok: true,
    request: {
      url,
      method: parsed.data.method.toUpperCase(),
      headers: toHeaderMapRecord(parsed.data.headers ?? {}),
      body:
        parsed.data.body !== undefined
          ? Buffer.from(parsed.data.body, "utf8")
          : Buffer.alloc(0),
      client: parsed.data.client ?? original.client,
    },
  };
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

function actionPayloadIdentity(action: SentinelAction): {
  url: string;
  body: string;
} {
  const url = typeof action.params?.url === "string" ? action.params.url : "";
  const body = typeof action.params?.body === "string" ? action.params.body : "";
  return { url, body };
}

function proxyApprovalCoalesceKey(
  runId: string | null,
  action: SentinelAction,
): string {
  return JSON.stringify([
    runId ?? "global",
    action.kind,
    action.target.toLowerCase(),
    action.method.toUpperCase(),
    action.path ?? "/",
  ]);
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
