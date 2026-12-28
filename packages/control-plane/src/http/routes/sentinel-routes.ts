import type { Context, Hono } from "hono";
import {
  APPROVAL_HISTORY_FILTERS,
  APPROVAL_STATUSES,
  AUDIT_SOURCES,
  POLICY_EFFECTS,
  SENTINEL_REASON_CODES,
  approvalDecisionRequestSchema,
  browserPermissionsUpdateRequestSchema,
  passthroughDomainCreateRequestSchema,
  passthroughDomainUpdateRequestSchema,
  permissionPresetsUpdateRequestSchema,
  policyCreateRequestSchema,
  policyReorderRequestSchema,
  policyUpdateRequestSchema,
  sentinelSimulateRequestSchema,
  standInTokenCreateRequestSchema,
  websiteCredentialCreateRequestSchema,
  websiteCredentialUpdateRequestSchema,
  type ApprovalHistoryFilter,
  type ApprovalListResponse,
  type ApprovalResponse,
  type ApprovalRevokeResponse,
  type ApprovalStatus,
  type AuditLogListResponse,
  type AuditSource,
  type BrowserPermissionsResponse,
  type PassthroughDomainListResponse,
  type PassthroughDomainResponse,
  type PermissionPresetsResponse,
  type PermissionsOverviewResponse,
  type PermissionsResetResponse,
  type PolicyEffect,
  type PolicyListResponse,
  type PolicyResponse,
  type SentinelReasonCode,
  type SentinelSimulateResponse,
  type StandInTokenListResponse,
  type StandInTokenResponse,
  type WebsiteCredentialListResponse,
  type WebsiteCredentialResponse,
  type WebsiteCredentialRevealResponse,
} from "@muse/shared";
import type { ChatOrchestrator } from "../../chat/orchestrator.js";
import type { WebsiteCredentialService } from "../../credentials/service.js";
import {
  AUDIT_EXPORT_FORMATS,
  serializeAuditExportCsv,
  serializeAuditExportJson,
  type AuditExportFormat,
} from "../../sentinel/audit-export.js";
import type { AuditQuery } from "../../sentinel/audit-service.js";
import type { SentinelService } from "../../sentinel/service.js";
import {
  apiError,
  readValidatedBody,
  type MuseAppEnv,
} from "../context.js";

export interface SentinelRouteDeps {
  sentinel: SentinelService;
  chat: ChatOrchestrator;
  credentials: WebsiteCredentialService;
}

type AuditQueryParseResult =
  | { ok: true; query: AuditQuery }
  | { ok: false; response: Response };

function parseAuditQuery(
  c: Context<MuseAppEnv>,
  options: { maxLimit: number },
): AuditQueryParseResult {
  const parseTime = (raw: string | undefined): number | undefined | "invalid" => {
    if (!raw) return undefined;
    const numeric = Number(raw);
    if (Number.isFinite(numeric) && raw.trim() !== "") return numeric;
    const parsed = Date.parse(raw);
    return Number.isNaN(parsed) ? "invalid" : parsed;
  };
  const from = parseTime(c.req.query("from"));
  const to = parseTime(c.req.query("to"));
  if (from === "invalid" || to === "invalid") {
    return {
      ok: false,
      response: apiError(
        c,
        400,
        "VALIDATION_ERROR",
        "from and to must be valid timestamps",
      ),
    };
  }
  const decisionRaw = c.req.query("decision");
  let decision: PolicyEffect | undefined;
  if (decisionRaw) {
    if (!(POLICY_EFFECTS as readonly string[]).includes(decisionRaw)) {
      return {
        ok: false,
        response: apiError(
          c,
          400,
          "VALIDATION_ERROR",
          `Unsupported audit decision: ${decisionRaw}`,
        ),
      };
    }
    decision = decisionRaw as PolicyEffect;
  }
  const sourceRaw = c.req.query("source");
  let source: AuditSource | undefined;
  if (sourceRaw) {
    if (!(AUDIT_SOURCES as readonly string[]).includes(sourceRaw)) {
      return {
        ok: false,
        response: apiError(
          c,
          400,
          "VALIDATION_ERROR",
          `Unsupported audit source: ${sourceRaw}`,
        ),
      };
    }
    source = sourceRaw as AuditSource;
  }
  const reasonCodeRaw = c.req.query("reasonCode");
  let reasonCode: SentinelReasonCode | undefined;
  if (reasonCodeRaw) {
    if (!(SENTINEL_REASON_CODES as readonly string[]).includes(reasonCodeRaw)) {
      return {
        ok: false,
        response: apiError(
          c,
          400,
          "VALIDATION_ERROR",
          `Unsupported audit reasonCode: ${reasonCodeRaw}`,
        ),
      };
    }
    reasonCode = reasonCodeRaw as SentinelReasonCode;
  }
  const limitRaw = c.req.query("limit");
  const offsetRaw = c.req.query("offset");
  const limitValid = limitRaw === undefined || /^\d+$/.test(limitRaw);
  const offsetValid = offsetRaw === undefined || /^\d+$/.test(offsetRaw);
  const limit =
    limitRaw !== undefined && limitValid ? Number(limitRaw) : undefined;
  const offset =
    offsetRaw !== undefined && offsetValid ? Number(offsetRaw) : undefined;
  if (
    !limitValid ||
    !offsetValid ||
    (limit !== undefined &&
      (!Number.isInteger(limit) || limit < 1 || limit > options.maxLimit)) ||
    (offset !== undefined && (!Number.isInteger(offset) || offset < 0))
  ) {
    return {
      ok: false,
      response: apiError(
        c,
        400,
        "VALIDATION_ERROR",
        `limit must be an integer between 1 and ${options.maxLimit} and offset must be a non-negative integer`,
      ),
    };
  }
  return {
    ok: true,
    query: {
      from,
      to,
      runId: c.req.query("runId") || undefined,
      target: c.req.query("target") || undefined,
      decision,
      source,
      reasonCode,
      threadId: c.req.query("threadId") || undefined,
      limit,
      offset,
    },
  };
}

