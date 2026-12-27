import { describe, expect, it } from "vitest";
import type { PolicyDto } from "@muse/shared";
import {
  SandboxClient,
  SandboxRpcError as ReexportedSandboxRpcError,
} from "../src/sandbox/client.js";
import {
  SandboxRpcError,
  type SandboxTransportConfig,
} from "../src/sandbox/sandbox-client-types.js";
import {
  callSandboxRpc,
  checkSandboxHealth,
  createAbortError,
  describeFailure,
  normalizeHttpUrl,
  resolveSandboxTarget,
} from "../src/sandbox/sandbox-rpc-transport.js";
import {
  compareRules,
  matchPath,
  matchToolPath,
  normalizeAction,
  normalizeRuleField,
  ruleMatches,
  ruleSpecificity,
  type SentinelAction,
} from "../src/sentinel/policy-matching.js";
import {
  classifyActionRisk,
  classifyConnectorAccess,
  browserPermissionKeyForTool,
  systemFileNameFromParams,
} from "../src/sentinel/policy-risk.js";
import {
  isBrowserBackgroundTelemetry,
  isLoopbackIpv4Literal,
} from "../src/sentinel/policy-defaults.js";
import {
  evaluatePolicy,
  isLoopbackIpv4Literal as reexportedLoopbackGuard,
} from "../src/sentinel/policy.js";

