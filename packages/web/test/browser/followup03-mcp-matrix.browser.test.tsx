import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { McpServerDto, McpToolDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { McpConnectorPanel } from "../../src/components/connectors/mcp-connector-panel";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const LONG_DESCRIPTION = Array.from(
  { length: 28 },
  (_, index) =>
    `Sentence ${index + 1}: inspect, search and update structured notes with full details and context.`,
).join(" ");

function mcpTool(overrides: Partial<McpToolDto> & Pick<McpToolDto, "id" | "name">): McpToolDto {
  return {
    id: overrides.id,
    serverId: "s1",
    name: overrides.name,
    agentToolName: `mcp_s1_${overrides.name}`,
    description: "Short description.",
    inputSchema: { type: "object", properties: { query: { type: "string" } } },
    annotations: null,
    readOnly: true,
    defaultEffect: "allow",
    effect: "allow",
    policyId: null,
    isOverride: false,
    discoveredAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function mcpServer(): McpServerDto {
  return {
    id: "s1",
    name: "Notes MCP",
    transport: "http",
    url: "https://mcp.example.com/mcp",
    command: null,
    args: [],
    headerNames: [],
    envNames: [],
    enabled: true,
    status: "connected",
    lastError: null,
    serverName: "notes",
    serverVersion: "1.0",
    protocolVersion: "2025-03-26",
    restartCount: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    tools: [
      mcpTool({
        id: "t1",
        name: "notes_search",
        description: LONG_DESCRIPTION,
        effect: "ask",
        defaultEffect: "allow",
        isOverride: true,
      }),
      mcpTool({ id: "t2", name: "notes_ping", description: "Quick ping." }),
      mcpTool({
        id: "t3",
        name: "notes_delete",
        description: "Delete a note.",
        effect: "deny",
        defaultEffect: "ask",
        readOnly: false,
      }),
    ],
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Followup v4 Ticket 03 MCP tool policy matrix", () => {
  it("starts collapsed, expands and collapses with policy summary, and clamps long tool descriptions", async () => {
    window.localStorage.setItem("muse.locale", "en");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/connectors/mcp") {
          return jsonResponse({ servers: [mcpServer()] });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <div style={{ width: 820 }}>
          <McpConnectorPanel />
        </div>
      </LocaleProvider>,
    );

    const toggle = await screen.findByTestId("mcp-tool-matrix-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("mcp-tool-row")).toBeNull();
    expect(toggle.textContent).toContain("3 tool(s)");
    expect(toggle.textContent).toContain("1 overridden");
    expect(toggle.textContent).toContain("Allow 1");
    expect(toggle.textContent).toContain("Ask 1");
    expect(toggle.textContent).toContain("Deny 1");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const rows = await screen.findAllByTestId("mcp-tool-row");
    expect(rows).toHaveLength(3);
    expect(screen.getAllByTestId("mcp-tool-policy")).toHaveLength(3);
    expect(screen.getAllByTestId("mcp-tool-schema")).toHaveLength(3);

    const longRow = rows.find(
      (row) => row.getAttribute("data-tool-name") === "notes_search",
    )!;
    const description = within(longRow).getByTestId("mcp-tool-description");
    const descriptionToggle = await within(longRow).findByTestId(
      "mcp-tool-description-toggle",
    );
    await waitFor(() =>
      expect(description.scrollHeight).toBeGreaterThan(description.clientHeight),
    );
    const collapsedHeight = description.getBoundingClientRect().height;
    expect(collapsedHeight).toBeLessThanOrEqual(42);
    expect(descriptionToggle.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(descriptionToggle);
    expect(descriptionToggle.getAttribute("aria-expanded")).toBe("true");
    await waitFor(() =>
      expect(description.getBoundingClientRect().height).toBeGreaterThan(
        collapsedHeight + 5,
      ),
    );

    fireEvent.click(descriptionToggle);
    expect(descriptionToggle.getAttribute("aria-expanded")).toBe("false");
    await waitFor(() =>
      expect(description.getBoundingClientRect().height).toBeLessThanOrEqual(42),
    );

    const shortRow = rows.find(
      (row) => row.getAttribute("data-tool-name") === "notes_ping",
    )!;
    expect(
      within(shortRow).queryByTestId("mcp-tool-description-toggle"),
    ).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("mcp-tool-row")).toBeNull();
  });
});
