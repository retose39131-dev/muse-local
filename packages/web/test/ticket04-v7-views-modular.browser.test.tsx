import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ApprovalDto,
  AuditLogEntryDto,
  ConnectorListResponse,
  McpServerDto,
  PolicyDto,
} from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { PermissionsSettingsPanel } from "../src/components/settings/permissions-settings-panel";
import { SettingsModal } from "../src/components/settings/settings-modal";
import { ConnectorsView } from "../src/components/views/connectors-view";
import { SentinelView } from "../src/components/views/sentinel-view";

const NOW = "2026-12-18T10:00:00.000Z";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

type Route = (url: string, init: RequestInit) => Response | undefined;

function stubFetch(route: Route) {
  const calls: Array<{ method: string; url: string; body?: string }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      const method = init.method ?? "GET";
      const body = typeof init.body === "string" ? init.body : undefined;
      calls.push({ method, url, ...(body === undefined ? {} : { body }) });
      return (
        route(url, { ...init, method }) ??
        jsonResponse({ error: { message: "not found" } }, 404)
      );
    }),
  );
  return calls;
}

function renderLocale(node: React.ReactNode) {
  return render(<LocaleProvider>{node}</LocaleProvider>);
}

beforeEach(() => {
  window.localStorage.setItem("muse.locale", "en");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

const POLICY_TOOL: PolicyDto = {
  id: "p-tool",
  name: "Tool write",
  effect: "allow",
  target: "custom_write",
  connector: null,
  action: null,
  host: null,
  method: null,
  path: "docs/a.md",
  description: null,
  enabled: true,
  priority: 10,
  createdAt: NOW,
  updatedAt: NOW,
};

const POLICY_SITE: PolicyDto = {
  ...POLICY_TOOL,
  id: "p-site",
  name: "Allow site",
  target: null,
  path: null,
  host: "example.com",
};

function permissionsOverview() {
  return {
    groups: [
      {
        id: "connectors",
        count: 1,
        items: [
          {
            id: "gmail:read",
            name: "gmail (read)",
            detail: "Default permission",
            effect: "allow",
            kind: "connector",
            referenceId: "gmail:read",
          },
        ],
      },
      {
        id: "tool_policies",
        count: 1,
        items: [
          {
            id: "p-tool",
            name: "Tool write",
            detail: "target=custom_write · path=docs/a.md",
            effect: "allow",
            kind: "tool_policy",
            referenceId: "p-tool",
            editable: true,
          },
        ],
      },
      {
        id: "websites",
        count: 1,
        items: [
          {
            id: "p-site",
            name: "example.com",
            detail: "Allow site",
            effect: "allow",
            kind: "website_policy",
            referenceId: "p-site",
            editable: true,
          },
        ],
      },
      {
        id: "spaces",
        count: 1,
        items: [
          {
            id: "space-1",
            name: "Quarterly report",
            detail: "report.html",
            effect: null,
            kind: "space",
            referenceId: "space-1",
          },
        ],
      },
      {
        id: "routines",
        count: 1,
        items: [
          {
            id: "r1",
            name: "Morning report",
            detail: "0 9 * * *",
            effect: null,
            kind: "routine",
            referenceId: "r1",
          },
        ],
      },
      {
        id: "direct_network",
        count: 1,
        items: [
          {
            id: "d1",
            name: "direct.example.com",
            detail: "Local gateway",
            effect: "allow",
            kind: "direct_network",
            referenceId: "d1",
          },
        ],
      },
    ],
  };
}

function approvalFixture(overrides: Partial<ApprovalDto> = {}): ApprovalDto {
  return {
    id: "approval-pending",
    runId: "run-42",
    threadId: "main",
    toolCallId: "call-1",
    toolName: "gmail_send_email",
    actionKind: "connector",
    target: "gmail",
    method: "send_email",
    path: null,
    params: { to: "friend@example.com" },
    editedParams: null,
    status: "pending",
    decisionKind: "pending",
    decision: "pending",
    decisionScope: "once",
    riskLevel: "normal",
    riskCategory: null,
    canAlwaysAllow: true,
    site: null,
    feedback: null,
    remember: false,
    policyId: null,
    policyRevoked: false,
    humanTitle: "Send email with Muse",
    humanDescription: "Phoenix wants to send an email.",
    iconKind: "gmail",
    createdAt: NOW,
    expiresAt: "2026-12-19T10:00:00.000Z",
    decidedAt: null,
    ...overrides,
  };
}

function auditEntry(overrides: Partial<AuditLogEntryDto> = {}): AuditLogEntryDto {
  return {
    id: 1,
    threadId: "main",
    runId: "run-42",
    toolCallId: null,
    toolName: "memory_save",
    actionKind: "tool",
    target: "memory",
    method: "memory_save",
    path: null,
    params: {},
    decision: "allow",
    source: "default",
    policyId: null,
    policyName: null,
    approvalId: null,
    approvalStatus: null,
    approvalFeedback: null,
    reason: "Default: Built-in memory tools are allowed",
    reasonCode: null,
    reasonParams: null,
    createdAt: NOW,
    ...overrides,
  };
}

const CONNECTOR_RESPONSE: ConnectorListResponse = {
  connectors: [
    {
      id: "google",
      name: "Google Workspace",
      configured: false,
      connected: false,
      needsReauth: false,
      status: "disconnected",
      clientIdMasked: null,
      redirectUri: "http://localhost/api/connectors/google/callback",
      accountEmail: null,
      scopes: [],
      connectedAt: null,
      accessTokenExpiresAt: null,
      lastRefreshAt: null,
      lastError: null,
    },
  ],
  permissions: {
    gmail: { read: "allow", write: "ask" },
    calendar: { read: "allow", write: "ask" },
  },
};

function mcpServer(id: string, name: string): McpServerDto {
  return {
    id,
    name,
    transport: "http",
    url: "https://mcp.example.com/mcp",
    command: null,
    args: [],
    headerNames: [],
    envNames: [],
    enabled: true,
    status: "connected",
    lastError: null,
    serverName: name,
    serverVersion: "1.0",
    protocolVersion: "2025-03-26",
    restartCount: 0,
    createdAt: NOW,
    updatedAt: NOW,
    tools: [],
  };
}

describe("Ticket 04 v7 permissions modular view in a real browser", () => {
  it("renders presets, drills into details and opens a prefilled policy editor", async () => {
    let overviewCalls = 0;
    stubFetch((url, init) => {
      const method = init.method ?? "GET";
      if (url === "/api/settings/permission-presets") {
        return jsonResponse({
          presets: { connectorDefault: "partial", networkDefault: "partial" },
        });
      }
      if (url === "/api/sentinel/passthrough") {
        return jsonResponse({ passthroughDomains: [] });
      }
      if (url === "/api/settings/permissions-overview") {
        overviewCalls += 1;
        return jsonResponse(permissionsOverview());
      }
      if (url === "/api/sentinel/policies" && method === "GET") {
        return jsonResponse({ policies: [POLICY_TOOL, POLICY_SITE] });
      }
      if (url.startsWith("/api/sentinel/audit")) {
        return jsonResponse({ entries: [], total: 0 });
      }
      if (url.startsWith("/api/approvals")) {
        return jsonResponse({ approvals: [] });
      }
      return undefined;
    });

    renderLocale(
      <PermissionsSettingsPanel
        onOpenTab={() => undefined}
        onOpenLibrary={() => undefined}
      />,
    );

    await screen.findByTestId("permissions-overview");
    expect(screen.getByTestId("connector-default-partial").getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(screen.getByTestId("network-default-partial").getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(screen.getAllByTestId(/^permissions-group-/)).toHaveLength(5);
    await waitFor(() =>
      expect(screen.getByTestId("permissions-count-connectors").textContent).toBe("2"),
    );

    fireEvent.click(screen.getByTestId("permissions-group-connectors"));
    expect(screen.getByTestId("permissions-detail-title").textContent).toBe("Connectors");
    expect(screen.getByTestId("permissions-detail-connectors").textContent).toContain(
      "gmail (read)",
    );
    expect(screen.getByTestId("permissions-detail-tool-policies").textContent).toContain(
      "Tool write",
    );

    fireEvent.click(screen.getByTestId("permissions-new-tool-policy"));
    await screen.findByTestId("permissions-policy-editor");
    await waitFor(() =>
      expect((screen.getByTestId("policy-name-input") as HTMLInputElement).value).toBe(""),
    );
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("policy-name-input")));
    fireEvent.click(screen.getByTestId("permissions-editor-back"));
    await waitFor(() => expect(screen.queryByTestId("permissions-policy-editor")).toBeNull());
    expect(screen.getByTestId("permissions-detail-connectors")).toBeTruthy();
    await waitFor(() => expect(overviewCalls).toBeGreaterThan(1));

    fireEvent.click(screen.getByTestId("permissions-detail-back"));
    fireEvent.click(screen.getByTestId("permissions-group-websites"));
    expect(screen.getByTestId("permissions-detail-websites").textContent).toContain(
      "example.com",
    );
    fireEvent.click(screen.getByTestId("permissions-edit-p-site"));
    await screen.findByTestId("permissions-policy-editor");
    await waitFor(() =>
      expect(
        (screen.getByTestId("policy-name-input") as HTMLInputElement).value,
      ).toBe("Allow site"),
    );
    expect((screen.getByTestId("policy-host-input") as HTMLInputElement).value).toBe(
      "example.com",
    );
  });

  it("opens the policy editor modal from the settings sheet and returns to the detail page", async () => {
    stubFetch((url, init) => {
      const method = init.method ?? "GET";
      if (url === "/api/settings/permission-presets") {
        return jsonResponse({
          presets: { connectorDefault: "partial", networkDefault: "partial" },
        });
      }
      if (url === "/api/sentinel/passthrough") {
        return jsonResponse({ passthroughDomains: [] });
      }
      if (url === "/api/settings/permissions-overview") {
        return jsonResponse(permissionsOverview());
      }
      if (url === "/api/sentinel/policies" && method === "GET") {
        return jsonResponse({ policies: [POLICY_TOOL] });
      }
      if (url.startsWith("/api/sentinel/audit")) {
        return jsonResponse({ entries: [], total: 0 });
      }
      if (url.startsWith("/api/approvals")) {
        return jsonResponse({ approvals: [] });
      }
      return undefined;
    });

    renderLocale(
      <SettingsModal
        onClose={() => undefined}
        theme="light"
        onSetTheme={() => undefined}
        accent="blue"
        onSetAccent={() => undefined}
        initialTab="permissions"
        onSignOut={() => undefined}
      />,
    );
    await screen.findByTestId("permissions-overview");
    fireEvent.click(screen.getByTestId("permissions-group-connectors"));
    fireEvent.click(await screen.findByTestId("permissions-new-tool-policy"));
    await screen.findByTestId("permissions-policy-editor");
    expect(screen.getByTestId("permissions-policy-editor").getAttribute("role")).not.toBe("dialog");
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId("policy-name-input")),
    );
    fireEvent.click(screen.getByTestId("permissions-editor-back"));
    await waitFor(() =>
      expect(screen.queryByTestId("permissions-policy-editor")).toBeNull(),
    );
    expect(screen.getByTestId("permissions-detail-connectors")).toBeTruthy();
  });
});