function policy(overrides: Partial<PolicyDto> = {}): PolicyDto {
  return {
    id: "policy-default",
    name: "Default policy",
    effect: "allow",
    target: null,
    connector: null,
    action: null,
    host: null,
    method: null,
    path: null,
    description: null,
    enabled: true,
    priority: 100,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("Ticket 03 v8 Sentinel policy matching module", () => {
  it("normalizes HTTP, connector and tool actions at the policy seam", () => {
    expect(
      normalizeAction({
        kind: "http",
        target: "API.Example.com",
        method: "get",
        path: "/v1/items",
        params: {},
      }),
    ).toMatchObject({
      kind: "http",
      target: "API.Example.com",
      method: "get",
      path: "/v1/items",
      host: "api.example.com",
      httpMethod: "GET",
      access: "read",
    });

    expect(
      normalizeAction({
        kind: "connector",
        target: "Gmail",
        method: "list_messages",
        params: {},
      }),
    ).toMatchObject({
      connector: "gmail",
      action: "list_messages",
      access: "read",
    });

    expect(
      normalizeAction({
        kind: "connector",
        target: "gmail",
        method: "send_message",
        params: {},
      }),
    ).toMatchObject({
      connector: "gmail",
      action: "send_message",
      access: "write",
    });

    expect(
      normalizeAction({
        kind: "tool",
        target: "system_file",
        method: "write_file",
        params: { name: "soul.md" },
        access: "write",
      }),
    ).toMatchObject({
      path: "SOUL.md",
      action: "write_file",
      access: "write",
    });

    expect(normalizeRuleField("  value  ")).toBe("value");
    expect(normalizeRuleField("   ")).toBeNull();
    expect(normalizeRuleField(null)).toBeNull();
  });

  it("matches HTTP path wildcards while tool paths stay exact and normalized", () => {
    expect(matchPath("/api/*/users", "/api/v1/users")).toBe(true);
    expect(matchPath("/api/*/users", "/api/v1/users/2")).toBe(false);
    expect(matchPath("*", "/anything")).toBe(true);
    expect(matchPath("/exact", "/exact")).toBe(true);
    expect(matchPath("/exact", null)).toBe(false);

    expect(matchToolPath("SOUL.md", "soul.md")).toBe(true);
    expect(matchToolPath("notes/*.md", "notes/a.md")).toBe(false);
    expect(matchToolPath("*", "SOUL.md")).toBe(false);
    expect(matchToolPath("SOUL.md", "MEMORY.md")).toBe(false);
  });

  it("matches enabled rules by field and computes deterministic specificity ordering", () => {
    const action = normalizeAction({
      kind: "http",
      target: "api.example.com",
      method: "post",
      path: "/v1/items",
      params: {},
    });
    expect(
      ruleMatches(
        policy({
          host: "api.example.com",
          method: "POST",
          path: "/v1/*",
        }),
        action,
      ),
    ).toBe(true);
    expect(
      ruleMatches(policy({ host: "api.example.com", enabled: false }), action),
    ).toBe(false);
    expect(ruleMatches(policy(), action)).toBe(false);
    expect(
      ruleMatches(policy({ path: "/v1/*" }), {
        ...action,
        kind: "connector",
      }),
    ).toBe(false);

    const connectorAction = policy({
      connector: "gmail",
      action: "send_message",
    });
    const hostRule = policy({
      id: "host-rule",
      host: "api.example.com",
      method: "POST",
    });
    const connectorRule = policy({
      id: "connector-rule",
      connector: "gmail",
      action: "send_message",
    });
    expect(ruleSpecificity(connectorAction)).toBeGreaterThan(
      ruleSpecificity(hostRule),
    );
    expect([hostRule, connectorRule].sort(compareRules)[0]?.id).toBe(
      "connector-rule",
    );
    const sameSpecificityA = policy({ id: "b", priority: 5 });
    const sameSpecificityB = policy({ id: "a", priority: 5 });
    expect(compareRules(sameSpecificityA, sameSpecificityB)).toBeGreaterThan(0);
  });
});

describe("Ticket 03 v8 Sentinel policy risk module", () => {
  it("classifies connector access and extracts System File names from params", () => {
    expect(classifyConnectorAccess("list_messages")).toBe("read");
    expect(classifyConnectorAccess("get_profile")).toBe("read");
    expect(classifyConnectorAccess("send_email")).toBe("write");
    expect(classifyConnectorAccess("update_profile")).toBe("write");
    expect(systemFileNameFromParams({ name: "soul.md" })).toBe("SOUL.md");
    expect(systemFileNameFromParams({})).toBe("");
  });

  it("flags protected System File writes and other sensitive writes", () => {
    const protectedWrite: SentinelAction = {
      kind: "tool",
      target: "system_file",
      method: "write_file",
      params: { name: "soul.md" },
      access: "write",
    };
    expect(classifyActionRisk(protectedWrite)).toEqual({
      riskLevel: "sensitive_write",
      category: "protected_system_file",
    });
    expect(
      classifyActionRisk({
        kind: "tool",
        target: "system_file",
        method: "read_file",
        params: { name: "SOUL.md" },
        access: "read",
      }),
    ).toEqual({ riskLevel: "normal", category: null });
    expect(
      classifyActionRisk({
        kind: "tool",
        target: "system_file",
        method: "write_file",
        params: { name: "TOOLS.md" },
        access: "write",
      }),
    ).toEqual({ riskLevel: "normal", category: null });
    expect(
      classifyActionRisk({
        kind: "tool",
        target: "browser",
        method: "browser_fill_credential",
        params: {},
      }),
    ).toEqual({ riskLevel: "sensitive_write", category: "credential_fill" });
    expect(
      classifyActionRisk({
        kind: "connector",
        target: "gmail",
        method: "send",
        params: {},
      }),
    ).toEqual({ riskLevel: "sensitive_write", category: "email_send" });
    expect(
      classifyActionRisk({
        kind: "http",
        target: "api.example.com",
        method: "DELETE",
        params: {},
      }),
    ).toEqual({ riskLevel: "sensitive_write", category: "destructive_delete" });
    expect(
      classifyActionRisk({
        kind: "connector",
        target: "shop",
        method: "checkout",
        params: {},
      }),
    ).toEqual({ riskLevel: "sensitive_write", category: "payment_submit" });
  });

  it("maps browser tools to permission keys", () => {
    expect(browserPermissionKeyForTool("browser_fill_credential")).toBe(
      "credentials",
    );
    expect(browserPermissionKeyForTool("browser_list_credentials")).toBe(
      "visit",
    );
    expect(browserPermissionKeyForTool("browser_fill")).toBe("form");
    expect(browserPermissionKeyForTool("browser_keyboard")).toBe("form");
    expect(browserPermissionKeyForTool("browser_navigate")).toBe("visit");
    expect(browserPermissionKeyForTool("unknown_tool")).toBeNull();
  });
});

describe("Ticket 03 v8 Sentinel policy defaults module", () => {
  it("recognizes loopback IPv4 literals without trusting prefix spoofing", () => {
    expect(isLoopbackIpv4Literal("127.0.0.1")).toBe(true);
    expect(isLoopbackIpv4Literal("127.255.255.254")).toBe(true);
    expect(isLoopbackIpv4Literal("127.0.0.1.evil.com")).toBe(false);
    expect(isLoopbackIpv4Literal("127.evil.com")).toBe(false);
    expect(isLoopbackIpv4Literal("128.0.0.1")).toBe(false);
    expect(isLoopbackIpv4Literal("127.00.0.1")).toBe(false);
    expect(reexportedLoopbackGuard).toBe(isLoopbackIpv4Literal);
  });

  it("allows browser background telemetry only for no-cors empty-destination posts", () => {
    const telemetry: SentinelAction = {
      kind: "http",
      target: "example.com",
      method: "POST",
      params: {
        headers: {
          "sec-fetch-mode": "no-cors",
          "sec-fetch-dest": "empty",
          "sec-fetch-site": "same-origin",
        },
      },
      client: "browser",
    };
    const normalized = normalizeAction(telemetry);
    expect(isBrowserBackgroundTelemetry(normalized)).toBe(true);
    expect(
      isBrowserBackgroundTelemetry(
        normalizeAction({ ...telemetry, method: "GET" }),
      ),
    ).toBe(false);
    expect(
      isBrowserBackgroundTelemetry(
        normalizeAction({
          ...telemetry,
          params: { headers: { "sec-fetch-site": "cross-site" } },
        }),
      ),
    ).toBe(false);
  });

  it("keeps evaluatePolicy re-export behavior intact for protected System File writes", () => {
    expect(
      evaluatePolicy(
        {
          kind: "tool",
          target: "system_file",
          method: "write_file",
          params: { name: "SOUL.md" },
          access: "write",
        },
        [],
      ),
    ).toMatchObject({
      effect: "ask",
      source: "default",
      reasonCode: "sensitive_write_always_requires_approval",
      reasonParams: { category: "protected_system_file" },
    });
  });
});

describe("Ticket 03 v8 Sandbox RPC transport module", () => {
  it("normalizes HTTP sandbox URLs and reports typed validation failures", () => {
    expect(
      normalizeHttpUrl(" http://127.0.0.1:8788/// ", "MUSE_SANDBOX_URL"),
    ).toEqual({ ok: true, url: "http://127.0.0.1:8788" });
    expect(normalizeHttpUrl("https://sandbox.internal/", "url")).toEqual({
      ok: true,
      url: "https://sandbox.internal",
    });
    expect(normalizeHttpUrl("   ", "MUSE_SANDBOX_URL")).toEqual({
      ok: false,
      detail: "MUSE_SANDBOX_URL is empty",
    });
    expect(normalizeHttpUrl("not-a-url", "MUSE_SANDBOX_URL")).toEqual({
      ok: false,
      detail: "MUSE_SANDBOX_URL is not a valid URL",
    });
    expect(normalizeHttpUrl("ftp://sandbox", "MUSE_SANDBOX_URL")).toEqual({
      ok: false,
      detail: "MUSE_SANDBOX_URL must use http or https",
    });
  });

  it("resolves configured targets and translates transport failures", async () => {
    const configured: SandboxTransportConfig = {
      staticUrl: "http://127.0.0.1:8788",
      urlFile: null,
      timeoutMs: 500,
    };
    expect(resolveSandboxTarget(configured)).toEqual({
      ok: true,
      url: "http://127.0.0.1:8788",
    });

    const unconfigured: SandboxTransportConfig = {
      staticUrl: null,
      urlFile: null,
      timeoutMs: 500,
    };
    expect(resolveSandboxTarget(unconfigured)).toEqual({
      ok: false,
      detail: "Sandbox RPC endpoint is not configured",
    });
    expect(await checkSandboxHealth(unconfigured)).toEqual({
      ok: false,
      detail: "Sandbox RPC endpoint is not configured",
    });
    await expect(
      callSandboxRpc(unconfigured, { method: "fs.read", path: "a.txt" }),
    ).rejects.toMatchObject({
      name: "SandboxRpcError",
      code: "SANDBOX_NOT_CONFIGURED",
      status: 503,
    });

    expect(
      describeFailure(Object.assign(new Error("timed out"), { name: "TimeoutError" }), 750),
    ).toBe("Sandbox health check timed out after 750ms");
    expect(describeFailure(new Error("boom"), 750)).toBe("boom");
    expect(createAbortError()).toMatchObject({
      name: "AbortError",
      message: "The operation was aborted",
    });
  });

  it("keeps SandboxRpcError exported from client.ts for existing callers", () => {
    expect(ReexportedSandboxRpcError).toBe(SandboxRpcError);
    expect(typeof SandboxClient).toBe("function");
  });
});
