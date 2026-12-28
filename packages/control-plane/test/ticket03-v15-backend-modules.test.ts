import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type {
  ApprovalDto,
  AuditLogEntryDto,
  AuditLogListResponse,
  BrowserPermissionMatrix,
  PassthroughDomainDto,
  PermissionPresetsDto,
  PermissionsOverviewResponse,
  PermissionsResetResponse,
  PolicyDto,
  SentinelSimulateResponse,
  StandInTokenCreatedDto,
  StandInTokenDto,
  WebsiteCredentialDto,
} from "@muse/shared";
import type { MuseAppEnv } from "../src/http/context.js";
import { registerSentinelAuditRoutes } from "../src/http/routes/sentinel-audit-routes.js";
import { registerSentinelSecurityRoutes } from "../src/http/routes/sentinel-security-routes.js";
import { registerSentinelRoutes } from "../src/http/routes/sentinel-routes.js";
import type { ChatOrchestrator } from "../src/chat/orchestrator.js";
import type { WebsiteCredentialService } from "../src/credentials/service.js";
import type { AuditQuery } from "../src/sentinel/audit-service.js";
import type { SentinelService } from "../src/sentinel/service.js";
import * as emailFilter from "../src/sentinel/email-filter.js";
import {
  EMAIL_REDACTION_CATEGORIES,
  EMAIL_REDACTION_PLACEHOLDERS,
  classifySensitiveUrl,
  decodeHtmlEntities,
  looksLikeMonetaryAmount,
  normalizeEmailHtml,
  replaceOtpCodes,
  replaceSensitiveUrls,
  sanitizeText,
} from "../src/sentinel/email-redaction-rules.js";
import * as routineSchedule from "../src/routines/routine-schedule.js";
import {
  computeNextRunAt,
  normalizeScheduleType,
  parseRunAt,
  resolveRoutineTimezone,
  validateTimezone,
  type RoutineRow,
} from "../src/routines/routine-schedule-time.js";
import {
  planRoutineCreate,
  planRoutineUpdate,
} from "../src/routines/routine-schedule-planner.js";
import * as usageBudget from "../src/usage/usage-budget.js";
import {
  evaluateBudgetLimits,
  mergeBudgetLimits,
  resolveRelaxedOverride,
  type BudgetLimits,
} from "../src/usage/usage-budget-evaluator.js";

function sampleAuditEntry(overrides: Partial<AuditLogEntryDto> = {}): AuditLogEntryDto {
  return {
    id: 1,
    runId: "run-1",
    threadId: "main",
    toolCallId: null,
    toolName: null,
    actionKind: "http",
    target: "api.example.com",
    method: "GET",
    path: "/v1/data",
    params: {},
    decision: "allow",
    source: "rule",
    policyId: "pol-1",
    policyName: "Allow example",
    reason: "Matched policy",
    reasonCode: null,
    reasonParams: null,
    approvalId: null,
    approvalStatus: null,
    approvalFeedback: null,
    createdAt: "2026-12-29T00:00:00.000Z",
    ...overrides,
  };
}

function samplePolicy(overrides: Partial<PolicyDto> = {}): PolicyDto {
  return {
    id: "pol-1",
    name: "Allow example",
    effect: "allow",
    target: null,
    connector: null,
    action: null,
    host: "api.example.com",
    method: "GET",
    path: null,
    description: null,
    enabled: true,
    priority: 100,
    createdAt: "2026-12-29T00:00:00.000Z",
    updatedAt: "2026-12-29T00:00:00.000Z",
    ...overrides,
  };
}

function sampleApproval(overrides: Partial<ApprovalDto> = {}): ApprovalDto {
  return {
    id: "apr-1",
    runId: "run-1",
    threadId: "main",
    toolCallId: "tc-1",
    toolName: "http_fetch",
    actionKind: "http",
    target: "api.example.com",
    method: "POST",
    path: "/send",
    params: { body: "hi" },
    editedParams: null,
    status: "pending",
    decisionKind: "pending",
    decision: "pending",
    decisionScope: "once",
    riskLevel: "normal",
    riskCategory: null,
    canAlwaysAllow: true,
    site: "api.example.com",
    feedback: null,
    remember: false,
    policyId: null,
    policyRevoked: false,
    humanTitle: "Call api.example.com",
    humanDescription: "Send POST request",
    iconKind: "web",
    createdAt: "2026-12-29T00:00:00.000Z",
    expiresAt: "2026-12-30T00:00:00.000Z",
    decidedAt: null,
    ...overrides,
  };
}