describe("Ticket 04 v7 connectors directory modular view in a real browser", () => {
  it("filters, switches tabs and expands the data-driven integration directory", async () => {
    stubFetch((url) => {
      if (url === "/api/connectors") return jsonResponse(CONNECTOR_RESPONSE);
      if (url === "/api/connectors/mcp") {
        return jsonResponse({
          servers: [mcpServer("s1", "Notes MCP"), mcpServer("s2", "Search MCP")],
        });
      }
      return undefined;
    });

    renderLocale(<ConnectorsView />);
    await screen.findByTestId("connector-featured-gmail");
    expect(screen.getByTestId("connector-featured-calendar")).toBeTruthy();
    expect(screen.queryByTestId("connector-featured-mcp")).toBeNull();
    expect(screen.getAllByTestId("connector-catalog-row")).toHaveLength(1);
    expect(screen.getByTestId("connector-catalog-row").textContent).toContain(
      "Google Workspace",
    );
    expect(screen.queryByTestId("connector-view-all")).toBeNull();

    fireEvent.change(screen.getByTestId("connector-search"), {
      target: { value: "Notes" },
    });
    expect(screen.queryAllByTestId("connector-catalog-row")).toHaveLength(0);
    fireEvent.change(screen.getByTestId("connector-search"), {
      target: { value: "" },
    });

    fireEvent.click(screen.getByTestId("connectors-tab-connected"));
    expect(screen.getByTestId("connector-featured-mcp")).toBeTruthy();
    expect(screen.getAllByTestId("connector-catalog-row")).toHaveLength(1);
    expect(screen.getByTestId("connector-view-all").textContent).toContain("View all");
    fireEvent.click(screen.getByTestId("connector-view-all"));
    expect(screen.getAllByTestId("connector-catalog-row")).toHaveLength(2);
  });
});

