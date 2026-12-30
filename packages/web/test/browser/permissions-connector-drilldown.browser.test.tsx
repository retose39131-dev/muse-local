import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  BrowserPermissionEffect,
  ConnectorListResponse,
  McpServerDto,
  PermissionPresetValue,
  PermissionsOverviewResponse,
} from "@muse/shared";
import { PermissionsSettingsPanel } from "../../src/components/settings/permissions-settings-panel";
import { LocaleProvider } from "../../src/lib/i18n";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseEffect(value: unknown): BrowserPermissionEffect | null {
  return value === "allow" || value === "ask" || value === "deny"
    ? value
    : null;
}

function parseJsonBody(raw: BodyInit | null | undefined): Record<string, unknown> | undefined {
  if (typeof raw !== "string" || !raw) return undefined;
  const parsed: unknown = JSON.parse(raw);
  return isRecord(parsed) ? parsed : undefined;
}

function makeMcpServer(
  effect: BrowserPermissionEffect = "ask",
  toolNames: string[] = ["asset", "attr", "block"],
): McpServerDto {
  const tools = toolNames.map((name) => ({
    id: `tool-${name}`,
    serverId: "srv-siyuan",
    name,
    agentToolName: `mcp_siyuan_${name}`,
    description: `Manage ${name} items in SiYuan`,
    inputSchema: { type: "object", properties: {} },
    annotations: null,
    readOnly: false,
    defaultEffect: "ask" as const,
    effect,
    isOverride: effect !== "ask",
    policyId: `pol-${name}`,
    discoveredAt: "2026-12-30T00:00:00.000Z",
  }));
  return {
    id: "srv-siyuan",
    name: "siyuan",
    transport: "http",
    url: "http://127.0.0.1:9999/mcp",
    command: null,
    args: [],
    headerNames: [],
    envNames: [],
    enabled: true,
    status: "connected",
    lastError: null,
    serverName: "siyuan-mcp",
    serverVersion: "1.0.0",
    protocolVersion: "2025-03-26",
    restartCount: 0,
    tools,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
  };
}

function makeGoogleConnectors(): ConnectorListResponse {
  return {
    connectors: [
      {
        id: "google",
        name: "Google Workspace",
        configured: true,
        connected: true,
        needsReauth: false,
        status: "connected",
        accountEmail: "owner@example.com",
        clientIdMasked: "…1234",
        redirectUri: "http://127.0.0.1:8787/api/connectors/google/callback",
        scopes: [],
        accessTokenExpiresAt: null,
        connectedAt: "2026-12-30T00:00:00.000Z",
        lastRefreshAt: null,
        lastError: null,
      },
    ],
    permissions: {
      gmail: { read: "allow", write: "ask" },
      calendar: { read: "allow", write: "ask" },
    },
  };
}

