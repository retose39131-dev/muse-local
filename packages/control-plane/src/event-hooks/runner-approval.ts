import { eq } from "drizzle-orm";
import {
  EVENT_HOOK_FETCH_TOOL_NAME,
  EVENT_HOOK_POLICY_DOMAIN,
  type ApprovalDto,
  type EventHookCheckResponse,
} from "@muse/shared";
import { eventHooks } from "../db/schema.js";
import { formatEventHookSourceName } from "../sentinel/approval-provenance.js";
import type { SentinelAction } from "../sentinel/policy.js";
import { buildHookAction, toEventHookDto, type EventHookRow } from "./mapper.js";
import type {
  EventHookApprovedAction,
  EventHookCheckOptions,
  EventHookRunnerDeps,
} from "./runner-contract.js";
import { recordHookEvent } from "./runner-state.js";

export function toApprovedHookAction(source: {
  target: string;
  method: string;
  path?: string | null;
  params?: Record<string, unknown>;
}): EventHookApprovedAction {
  return {
    target: source.target,
    method: source.method,
    path: source.path ?? null,
    ...(source.target.toLowerCase() === "event_hook_script"
      ? {
          scriptCommand:
            typeof source.params?.scriptCommand === "string"
              ? source.params.scriptCommand
              : null,
        }
      : {}),
  };
}

export function actionMatchesApproved(
  current: SentinelAction,
  approved: EventHookApprovedAction,
): boolean {
  if (
    current.target.toLowerCase() !== approved.target.toLowerCase() ||
    current.method.toUpperCase() !== approved.method.toUpperCase() ||
    (current.path ?? null) !== (approved.path ?? null)
  ) {
    return false;
  }
  if ("scriptCommand" in approved) {
    const currentCommand =
      typeof current.params.scriptCommand === "string"
        ? current.params.scriptCommand
        : null;
    if (currentCommand !== (approved.scriptCommand ?? null)) {
      return false;
    }
  }
  return true;
}

export function handleApprovalUpdated(
  deps: EventHookRunnerDeps,
  approval: ApprovalDto,
  onApprovedCheck: (hookId: string, options: EventHookCheckOptions) => void,
): void {
  if (deps.isClosed() || approval.status === "pending") return;
  const hook = deps.db
    .select()
    .from(eventHooks)
    .where(eq(eventHooks.pendingApprovalId, approval.id))
    .get();
  if (!hook) return;
  const nowMs = deps.clock().getTime();
  if (approval.status === "approved" || approval.status === "edited") {
    deps.db
      .update(eventHooks)
      .set({ pendingApprovalId: null, updatedAt: nowMs })
      .where(eq(eventHooks.id, hook.id))
      .run();
    if (!hook.enabled) return;
    const currentAction = buildHookAction(hook);
    const approvedTarget = toApprovedHookAction(approval);
    if (!actionMatchesApproved(currentAction, approvedTarget)) return;
    queueMicrotask(() => {
      if (deps.isClosed()) return;
      onApprovedCheck(hook.id, {
        preApproved: true,
        approvedAction: approvedTarget,
      });
    });
    return;
  }
  const status =
    approval.status === "denied" ? "approval_denied" : "approval_expired";
  const errorMessage =
    approval.status === "denied"
      ? approval.feedback || "Owner denied Event Hook request"
      : "Approval expired before the Owner responded";
  deps.db
    .update(eventHooks)
    .set({
      pendingApprovalId: null,
      lastStatus: status,
      lastError: errorMessage,
      updatedAt: nowMs,
    })
    .where(eq(eventHooks.id, hook.id))
    .run();
  const refreshed = deps.getRow(hook.id);
  if (refreshed) deps.broadcastUpdated(refreshed);
}

export function evaluateSentinelGate(
  deps: EventHookRunnerDeps,
  row: EventHookRow,
  action: SentinelAction,
  options: EventHookCheckOptions,
  nowMs: number,
): EventHookCheckResponse | null {
  const decision = deps.sentinel.evaluate(action, {
    runId: options.runId ?? null,
  });
  if (decision.effect === "deny") {
    deps.sentinel.audit.append(action, decision, {
      threadId: row.threadId,
      runId: options.runId ?? null,
      toolCallId: null,
      toolName: EVENT_HOOK_FETCH_TOOL_NAME,
      approvalId: null,
      createdAt: nowMs,
    });
    deps.db
      .update(eventHooks)
      .set({
        lastCheckedAt: nowMs,
        lastStatus: "blocked",
        lastError: decision.reason,
        pendingApprovalId: null,
        updatedAt: nowMs,
      })
      .where(eq(eventHooks.id, row.id))
      .run();
    recordHookEvent(deps, {
      hookId: row.id,
      kind: "blocked",
      summary: decision.reason,
    });
    const hook = deps.broadcastUpdated(deps.requireRow(row.id));
    return {
      hook,
      outcome: "blocked",
      baselineCount: hook.seenCount,
      newItems: [],
      runId: null,
      approvalId: null,
      error: decision.reason,
    };
  }
  if (decision.effect === "ask") {
    if (row.pendingApprovalId) {
      const existing = deps.sentinel.approvals.get(row.pendingApprovalId);
      if (
        existing &&
        existing.status === "pending" &&
        Date.parse(existing.expiresAt) > nowMs
      ) {
        const hook = toEventHookDto(row);
        return {
          hook,
          outcome: "waiting_approval",
          baselineCount: hook.seenCount,
          newItems: [],
          runId: null,
          approvalId: existing.id,
          error: null,
        };
      }
    }
    const approval = deps.sentinel.approvals.create({
      runId: options.runId ?? null,
      threadId: row.threadId,
      toolCallId: null,
      toolName: EVENT_HOOK_FETCH_TOOL_NAME,
      action,
      policyDomain: EVENT_HOOK_POLICY_DOMAIN,
      sourceKind: "event_hook",
      sourceId: row.id,
      sourceName: formatEventHookSourceName(row.name),
      createdAt: nowMs,
      expiresAt: nowMs + deps.approvalTimeoutMs,
    });
    deps.sentinel.audit.append(action, decision, {
      threadId: row.threadId,
      runId: options.runId ?? null,
      toolCallId: null,
      toolName: EVENT_HOOK_FETCH_TOOL_NAME,
      approvalId: approval.id,
      createdAt: nowMs,
    });
    deps.realtime.broadcast({
      type: "approval.created",
      threadId: row.threadId,
      runId: options.runId ?? null,
      approval,
    });
    deps.db
      .update(eventHooks)
      .set({
        pendingApprovalId: approval.id,
        lastStatus: "waiting_approval",
        lastError: null,
        updatedAt: nowMs,
      })
      .where(eq(eventHooks.id, row.id))
      .run();
    const hook = deps.broadcastUpdated(deps.requireRow(row.id));
    return {
      hook,
      outcome: "waiting_approval",
      baselineCount: hook.seenCount,
      newItems: [],
      runId: null,
      approvalId: approval.id,
      error: null,
    };
  }
  deps.sentinel.audit.append(action, decision, {
    threadId: row.threadId,
    runId: options.runId ?? null,
    toolCallId: null,
    toolName: EVENT_HOOK_FETCH_TOOL_NAME,
    approvalId: null,
    createdAt: nowMs,
  });
  return null;
}
