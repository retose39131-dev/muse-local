import { describe, expect, it } from "vitest";
import {
  APPROVAL_DECISION_KINDS,
  APPROVAL_DECISION_SCOPES,
  APPROVAL_DECISIONS,
  APPROVAL_HISTORY_FILTERS,
  APPROVAL_ICON_KINDS,
  APPROVAL_RISK_LEVELS,
  APPROVAL_STATUSES,
  DEFAULT_APPROVAL_TIMEOUT_MS,
  POLICY_EFFECTS,
  SENSITIVE_WRITE_CATEGORIES,
  SENTINEL_ACTION_KINDS,
  approvalDecisionRequestSchema as indexApprovalDecisionRequestSchema,
  approvalDenyAllRequestSchema as indexApprovalDenyAllRequestSchema,
  passthroughDomainCreateRequestSchema as indexPassthroughCreateSchema,
  passthroughDomainUpdateRequestSchema as indexPassthroughUpdateSchema,
  policyCreateRequestSchema as indexPolicyCreateSchema,
  policyReorderRequestSchema as indexPolicyReorderSchema,
  policyUpdateRequestSchema as indexPolicyUpdateSchema,
  standInTokenCreateRequestSchema as indexStandInCreateSchema,
  type ApprovalDenyAllRequest as IndexApprovalDenyAllRequest,
  type ApprovalDenyAllResponse as IndexApprovalDenyAllResponse,
  type ApprovalDto as IndexApprovalDto,
  type PassthroughDomainDto as IndexPassthroughDomainDto,
  type PolicyDto as IndexPolicyDto,
  type StandInTokenCreatedDto as IndexStandInTokenCreatedDto,
  type StandInTokenDto as IndexStandInTokenDto,
} from "../src/index.js";
import {
  passthroughDomainCreateRequestSchema as proxyPassthroughCreateSchema,
  passthroughDomainUpdateRequestSchema as proxyPassthroughUpdateSchema,
  standInTokenCreateRequestSchema as proxyStandInCreateSchema,
  type PassthroughDomainDto as ProxyPassthroughDomainDto,
  type StandInTokenCreatedDto as ProxyStandInTokenCreatedDto,
  type StandInTokenDto as ProxyStandInTokenDto,
} from "../src/sentinel-proxy-types.js";
import {
  approvalDecisionRequestSchema,
  approvalDenyAllRequestSchema,
  passthroughDomainCreateRequestSchema,
  passthroughDomainUpdateRequestSchema,
  policyCreateRequestSchema,
  policyReorderRequestSchema,
  policyUpdateRequestSchema,
  standInTokenCreateRequestSchema,
  type ApprovalDenyAllRequest,
  type ApprovalDenyAllResponse,
  type ApprovalDto,
  type PassthroughDomainDto,
  type PolicyDto,
  type StandInTokenCreatedDto,
  type StandInTokenDto,
} from "../src/sentinel-types.js";

