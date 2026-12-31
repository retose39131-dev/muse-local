import { and, eq } from "drizzle-orm";
import {
  MCP_MANAGED_POLICY_DESCRIPTION,
  formatSentinelReason,
  SENTINEL_PROXY_TOOL_NAME,
  type ApprovalDecisionRequest,
  type ApprovalDecisionScope,
  type ApprovalDto,
  type BudgetRelaxRequest,
} from "@muse/shared";
import type { AgentTool, AgentToolRegistry } from "../agent/tools.js";
import type { MuseDatabase } from "../db/client.js";
import { runs } from "../db/schema.js";
import { AppError } from "../errors.js";
import type { DecideApprovalPatch } from "../sentinel/approval-service.js";
import {
  normalizeAction,
  type SentinelAction,
} from "../sentinel/policy.js";
import {
  buildProxyActionFromParams,
  proxyApprovalParamsSchema,
} from "../sentinel/proxy-params.js";
import type { SentinelService } from "../sentinel/service.js";
import type { UsageService } from "../usage/service.js";

export function isProxyApprovalRecord(approval: ApprovalDto): boolean {
  return (
    approval.toolName === SENTINEL_PROXY_TOOL_NAME &&
    approval.actionKind === "http"
  );
}

export function approvalToAction(approval: ApprovalDto): SentinelAction {
  const params = approval.editedParams ?? approval.params;
  if (isProxyApprovalRecord(approval)) {
    try {
      return buildProxyActionFromParams(params);
    } catch {
      // Fall back to the stored HTTP summary below.
    }
  }
  return {
    kind: approval.actionKind,
    target: approval.target,
    method: approval.method,
    path: approval.path,
    params,
  };
}

function resolveEditedParams(input: {
  tools: AgentToolRegistry;
  approval: ApprovalDto;
  request: Extract<ApprovalDecisionRequest, { action: "edit_approve" }>;
  isProxyApproval: boolean;
  tool: AgentTool | undefined;
}): Record<string, unknown> {
  const { tools, approval, request, isProxyApproval, tool } = input;
  if (tool) {
    const validation = tools.validate(approval.toolName, request.params);
    if (!validation.ok) {
      throw new AppError(
        400,
        "INVALID_APPROVAL_PARAMS",
        "Modified parameters failed validation",
        { issues: validation.issues },
      );
    }
    return validation.data;
  }
  if (isProxyApproval) {
    const parsed = proxyApprovalParamsSchema.safeParse({
      ...approval.params,
      ...request.params,
    });
    if (!parsed.success) {
      throw new AppError(
        400,
        "INVALID_APPROVAL_PARAMS",
        "Modified parameters failed validation",
        {
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
      );
    }
    return parsed.data;
  }
  throw new AppError(
    409,
    "TOOL_UNAVAILABLE",
    `Tool ${approval.toolName} is not available to validate modified parameters`,
  );
}

function bindApprovalPolicy(input: {
  sentinel: SentinelService;
  approval: ApprovalDto;
  action: SentinelAction;
  scope: ApprovalDecisionScope;
}): string | null {
  const { sentinel, approval, action, scope } = input;
  if (scope === "always") {
    return sentinel.policies.rememberAllowRule(action).id;
  }
  if (scope !== "site") return null;
  sentinel.policies.assertRememberable(action, "site");
  const site =
    normalizeAction(action).host ??
    (approval.site ? approval.site.toLowerCase() : null);
  if (!site) {
    throw new AppError(
      400,
      "SITE_SCOPE_UNAVAILABLE",
      "Allow for this site requires an action targeting a website host",
    );
  }
  return sentinel.policies.rememberSiteAllowRule(site).id;
}

export function resolveApprovalDecision(input: {
  sentinel: SentinelService;
  tools: AgentToolRegistry;
  approval: ApprovalDto;
  request: ApprovalDecisionRequest;
}): Omit<DecideApprovalPatch, "decidedAt"> {
  const { sentinel, tools, approval, request } = input;
  if (request.action === "deny") {
    const trimmed = request.feedback?.trim() ?? "";
    return {
      status: "denied",
      feedback: trimmed || null,
      remember: false,
    };
  }

  const isProxyApproval = isProxyApprovalRecord(approval);
  const tool = isProxyApproval ? undefined : tools.get(approval.toolName);
  let effectiveParams = approval.params;
  let status: "approved" | "edited" = "approved";
  if (request.action === "edit_approve") {
    effectiveParams = resolveEditedParams({
      tools,
      approval,
      request,
      isProxyApproval,
      tool,
    });
    status = "edited";
  }

  const action = tool
    ? tool.buildAction(effectiveParams)
    : isProxyApproval
      ? buildProxyActionFromParams(effectiveParams)
      : approvalToAction(approval);
  const legacyRemember = request.remember ?? false;
  const scope: ApprovalDecisionScope =
    request.scope ?? (legacyRemember ? "always" : "once");
  if (scope === "task" && approval.runId === null) {
    throw new AppError(
      400,
      "TASK_SCOPE_REQUIRES_RUN",
      "Allow for this task requires an approval bound to a Run",
    );
  }
  const policyId = bindApprovalPolicy({
    sentinel,
    approval,
    action,
    scope,
  });
  return {
    status,
    editedParams: status === "edited" ? effectiveParams : null,
    feedback: null,
    remember: scope !== "once",
    decisionScope: scope,
    policyId,
  };
}

export function revokeApprovalPolicyEffects(input: {
  sentinel: SentinelService;
  approval: ApprovalDto;
  policyId: string;
  now: number;
}): { revoked: boolean } {
  const { sentinel, approval, policyId, now } = input;
  const policy = sentinel.policies.get(policyId);
  let revoked = false;
  if (policy) {
    if (policy.description === MCP_MANAGED_POLICY_DESCRIPTION) {
      if (policy.effect === "allow") {
        sentinel.policies.update(policyId, { effect: "ask", enabled: true });
        revoked = true;
      }
    } else {
      sentinel.policies.delete(policyId);
      revoked = true;
    }
  }
  sentinel.audit.append(
    approvalToAction(approval),
    {
      effect: "deny",
      source: "rule",
      policyId,
      policyName: policy?.name ?? "Revoked Policy",
      reason: formatSentinelReason("owner_revoked_policy", {
        policyId,
        approvalId: approval.id,
      }),
      reasonCode: "owner_revoked_policy",
      reasonParams: {
        policyId,
        approvalId: approval.id,
      },
    },
    {
      threadId: approval.threadId,
      runId: approval.runId,
      toolCallId: approval.toolCallId,
      toolName: approval.toolName,
      approvalId: approval.id,
      createdAt: now,
    },
  );
  return { revoked };
}

export function applyBudgetRelaxation(input: {
  db: MuseDatabase;
  usage: UsageService;
  clock: () => Date;
  runId: string;
  request: BudgetRelaxRequest;
}): void {
  const { db, usage, clock, runId, request } = input;
  usage.relaxRunBudget(runId, request, clock());
  db.update(runs)
    .set({ status: "queued", error: null, completedAt: null })
    .where(and(eq(runs.id, runId), eq(runs.status, "budget_exceeded")))
    .run();
}
