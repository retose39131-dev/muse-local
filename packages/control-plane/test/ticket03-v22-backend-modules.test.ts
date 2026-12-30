import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  LegacySseTransport,
  StreamableHttpTransport,
} from "../src/connectors/mcp/http-transport.js";
import {
  MCP_SECRET_SCOPE,
  mcpSecretName,
  type McpSecretVault,
  type McpServerRow,
} from "../src/connectors/mcp/mcp-store.js";
import {
  createMcpTransport as extractedCreateMcpTransport,
  probeMcpServer as extractedProbeMcpServer,
} from "../src/connectors/mcp/mcp-transport-factory.js";
import {
  createMcpTransport,
  McpConnectionManager,
  probeMcpServer,
  type McpConnectionHost,
} from "../src/connectors/mcp/mcp-transport.js";
import { McpTransportError } from "../src/connectors/mcp/protocol.js";
import { StdioTransport } from "../src/connectors/mcp/stdio-transport.js";
import { openDatabase } from "../src/db/client.js";
import {
  artifacts,
  connectorMcpServers,
  connectorMcpTools,
  connectorPermissionSettings,
  routines,
  sentinelPassthroughDomains,
  sentinelPolicies,
  threads,
} from "../src/db/schema.js";
import {
  buildSecurityOverview,
  permissionEffect,
} from "../src/sentinel/security-overview-builder.js";
import { buildConnectorOverviewItems } from "../src/sentinel/security-overview-connectors.js";
import {
  buildBrowserPermissionItems,
  buildDirectNetworkOverviewItems,
  buildPermissionPresetItems,
  buildPolicyOverviewSections,
  buildRoutineOverviewItems,
  buildSpaceOverviewItems,
  isConnectorPolicy,
  isToolPolicy,
  isWebsitePolicy,
  permissionEffect as extractedPermissionEffect,
  policyMatchDetail,
  type ArtifactOverviewRow,
  type ConnectorPermissionOverrideRow,
  type McpServerOverviewRow,
  type McpToolOverviewRow,
  type PassthroughDomainOverviewRow,
  type PolicyOverviewRow,
  type RoutineOverviewRow,
} from "../src/sentinel/security-overview-helpers.js";
import { createTempDir } from "./helpers.js";

const STDIO_FIXTURE_PATH = fileURLToPath(
  new URL("./fixtures/mcp-stdio-server.mjs", import.meta.url),
);

function createMemoryVault(
  initial: Record<string, string> = {},
): McpSecretVault {
  const store = new Map<string, string>(Object.entries(initial));
  const key = (scope: string, name: string) => `${scope}:${name}`;
  return {
    getSecret: (scope, name) => store.get(key(scope, name)) ?? null,
    putSecret: (scope, name, value) => {
      store.set(key(scope, name), value);
    },
    deleteSecret: (scope, name) => store.delete(key(scope, name)),
  };
}

