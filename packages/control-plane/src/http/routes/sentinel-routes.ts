import type { Hono } from "hono";
import {
  APPROVAL_HISTORY_FILTERS,
  APPROVAL_STATUSES,
  approvalDecisionRequestSchema,
  approvalDenyAllRequestSchema,
  policyCreateRequestSchema,
  policyReorderRequestSchema,
  policyUpdateRequestSchema,
  type ApprovalDenyAllResponse,
  type ApprovalHistoryFilter,
  type ApprovalListResponse,
  type ApprovalResponse,
  type ApprovalRevokeResponse,
  type ApprovalStatus,
  type PolicyListResponse,
  type PolicyResponse,
} from "@muse/shared";
import type { ChatOrchestrator } from "../../chat/orchestrator.js";
import type { WebsiteCredentialService } from "../../credentials/service.js";
import type { SentinelService } from "../../sentinel/service.js";
import { apiError, readOptionalValidatedBody, readValidatedBody, type MuseAppEnv } from "../context.js";
import { registerNoStorePaths } from "../no-store.js";
import { registerSentinelAuditRoutes } from "./sentinel-audit-routes.js";
import { registerSentinelSecurityRoutes } from "./sentinel-security-routes.js";

export interface SentinelRouteDeps {
  sentinel: SentinelService;
  chat: ChatOrchestrator;
  credentials: WebsiteCredentialService;
}

export function registerSentinelRoutes(
  app: Hono<MuseAppEnv>,
  deps: SentinelRouteDeps,
): void {
  const { sentinel, chat, credentials } = deps;
  registerNoStorePaths(app, ["/api/approvals", "/api/approvals/*", "/api/sentinel/policies", "/api/sentinel/policies/*"]);

  app.get("/api/approvals", (c) => {
    const statusRaw = c.req.query("status");
    let status: ApprovalStatus | ApprovalHistoryFilter | undefined;
    if (statusRaw) {
      const allowed = new Set<string>([...APPROVAL_HISTORY_FILTERS, ...APPROVAL_STATUSES]);
      if (!allowed.has(statusRaw)) {
        return apiError(c, 400, "VALIDATION_ERROR", `Unsupported approval status: ${statusRaw}`);
      }
      status = statusRaw as ApprovalStatus | ApprovalHistoryFilter;
    }
    const body: ApprovalListResponse = {
      approvals: sentinel.listApprovals({
        status,
        threadId: c.req.query("threadId") || undefined,
        runId: c.req.query("runId") || undefined,
      }),
    };
    return c.json(body, 200);
  });

  app.post("/api/approvals/deny-all", async (c) => {
    const parsed = await readOptionalValidatedBody(c, approvalDenyAllRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: ApprovalDenyAllResponse = chat.denyAllPendingApprovals(parsed.data);
    return c.json(body, 200);
  });

  app.get("/api/approvals/:approvalId", (c) => {
    const approval = sentinel.approvals.get(c.req.param("approvalId"));
    if (!approval) return apiError(c, 404, "APPROVAL_NOT_FOUND", "Approval was not found");
    const body: ApprovalResponse = { approval };
    return c.json(body, 200);
  });

  app.post("/api/approvals/:approvalId/decision", async (c) => {
    const parsed = await readValidatedBody(c, approvalDecisionRequestSchema);
    if (!parsed.ok) return parsed.response;
    const approval = chat.decideApproval(c.req.param("approvalId"), parsed.data);
    const body: ApprovalResponse = { approval };
    return c.json(body, 200);
  });

  app.post("/api/approvals/:approvalId/revoke", (c) => {
    const body: ApprovalRevokeResponse = chat.revokeApprovalPolicy(c.req.param("approvalId"));
    return c.json(body, 200);
  });

  app.get("/api/sentinel/policies", (c) => {
    const body: PolicyListResponse = { policies: sentinel.listPolicies() };
    return c.json(body, 200);
  });

  app.post("/api/sentinel/policies", async (c) => {
    const parsed = await readValidatedBody(c, policyCreateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: PolicyResponse = {
      policy: sentinel.policies.create(parsed.data),
    };
    return c.json(body, 201);
  });

  app.post("/api/sentinel/policies/reorder", async (c) => {
    const parsed = await readValidatedBody(c, policyReorderRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: PolicyListResponse = {
      policies: sentinel.policies.reorder(parsed.data.ids),
    };
    return c.json(body, 200);
  });

  app.put("/api/sentinel/policies/:policyId", async (c) => {
    const parsed = await readValidatedBody(c, policyUpdateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: PolicyResponse = {
      policy: sentinel.policies.update(c.req.param("policyId"), parsed.data),
    };
    return c.json(body, 200);
  });

  app.delete("/api/sentinel/policies/:policyId", (c) => {
    sentinel.policies.delete(c.req.param("policyId"));
    return c.body(null, 204);
  });

  registerSentinelAuditRoutes(app, { sentinel });
  registerSentinelSecurityRoutes(app, { sentinel, credentials });
}