function createRouteStubs() {
  const auditEntry = sampleAuditEntry();
  const auditList: AuditLogListResponse = {
    entries: [auditEntry],
    total: 1,
    summary: {
      total: 1,
      allow: 1,
      ask: 0,
      deny: 0,
      security: 0,
      promptInjection: 0,
    },
  };
  const simulateResult: SentinelSimulateResponse = {
    decision: {
      effect: "allow",
      source: "rule",
      policyId: "pol-1",
      policyName: "Allow example",
      reason: "Allowed",
      reasonCode: null,
      reasonParams: null,
    },
    normalizedAction: {
      kind: "http",
      target: "api.example.com",
      method: "GET",
      path: "/v1/data",
      host: "api.example.com",
    },
    taintContext: {
      runTainted: false,
      taintMode: "none",
      sources: [],
    },
  };
  const passthrough: PassthroughDomainDto = {
    id: "pt-1",
    domain: "example.com",
    description: "Docs",
    enabled: true,
    createdAt: "2026-12-29T00:00:00.000Z",
    updatedAt: "2026-12-29T00:00:00.000Z",
  };
  const token: StandInTokenDto = {
    id: "tok-1",
    label: "GitHub token",
    tokenPrefix: "muse_st_abc",
    allowedHosts: ["api.github.com"],
    allowedMethods: ["GET"],
    vaultScope: "connectors",
    vaultName: "github",
    createdAt: "2026-12-29T00:00:00.000Z",
  };
  const createdToken: StandInTokenCreatedDto = {
    ...token,
    token: "muse_st_abc_secret",
  };
  const browserPerms: BrowserPermissionMatrix = {
    visit: "allow",
    form: "ask",
    download: "allow",
    upload: "ask",
    credentials: "ask",
  };
  const presets: PermissionPresetsDto = {
    connectorDefault: "partial",
    networkDefault: "partial",
  };
  const overview: PermissionsOverviewResponse = {
    groups: [],
  } as unknown as PermissionsOverviewResponse;
  const resetResp: PermissionsResetResponse = {
    permissions: browserPerms,
    presets,
    policiesRemoved: 0,
  };
  const credential: WebsiteCredentialDto = {
    id: "cred-1",
    url: "https://example.com/login",
    host: "example.com",
    name: "Example",
    username: "owner@example.com",
    createdAt: "2026-12-29T00:00:00.000Z",
    updatedAt: "2026-12-29T00:00:00.000Z",
  };

  const sentinel = {
    listApprovals: vi.fn(() => [sampleApproval()]),
    approvals: {
      get: vi.fn((id: string) => (id === "apr-1" ? sampleApproval() : null)),
    },
    passthrough: {
      list: vi.fn(() => [passthrough]),
      create: vi.fn((data) => ({ ...passthrough, domain: data.domain })),
      update: vi.fn((id, data) => ({ ...passthrough, id, ...data })),
      delete: vi.fn(),
    },
    standInTokens: {
      list: vi.fn(() => [token]),
      create: vi.fn((data) => ({ ...createdToken, label: data.label })),
      delete: vi.fn(),
    },
    listPolicies: vi.fn(() => [samplePolicy()]),
    policies: {
      create: vi.fn((data) => samplePolicy({ name: data.name })),
      reorder: vi.fn((ids: string[]) => ids.map((id, i) => samplePolicy({ id, priority: i }))),
      update: vi.fn((id, data) => samplePolicy({ id, ...data })),
      delete: vi.fn(),
    },
    simulate: vi.fn(() => simulateResult),
    listAudit: vi.fn((_query: AuditQuery) => auditList),
    exportAudit: vi.fn((_query: AuditQuery) => ({
      exportedAt: "2026-12-29T00:00:00.000Z",
      entries: [auditEntry],
      total: 1,
      filters: {},
    })),
    securitySettings: {
      getBrowserPermissions: vi.fn(() => browserPerms),
      updateBrowserPermissions: vi.fn((patch) => ({ ...browserPerms, ...patch })),
      resetBrowserPermissions: vi.fn(() => browserPerms),
      getPresets: vi.fn(() => presets),
      updatePresets: vi.fn((patch) => ({ ...presets, ...patch })),
      resetPresets: vi.fn(() => presets),
      getOverview: vi.fn(() => overview),
      resetDefaults: vi.fn(() => resetResp),
    },
  };

  const chat = {
    decideApproval: vi.fn(() => sampleApproval({ status: "approved", decision: "approved_once" })),
    revokeApprovalPolicy: vi.fn(() => ({
      approval: sampleApproval({ policyRevoked: true }),
      policyId: "pol-1",
      revoked: true,
    })),
  };

  const credentials = {
    list: vi.fn(() => [credential]),
    create: vi.fn((data) => ({ ...credential, name: data.name })),
    update: vi.fn((id, data) => ({ ...credential, id, ...data })),
    delete: vi.fn(),
    reveal: vi.fn(() => ({ credential, password: "secret" })),
  };

  return {
    sentinel: sentinel as unknown as SentinelService,
    chat: chat as unknown as ChatOrchestrator,
    credentials: credentials as unknown as WebsiteCredentialService,
    spies: { sentinel, chat, credentials },
    auditEntry,
  };
}