function makeServerRow(overrides: Partial<McpServerRow> = {}): McpServerRow {
  return {
    id: "mcp-1",
    name: "Test MCP",
    transport: "http",
    url: "https://mcp.example.com/rpc",
    command: null,
    args: "[]",
    headerNames: "[]",
    envNames: "[]",
    enabled: true,
    status: "disconnected",
    lastError: null,
    serverName: null,
    serverVersion: null,
    protocolVersion: null,
    restartCount: 0,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

function createFakeHost(initialRow: McpServerRow): {
  host: McpConnectionHost;
  getRow: () => McpServerRow;
  events: {
    established: number;
    disconnected: number;
  };
  setClosed: (closed: boolean) => void;
} {
  let row = { ...initialRow };
  let closed = false;
  const events = { established: 0, disconnected: 0 };
  const host: McpConnectionHost = {
    getServerRow: (id) => (id === row.id ? row : undefined),
    requireServerRow: (id) => {
      if (id !== row.id) throw new Error(`Missing row ${id}`);
      return row;
    },
    updateServerRow: (id, patch) => {
      if (id === row.id) row = { ...row, ...patch };
    },
    onSessionEstablished: () => {
      events.established += 1;
    },
    onServerDisconnected: () => {
      events.disconnected += 1;
    },
    isClosed: () => closed,
  };
  return {
    host,
    getRow: () => row,
    events,
    setClosed: (next) => {
      closed = next;
    },
  };
}

async function waitForCondition(
  predicate: () => boolean,
  timeoutMs = 5_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
}

describe("Ticket 03 v22 MCP transport factory and connection manager", () => {
  it("re-exports createMcpTransport and probeMcpServer identically from mcp-transport.ts", () => {
    expect(createMcpTransport).toBe(extractedCreateMcpTransport);
    expect(probeMcpServer).toBe(extractedProbeMcpServer);
  });

  it("creates HTTP, SSE, and stdio transports with Vault secrets and validates missing config", () => {
    const vault = createMemoryVault({
      [`${MCP_SECRET_SCOPE}:${mcpSecretName("mcp-http", "headers")}`]:
        JSON.stringify({ Authorization: "Bearer hdr-token" }),
      [`${MCP_SECRET_SCOPE}:${mcpSecretName("mcp-stdio", "env")}`]:
        JSON.stringify({ MCP_PROBE_SECRET: "env-secret-1" }),
    });

    const httpTransport = createMcpTransport(
      makeServerRow({
        id: "mcp-http",
        transport: "http",
        url: "https://mcp.example.com/http",
      }),
      { vault, requestTimeoutMs: 5_000 },
    );
    expect(httpTransport).toBeInstanceOf(StreamableHttpTransport);

    const sseTransport = createMcpTransport(
      makeServerRow({
        id: "mcp-http",
        transport: "sse",
        url: "https://mcp.example.com/sse",
      }),
      { vault, requestTimeoutMs: 5_000 },
    );
    expect(sseTransport).toBeInstanceOf(LegacySseTransport);

    const stdioTransport = createMcpTransport(
      makeServerRow({
        id: "mcp-stdio",
        transport: "stdio",
        url: null,
        command: process.execPath,
        args: JSON.stringify([STDIO_FIXTURE_PATH]),
      }),
      { vault, requestTimeoutMs: 5_000 },
    );
    expect(stdioTransport).toBeInstanceOf(StdioTransport);

    expect(() =>
      createMcpTransport(
        makeServerRow({ transport: "http", url: null }),
        { vault, requestTimeoutMs: 5_000 },
      ),
    ).toThrowError(McpTransportError);
    try {
      createMcpTransport(
        makeServerRow({ transport: "sse", url: null }),
        { vault, requestTimeoutMs: 5_000 },
      );
      expect.unreachable("expected MCP_INVALID_CONFIG for missing SSE url");
    } catch (error) {
      expect(error).toBeInstanceOf(McpTransportError);
      expect((error as McpTransportError).code).toBe("MCP_INVALID_CONFIG");
    }
    try {
      createMcpTransport(
        makeServerRow({ transport: "stdio", url: null, command: null }),
        { vault, requestTimeoutMs: 5_000 },
      );
      expect.unreachable("expected MCP_INVALID_CONFIG for missing command");
    } catch (error) {
      expect(error).toBeInstanceOf(McpTransportError);
      expect((error as McpTransportError).code).toBe("MCP_INVALID_CONFIG");
    }
  });

  it("probes a live stdio MCP server and surfaces spawn/handshake failures cleanly", async () => {
    const vault = createMemoryVault();
    const row = makeServerRow({
      id: "mcp-probe",
      transport: "stdio",
      url: null,
      command: process.execPath,
      args: JSON.stringify([STDIO_FIXTURE_PATH]),
    });

    const result = await probeMcpServer(row, {
      vault,
      requestTimeoutMs: 5_000,
    });
    expect(result.init.serverName).toBe("test-stdio-mcp");
    expect(result.init.serverVersion).toBe("1.0.0");
    expect(result.tools.map((tool) => tool.name)).toContain("read_env");

    await expect(
      probeMcpServer(
        makeServerRow({
          id: "mcp-bad",
          transport: "stdio",
          url: null,
          command: process.execPath,
          args: JSON.stringify(["-e", "process.exit(2)"]),
        }),
        { vault, requestTimeoutMs: 2_000 },
      ),
    ).rejects.toThrow();
  });

  it("connects via McpConnectionManager, injects Vault env, handles crash restart, and pauses after maxRestarts", async () => {
    const temp = await createTempDir("mcp-transport-v22");
    try {
      const crashOnceFile = path.join(temp.dir, "crash-once.flag");
      const vault = createMemoryVault({
        [`${MCP_SECRET_SCOPE}:${mcpSecretName("mcp-live", "env")}`]:
          JSON.stringify({ MCP_PROBE_SECRET: "vault-decrypted-xyz" }),
      });

      const liveRow = makeServerRow({
        id: "mcp-live",
        transport: "stdio",
        url: null,
        command: process.execPath,
        args: JSON.stringify([STDIO_FIXTURE_PATH]),
      });
      const fake = createFakeHost(liveRow);
      const manager = new McpConnectionManager({
        vault,
        requestTimeoutMs: 5_000,
        restartDelayMs: 40,
        maxRestarts: 2,
        host: fake.host,
      });

      try {
        await expect(
          manager.callTool("mcp-live", "read_env", { name: "MCP_PROBE_SECRET" }),
        ).rejects.toMatchObject({ code: "MCP_SERVER_NOT_CONNECTED" });

        await manager.connect("mcp-live");
        expect(fake.getRow().status).toBe("connected");
        expect(fake.events.established).toBe(1);

        const toolResult = await manager.callTool("mcp-live", "read_env", {
          name: "MCP_PROBE_SECRET",
        });
        expect(Array.isArray(toolResult.content)).toBe(true);
        const contentItems = Array.isArray(toolResult.content)
          ? toolResult.content
          : [];
        expect(contentItems[0]).toMatchObject({
          type: "text",
          text: "ENV MCP_PROBE_SECRET=vault-decrypted-xyz",
        });

        await manager.disconnect("mcp-live");
        expect(fake.events.disconnected).toBeGreaterThanOrEqual(1);
      } finally {
        await manager.close();
      }

      // Unexpected crash on first boot triggers automatic restart and recovers on retry.
      const crashRow = makeServerRow({
        id: "mcp-crash",
        transport: "stdio",
        url: null,
        command: process.execPath,
        args: JSON.stringify([
          STDIO_FIXTURE_PATH,
          "--crash-once-file",
          crashOnceFile,
        ]),
      });
      const crashHost = createFakeHost(crashRow);
      const crashManager = new McpConnectionManager({
        vault,
        requestTimeoutMs: 5_000,
        restartDelayMs: 40,
        maxRestarts: 3,
        host: crashHost.host,
      });
      try {
        await expect(crashManager.connect("mcp-crash")).rejects.toThrow();
        crashManager.scheduleRestart("mcp-crash", "initial crash");
        await waitForCondition(
          () =>
            crashHost.getRow().status === "connected" &&
            crashHost.getRow().restartCount >= 1,
        );
        expect(crashHost.getRow().restartCount).toBe(1);
      } finally {
        await crashManager.close();
      }

      // Exhausting maxRestarts pauses automatic restart with explicit error message.
      const failingHost = createFakeHost(
        makeServerRow({
          id: "mcp-fail",
          transport: "stdio",
          url: null,
          command: process.execPath,
          args: JSON.stringify(["-e", "process.exit(1)"]),
        }),
      );
      const failingManager = new McpConnectionManager({
        vault,
        requestTimeoutMs: 1_500,
        restartDelayMs: 25,
        maxRestarts: 1,
        host: failingHost.host,
      });
      try {
        failingManager.scheduleRestart("mcp-fail", "boom");
        await waitForCondition(() =>
          (failingHost.getRow().lastError ?? "").includes(
            "automatic restart paused",
          ),
        );
        expect(failingHost.getRow().status).toBe("error");
        expect(failingHost.getRow().restartCount).toBe(1);
      } finally {
        failingManager.clearRestartState("mcp-fail");
        await failingManager.close();
      }
    } finally {
      await temp.cleanup();
    }
  });
});

function makePolicyRow(
  overrides: Partial<PolicyOverviewRow> = {},
): PolicyOverviewRow {
  return {
    id: "pol-1",
    name: "Default Policy",
    effect: "ask",
    target: null,
    connector: null,
    action: null,
    host: null,
    method: null,
    path: null,
    description: null,
    enabled: true,
    priority: 100,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe("Ticket 03 v22 security overview helpers and builder", () => {
  it("re-exports permissionEffect identically and normalizes unknown effects to ask", () => {
    expect(permissionEffect).toBe(extractedPermissionEffect);
    expect(permissionEffect("allow")).toBe("allow");
    expect(permissionEffect("deny")).toBe("deny");
    expect(permissionEffect("ask")).toBe("ask");
    expect(permissionEffect("unexpected")).toBe("ask");
    expect(permissionEffect(undefined)).toBe("ask");
  });

  it("classifies policies mutually exclusively and formats match details", () => {
    const website = makePolicyRow({
      id: "pol-web",
      name: "Allow Example",
      host: "example.com",
      connector: "gmail",
      action: "send",
      method: "POST",
      path: "/v1/send",
    });
    const connector = makePolicyRow({
      id: "pol-conn",
      name: "Connector Policy",
      connector: "gmail",
      action: "read",
      target: "messages",
    });
    const tool = makePolicyRow({
      id: "pol-tool",
      name: "Shell Policy",
      target: "sandbox_run_command",
      action: "exec",
    });
    const bare = makePolicyRow({ id: "pol-bare", name: "Fallback Name" });

    expect(isWebsitePolicy(website)).toBe(true);
    expect(isConnectorPolicy(website)).toBe(false);
    expect(isToolPolicy(website)).toBe(false);

    expect(isWebsitePolicy(connector)).toBe(false);
    expect(isConnectorPolicy(connector)).toBe(true);
    expect(isToolPolicy(connector)).toBe(false);

    expect(isWebsitePolicy(tool)).toBe(false);
    expect(isConnectorPolicy(tool)).toBe(false);
    expect(isToolPolicy(tool)).toBe(true);

    expect(isWebsitePolicy(bare)).toBe(false);
    expect(isConnectorPolicy(bare)).toBe(false);
    expect(isToolPolicy(bare)).toBe(false);

    expect(policyMatchDetail(website)).toBe(
      "connector=gmail · action=send · host=example.com · method=POST · path=/v1/send",
    );
    expect(policyMatchDetail(bare)).toBe("Fallback Name");
  });

  it("projects browser, preset, connector, policy, space, routine, and direct network sections", () => {
    const browserItems = buildBrowserPermissionItems({
      visit: "allow",
      form: "ask",
      download: "ask",
      upload: "deny",
      credentials: "deny",
    });
    expect(browserItems).toHaveLength(5);
    expect(browserItems.find((item) => item.id === "browser:upload")).toMatchObject({
      name: "Upload files",
      effect: "deny",
      navigateTab: "browser",
      editable: true,
    });

    const presetItems = buildPermissionPresetItems({
      connectorDefault: "always",
      networkDefault: "partial",
    });
    expect(presetItems.map((item) => [item.id, item.detail])).toEqual([
      ["preset:connectorDefault", "Always ask"],
      ["preset:networkDefault", "Ask before some actions"],
    ]);

    const overrides: ConnectorPermissionOverrideRow[] = [
      {
        connector: "gmail",
        access: "read",
        effect: "deny",
        updatedAt: 1_700_000_000_000,
      },
    ];
    const mcpServers: McpServerOverviewRow[] = [
      {
        id: "srv-0",
        name: "Zero",
        transport: "http",
        url: "https://zero.example/mcp",
        command: null,
        args: "[]",
        headerNames: "[]",
        envNames: "[]",
        enabled: true,
        status: "disconnected",
        lastError: null,
        serverName: null,
        serverVersion: null,
        protocolVersion: null,
        restartCount: 0,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "srv-1",
        name: "One",
        transport: "stdio",
        url: null,
        command: "node",
        args: "[]",
        headerNames: "[]",
        envNames: "[]",
        enabled: true,
        status: "connected",
        lastError: null,
        serverName: null,
        serverVersion: null,
        protocolVersion: null,
        restartCount: 0,
        createdAt: 2,
        updatedAt: 2,
      },
      {
        id: "srv-2",
        name: "Two",
        transport: "http",
        url: "https://two.example/mcp",
        command: null,
        args: "[]",
        headerNames: "[]",
        envNames: "[]",
        enabled: true,
        status: "connected",
        lastError: null,
        serverName: null,
        serverVersion: null,
        protocolVersion: null,
        restartCount: 0,
        createdAt: 3,
        updatedAt: 3,
      },
    ];
    const mcpTools: McpToolOverviewRow[] = [
      {
        id: "tool-1",
        serverId: "srv-1",
        name: "a",
        agentToolName: "mcp_one_a",
        description: null,
        inputSchema: "{}",
        annotations: null,
        readOnly: true,
        defaultEffect: "allow",
        policyId: null,
        discoveredAt: 1,
        updatedAt: 1,
      },
      {
        id: "tool-2",
        serverId: "srv-2",
        name: "b",
        agentToolName: "mcp_two_b",
        description: null,
        inputSchema: "{}",
        annotations: null,
        readOnly: true,
        defaultEffect: "allow",
        policyId: null,
        discoveredAt: 1,
        updatedAt: 1,
      },
      {
        id: "tool-3",
        serverId: "srv-2",
        name: "c",
        agentToolName: "mcp_two_c",
        description: null,
        inputSchema: "{}",
        annotations: null,
        readOnly: true,
        defaultEffect: "allow",
        policyId: null,
        discoveredAt: 1,
        updatedAt: 1,
      },
    ];
    const policies: PolicyOverviewRow[] = [
      makePolicyRow({
        id: "p-conn",
        name: "Drive Write",
        connector: "drive",
        action: "write",
        effect: "deny",
      }),
      makePolicyRow({
        id: "p-tool",
        name: "Exec Tool",
        target: "sandbox_run_command",
        effect: "ask",
      }),
      makePolicyRow({
        id: "p-site",
        name: "Docs Allow",
        host: "docs.example.com",
        effect: "allow",
      }),
    ];

    const partialConnectors = buildConnectorOverviewItems({
      presets: { connectorDefault: "partial", networkDefault: "partial" },
      overrides,
      mcpServers,
      mcpTools,
      policies,
    });
    expect(partialConnectors.find((i) => i.id === "connector:gmail")).toMatchObject({
      name: "Gmail",
      effect: null,
      detail: "Read: Deny · Write: Ask",
    });
    expect(partialConnectors.find((i) => i.id === "mcp:srv-0")?.detail).toBe(
      "Disconnected",
    );
    expect(partialConnectors.find((i) => i.id === "mcp:srv-1")?.detail).toBe(
      "Connected · 1 tool · All allow",
    );
    expect(partialConnectors.find((i) => i.id === "mcp:srv-2")?.detail).toBe(
      "Connected · 2 tools · All allow",
    );
    expect(partialConnectors.find((i) => i.id === "p-conn")).toMatchObject({
      effect: "deny",
      detail: "connector=drive · action=write",
    });

    const alwaysConnectors = buildConnectorOverviewItems({
      presets: { connectorDefault: "always", networkDefault: "partial" },
      overrides,
      mcpServers: [],
      mcpTools: [],
      policies: [],
    });
    expect(alwaysConnectors.find((i) => i.id === "connector:gmail")).toMatchObject({
      effect: "ask",
      detail: "Preset: Always ask",
    });

    const sections = buildPolicyOverviewSections(policies);
    expect(sections.toolPolicyItems).toHaveLength(1);
    expect(sections.toolPolicyItems[0]).toMatchObject({
      id: "p-tool",
      kind: "tool_policy",
      detail: "target=sandbox_run_command",
    });
    expect(sections.websiteItems).toHaveLength(1);
    expect(sections.websiteItems[0]).toMatchObject({
      id: "p-site",
      name: "docs.example.com",
      detail: "Docs Allow",
      effect: "allow",
      kind: "website_policy",
    });

    const artifactRows: ArtifactOverviewRow[] = [
      {
        id: "art-html",
        title: "Dashboard",
        fileName: "dashboard.html",
        sourcePath: null,
        storagePath: "/tmp/a.html",
        kind: "other",
        mimeType: "text/html",
        size: 100,
        threadId: null,
        runId: null,
        createdAt: 1,
      },
      {
        id: "art-md",
        title: "Notes",
        fileName: "notes.md",
        sourcePath: null,
        storagePath: "/tmp/a.md",
        kind: "markdown",
        mimeType: "text/markdown",
        size: 50,
        threadId: null,
        runId: null,
        createdAt: 2,
      },
    ];
    expect(buildSpaceOverviewItems(artifactRows).map((i) => i.id)).toEqual([
      "art-html",
    ]);

    const runAtMs = Date.UTC(2026, 11, 30, 8, 0, 0);
    const routineRows: RoutineOverviewRow[] = [
      {
        id: "r-cron",
        name: "Daily",
        scheduleType: "cron",
        cronExpression: "0 8 * * *",
        runAt: null,
        timezone: "UTC",
        instruction: "Run",
        threadId: "main",
        enabled: true,
        consecutiveFailures: 0,
        failureThreshold: 3,
        pausedReason: null,
        lastRunId: null,
        lastRunAt: null,
        lastStatus: null,
        lastError: null,
        nextRunAt: null,
        completedAt: null,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "r-once",
        name: "Once",
        scheduleType: "once",
        cronExpression: null,
        runAt: runAtMs,
        timezone: null,
        instruction: "Remind",
        threadId: "main",
        enabled: true,
        consecutiveFailures: 0,
        failureThreshold: 3,
        pausedReason: null,
        lastRunId: null,
        lastRunAt: null,
        lastStatus: null,
        lastError: null,
        nextRunAt: null,
        completedAt: null,
        createdAt: 2,
        updatedAt: 2,
      },
      {
        id: "r-bare",
        name: "Bare Once",
        scheduleType: "once",
        cronExpression: null,
        runAt: null,
        timezone: null,
        instruction: "Wait",
        threadId: "main",
        enabled: true,
        consecutiveFailures: 0,
        failureThreshold: 3,
        pausedReason: null,
        lastRunId: null,
        lastRunAt: null,
        lastStatus: null,
        lastError: null,
        nextRunAt: null,
        completedAt: null,
        createdAt: 3,
        updatedAt: 3,
      },
      {
        id: "r-paused",
        name: "Paused",
        scheduleType: "cron",
        cronExpression: "0 9 * * *",
        runAt: null,
        timezone: null,
        instruction: "Pause",
        threadId: "main",
        enabled: false,
        consecutiveFailures: 0,
        failureThreshold: 3,
        pausedReason: "manual",
        lastRunId: null,
        lastRunAt: null,
        lastStatus: null,
        lastError: null,
        nextRunAt: null,
        completedAt: null,
        createdAt: 4,
        updatedAt: 4,
      },
    ];
    expect(buildRoutineOverviewItems(routineRows).map((i) => i.detail)).toEqual([
      "0 8 * * *",
      new Date(runAtMs).toISOString(),
      "one-shot",
      "paused",
    ]);

    const domains: PassthroughDomainOverviewRow[] = [
      {
        id: "dom-1",
        domain: "api.openai.com",
        description: "OpenAI",
        enabled: true,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "dom-2",
        domain: "blocked.example",
        description: null,
        enabled: false,
        createdAt: 2,
        updatedAt: 2,
      },
    ];
    expect(buildDirectNetworkOverviewItems(domains)).toEqual([
      {
        id: "dom-1",
        name: "api.openai.com",
        detail: "OpenAI",
        effect: "allow",
        kind: "direct_network",
        referenceId: "dom-1",
      },
      {
        id: "dom-2",
        name: "blocked.example",
        detail: null,
        effect: "deny",
        kind: "direct_network",
        referenceId: "dom-2",
      },
    ]);
  });

  it("builds all 8 ordered overview groups from SQLite rows", () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const now = 1_700_000_000_000;
      handle.db
        .insert(threads)
        .values({
          id: "main",
          kind: "main",
          title: "Main Chat",
          createdAt: now,
          updatedAt: now,
        })
        .run();
      handle.db
        .insert(connectorPermissionSettings)
        .values({
          connector: "gmail",
          access: "read",
          effect: "deny",
          updatedAt: now,
        })
        .run();
      handle.db
        .insert(connectorMcpServers)
        .values({
          id: "mcp-1",
          name: "Search",
          transport: "http",
          url: "https://search.example/mcp",
          status: "connected",
          createdAt: now,
          updatedAt: now,
        })
        .run();
      handle.db
        .insert(connectorMcpTools)
        .values({
          id: "t-1",
          serverId: "mcp-1",
          name: "find",
          agentToolName: "mcp_search_find",
          discoveredAt: now,
          updatedAt: now,
        })
        .run();
      handle.db
        .insert(sentinelPolicies)
        .values([
          {
            id: "p-site-late",
            name: "Late Site",
            effect: "allow",
            host: "b.example",
            priority: 20,
            createdAt: now + 1,
            updatedAt: now,
          },
          {
            id: "p-site-early",
            name: "Early Site",
            effect: "deny",
            host: "a.example",
            priority: 10,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: "p-tool",
            name: "Tool Gate",
            effect: "ask",
            target: "sandbox_run_command",
            priority: 5,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: "p-conn",
            name: "Connector Gate",
            effect: "deny",
            connector: "gmail",
            action: "delete",
            priority: 15,
            createdAt: now,
            updatedAt: now,
          },
        ])
        .run();
      handle.db
        .insert(artifacts)
        .values([
          {
            id: "space-1",
            title: "Space One",
            fileName: "index.html",
            storagePath: "/tmp/space-1.html",
            kind: "other",
            mimeType: "text/html",
            size: 120,
            createdAt: now,
          },
          {
            id: "doc-1",
            title: "Doc One",
            fileName: "doc.md",
            storagePath: "/tmp/doc-1.md",
            kind: "markdown",
            mimeType: "text/markdown",
            size: 12,
            createdAt: now + 1,
          },
        ])
        .run();
      handle.db
        .insert(routines)
        .values({
          id: "routine-1",
          name: "Morning Check",
          scheduleType: "cron",
          cronExpression: "0 8 * * *",
          instruction: "Check",
          threadId: "main",
          enabled: true,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      handle.db
        .insert(sentinelPassthroughDomains)
        .values({
          id: "dom-1",
          domain: "example.org",
          description: "Bypass",
          enabled: true,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      const overview = buildSecurityOverview({
        db: handle.db,
        permissions: {
          visit: "allow",
          form: "ask",
          download: "ask",
          upload: "ask",
          credentials: "ask",
        },
        presets: {
          connectorDefault: "partial",
          networkDefault: "partial",
        },
      });

      expect(overview.groups.map((group) => group.id)).toEqual([
        "browser_permissions",
        "permission_presets",
        "connectors",
        "tool_policies",
        "websites",
        "spaces",
        "routines",
        "direct_network",
      ]);
      const byId = new Map(overview.groups.map((group) => [group.id, group]));
      expect(byId.get("browser_permissions")?.count).toBe(5);
      expect(byId.get("permission_presets")?.count).toBe(2);
      expect(
        byId.get("websites")?.items.map((item) => item.name),
      ).toEqual(["a.example", "b.example"]);
      expect(byId.get("tool_policies")?.count).toBe(1);
      expect(byId.get("spaces")?.count).toBe(1);
      expect(byId.get("routines")?.count).toBe(1);
      expect(byId.get("direct_network")?.count).toBe(1);
      expect(
        byId
          .get("connectors")
          ?.items.some(
            (item) =>
              item.id === "mcp:mcp-1" &&
              item.detail === "Connected · 1 tool · All ask",
          ),
      ).toBe(true);
      expect(
        byId
          .get("connectors")
          ?.items.some((item) => item.id === "p-conn" && item.effect === "deny"),
      ).toBe(true);
    } finally {
      handle.close();
    }
  });
});
