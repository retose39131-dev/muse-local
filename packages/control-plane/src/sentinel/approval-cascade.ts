import type { ApprovalDenyAllRequest, ApprovalDto } from "@muse/shared";
import { classifyActionRisk, type SentinelAction } from "./policy.js";
import type { SentinelService } from "./service.js";
import { hasTaskScopedApprovalGrant } from "./task-grant-matcher.js";

export interface CascadeApproveInput {
  sentinel: SentinelService;
  decided: ApprovalDto;
  now: number;
  resolveAction: (approval: ApprovalDto) => SentinelAction;
}

/**
 * Auto-approves pending sibling Approvals that now evaluate to Allow after a
 * site-, always-, or task-scoped Owner approval. Never auto-approves
 * Sensitive Write actions or approvals belonging to tainted Runs.
 */
export function cascadeApproveMatchingSiblings(
  input: CascadeApproveInput,
): ApprovalDto[] {
  const { sentinel, decided, now, resolveAction } = input;
  if (decided.status !== "approved" && decided.status !== "edited") {
    return [];
  }
  const scope = decided.decisionScope;
  if (scope !== "site" && scope !== "always" && scope !== "task") {
    return [];
  }
  const pending = sentinel.approvals.list({ status: "pending" });
  const resolved: ApprovalDto[] = [];

  for (const sibling of pending) {
    if (sibling.id === decided.id) continue;
    if (Date.parse(sibling.expiresAt) <= now) continue;
    if (sibling.riskLevel === "sensitive_write") continue;
    if (scope === "task" && (!decided.runId || sibling.runId !== decided.runId)) {
      continue;
    }
    if (sibling.runId && sentinel.isRunTainted(sibling.runId)) continue;

    const action = resolveAction(sibling);
    if (classifyActionRisk(action).riskLevel === "sensitive_write") continue;

    if (scope === "task") {
      if (!hasTaskScopedApprovalGrant(sentinel.dbHandle, decided.runId!, action)) {
        continue;
      }
      const decision = sentinel.evaluate(action, { runId: sibling.runId });
      if (decision.effect !== "allow") continue;
      resolved.push(
        sentinel.approvals.decide(sibling.id, {
          status: "approved",
          feedback: null,
          remember: true,
          decisionScope: "task",
          policyId: null,
          decidedAt: now,
        }),
      );
      continue;
    }

    const decision = sentinel.evaluate(action, { runId: sibling.runId });
    if (
      decision.effect !== "allow" ||
      decision.source !== "rule" ||
      !decided.policyId ||
      decision.policyId !== decided.policyId
    ) {
      continue;
    }
    resolved.push(
      sentinel.approvals.decide(sibling.id, {
        status: "approved",
        feedback: null,
        remember: true,
        decisionScope: scope,
        policyId: decided.policyId,
        decidedAt: now,
      }),
    );
  }
  return resolved;
}

export function denyPendingApprovals(input: {
  sentinel: SentinelService;
  request: ApprovalDenyAllRequest;
  now: number;
}): ApprovalDto[] {
  const feedback = input.request.feedback?.trim() || "Denied by Owner";
  const threadId = input.request.threadId?.trim() || undefined;
  const pending = input.sentinel.approvals.list({
    status: "pending",
    ...(threadId ? { threadId } : {}),
  });
  return pending.map((item) =>
    input.sentinel.approvals.decide(item.id, {
      status: "denied",
      feedback,
      remember: false,
      decidedAt: input.now,
    }),
  );
}