describe("Ticket 03 v15 sentinel-audit-routes deep module", () => {
  it("parses valid audit query filters and rejects malformed filters with 400 VALIDATION_ERROR", async () => {
    const app = new Hono<MuseAppEnv>();
    const { sentinel, spies } = createRouteStubs();
    registerSentinelAuditRoutes(app, { sentinel });

    const okRes = await app.request(
      "/api/sentinel/audit?from=2026-12-29T00:00:00Z&to=1798502400000&decision=allow&source=rule&reasonCode=prompt_injection_detected&runId=run-1&target=api.example.com&threadId=main&limit=50&offset=10",
    );
    expect(okRes.status).toBe(200);
    expect(spies.sentinel.listAudit).toHaveBeenCalledWith({
      from: Date.parse("2026-12-29T00:00:00Z"),
      to: 1798502400000,
      runId: "run-1",
      target: "api.example.com",
      decision: "allow",
      source: "rule",
      reasonCode: "prompt_injection_detected",
      threadId: "main",
      limit: 50,
      offset: 10,
    });

    const invalidCases = [
      "/api/sentinel/audit?from=not-a-date",
      "/api/sentinel/audit?decision=bogus",
      "/api/sentinel/audit?source=bogus",
      "/api/sentinel/audit?reasonCode=bogus",
      "/api/sentinel/audit?limit=0",
      "/api/sentinel/audit?limit=201",
      "/api/sentinel/audit?offset=-1",
      "/api/sentinel/audit?offset=abc",
    ];
    for (const url of invalidCases) {
      const res = await app.request(url);
      expect(res.status, url).toBe(400);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("exports bounded JSON/CSV audit logs with attachment/no-store headers and truncation metadata", async () => {
    const app = new Hono<MuseAppEnv>();
    const { sentinel, spies, auditEntry } = createRouteStubs();
    registerSentinelAuditRoutes(app, { sentinel });

    const jsonRes = await app.request("/api/sentinel/audit/export?limit=1000");
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers.get("content-type")).toBe(
      "application/json; charset=utf-8",
    );
    expect(jsonRes.headers.get("content-disposition")).toBe(
      'attachment; filename="sentinel-audit-export.json"',
    );
    expect(jsonRes.headers.get("cache-control")).toBe("no-store");
    expect(jsonRes.headers.get("x-audit-total")).toBe("1");
    expect(jsonRes.headers.get("x-audit-truncated")).toBe("false");

    spies.sentinel.exportAudit.mockReturnValueOnce({
      exportedAt: "2026-12-29T00:00:00.000Z",
      entries: [auditEntry],
      total: 5,
      filters: {},
    });
    const csvRes = await app.request(
      "/api/sentinel/audit/export?format=csv&offset=1&limit=1",
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(csvRes.headers.get("content-disposition")).toBe(
      'attachment; filename="sentinel-audit-export.csv"',
    );
    expect(csvRes.headers.get("cache-control")).toBe("no-store");
    expect(csvRes.headers.get("x-audit-total")).toBe("5");
    expect(csvRes.headers.get("x-audit-truncated")).toBe("true");
    expect(await csvRes.text()).toContain("api.example.com");

    const badFormat = await app.request("/api/sentinel/audit/export?format=xml");
    expect(badFormat.status).toBe(400);
    const badLimit = await app.request("/api/sentinel/audit/export?limit=1001");
    expect(badLimit.status).toBe(400);
  });

  it("validates POST /api/sentinel/simulate with sentinelSimulateRequestSchema", async () => {
    const app = new Hono<MuseAppEnv>();
    const { sentinel, spies } = createRouteStubs();
    registerSentinelAuditRoutes(app, { sentinel });

    const invalid = await app.request("/api/sentinel/simulate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ actionKind: "http", target: "", method: "GET" }),
    });
    expect(invalid.status).toBe(400);

    const valid = await app.request("/api/sentinel/simulate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        actionKind: "http",
        target: "api.example.com",
        method: "GET",
        path: "/v1/data",
      }),
    });
    expect(valid.status).toBe(200);
    expect(spies.sentinel.simulate).toHaveBeenCalledWith(
      expect.objectContaining({
        actionKind: "http",
        target: "api.example.com",
        method: "GET",
        path: "/v1/data",
      }),
    );
  });
});