describe("Ticket 03 v23 sentinel-types decomposition", () => {
  it("re-exports passthrough and stand-in token schemas identically from sentinel-proxy-types, sentinel-types, and index", () => {
    expect(passthroughDomainCreateRequestSchema).toBe(
      proxyPassthroughCreateSchema,
    );
    expect(indexPassthroughCreateSchema).toBe(proxyPassthroughCreateSchema);

    expect(passthroughDomainUpdateRequestSchema).toBe(
      proxyPassthroughUpdateSchema,
    );
    expect(indexPassthroughUpdateSchema).toBe(proxyPassthroughUpdateSchema);

    expect(standInTokenCreateRequestSchema).toBe(proxyStandInCreateSchema);
    expect(indexStandInCreateSchema).toBe(proxyStandInCreateSchema);

    expect(policyCreateRequestSchema).toBe(indexPolicyCreateSchema);
    expect(policyUpdateRequestSchema).toBe(indexPolicyUpdateSchema);
    expect(policyReorderRequestSchema).toBe(indexPolicyReorderSchema);
    expect(approvalDecisionRequestSchema).toBe(
      indexApprovalDecisionRequestSchema,
    );
    expect(approvalDenyAllRequestSchema).toBe(
      indexApprovalDenyAllRequestSchema,
    );
  });

  it("preserves all Policy and Approval constants and DTO assignability", () => {
    expect(POLICY_EFFECTS).toEqual(["allow", "deny", "ask"]);
    expect(SENTINEL_ACTION_KINDS).toEqual(["connector", "http", "tool"]);
    expect(DEFAULT_APPROVAL_TIMEOUT_MS).toBe(86_400_000);
    expect(APPROVAL_STATUSES).toEqual([
      "pending",
      "approved",
      "edited",
      "denied",
      "expired",
      "cancelled",
    ]);
    expect(APPROVAL_HISTORY_FILTERS).toEqual([
      "all",
      "pending",
      "resolved",
      "approved_once",
      "approved_task",
      "approved_site",
      "approved_always",
      "denied",
      "expired",
      "cancelled",
    ]);
    expect(APPROVAL_DECISION_KINDS).toEqual([
      "pending",
      "approved_once",
      "approved_task",
      "approved_site",
      "approved_always",
      "denied",
      "expired",
      "cancelled",
    ]);
    expect(APPROVAL_ICON_KINDS).toEqual([
      "web",
      "gmail",
      "calendar",
      "mcp",
      "shell",
      "connector",
      "tool",
    ]);
    expect(APPROVAL_DECISIONS).toEqual(["approve", "edit_approve", "deny"]);
    expect(APPROVAL_DECISION_SCOPES).toEqual([
      "once",
      "task",
      "site",
      "always",
    ]);
    expect(APPROVAL_RISK_LEVELS).toEqual(["normal", "sensitive_write"]);
    expect(SENSITIVE_WRITE_CATEGORIES).toEqual([
      "credential_fill",
      "protected_system_file",
      "email_send",
      "destructive_delete",
      "payment_submit",
    ]);

    const policy: PolicyDto = {
      id: "pol-1",
      name: "Allow docs",
      effect: "allow",
      target: null,
      connector: null,
      action: null,
      host: "docs.example.com",
      method: "GET",
      path: "/",
      description: null,
      enabled: true,
      priority: 10,
      createdAt: "2026-12-30T00:00:00.000Z",
      updatedAt: "2026-12-30T00:00:00.000Z",
    };
    const indexPolicy: IndexPolicyDto = policy;
    expect(indexPolicy.id).toBe("pol-1");

    const approval: ApprovalDto = {
      id: "app-1",
      runId: "run-1",
      threadId: "main",
      toolCallId: "call-1",
      toolName: "http_fetch",
      actionKind: "http",
      target: "example.com",
      method: "GET",
      path: "/data",
      params: {},
      editedParams: null,
      status: "pending",
      decisionKind: "pending",
      decision: "pending",
      decisionScope: "once",
      riskLevel: "normal",
      riskCategory: null,
      canAlwaysAllow: true,
      site: "example.com",
      feedback: null,
      remember: false,
      policyId: null,
      policyRevoked: false,
      humanTitle: "Fetch data",
      humanDescription: "Muse wants to fetch example.com",
      iconKind: "web",
      createdAt: "2026-12-30T00:00:00.000Z",
      expiresAt: "2026-12-31T00:00:00.000Z",
      decidedAt: null,
    };
    const indexApproval: IndexApprovalDto = approval;
    expect(indexApproval.id).toBe("app-1");

    const passthrough: ProxyPassthroughDomainDto = {
      id: "pt-1",
      domain: "internal.example.com",
      description: "Direct host",
      enabled: true,
      createdAt: "2026-12-30T00:00:00.000Z",
      updatedAt: "2026-12-30T00:00:00.000Z",
    };
    const sentinelPassthrough: PassthroughDomainDto = passthrough;
    const indexPassthrough: IndexPassthroughDomainDto = sentinelPassthrough;
    expect(indexPassthrough.domain).toBe("internal.example.com");

    const token: ProxyStandInTokenDto = {
      id: "tok-1",
      label: "API key",
      tokenPrefix: "muse_st_abc",
      allowedHosts: ["api.example.com"],
      allowedMethods: ["GET"],
      vaultScope: "api",
      vaultName: "token",
      createdAt: "2026-12-30T00:00:00.000Z",
    };
    const sentinelToken: StandInTokenDto = token;
    const indexToken: IndexStandInTokenDto = sentinelToken;
    expect(indexToken.tokenPrefix).toBe("muse_st_abc");

    const createdToken: ProxyStandInTokenCreatedDto = {
      ...token,
      token: "muse_st_abc_secret",
    };
    const sentinelCreatedToken: StandInTokenCreatedDto = createdToken;
    const indexCreatedToken: IndexStandInTokenCreatedDto = sentinelCreatedToken;
    expect(indexCreatedToken.token).toBe("muse_st_abc_secret");
  });

  it("validates Policy create, update, and reorder request schemas", () => {
    expect(
      policyCreateRequestSchema.parse({
        name: "  Allow Example  ",
        effect: "allow",
        host: "  example.com  ",
        method: "  GET ",
        description: "  read-only  ",
      }),
    ).toEqual({
      name: "Allow Example",
      effect: "allow",
      host: "example.com",
      method: "GET",
      description: "read-only",
    });

    const unconstrained = policyCreateRequestSchema.safeParse({
      name: "Too broad",
      effect: "allow",
    });
    expect(unconstrained.success).toBe(false);
    if (!unconstrained.success) {
      expect(unconstrained.error.issues[0]?.message).toContain(
        "at least one of target, connector, action, host, method or path",
      );
    }

    expect(
      policyCreateRequestSchema.safeParse({
        name: "   ",
        effect: "deny",
        host: "example.com",
      }).success,
    ).toBe(false);
    expect(
      policyCreateRequestSchema.safeParse({
        name: "Bad priority",
        effect: "ask",
        host: "example.com",
        priority: 100_001,
      }).success,
    ).toBe(false);

    expect(policyUpdateRequestSchema.safeParse({}).success).toBe(false);
    expect(policyUpdateRequestSchema.parse({ host: null })).toEqual({
      host: null,
    });

    expect(
      policyReorderRequestSchema.parse({ ids: ["  pol-2  ", "pol-1"] }),
    ).toEqual({ ids: ["pol-2", "pol-1"] });
    expect(policyReorderRequestSchema.safeParse({ ids: [] }).success).toBe(
      false,
    );
    expect(policyReorderRequestSchema.safeParse({ ids: ["   "] }).success).toBe(
      false,
    );
  });

  it("validates Approval decision request schemas", () => {
    expect(
      approvalDecisionRequestSchema.parse({
        action: "approve",
        scope: "site",
        remember: true,
      }),
    ).toEqual({
      action: "approve",
      scope: "site",
      remember: true,
    });

    expect(
      approvalDecisionRequestSchema.parse({
        action: "edit_approve",
        params: { url: "https://example.com" },
        scope: "once",
      }),
    ).toEqual({
      action: "edit_approve",
      params: { url: "https://example.com" },
      scope: "once",
    });
    expect(
      approvalDecisionRequestSchema.safeParse({
        action: "edit_approve",
      }).success,
    ).toBe(false);

    expect(
      approvalDecisionRequestSchema.parse({
        action: "deny",
        feedback: "  Do not send  ",
      }),
    ).toEqual({
      action: "deny",
      feedback: "Do not send",
    });
    expect(
      approvalDecisionRequestSchema.safeParse({
        action: "deny",
        feedback: "   ",
      }).success,
    ).toBe(false);

    const emptyDenyAll: ApprovalDenyAllRequest =
      approvalDenyAllRequestSchema.parse({});
    const indexEmptyDenyAll: IndexApprovalDenyAllRequest = emptyDenyAll;
    expect(indexEmptyDenyAll).toEqual({});
    expect(
      approvalDenyAllRequestSchema.parse({
        feedback: "  Too noisy  ",
        threadId: "  side-1  ",
      }),
    ).toEqual({ feedback: "Too noisy", threadId: "side-1" });
    expect(
      approvalDenyAllRequestSchema.safeParse({ feedback: "   " }).success,
    ).toBe(false);
    expect(
      approvalDenyAllRequestSchema.safeParse({ threadId: "   " }).success,
    ).toBe(false);
    const denyAllResp: ApprovalDenyAllResponse = { denied: [], count: 0 };
    const indexDenyAllResp: IndexApprovalDenyAllResponse = denyAllResp;
    expect(indexDenyAllResp.count).toBe(0);
  });

  it("validates Passthrough domain and Stand-in Token request schemas", () => {
    expect(
      passthroughDomainCreateRequestSchema.parse({
        domain: "  example.com  ",
        description: "  Direct  ",
        enabled: false,
      }),
    ).toEqual({
      domain: "example.com",
      description: "Direct",
      enabled: false,
    });
    expect(
      passthroughDomainCreateRequestSchema.safeParse({ domain: "   " }).success,
    ).toBe(false);

    expect(passthroughDomainUpdateRequestSchema.safeParse({}).success).toBe(
      false,
    );
    expect(
      passthroughDomainUpdateRequestSchema.parse({
        description: null,
        enabled: false,
      }),
    ).toEqual({
      description: null,
      enabled: false,
    });

    expect(
      standInTokenCreateRequestSchema.parse({
        label: "  GitHub API  ",
        allowedHosts: ["  api.github.com  "],
        allowedMethods: ["  GET  "],
        vaultScope: "  github  ",
        vaultName: "  pat  ",
      }),
    ).toEqual({
      label: "GitHub API",
      allowedHosts: ["api.github.com"],
      allowedMethods: ["GET"],
      vaultScope: "github",
      vaultName: "pat",
    });
    expect(
      standInTokenCreateRequestSchema.safeParse({
        label: "Empty hosts",
        allowedHosts: [],
        vaultScope: "api",
        vaultName: "token",
      }).success,
    ).toBe(false);
    expect(
      standInTokenCreateRequestSchema.safeParse({
        label: "   ",
        allowedHosts: ["api.example.com"],
        vaultScope: "api",
        vaultName: "token",
      }).success,
    ).toBe(false);
    expect(
      standInTokenCreateRequestSchema.safeParse({
        label: "Blank vault",
        allowedHosts: ["api.example.com"],
        vaultScope: "   ",
        vaultName: "token",
      }).success,
    ).toBe(false);
    expect(
      standInTokenCreateRequestSchema.safeParse({
        label: "Blank secret name",
        allowedHosts: ["api.example.com"],
        vaultScope: "api",
        vaultName: "   ",
      }).success,
    ).toBe(false);
  });
});