describe("Ticket 04 v7 sentinel modular views in a real browser", () => {
  it("renders pending approvals and audit entries and applies filters", async () => {
    const calls = stubFetch((url, init) => {
      const method = init.method ?? "GET";
      if (url === "/api/sentinel/policies" && method === "GET") {
        return jsonResponse({ policies: [POLICY_TOOL] });
      }
      if (url.startsWith("/api/sentinel/audit")) {
        return jsonResponse({
          entries: [
            auditEntry(),
            auditEntry({
              id: 2,
              decision: "deny",
              source: "rule",
              target: "blocked.example.com",
              actionKind: "http",
              method: "GET",
              reason: 'Deny rule "blocked" matched',
            }),
          ],
          total: 2,
        });
      }
      if (url.startsWith("/api/approvals")) {
        return jsonResponse({ approvals: [approvalFixture()] });
      }
      return undefined;
    });

    renderLocale(<SentinelView />);
    await screen.findByTestId("sentinel-pending-approvals");
    expect(
      screen.getByTestId("approval-card").getAttribute("data-approval-id"),
    ).toBe("approval-pending");
    expect(screen.getByTestId("policy-list").textContent).toContain("Tool write");

    await waitFor(() => expect(screen.getAllByTestId("audit-entry")).toHaveLength(2));
    const entries = screen.getAllByTestId("audit-entry");
    expect(entries[0]?.getAttribute("data-decision")).toBe("allow");
    expect(entries[0]?.getAttribute("data-run-id")).toBe("run-42");
    expect(entries[1]?.getAttribute("data-decision")).toBe("deny");
    expect(entries[1]?.getAttribute("data-target")).toBe("blocked.example.com");

    fireEvent.change(screen.getByTestId("audit-filter-decision"), {
      target: { value: "deny" },
    });
    fireEvent.click(screen.getByTestId("audit-apply-filters"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.url.startsWith("/api/sentinel/audit") &&
            call.url.includes("decision=deny"),
        ),
      ).toBe(true),
    );
  });
});