describe("Ticket 03 v15 sentinel-security-routes deep module", () => {
  it("handles passthrough, stand-in token, credential, and browser permission routes", async () => {
    const app = new Hono<MuseAppEnv>();
    const { sentinel, credentials, spies } = createRouteStubs();
    registerSentinelSecurityRoutes(app, { sentinel, credentials });

    expect((await app.request("/api/sentinel/passthrough")).status).toBe(200);
    expect(
      (
        await app.request("/api/sentinel/passthrough", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ domain: "docs.example.com" }),
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await app.request("/api/sentinel/passthrough/pt-1", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ enabled: false }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request("/api/sentinel/passthrough/pt-1", {
          method: "DELETE",
        })
      ).status,
    ).toBe(204);

    expect((await app.request("/api/sentinel/standin-tokens")).status).toBe(200);
    expect(
      (
        await app.request("/api/sentinel/standin-tokens", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            label: "GitHub",
            allowedHosts: ["api.github.com"],
            vaultScope: "connectors",
            vaultName: "github",
          }),
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await app.request("/api/sentinel/standin-tokens/tok-1", {
          method: "DELETE",
        })
      ).status,
    ).toBe(204);

    expect((await app.request("/api/credentials")).status).toBe(200);
    expect(
      (
        await app.request("/api/credentials", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            url: "https://example.com/login",
            name: "Example",
            username: "owner@example.com",
            password: "pw",
          }),
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await app.request("/api/credentials/cred-1", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: "Renamed" }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request("/api/credentials/cred-1/reveal", {
          method: "POST",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request("/api/credentials/cred-1", {
          method: "DELETE",
        })
      ).status,
    ).toBe(204);

    expect((await app.request("/api/settings/browser-permissions")).status).toBe(
      200,
    );
    expect(
      (
        await app.request("/api/settings/browser-permissions", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ form: "allow" }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request("/api/settings/browser-permissions/reset", {
          method: "POST",
        })
      ).status,
    ).toBe(200);
    expect((await app.request("/api/settings/permission-presets")).status).toBe(
      200,
    );
    expect(
      (
        await app.request("/api/settings/permission-presets", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ networkDefault: "always" }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request("/api/settings/permission-presets/reset", {
          method: "POST",
        })
      ).status,
    ).toBe(200);
    expect(
      (await app.request("/api/settings/permissions-overview")).status,
    ).toBe(200);
    const resetAllRes = await app.request("/api/settings/permissions/reset", {
      method: "POST",
    });
    expect(resetAllRes.status).toBe(200);
    expect(await resetAllRes.json()).toEqual({
      permissions: {
        visit: "allow",
        form: "ask",
        download: "allow",
        upload: "ask",
        credentials: "ask",
      },
      presets: {
        connectorDefault: "partial",
        networkDefault: "partial",
      },
      policiesRemoved: 0,
    });

    expect(spies.sentinel.passthrough.delete).toHaveBeenCalledWith("pt-1");
    expect(spies.sentinel.standInTokens.delete).toHaveBeenCalledWith("tok-1");
    expect(spies.credentials.delete).toHaveBeenCalledWith("cred-1");
    expect(spies.sentinel.securitySettings.resetDefaults).toHaveBeenCalled();
  });
});

describe("Ticket 03 v15 sentinel-routes facade", () => {
  it("handles approvals and policies and mounts audit and security sub-routers", async () => {
    const app = new Hono<MuseAppEnv>();
    const { sentinel, chat, credentials, spies } = createRouteStubs();
    registerSentinelRoutes(app, { sentinel, chat, credentials });

    expect((await app.request("/api/approvals?status=pending")).status).toBe(200);
    expect((await app.request("/api/approvals?status=invalid")).status).toBe(400);
    expect((await app.request("/api/approvals/apr-1")).status).toBe(200);
    expect((await app.request("/api/approvals/missing")).status).toBe(404);
    expect(
      (
        await app.request("/api/approvals/apr-1/decision", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "approve", scope: "once" }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request("/api/approvals/apr-1/revoke", {
          method: "POST",
        })
      ).status,
    ).toBe(200);

    expect((await app.request("/api/sentinel/policies")).status).toBe(200);
    expect(
      (
        await app.request("/api/sentinel/policies", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: "Allow docs",
            effect: "allow",
            host: "docs.example.com",
          }),
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await app.request("/api/sentinel/policies/reorder", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ids: ["pol-2", "pol-1"] }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request("/api/sentinel/policies/pol-1", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ enabled: false }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await app.request("/api/sentinel/policies/pol-1", {
          method: "DELETE",
        })
      ).status,
    ).toBe(204);

    // Sub-routers remain mounted through the facade.
    expect((await app.request("/api/sentinel/audit")).status).toBe(200);
    expect(
      (
        await app.request("/api/sentinel/simulate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            actionKind: "http",
            target: "api.example.com",
            method: "GET",
          }),
        })
      ).status,
    ).toBe(200);
    expect((await app.request("/api/sentinel/passthrough")).status).toBe(200);

    expect(spies.chat.decideApproval).toHaveBeenCalled();
    expect(spies.chat.revokeApprovalPolicy).toHaveBeenCalledWith("apr-1");
    expect(spies.sentinel.policies.reorder).toHaveBeenCalledWith([
      "pol-2",
      "pol-1",
    ]);
  });
});

