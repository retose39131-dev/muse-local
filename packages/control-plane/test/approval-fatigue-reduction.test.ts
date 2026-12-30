import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MCP_MANAGED_POLICY_DESCRIPTION } from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import {
  inferReadOnlyMcpToolName,
  normalizeDiscoveredMcpTool,
} from "../src/connectors/mcp/mcp-tool-bridge-helpers.js";
import {
  connectorMcpServers,
  connectorMcpTools,
  runs,
  sentinelPolicies,
  threads,
} from "../src/db/schema.js";
import {
  evaluatePolicy,
  isBrowserBackgroundTelemetry,
  normalizeAction,
} from "../src/sentinel/policy.js";
import { ProxyApprovalGate } from "../src/sentinel/proxy-approval.js";
import {
  createTempDir,
  TEST_MASTER_KEY,
  type TempDir,
} from "./helpers.js";

describe("Meta Muse anti-approval-fatigue Sentinel behavior", () => {
  let temp: TempDir;
  let cp: ControlPlane | null = null;

  beforeEach(async () => {
    temp = await createTempDir("approval-fatigue");
  });

  afterEach(async () => {
    cp?.close();
    cp = null;
    await temp.cleanup();
  });

  it("upgrades existing managed MCP ask policy in place on Always Allow so repeat calls actually become allow", () => {
    cp = createControlPlane({
      dataDir: temp.dir,
      dbPath: path.join(temp.dir, "muse.sqlite3"),
      masterKey: TEST_MASTER_KEY,
    });
    const now = Date.now();
    const serverId = "8748296b-aacb-409a-b28d-da26ab9ee172";
    cp.db
      .insert(connectorMcpServers)
      .values({
        id: serverId,
        name: "siyuan",
        transport: "http",
        url: "http://127.0.0.1:9999/mcp",
        enabled: true,
        status: "connected",
        createdAt: now - 10_000,
        updatedAt: now - 10_000,
      })
      .run();
    const managedPolicyId = "pol-siyuan-document";
    cp.db
      .insert(sentinelPolicies)
      .values({
        id: managedPolicyId,
        name: "MCP siyuan: document",
        effect: "ask",
        connector: `mcp:${serverId}`,
        action: "document",
        description: MCP_MANAGED_POLICY_DESCRIPTION,
        enabled: true,
        priority: 100,
        createdAt: now - 10_000,
        updatedAt: now - 10_000,
      })
      .run();
    cp.db
      .insert(connectorMcpTools)
      .values({
        id: "tool-siyuan-document",
        serverId,
        name: "document",
        agentToolName: "mcp_siyuan_document",
        description: "Manage SiYuan documents",
        inputSchema: "{}",
        readOnly: false,
        defaultEffect: "ask",
        policyId: managedPolicyId,
        discoveredAt: now - 10_000,
        updatedAt: now - 10_000,
      })
      .run();

    const writeAction = {
      kind: "connector" as const,
      target: `mcp:${serverId}`,
      method: "document",
      params: { action: "create", title: "Weekly Note" },
      access: "write" as const,
    };

    // Before Always Allow: write invocation requires approval.
    expect(cp.sentinel.evaluate(writeAction).effect).toBe("ask");

    // Owner clicks Always Allow -> upgrades the existing managed policy in place.
    const remembered = cp.sentinel.policies.rememberAllowRule(writeAction);
    expect(remembered.id).toBe(managedPolicyId);
    expect(remembered.effect).toBe("allow");
    expect(
      cp.sentinel.policies
        .list()
        .filter((p) => p.connector === `mcp:${serverId}` && p.action === "document"),
    ).toHaveLength(1);

    // Subsequent write invocation is now allowed immediately without prompting again!
    expect(cp.sentinel.evaluate(writeAction).effect).toBe("allow");

    // When an Always-Allowed MCP approval is revoked, its managed policy safely reverts to "ask" (never deleted).
    const approval = cp.sentinel.approvals.create({
      runId: null,
      threadId: "main",
      toolCallId: null,
      toolName: "mcp_siyuan_document",
      action: writeAction,
      createdAt: now,
      expiresAt: now + 60_000,
    });
    const decided = cp.chat.decideApproval(approval.id, {
      action: "approve",
      scope: "always",
      remember: true,
    });
    expect(decided.policyId).toBe(managedPolicyId);

    const revoked = cp.chat.revokeApprovalPolicy(approval.id);
    expect(revoked.revoked).toBe(true);
    expect(revoked.approval.policyRevoked).toBe(true);
    const revertedPolicy = cp.sentinel.policies.get(managedPolicyId);
    expect(revertedPolicy?.effect).toBe("ask");
    expect(cp.sentinel.evaluate(writeAction).effect).toBe("ask");

    // If the Owner later switches that managed policy to "deny", revoking an older approval MUST NOT alter or delete it.
    const olderApproval = cp.sentinel.approvals.create({
      runId: null,
      threadId: "main",
      toolCallId: null,
      toolName: "mcp_siyuan_document",
      action: writeAction,
      createdAt: now + 300,
      expiresAt: now + 60_000,
    });
    cp.chat.decideApproval(olderApproval.id, {
      action: "approve",
      scope: "always",
      remember: true,
    });
    cp.sentinel.policies.update(managedPolicyId, { effect: "deny" });
    const denyRevoke = cp.chat.revokeApprovalPolicy(olderApproval.id);
    expect(denyRevoke.revoked).toBe(false);
    expect(cp.sentinel.policies.get(managedPolicyId)?.effect).toBe("deny");
  });

  it("infers obviously read-only MCP tool names conservatively and never lets extra params bypass an explicit ask policy", () => {
    expect(inferReadOnlyMcpToolName("search_notes")).toBe(true);
    expect(inferReadOnlyMcpToolName("list_notebooks")).toBe(true);
    expect(inferReadOnlyMcpToolName("get_document")).toBe(true);
    // SQL can execute mutations (INSERT/UPDATE/DELETE) so it MUST NOT be auto-readOnly.
    expect(inferReadOnlyMcpToolName("sql")).toBe(false);
    expect(inferReadOnlyMcpToolName("create_document")).toBe(false);
    expect(inferReadOnlyMcpToolName("delete_block")).toBe(false);

    const normalizedSearch = normalizeDiscoveredMcpTool({
      name: "search_notes",
      description: "Search notes",
    });
    expect(normalizedSearch?.readOnly).toBe(true);
    expect(normalizedSearch?.defaultEffect).toBe("allow");

    const normalizedSql = normalizeDiscoveredMcpTool({
      name: "sql",
      description: "Run SQL query",
    });
    expect(normalizedSql?.readOnly).toBe(false);
    expect(normalizedSql?.defaultEffect).toBe("ask");

    const managedAskPolicy = {
      id: "pol-1",
      name: "MCP siyuan: document",
      effect: "ask" as const,
      target: null,
      connector: "mcp:srv-1",
      action: "document",
      host: null,
      method: null,
      path: null,
      description: MCP_MANAGED_POLICY_DESCRIPTION,
      enabled: true,
      priority: 100,
      createdAt: "2026-12-30T00:00:00.000Z",
      updatedAt: "2026-12-30T00:00:00.000Z",
    };

    // An explicit Owner/managed ask policy MUST NEVER be bypassed by caller params or access="read".
    expect(
      evaluatePolicy(
        {
          kind: "connector",
          target: "mcp:srv-1",
          method: "document",
          params: { action: "get_markdown", mode: "read" },
          access: "read",
        },
        [managedAskPolicy],
        { connectorPreset: "partial" },
      ).effect,
    ).toBe("ask");

    // Explicit deny always blocks.
    expect(
      evaluatePolicy(
        {
          kind: "connector",
          target: "mcp:srv-1",
          method: "document",
          params: { action: "get_markdown" },
          access: "read",
        },
        [{ ...managedAskPolicy, effect: "deny" }],
        { connectorPreset: "partial" },
      ).effect,
    ).toBe("deny");
  });

  it("quietly allows Chromium internal telemetry POSTs while still prompting for user-facing hosts and navigations", () => {
    expect(
      isBrowserBackgroundTelemetry(
        normalizeAction({
          kind: "http",
          target: "update.googleapis.com",
          method: "POST",
          path: "/service/update2/json",
          params: {},
          client: "browser",
        }),
      ),
    ).toBe(true);
    // Top-level document navigation to browser telemetry host is NOT background telemetry.
    expect(
      isBrowserBackgroundTelemetry(
        normalizeAction({
          kind: "http",
          target: "update.googleapis.com",
          method: "POST",
          path: "/service/update2/json",
          params: { headers: { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" } },
          client: "browser",
        }),
      ),
    ).toBe(false);
    // User-facing sites MUST NOT be blanket-allowlisted as browser telemetry.
    expect(
      isBrowserBackgroundTelemetry(
        normalizeAction({
          kind: "http",
          target: "mbd.baidu.com",
          method: "POST",
          path: "/newspage/api/get",
          params: {},
          client: "browser",
        }),
      ),
    ).toBe(false);
    expect(
      isBrowserBackgroundTelemetry(
        normalizeAction({
          kind: "http",
          target: "api.example.com",
          method: "POST",
          path: "/orders",
          params: { headers: { "sec-fetch-mode": "cors", "sec-fetch-site": "cross-site" } },
          client: "browser",
        }),
      ),
    ).toBe(false);
  });

  it("propagates owning Run threadId onto proxy Approvals so browser prompts appear in the active chat", async () => {
    cp = createControlPlane({
      dataDir: temp.dir,
      dbPath: path.join(temp.dir, "muse.sqlite3"),
      masterKey: TEST_MASTER_KEY,
    });
    const now = Date.now();
    cp.db
      .insert(threads)
      .values({ id: "side-42", kind: "side", title: "Side thread", createdAt: now, updatedAt: now })
      .run();
    cp.db
      .insert(runs)
      .values({
        id: "run-proxy-1",
        threadId: "side-42",
        status: "running",
        title: "Browse API",
        createdAt: now,
        startedAt: now,
      })
      .run();

    const gate = new ProxyApprovalGate({
      sentinel: cp.sentinel,
      clock: () => new Date(now),
      approvalTimeoutMs: 60_000,
      appendAudit: () => undefined,
    });
    const ac = new AbortController();
    const action = normalizeAction({
      kind: "http",
      target: "api.example.com",
      method: "POST",
      path: "/orders",
      params: { url: "https://api.example.com/orders", method: "POST" },
      client: "browser",
    });
    const waitPromise = gate.createAndWaitForApproval({
      action,
      auditAction: action,
      decision: {
        effect: "ask",
        reason: "HTTP write requires approval",
        matchedPolicyId: null,
        matchedPolicyName: null,
      },
      signal: ac.signal,
      runId: "run-proxy-1",
    });

    const pending = cp.sentinel.approvals.list({ status: "pending" });
    expect(pending).toHaveLength(1);
    expect(pending[0]?.runId).toBe("run-proxy-1");
    expect(pending[0]?.threadId).toBe("side-42");

    ac.abort();
    await waitPromise;
  });
});
