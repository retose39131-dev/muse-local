import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  McpServerResponse,
  PermissionsOverviewResponse,
} from "@muse/shared";
import { MCP_MANAGED_POLICY_DESCRIPTION } from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import {
  connectorConnections,
  connectorMcpServers,
  connectorMcpTools,
  sentinelPolicies,
} from "../src/db/schema.js";
import {
  createTempDir,
  readJson,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type RunningServer,
  type TempDir,
} from "./helpers.js";

describe("Muse-style connector permissions aggregation and bulk MCP policy update", () => {
  let temp: TempDir;
  let cp: ControlPlane | null = null;
  let server: RunningServer | null = null;

  beforeEach(async () => {
    temp = await createTempDir("permissions-connectors-agg");
  });

  afterEach(async () => {
    await server?.close();
    server = null;
    cp?.close();
    cp = null;
    await temp.cleanup();
  });

  async function boot() {
    cp = createControlPlane({
      dataDir: temp.dir,
      dbPath: path.join(temp.dir, "muse.sqlite3"),
      masterKey: TEST_MASTER_KEY,
    });
    server = await startHttpServer(cp.app);
    const setupRes = await fetch(`${server.url}/api/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    expect(setupRes.status).toBe(201);
    return sessionCookieFrom(setupRes);
  }

  function seedMcpServerWithTools(
    serverId: string,
    serverName: string,
    toolSpecs: Array<{
      name: string;
      effect?: "allow" | "ask" | "deny";
      defaultEffect?: "allow" | "ask" | "deny";
      enabledPolicy?: boolean;
    }>,
    options: { enabled?: boolean; status?: string } = {},
  ) {
    const now = Date.now();
    cp!.db
      .insert(connectorMcpServers)
      .values({
        id: serverId,
        name: serverName,
        transport: "http",
        url: "http://127.0.0.1:9999/mcp",
        enabled: options.enabled ?? true,
        status: options.status ?? "connected",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    for (const spec of toolSpecs) {
      const policyId = `pol-${serverId}-${spec.name}`;
      const effect = spec.effect ?? "ask";
      cp!.db
        .insert(sentinelPolicies)
        .values({
          id: policyId,
          name: `MCP ${serverName}: ${spec.name}`,
          effect,
          connector: `mcp:${serverId.toLowerCase()}`,
          action: spec.name.toLowerCase(),
          description: MCP_MANAGED_POLICY_DESCRIPTION,
          enabled: spec.enabledPolicy ?? true,
          priority: 100,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      cp!.db
        .insert(connectorMcpTools)
        .values({
          id: `tool-${serverId}-${spec.name}`,
          serverId,
          name: spec.name,
          agentToolName: `mcp_${serverName}_${spec.name}`,
          description: `Operate on ${spec.name}`,
          inputSchema: JSON.stringify({ type: "object", properties: {} }),
          readOnly: false,
          defaultEffect: spec.defaultEffect ?? "ask",
          policyId,
          discoveredAt: now,
          updatedAt: now,
        })
        .run();
    }
  }

  it("shows 1 clean row per connected MCP server instead of flooding 31 managed tool policies or disconnected Google rows", async () => {
    const cookie = await boot();
    const thirtyOneTools = Array.from({ length: 31 }, (_, idx) => ({
      name: `tool_${String(idx + 1).padStart(2, "0")}`,
      effect: "ask" as const,
    }));
    seedMcpServerWithTools(
      "8748296b-aacb-409a-b28d-da26ab9ee172",
      "siyuan",
      thirtyOneTools,
    );

    const res = await fetch(`${server!.url}/api/settings/permissions-overview`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const body = await readJson<PermissionsOverviewResponse>(res);
    const connectors = body.groups.find((group) => group.id === "connectors")!;

    expect(connectors.count).toBe(1);
    expect(connectors.items).toHaveLength(1);
    expect(connectors.items[0]).toMatchObject({
      id: "mcp:8748296b-aacb-409a-b28d-da26ab9ee172",
      name: "siyuan",
      kind: "mcp",
      referenceId: "8748296b-aacb-409a-b28d-da26ab9ee172",
      effect: "ask",
      detail: "Connected · 31 tools · All ask",
    });

    const serialized = JSON.stringify(connectors.items);
    expect(serialized).not.toContain("connector=mcp:");
    expect(serialized).not.toContain("MCP siyuan:");
    expect(serialized).not.toContain("gmail (read)");
  });

  it("matches Sentinel runtime evaluation truth for Google and MCP under connectorDefault=always", async () => {
    const cookie = await boot();
    const now = Date.now();
    cp!.db
      .insert(connectorConnections)
      .values({
        provider: "google",
        status: "needs_reauth",
        accountEmail: "owner@example.com",
        createdAt: now,
        updatedAt: now,
      })
      .run();

    seedMcpServerWithTools("srv-truth", "siyuan", [
      { name: "read_doc", effect: "allow" },
      { name: "edit_doc", effect: "ask" },
      { name: "delete_doc", effect: "deny" },
    ]);
    seedMcpServerWithTools("srv-off", "offline-mcp", [], {
      enabled: false,
      status: "disconnected",
    });

    // Enable global connectorDefault="always".
    const presetRes = await fetch(
      `${server!.url}/api/settings/permission-presets`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ connectorDefault: "always" }),
      },
    );
    expect(presetRes.status).toBe(200);

    // Verify actual runtime Sentinel decisions first.
    const gmailRuntime = cp!.sentinel.evaluate({
      kind: "connector",
      target: "gmail",
      method: "list_messages",
      access: "read",
    });
    expect(gmailRuntime.effect).toBe("ask");

    const mcpAllowRuntime = cp!.sentinel.evaluate({
      kind: "connector",
      target: "mcp:srv-truth",
      method: "read_doc",
      access: "read",
    });
    const mcpAskRuntime = cp!.sentinel.evaluate({
      kind: "connector",
      target: "mcp:srv-truth",
      method: "edit_doc",
      access: "write",
    });
    const mcpDenyRuntime = cp!.sentinel.evaluate({
      kind: "connector",
      target: "mcp:srv-truth",
      method: "delete_doc",
      access: "write",
    });
    expect(mcpAllowRuntime.effect).toBe("allow");
    expect(mcpAskRuntime.effect).toBe("ask");
    expect(mcpDenyRuntime.effect).toBe("deny");

    // Overview MUST match those real Sentinel decisions — never lie about MCP tools or erase Disabled status.
    const overview = await readJson<PermissionsOverviewResponse>(
      await fetch(`${server!.url}/api/settings/permissions-overview`, {
        headers: { cookie },
      }),
    );
    const items = overview.groups.find((g) => g.id === "connectors")!.items;
    expect(items.find((i) => i.id === "connector:gmail")).toMatchObject({
      name: "Gmail",
      effect: "ask",
      detail: "Preset: Always ask",
    });
    expect(items.find((i) => i.id === "connector:calendar")).toMatchObject({
      name: "Google Calendar",
      effect: "ask",
      detail: "Preset: Always ask",
    });
    expect(items.find((i) => i.id === "mcp:srv-truth")).toMatchObject({
      name: "siyuan",
      effect: null,
      detail: "Connected · 3 tools · 1 allow · 1 ask · 1 deny",
    });
    expect(items.find((i) => i.id === "mcp:srv-off")).toMatchObject({
      name: "offline-mcp",
      effect: null,
      detail: "Disabled",
    });
  });

  it("preserves Owner-created custom MCP policies, respects disabled policies, and matches mixed-case server IDs", async () => {
    const cookie = await boot();
    seedMcpServerWithTools("Srv-Mixed", "mixed-mcp", [
      { name: "alpha", effect: "allow", defaultEffect: "ask", enabledPolicy: false },
      { name: "beta", effect: "allow", defaultEffect: "allow" },
    ]);

    // Before custom deny: alpha's disabled allow policy falls back to defaultEffect="ask", beta is "allow".
    const beforeCustom = await readJson<PermissionsOverviewResponse>(
      await fetch(`${server!.url}/api/settings/permissions-overview`, {
        headers: { cookie },
      }),
    );
    const beforeItems = beforeCustom.groups.find(
      (g) => g.id === "connectors",
    )!.items;
    expect(beforeItems).toHaveLength(1);
    expect(beforeItems[0]).toMatchObject({
      id: "mcp:Srv-Mixed",
      effect: null,
      detail: "Connected · 2 tools · 1 allow · 1 ask",
    });

    // Owner creates a custom server-wide kill-switch policy targeting mcp:srv-mixed.
    const killSwitch = cp!.sentinel.policies.create({
      name: "Block mixed-mcp",
      description: "Owner emergency kill-switch",
      effect: "deny",
      connector: "mcp:srv-mixed",
      action: null,
      priority: 10,
    });

    const afterCustom = await readJson<PermissionsOverviewResponse>(
      await fetch(`${server!.url}/api/settings/permissions-overview`, {
        headers: { cookie },
      }),
    );
    const afterItems = afterCustom.groups.find(
      (g) => g.id === "connectors",
    )!.items;

    // Custom policy stays visible as an editable row AND server summary reflects explicit Deny wins.
    expect(afterItems.find((item) => item.id === killSwitch.id)).toMatchObject({
      name: "Block mixed-mcp",
      effect: "deny",
      editable: true,
    });
    expect(afterItems.find((item) => item.id === "mcp:Srv-Mixed")).toMatchObject({
      effect: "deny",
      detail: "Connected · 2 tools · All deny",
    });
  });

  it("atomically updates all tools via PUT /api/connectors/mcp/:serverId/policy including 0-tool servers", async () => {
    const cookie = await boot();
    seedMcpServerWithTools("srv-bulk", "siyuan", [
      { name: "asset", effect: "ask" },
      { name: "block", effect: "ask" },
      { name: "doc", effect: "ask" },
    ]);
    seedMcpServerWithTools("srv-empty", "empty-mcp", []);

    // Zero-tool server succeeds cleanly.
    const emptyRes = await fetch(
      `${server!.url}/api/connectors/mcp/srv-empty/policy`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ effect: "allow" }),
      },
    );
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.headers.get("cache-control")).toBe("no-store");
    expect((await readJson<McpServerResponse>(emptyRes)).server.tools).toEqual(
      [],
    );

    // Bulk allow updates all 3 tools atomically.
    const bulkRes = await fetch(
      `${server!.url}/api/connectors/mcp/srv-bulk/policy`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ effect: "allow" }),
      },
    );
    expect(bulkRes.status).toBe(200);
    expect(bulkRes.headers.get("cache-control")).toBe("no-store");
    const bulkBody = await readJson<McpServerResponse>(bulkRes);
    expect(bulkBody.server.tools.every((tool) => tool.effect === "allow")).toBe(
      true,
    );

    // Re-enable disabled policy during bulk update.
    cp!.db
      .update(sentinelPolicies)
      .set({ enabled: false })
      .where(eq(sentinelPolicies.id, "pol-srv-bulk-doc"))
      .run();
    const bulkDeny = await fetch(
      `${server!.url}/api/connectors/mcp/srv-bulk/policy`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ effect: "deny" }),
      },
    );
    expect(bulkDeny.status).toBe(200);
    const overviewAfterDeny = await readJson<PermissionsOverviewResponse>(
      await fetch(`${server!.url}/api/settings/permissions-overview`, {
        headers: { cookie },
      }),
    );
    expect(
      overviewAfterDeny.groups
        .find((g) => g.id === "connectors")!
        .items.find((i) => i.id === "mcp:srv-bulk"),
    ).toMatchObject({
      name: "siyuan",
      effect: "deny",
      detail: "Connected · 3 tools · All deny",
    });

    // Change one tool to allow and one to ask -> 3-way mixed summary.
    await fetch(
      `${server!.url}/api/connectors/mcp/srv-bulk/tools/tool-srv-bulk-asset/policy`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ effect: "allow" }),
      },
    );
    await fetch(
      `${server!.url}/api/connectors/mcp/srv-bulk/tools/tool-srv-bulk-block/policy`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ effect: "ask" }),
      },
    );
    const overviewMixed = await readJson<PermissionsOverviewResponse>(
      await fetch(`${server!.url}/api/settings/permissions-overview`, {
        headers: { cookie },
      }),
    );
    expect(
      overviewMixed.groups
        .find((g) => g.id === "connectors")!
        .items.find((i) => i.id === "mcp:srv-bulk"),
    ).toMatchObject({
      effect: null,
      detail: "Connected · 3 tools · 1 allow · 1 ask · 1 deny",
    });

    // Unknown server returns 404; invalid body returns 400.
    const notFound = await fetch(
      `${server!.url}/api/connectors/mcp/missing-id/policy`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ effect: "ask" }),
      },
    );
    expect(notFound.status).toBe(404);
    expect(notFound.headers.get("cache-control")).toBe("no-store");

    const invalid = await fetch(
      `${server!.url}/api/connectors/mcp/srv-bulk/policy`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ effect: "bogus" }),
      },
    );
    expect(invalid.status).toBe(400);
  });
});