describe("Ticket 03 v15 email-redaction-rules deep module", () => {
  it("decodes named, decimal, and hex HTML entities while leaving out-of-range codes untouched", () => {
    expect(
      decodeHtmlEntities("A&nbsp;&amp;&lt;&gt;&quot;&#39;&apos;&#65;&#x42;&#x99999999;"),
    ).toBe("A &<>\"''AB&#x99999999;");
  });

  it("normalizes HTML emails while preserving anchor href targets and leaving plain text untouched", () => {
    const plain = "Plain text meeting notes";
    expect(normalizeEmailHtml(plain)).toBe(plain);

    const html =
      "<html><head><style>body{color:red}</style><script>alert(1)</script></head><body><!--note--><p>Click <a href=\"https://example.com/reset?token=abc&amp;x=1\">Reset here</a></p><p>Code:<br/>482910</p></body></html>";
    const normalized = normalizeEmailHtml(html);
    expect(normalized).not.toContain("color:red");
    expect(normalized).not.toContain("alert(1)");
    expect(normalized).not.toContain("<!--note-->");
    expect(normalized).toContain("Reset here (https://example.com/reset?token=abc&x=1)");
    expect(normalized).toContain("Code:\n482910");
  });

  it("classifies and replaces sensitive URLs while keeping trailing punctuation and benign links intact", () => {
    expect(
      classifySensitiveUrl("https://app.example.com/password-reset?token=123"),
    ).toBe("reset_link");
    expect(
      classifySensitiveUrl("https://app.example.com/auth/verify?code=xyz"),
    ).toBe("magic_link");
    expect(
      classifySensitiveUrl("https://magic.example.com/go?ticket=t1"),
    ).toBe("magic_link");
    expect(classifySensitiveUrl("https://docs.example.com/guide")).toBeNull();
    expect(classifySensitiveUrl("not a url")).toBeNull();

    const replaced = replaceSensitiveUrls(
      "Docs https://docs.example.com/guide, reset (https://app.example.com/reset?token=1).",
    );
    expect(replaced.counts).toEqual({
      one_time_code: 0,
      reset_link: 1,
      magic_link: 0,
    });
    expect(replaced.text).toBe(
      `Docs https://docs.example.com/guide, reset (${EMAIL_REDACTION_PLACEHOLDERS.reset_link}).`,
    );
  });

  it("guards monetary amounts, ISO dates, and ordinary years while redacting contextual OTP codes", () => {
    const moneyText = "Total $1234 and USD 2500 and 3000元";
    expect(looksLikeMonetaryAmount(moneyText, moneyText.indexOf("1234"), moneyText.indexOf("1234") + 4)).toBe(true);
    expect(looksLikeMonetaryAmount(moneyText, moneyText.indexOf("USD 2500"), moneyText.indexOf("USD 2500") + 8)).toBe(true);
    expect(looksLikeMonetaryAmount(moneyText, moneyText.indexOf("3000"), moneyText.indexOf("3000") + 4)).toBe(true);

    const otp = replaceOtpCodes(
      "Your verification code is 482910 on 2026-12-29 for $1234 (USD 2500, 3000元).",
    );
    expect(otp.counts.one_time_code).toBe(1);
    expect(otp.text).toContain(EMAIL_REDACTION_PLACEHOLDERS.one_time_code);
    expect(otp.text).toContain("2026-12-29");
    expect(otp.text).toContain("$1234");
    expect(otp.text).toContain("USD 2500");
    expect(otp.text).toContain("3000元");
    expect(otp.text).not.toContain("482910");

    const yearCode = replaceOtpCodes("Your verification code is: 2026");
    expect(yearCode.counts.one_time_code).toBe(1);
    expect(yearCode.text).toContain(EMAIL_REDACTION_PLACEHOLDERS.one_time_code);
  });

  it("runs full HTML email redaction end to end and preserves email-filter facade compatibility", () => {
    const raw =
      '<p>Your login code is 774411.</p><p><a href="https://app.example.com/reset-password?token=secret">Reset</a></p>';
    const core = sanitizeText(raw);
    expect(core.counts).toEqual({
      one_time_code: 1,
      reset_link: 1,
      magic_link: 0,
    });
    expect(core.text).toContain(EMAIL_REDACTION_PLACEHOLDERS.one_time_code);
    expect(core.text).toContain(EMAIL_REDACTION_PLACEHOLDERS.reset_link);

    expect(emailFilter.EMAIL_REDACTION_CATEGORIES).toBe(EMAIL_REDACTION_CATEGORIES);
    expect(emailFilter.EMAIL_REDACTION_PLACEHOLDERS).toBe(EMAIL_REDACTION_PLACEHOLDERS);

    const calendar = emailFilter.sanitizeCalendarEvent({
      summary: "Login sync",
      description: "Your OTP is 991122",
      location: "Room A",
    });
    expect(calendar.redactions?.notice).toContain("日历日程");
    expect(calendar.value.description).toContain(
      EMAIL_REDACTION_PLACEHOLDERS.one_time_code,
    );

    const detail = emailFilter.sanitizeGmailDetail({
      subject: "Reset",
      snippet: "Your verification code is 112233",
      body: '<a href="https://auth.example.com/magic?token=abc">Sign in</a>',
    });
    expect(detail.redactions?.otpCodes).toBe(1);
    expect(detail.redactions?.magicLinks).toBe(1);
    expect(detail.value.body).toContain(EMAIL_REDACTION_PLACEHOLDERS.magic_link);

    const aggregated = emailFilter.aggregateEmailRedactions([
      calendar.redactions,
      detail.redactions,
    ]);
    expect(aggregated?.total).toBe(3);
    expect(aggregated?.categories).toEqual(["one_time_code", "magic_link"]);
  });
});

function sampleRoutineRow(overrides: Partial<RoutineRow> = {}): RoutineRow {
  return {
    id: "rt-1",
    name: "Morning brief",
    scheduleType: "cron",
    cronExpression: "0 9 * * *",
    runAt: null,
    timezone: "UTC",
    instruction: "Summarize updates",
    threadId: "main",
    enabled: true,
    consecutiveFailures: 0,
    failureThreshold: 3,
    pausedReason: null,
    lastRunId: null,
    lastRunAt: null,
    lastStatus: null,
    lastError: null,
    nextRunAt: Date.parse("2026-12-30T09:00:00.000Z"),
    completedAt: null,
    createdAt: Date.parse("2026-12-29T00:00:00.000Z"),
    updatedAt: Date.parse("2026-12-29T00:00:00.000Z"),
    ...overrides,
  };
}