export function registerSentinelRoutes(
  app: Hono<MuseAppEnv>,
  deps: SentinelRouteDeps,
): void {
  const { sentinel, chat, credentials } = deps;
  app.get("/api/approvals", (c) => {
    const statusRaw = c.req.query("status");
    let status: ApprovalStatus | ApprovalHistoryFilter | undefined;
    if (statusRaw) {
      const allowed = new Set<string>([
        ...APPROVAL_HISTORY_FILTERS,
        ...APPROVAL_STATUSES,
      ]);
      if (!allowed.has(statusRaw)) {
        return apiError(
          c,
          400,
          "VALIDATION_ERROR",
          `Unsupported approval status: ${statusRaw}`,
        );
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

  app.get("/api/approvals/:approvalId", (c) => {
    const approval = sentinel.approvals.get(c.req.param("approvalId"));
    if (!approval) {
      return apiError(c, 404, "APPROVAL_NOT_FOUND", "Approval was not found");
    }
    const body: ApprovalResponse = { approval };
    return c.json(body, 200);
  });

  app.post("/api/approvals/:approvalId/decision", async (c) => {
    const parsed = await readValidatedBody(c, approvalDecisionRequestSchema);
    if (!parsed.ok) return parsed.response;
    const approval = chat.decideApproval(
      c.req.param("approvalId"),
      parsed.data,
    );
    const body: ApprovalResponse = { approval };
    return c.json(body, 200);
  });

  app.post("/api/approvals/:approvalId/revoke", (c) => {
    const body: ApprovalRevokeResponse = chat.revokeApprovalPolicy(
      c.req.param("approvalId"),
    );
    return c.json(body, 200);
  });

  app.get("/api/sentinel/passthrough", (c) => {
    const body: PassthroughDomainListResponse = {
      passthroughDomains: sentinel.passthrough.list(),
    };
    return c.json(body, 200);
  });

  app.post("/api/sentinel/passthrough", async (c) => {
    const parsed = await readValidatedBody(
      c,
      passthroughDomainCreateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: PassthroughDomainResponse = {
      passthroughDomain: sentinel.passthrough.create(parsed.data),
    };
    return c.json(body, 201);
  });

  app.put("/api/sentinel/passthrough/:passthroughId", async (c) => {
    const parsed = await readValidatedBody(
      c,
      passthroughDomainUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: PassthroughDomainResponse = {
      passthroughDomain: sentinel.passthrough.update(
        c.req.param("passthroughId"),
        parsed.data,
      ),
    };
    return c.json(body, 200);
  });

  app.delete("/api/sentinel/passthrough/:passthroughId", (c) => {
    sentinel.passthrough.delete(c.req.param("passthroughId"));
    return c.body(null, 204);
  });

  app.get("/api/sentinel/standin-tokens", (c) => {
    const body: StandInTokenListResponse = {
      standInTokens: sentinel.standInTokens.list(),
    };
    return c.json(body, 200);
  });

  app.post("/api/sentinel/standin-tokens", async (c) => {
    const parsed = await readValidatedBody(
      c,
      standInTokenCreateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: StandInTokenResponse = {
      standInToken: sentinel.standInTokens.create(parsed.data),
    };
    return c.json(body, 201);
  });

  app.delete("/api/sentinel/standin-tokens/:standInTokenId", (c) => {
    sentinel.standInTokens.delete(c.req.param("standInTokenId"));
    return c.body(null, 204);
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

  app.post("/api/sentinel/simulate", async (c) => {
    const parsed = await readValidatedBody(c, sentinelSimulateRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: SentinelSimulateResponse = sentinel.simulate(parsed.data);
    return c.json(body, 200);
  });

  app.get("/api/sentinel/audit", (c) => {
    const parsed = parseAuditQuery(c, { maxLimit: 200 });
    if (!parsed.ok) return parsed.response;
    const body: AuditLogListResponse = sentinel.listAudit(parsed.query);
    return c.json(body, 200);
  });

  app.get("/api/sentinel/audit/export", (c) => {
    const formatRaw = c.req.query("format");
    let format: AuditExportFormat = "json";
    if (formatRaw) {
      if (!(AUDIT_EXPORT_FORMATS as readonly string[]).includes(formatRaw)) {
        return apiError(
          c,
          400,
          "VALIDATION_ERROR",
          `Unsupported audit export format: ${formatRaw}`,
        );
      }
      format = formatRaw as AuditExportFormat;
    }
    const parsed = parseAuditQuery(c, { maxLimit: 1000 });
    if (!parsed.ok) return parsed.response;
    const payload = sentinel.exportAudit(parsed.query);
    const offset = parsed.query.offset ?? 0;
    const truncated = offset + payload.entries.length < payload.total;
    const body =
      format === "csv"
        ? serializeAuditExportCsv(payload.entries)
        : serializeAuditExportJson(payload);
    const contentType =
      format === "csv"
        ? "text/csv; charset=utf-8"
        : "application/json; charset=utf-8";
    return c.body(body, 200, {
      "content-type": contentType,
      "content-disposition": `attachment; filename="sentinel-audit-export.${format}"`,
      "cache-control": "no-store",
      "x-audit-total": String(payload.total),
      "x-audit-truncated": String(truncated),
    });
  });

  app.get("/api/credentials", (c) => {
    const body: WebsiteCredentialListResponse = {
      credentials: credentials.list(),
    };
    return c.json(body, 200);
  });

  app.post("/api/credentials", async (c) => {
    const parsed = await readValidatedBody(
      c,
      websiteCredentialCreateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: WebsiteCredentialResponse = {
      credential: credentials.create(parsed.data),
    };
    return c.json(body, 201);
  });

  app.put("/api/credentials/:credentialId", async (c) => {
    const parsed = await readValidatedBody(
      c,
      websiteCredentialUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: WebsiteCredentialResponse = {
      credential: credentials.update(c.req.param("credentialId"), parsed.data),
    };
    return c.json(body, 200);
  });

  app.delete("/api/credentials/:credentialId", (c) => {
    credentials.delete(c.req.param("credentialId"));
    return c.body(null, 204);
  });

  app.post("/api/credentials/:credentialId/reveal", (c) => {
    const body: WebsiteCredentialRevealResponse = credentials.reveal(
      c.req.param("credentialId"),
    );
    return c.json(body, 200);
  });

  app.get("/api/settings/browser-permissions", (c) => {
    const body: BrowserPermissionsResponse = {
      permissions: sentinel.securitySettings.getBrowserPermissions(),
    };
    return c.json(body, 200);
  });

  app.put("/api/settings/browser-permissions", async (c) => {
    const parsed = await readValidatedBody(
      c,
      browserPermissionsUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: BrowserPermissionsResponse = {
      permissions: sentinel.securitySettings.updateBrowserPermissions(
        parsed.data,
      ),
    };
    return c.json(body, 200);
  });

  app.post("/api/settings/browser-permissions/reset", (c) => {
    const body: BrowserPermissionsResponse = {
      permissions: sentinel.securitySettings.resetBrowserPermissions(),
    };
    return c.json(body, 200);
  });

  app.get("/api/settings/permission-presets", (c) => {
    const body: PermissionPresetsResponse = {
      presets: sentinel.securitySettings.getPresets(),
    };
    return c.json(body, 200);
  });

  app.put("/api/settings/permission-presets", async (c) => {
    const parsed = await readValidatedBody(
      c,
      permissionPresetsUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: PermissionPresetsResponse = {
      presets: sentinel.securitySettings.updatePresets(parsed.data),
    };
    return c.json(body, 200);
  });

  app.post("/api/settings/permission-presets/reset", (c) => {
    const body: PermissionPresetsResponse = {
      presets: sentinel.securitySettings.resetPresets(),
    };
    return c.json(body, 200);
  });

  app.get("/api/settings/permissions-overview", (c) => {
    const body: PermissionsOverviewResponse =
      sentinel.securitySettings.getOverview();
    return c.json(body, 200);
  });

  app.post("/api/settings/permissions/reset", (c) => {
    const body: PermissionsResetResponse =
      sentinel.securitySettings.resetDefaults();
    return c.json(body, 200);
  });
}