function buildOverview(
  serverState: McpServerDto,
  connectorDefault: PermissionPresetValue = "partial",
): PermissionsOverviewResponse {
  const allow = serverState.tools.filter((t) => t.effect === "allow").length;
  const ask = serverState.tools.filter((t) => t.effect === "ask").length;
  const deny = serverState.tools.filter((t) => t.effect === "deny").length;
  const total = serverState.tools.length;
  const countLabel = `${total} ${total === 1 ? "tool" : "tools"}`;
  let detail: string;
  let effect: BrowserPermissionEffect | null;
  if (allow === total) {
    detail = `Connected · ${countLabel} · All allow`;
    effect = "allow";
  } else if (ask === total) {
    detail = `Connected · ${countLabel} · All ask`;
    effect = "ask";
  } else if (deny === total) {
    detail = `Connected · ${countLabel} · All deny`;
    effect = "deny";
  } else {
    const parts: string[] = [];
    if (allow > 0) parts.push(`${allow} allow`);
    if (ask > 0) parts.push(`${ask} ask`);
    if (deny > 0) parts.push(`${deny} deny`);
    detail = `Connected · ${countLabel} · ${parts.join(" · ")}`;
    effect = null;
  }
  return {
    groups: [
      { id: "browser_permissions", count: 5, items: [] },
      { id: "permission_presets", count: 2, items: [] },
      {
        id: "connectors",
        count: 2,
        items: [
          {
            id: "connector:gmail",
            name: "Gmail",
            detail:
              connectorDefault === "always"
                ? "Preset: Always ask"
                : "Read: Allow · Write: Ask",
            effect: connectorDefault === "always" ? "ask" : null,
            kind: "connector",
            referenceId: "gmail",
            navigateTab: "connectors",
          },
          {
            id: "mcp:srv-siyuan",
            name: "siyuan",
            detail,
            effect,
            kind: "mcp",
            referenceId: "srv-siyuan",
            navigateTab: "connectors",
          },
        ],
      },
      { id: "tool_policies", count: 0, items: [] },
      { id: "websites", count: 0, items: [] },
      { id: "spaces", count: 0, items: [] },
      { id: "routines", count: 0, items: [] },
      { id: "direct_network", count: 0, items: [] },
    ],
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Muse-style Permissions -> Connectors drilldown (real browser)", () => {
  it("shows 1 clean localized MCP row, hides empty tool-policy card, and edits MCP & Google permissions in place", async () => {
    let serverState = makeMcpServer("ask");
    const connectorState = makeGoogleConnectors();
    const calls: Array<{
      method: string;
      url: string;
      body?: Record<string, unknown>;
    }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        const body = parseJsonBody(init?.body);
        calls.push({ method, url, body });

        if (url === "/api/settings/permission-presets") {
          return jsonResponse({
            presets: { connectorDefault: "partial", networkDefault: "partial" },
          });
        }
        if (url === "/api/sentinel/passthrough") {
          return jsonResponse({ passthroughDomains: [] });
        }
        if (url === "/api/settings/permissions-overview") {
          return jsonResponse(buildOverview(serverState));
        }
        if (url === "/api/connectors/mcp" && method === "GET") {
          return jsonResponse({ servers: [serverState] });
        }
        if (url === "/api/connectors/mcp/srv-siyuan/policy" && method === "PUT") {
          const effect = parseEffect(body?.effect);
          if (!effect) return jsonResponse({ error: { message: "bad" } }, 400);
          serverState = makeMcpServer(effect);
          return jsonResponse({ server: serverState });
        }
        if (
          url.startsWith("/api/connectors/mcp/srv-siyuan/tools/") &&
          url.endsWith("/policy") &&
          method === "PUT"
        ) {
          const toolId = url.split("/")[6];
          const effect = parseEffect(body?.effect);
          if (!effect) return jsonResponse({ error: { message: "bad" } }, 400);
          serverState = {
            ...serverState,
            tools: serverState.tools.map((tool) =>
              tool.id === toolId ? { ...tool, effect, isOverride: true } : tool,
            ),
          };
          const updatedTool = serverState.tools.find((t) => t.id === toolId)!;
          return jsonResponse({ server: serverState, tool: updatedTool });
        }
        if (url === "/api/connectors" && method === "GET") {
          return jsonResponse(connectorState);
        }
        if (url === "/api/connectors/google/permissions" && method === "PUT") {
          const gmail = isRecord(body?.gmail) ? body.gmail : undefined;
          const nextRead = parseEffect(gmail?.read);
          const nextWrite = parseEffect(gmail?.write);
          if (nextRead) connectorState.permissions.gmail.read = nextRead;
          if (nextWrite) connectorState.permissions.gmail.write = nextWrite;
          return jsonResponse({ permissions: connectorState.permissions });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const onOpenTab = vi.fn();
    render(
      <LocaleProvider>
        <PermissionsSettingsPanel onOpenTab={onOpenTab} />
      </LocaleProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("permissions-count-connectors").textContent).toBe("2"),
    );

    fireEvent.click(screen.getByTestId("permissions-group-connectors"));
    const list = await screen.findByTestId("permissions-detail-connectors");
    expect(list.textContent).toContain("siyuan");
    expect(list.textContent).toContain("已连接 · 3 个工具 · 全部询问");
    expect(list.textContent).toContain("Gmail");
    expect(list.textContent).toContain("读取：放行 · 写入：询问");
    expect(screen.queryByTestId("permissions-empty-tool_policies")).toBeNull();
    expect(screen.getByTestId("permissions-new-tool-policy")).toBeTruthy();

    // Clicking siyuan drills down in place and shows server status + total tool count.
    fireEvent.click(screen.getByTestId("permissions-open-mcp:srv-siyuan"));
    expect(onOpenTab).not.toHaveBeenCalled();

    const statusBar = await screen.findByTestId("connector-mcp-status");
    expect(statusBar.textContent).toContain("已连接");
    expect(statusBar.textContent).toContain("3 个工具");
    await screen.findByTestId("connector-tool-row-tool-block");

    // Search filters tools and preserves total count in group heading.
    fireEvent.change(screen.getByTestId("connector-tools-search"), {
      target: { value: "block" },
    });
    expect(screen.queryByTestId("connector-tool-row-tool-asset")).toBeNull();
    expect(screen.getByTestId("connector-tool-row-tool-block")).toBeTruthy();
    expect(screen.getByTestId("connector-tools-list").textContent).toContain(
      "显示 1 / 3",
    );
    fireEvent.change(screen.getByTestId("connector-tools-search"), {
      target: { value: "" },
    });

    // Bulk Allow updates all tools in one atomic API call.
    fireEvent.click(screen.getByTestId("connector-bulk-allow"));
    await screen.findByTestId("permissions-notice");
    await waitFor(() =>
      expect(
        screen
          .getByTestId("connector-tool-select-tool-block")
          .hasAttribute("disabled"),
      ).toBe(false),
    );
    expect(
      calls.some(
        (call) =>
          call.method === "PUT" &&
          call.url === "/api/connectors/mcp/srv-siyuan/policy" &&
          call.body?.effect === "allow",
      ),
    ).toBe(true);

    // Individual tool override updates a single tool policy.
    fireEvent.change(screen.getByTestId("connector-tool-select-tool-block"), {
      target: { value: "deny" },
    });
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "PUT" &&
            call.url === "/api/connectors/mcp/srv-siyuan/tools/tool-block/policy" &&
            call.body?.effect === "deny",
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(
        screen
          .getByTestId("connector-tool-select-tool-block")
          .hasAttribute("disabled"),
      ).toBe(false),
    );

    // Back returns to Connectors list with refreshed localized summary.
    fireEvent.click(screen.getByTestId("permissions-connector-detail-back"));
    await waitFor(() =>
      expect(screen.getByTestId("permissions-detail-connectors").textContent).toContain(
        "已连接 · 3 个工具 · 2 项放行 · 1 项拒绝",
      ),
    );

    // Clicking Gmail drills down to clean Read/Write rows in place.
    fireEvent.click(screen.getByTestId("permissions-open-connector:gmail"));
    expect(onOpenTab).not.toHaveBeenCalled();
    const readSelect = await screen.findByTestId("connector-google-select-read");
    fireEvent.change(readSelect, { target: { value: "ask" } });
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "PUT" &&
            call.url === "/api/connectors/google/permissions",
        ),
      ).toBe(true),
    );
  });

  it("uses proper English pluralization ('1 tool' / '3 tools') and shows Always-ask banner only for Google", async () => {
    window.localStorage.setItem("muse.locale", "en");
    const serverState = makeMcpServer("ask", ["only_tool"]);
    const connectorState = makeGoogleConnectors();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/settings/permission-presets") {
          return jsonResponse({
            presets: { connectorDefault: "always", networkDefault: "partial" },
          });
        }
        if (url === "/api/sentinel/passthrough") {
          return jsonResponse({ passthroughDomains: [] });
        }
        if (url === "/api/settings/permissions-overview") {
          return jsonResponse(buildOverview(serverState, "always"));
        }
        if (url === "/api/connectors/mcp") {
          return jsonResponse({ servers: [serverState] });
        }
        if (url === "/api/connectors") {
          return jsonResponse(connectorState);
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <PermissionsSettingsPanel />
      </LocaleProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("permissions-count-connectors").textContent).toBe("2"),
    );
    fireEvent.click(screen.getByTestId("permissions-group-connectors"));
    const list = await screen.findByTestId("permissions-detail-connectors");
    expect(list.textContent).toContain("Connected · 1 tool · All ask");
    expect(list.textContent).not.toContain("tool(s)");

    // MCP drilldown does NOT claim Always-ask overrides explicit MCP tool policies.
    fireEvent.click(screen.getByTestId("permissions-open-mcp:srv-siyuan"));
    const mcpStatus = await screen.findByTestId("connector-mcp-status");
    expect(mcpStatus.textContent).toContain("1 tool");
    expect(mcpStatus.textContent).not.toContain("tool(s)");
    expect(screen.queryByTestId("connector-always-ask-banner")).toBeNull();

    // Google drilldown DOES show the Always-ask preset banner.
    fireEvent.click(screen.getByTestId("permissions-connector-detail-back"));
    fireEvent.click(await screen.findByTestId("permissions-open-connector:gmail"));
    await screen.findByTestId("connector-always-ask-banner");
  });

  it("renders load error with retry instead of fake defaults or 'No tools discovered' when fetch fails", async () => {
    let mcpFails = true;
    let googleFails = true;
    const serverState = makeMcpServer("ask");
    const connectorState = makeGoogleConnectors();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/settings/permission-presets") {
          return jsonResponse({
            presets: { connectorDefault: "partial", networkDefault: "partial" },
          });
        }
        if (url === "/api/sentinel/passthrough") {
          return jsonResponse({ passthroughDomains: [] });
        }
        if (url === "/api/settings/permissions-overview") {
          return jsonResponse(buildOverview(serverState));
        }
        if (url === "/api/connectors/mcp") {
          if (mcpFails) {
            return jsonResponse({ error: { message: "Backend down" } }, 500);
          }
          return jsonResponse({ servers: [serverState] });
        }
        if (url === "/api/connectors") {
          if (googleFails) {
            return jsonResponse({ error: { message: "Backend down" } }, 500);
          }
          return jsonResponse(connectorState);
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <PermissionsSettingsPanel />
      </LocaleProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("permissions-count-connectors").textContent).toBe("2"),
    );
    fireEvent.click(screen.getByTestId("permissions-group-connectors"));

    // MCP fetch failure renders retry state, NOT "No tools discovered yet".
    fireEvent.click(await screen.findByTestId("permissions-open-mcp:srv-siyuan"));
    await screen.findByTestId("connector-detail-load-error");
    expect(screen.queryByTestId("connector-tools-empty")).toBeNull();

    // Retry recovers cleanly.
    mcpFails = false;
    fireEvent.click(screen.getByTestId("connector-detail-retry"));
    await screen.findByTestId("connector-tool-row-tool-asset");

    // Google fetch failure renders retry state, NOT fake Allow/Ask selects.
    fireEvent.click(screen.getByTestId("permissions-connector-detail-back"));
    fireEvent.click(await screen.findByTestId("permissions-open-connector:gmail"));
    await screen.findByTestId("connector-detail-load-error");
    expect(screen.queryByTestId("connector-google-select-read")).toBeNull();

    googleFails = false;
    fireEvent.click(screen.getByTestId("connector-detail-retry"));
    await screen.findByTestId("connector-google-select-read");
  });
});