describe("Ticket 03 v15 routine-schedule-time and planner deep modules", () => {
  it("normalizes schedule types, validates timezones, parses runAt, and computes next cron run", () => {
    expect(normalizeScheduleType("once")).toBe("once");
    expect(normalizeScheduleType("unexpected")).toBe("cron");
    expect(normalizeScheduleType(null)).toBe("cron");

    expect(resolveRoutineTimezone("Asia/Shanghai", "UTC")).toBe("Asia/Shanghai");
    expect(resolveRoutineTimezone(null, "Europe/London")).toBe("Europe/London");
    expect(resolveRoutineTimezone(undefined, undefined)).toBe("Asia/Shanghai");

    expect(() => validateTimezone("Asia/Shanghai")).not.toThrow();
    expect(() => validateTimezone(null)).not.toThrow();
    expect(() => validateTimezone("Invalid/Zone")).toThrow(/Invalid IANA timezone/);

    expect(parseRunAt("2026-12-30T10:00:00Z", "UTC")).toBe(
      Date.parse("2026-12-30T10:00:00.000Z"),
    );
    expect(parseRunAt("2026-12-30T18:00", "Asia/Shanghai")).toBe(
      Date.parse("2026-12-30T10:00:00.000Z"),
    );
    expect(() => parseRunAt("   ", "UTC")).toThrow(/runAt timestamp is required/);
    expect(() => parseRunAt("not-a-timestampZ", "UTC")).toThrow(/valid ISO 8601/);

    const next = computeNextRunAt(
      "0 9 * * *",
      new Date("2026-12-29T08:00:00.000Z"),
      "UTC",
    );
    expect(new Date(next).toISOString()).toBe("2026-12-29T09:00:00.000Z");
    expect(() =>
      computeNextRunAt("bad cron", new Date("2026-12-29T08:00:00.000Z"), "UTC"),
    ).toThrow();
  });

  it("plans cron and one-shot Reminder creation including alias fields and validation", () => {
    const ensured: string[] = [];
    const context = {
      now: new Date("2026-12-29T08:00:00.000Z"),
      ownerTimezone: "Asia/Shanghai",
      ensureThreadExists: (threadId: string) => ensured.push(threadId),
    };

    const cronPlan = planRoutineCreate(
      {
        name: "  Daily brief  ",
        prompt: "Check inbox",
        schedule: "0 9 * * *",
        targetThreadId: "side-1",
        maxConsecutiveFailures: 5,
      },
      context,
    );
    expect(cronPlan).toMatchObject({
      name: "Daily brief",
      scheduleType: "cron",
      cronExpression: "0 9 * * *",
      runAt: null,
      timezone: null,
      instruction: "Check inbox",
      threadId: "side-1",
      failureThreshold: 5,
    });
    expect(new Date(cronPlan.nextRunAt).toISOString()).toBe(
      "2026-12-30T01:00:00.000Z",
    );

    const reminderPlan = planRoutineCreate(
      {
        name: "Pay rent",
        instruction: "Remind owner",
        runAt: "2026-12-30T18:00",
      },
      context,
    );
    expect(reminderPlan).toMatchObject({
      scheduleType: "once",
      cronExpression: null,
      threadId: "main",
      runAt: Date.parse("2026-12-30T10:00:00.000Z"),
      nextRunAt: Date.parse("2026-12-30T10:00:00.000Z"),
    });
    expect(ensured).toEqual(["side-1", "main"]);

    expect(() =>
      planRoutineCreate({ name: "Empty", cronExpression: "0 9 * * *" }, context),
    ).toThrow(/instruction is required/);
    expect(() =>
      planRoutineCreate(
        { name: "No cron", instruction: "Go", scheduleType: "cron" },
        context,
      ),
    ).toThrow(/Cron expression is required/);
    expect(() =>
      planRoutineCreate(
        { name: "No runAt", instruction: "Go", scheduleType: "once" },
        context,
      ),
    ).toThrow(/runAt timestamp is required/);
  });

  it("plans Routine updates across timezone shifts, pause/resume, and completed Reminder rescheduling", () => {
    const ensured: string[] = [];
    const context = {
      now: new Date("2026-12-29T08:00:00.000Z"),
      ownerTimezone: "UTC",
      ensureThreadExists: (threadId: string) => ensured.push(threadId),
    };

    const tzShift = planRoutineUpdate(
      sampleRoutineRow(),
      { timezone: "Asia/Shanghai", threadId: "side-2" },
      context,
    );
    expect(ensured).toEqual(["side-2"]);
    expect(new Date(tzShift.nextRunAt!).toISOString()).toBe(
      "2026-12-30T01:00:00.000Z",
    );

    const paused = planRoutineUpdate(
      sampleRoutineRow({ enabled: true }),
      { enabled: false },
      context,
    );
    expect(paused.enabled).toBe(false);
    expect(paused.pausedReason).toBe("owner");

    const resumed = planRoutineUpdate(
      sampleRoutineRow({
        enabled: false,
        pausedReason: "failures",
        consecutiveFailures: 3,
      }),
      { enabled: true },
      context,
    );
    expect(resumed.enabled).toBe(true);
    expect(resumed.pausedReason).toBeNull();
    expect(resumed.consecutiveFailures).toBe(0);

    const completedReminder = sampleRoutineRow({
      scheduleType: "once",
      cronExpression: null,
      runAt: Date.parse("2026-12-28T09:00:00.000Z"),
      completedAt: Date.parse("2026-12-28T09:01:00.000Z"),
      enabled: false,
      pausedReason: "completed",
      consecutiveFailures: 2,
      nextRunAt: null,
    });
    expect(() =>
      planRoutineUpdate(completedReminder, { enabled: true }, context),
    ).toThrow(/Completed Reminders must set a new runAt/);

    const rescheduled = planRoutineUpdate(
      completedReminder,
      { runAt: "2026-12-30T10:00:00Z" },
      context,
    );
    expect(rescheduled.enabled).toBe(true);
    expect(rescheduled.completedAt).toBeNull();
    expect(rescheduled.pausedReason).toBeNull();
    expect(rescheduled.consecutiveFailures).toBe(0);
    expect(rescheduled.nextRunAt).toBe(Date.parse("2026-12-30T10:00:00.000Z"));

    const convertedToCron = planRoutineUpdate(
      completedReminder,
      { scheduleType: "cron", cronExpression: "0 12 * * *" },
      context,
    );
    expect(convertedToCron.scheduleType).toBe("cron");
    expect(convertedToCron.runAt).toBeNull();
    expect(convertedToCron.completedAt).toBeNull();
    expect(convertedToCron.enabled).toBe(true);
  });

  it("keeps routine-schedule facade re-exports identical to extracted modules", () => {
    expect(routineSchedule.planRoutineCreate).toBe(planRoutineCreate);
    expect(routineSchedule.planRoutineUpdate).toBe(planRoutineUpdate);
    expect(routineSchedule.parseRunAt).toBe(parseRunAt);
    expect(routineSchedule.validateTimezone).toBe(validateTimezone);
    expect(routineSchedule.resolveRoutineTimezone).toBe(resolveRoutineTimezone);
    expect(routineSchedule.computeNextRunAt).toBe(computeNextRunAt);
    expect(routineSchedule.normalizeScheduleType).toBe(normalizeScheduleType);
    expect(typeof routineSchedule.isPauseReason).toBe("function");
    expect(typeof routineSchedule.normalizePauseReason).toBe("function");
    expect(typeof routineSchedule.resolveEnableNextRunAt).toBe("function");
    expect(typeof routineSchedule.toRoutineDto).toBe("function");
  });
});

function sampleBudgetLimits(overrides: Partial<BudgetLimits> = {}): BudgetLimits {
  return {
    maxStepsPerRun: 10,
    maxCostPerRunMicros: 1_000_000,
    dailyBudgetMicros: 5_000_000,
    monthlyBudgetMicros: 20_000_000,
    ...overrides,
  };
}

describe("Ticket 03 v15 usage-budget-evaluator deep module", () => {
  it("merges per-Run overrides over base budget limits", () => {
    const merged = mergeBudgetLimits(sampleBudgetLimits(), {
      maxSteps: 25,
      maxCostMicros: null,
      dailyBudgetMicros: 8_000_000,
      monthlyBudgetMicros: null,
    });
    expect(merged).toEqual({
      maxStepsPerRun: 25,
      maxCostPerRunMicros: 1_000_000,
      dailyBudgetMicros: 8_000_000,
      monthlyBudgetMicros: 20_000_000,
    });
  });

  it("evaluates limits in priority order: max_steps > max_cost_run > daily_budget > monthly_budget", () => {
    const limits = sampleBudgetLimits();
    const ok = evaluateBudgetLimits(limits, {
      steps: 2,
      runCostMicros: 100,
      dailySpendMicros: 500,
      monthlySpendMicros: 1000,
    });
    expect(ok.exceeded).toBe(false);
    expect(ok.kind).toBeNull();
    expect(ok.message).toBeNull();

    const stepHit = evaluateBudgetLimits(limits, {
      steps: 10,
      runCostMicros: 2_000_000,
      dailySpendMicros: 9_000_000,
      monthlySpendMicros: 30_000_000,
    });
    expect(stepHit.kind).toBe("max_steps");
    expect(stepHit.message).toContain("10/10 reasoning steps");

    const runCostHit = evaluateBudgetLimits(limits, {
      steps: 1,
      runCostMicros: 1_000_000,
      dailySpendMicros: 9_000_000,
      monthlySpendMicros: 30_000_000,
    });
    expect(runCostHit.kind).toBe("max_cost_run");
    expect(runCostHit.message).toContain("$1.000000 of $1.000000");

    const dailyHit = evaluateBudgetLimits(limits, {
      steps: 1,
      runCostMicros: 100,
      dailySpendMicros: 5_000_000,
      monthlySpendMicros: 30_000_000,
    });
    expect(dailyHit.kind).toBe("daily_budget");
    expect(dailyHit.message).toContain("$5.000000 of $5.000000");

    const monthlyHit = evaluateBudgetLimits(limits, {
      steps: 1,
      runCostMicros: 100,
      dailySpendMicros: 100,
      monthlySpendMicros: 20_000_000,
    });
    expect(monthlyHit.kind).toBe("monthly_budget");
    expect(monthlyHit.message).toContain("$20.000000 of $20.000000");
  });

  it("resolves relaxed overrides from explicit requests or doubles exceeded dimensions", () => {
    const limits = sampleBudgetLimits();
    const evaluation = evaluateBudgetLimits(limits, {
      steps: 12,
      runCostMicros: 1_500_000,
      dailySpendMicros: 6_000_000,
      monthlySpendMicros: 25_000_000,
    });
    const autoRelaxed = resolveRelaxedOverride(undefined, evaluation, {});
    expect(autoRelaxed).toEqual({
      maxSteps: 20,
      maxCostMicros: 3_000_000,
      dailyBudgetMicros: 12_000_000,
      monthlyBudgetMicros: 50_000_000,
    });

    const explicit = resolveRelaxedOverride(
      {
        maxSteps: 15,
        maxCostMicros: 2_000_000,
        dailyBudgetMicros: null,
        monthlyBudgetMicros: null,
      },
      evaluateBudgetLimits(limits, {
        steps: 1,
        runCostMicros: 100,
        dailySpendMicros: 100,
        monthlySpendMicros: 100,
      }),
      { maxSteps: 30, dailyBudgetUsd: 7.5 },
    );
    expect(explicit).toEqual({
      maxSteps: 30,
      maxCostMicros: 2_000_000,
      dailyBudgetMicros: 7_500_000,
      monthlyBudgetMicros: null,
    });
  });

  it("keeps usage-budget facade re-exports identical to usage-budget-evaluator", () => {
    expect(usageBudget.mergeBudgetLimits).toBe(mergeBudgetLimits);
    expect(usageBudget.evaluateBudgetLimits).toBe(evaluateBudgetLimits);
    expect(usageBudget.resolveRelaxedOverride).toBe(resolveRelaxedOverride);
    expect(typeof usageBudget.UsageBudgetLedger).toBe("function");
  });
});

describe("Ticket 03 v15 decomposed control-plane import graph", () => {
  it("keeps extracted control-plane modules wired without circular ESM imports", () => {
    const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
    const srcRoot = fileURLToPath(new URL("../src", import.meta.url));
    const requiredModules = [
      "http/routes/sentinel-audit-routes.ts",
      "http/routes/sentinel-security-routes.ts",
      "sentinel/email-redaction-rules.ts",
      "routines/routine-schedule-time.ts",
      "routines/routine-schedule-planner.ts",
      "usage/usage-budget-evaluator.ts",
    ];
    for (const relativePath of requiredModules) {
      expect(
        existsSync(path.join(srcRoot, relativePath)),
        `missing extracted module ${relativePath}`,
      ).toBe(true);
    }

    const wiring: Array<[string, string]> = [
      ["http/routes/sentinel-routes.ts", "sentinel-audit-routes"],
      ["http/routes/sentinel-routes.ts", "sentinel-security-routes"],
      ["sentinel/email-filter.ts", "email-redaction-rules"],
      ["routines/routine-schedule.ts", "routine-schedule-time"],
      ["routines/routine-schedule.ts", "routine-schedule-planner"],
      ["usage/usage-budget.ts", "usage-budget-evaluator"],
    ];
    for (const [target, leaf] of wiring) {
      const source = readFileSync(path.join(srcRoot, target), "utf8");
      expect(source).toMatch(new RegExp(`from\\s+["']\\./${leaf}\\.js["']`));
    }

    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "node_modules" || entry.name === "dist") continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (
          entry.isFile() &&
          entry.name.endsWith(".ts") &&
          !entry.name.endsWith(".test.ts")
        ) {
          files.push(full);
        }
      }
    };
    walk(srcRoot);
    const fileSet = new Set(files);
    const importRe =
      /(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\s+from\s+)?["']([^"']+)["']/g;
    const graph = new Map<string, string[]>();
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const dependencies: string[] = [];
      for (const match of source.matchAll(importRe)) {
        const specifier = match[1]!;
        if (!specifier.startsWith(".")) continue;
        const resolved = path.resolve(
          path.dirname(file),
          specifier.replace(/\.js$/, ".ts"),
        );
        if (fileSet.has(resolved)) dependencies.push(resolved);
      }
      graph.set(file, dependencies);
    }

    const visiting = new Set<string>();
    const visited = new Set<string>();
    const cycles: string[][] = [];
    const stack: string[] = [];
    const visit = (file: string): void => {
      if (visiting.has(file)) {
        const index = stack.indexOf(file);
        cycles.push(
          [...stack.slice(index), file].map((item) =>
            path.relative(repoRoot, item),
          ),
        );
        return;
      }
      if (visited.has(file)) return;
      visiting.add(file);
      stack.push(file);
      for (const dependency of graph.get(file) ?? []) visit(dependency);
      stack.pop();
      visiting.delete(file);
      visited.add(file);
    };
    for (const file of files) visit(file);

    expect(cycles).toEqual([]);
  });
});
