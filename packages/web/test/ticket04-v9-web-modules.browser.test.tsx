import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ArtifactDto,
  McpServerDto,
  McpToolDto,
  RoutineDto,
  ThreadDto,
} from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { ArtifactPreviewModal } from "../src/components/artifact-preview";
import { McpConnectorPanel } from "../src/components/connectors/mcp-connector-panel";
import { RoutinesView } from "../src/components/views/routines-view";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function mcpTool(
  overrides: Partial<McpToolDto> & Pick<McpToolDto, "id" | "name">,
): McpToolDto {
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

function mcpServer(overrides: Partial<McpServerDto> = {}): McpServerDto {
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
    tools: [],
    ...overrides,
  };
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

describe("Ticket 04 v9 MCP badge convergence and policy matrix", () => {
  it("renders server and tool status pills through shared Badge primitives and expands the tool policy matrix", async () => {
    const connected = mcpServer({
      tools: [
        mcpTool({ id: "t1", name: "notes_search", effect: "allow" }),
        mcpTool({
          id: "t2",
          name: "notes_save",
          effect: "ask",
          defaultEffect: "allow",
          isOverride: true,
        }),
        mcpTool({
          id: "t3",
          name: "notes_delete",
          effect: "deny",
          defaultEffect: "ask",
          readOnly: false,
        }),
      ],
    });
    const disabled = mcpServer({
      id: "s2",
      name: "Stdio MCP",
      transport: "stdio",
      status: "error",
      enabled: false,
      lastError: "connection refused",
      command: "node",
      args: ["server.mjs"],
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/connectors/mcp") {
          return jsonResponse({ servers: [connected, disabled] });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <McpConnectorPanel />
      </LocaleProvider>,
    );
    const cards = await screen.findAllByTestId("mcp-server-card");
    expect(cards).toHaveLength(2);
    const connectedCard = cards.find(
      (card) => card.getAttribute("data-server-id") === "s1",
    )!;
    const disabledCard = cards.find(
      (card) => card.getAttribute("data-server-id") === "s2",
    )!;

    const transportBadge = within(connectedCard).getByTestId(
      "mcp-server-transport-badge",
    );
    expect(transportBadge.tagName).toBe("SPAN");
    expect(transportBadge.textContent).toBe("http");
    expect(transportBadge.className).toContain("text-caption-2");
    expect(transportBadge.className).toContain("font-mono");

    const statusBadge = within(connectedCard).getByTestId(
      "mcp-server-status-badge",
    );
    expect(statusBadge.textContent).toBe("connected");
    expect(statusBadge.className).toContain("text-caption-2");
    expect(statusBadge.className).toContain("text-text-success");
    expect(statusBadge.className).toContain("border");

    const disabledTransport = within(disabledCard).getByTestId(
      "mcp-server-transport-badge",
    );
    expect(disabledTransport.textContent).toBe("stdio");
    const disabledStatus = within(disabledCard).getByTestId(
      "mcp-server-status-badge",
    );
    expect(disabledStatus.className).toContain("text-text-destructive");
    const disabledBadge = within(disabledCard).getByTestId(
      "mcp-server-disabled-badge",
    );
    expect(disabledBadge.textContent).toBe("Disabled");
    expect(disabledBadge.className).toContain("text-caption-2");

    const toggle = within(connectedCard).getByTestId("mcp-tool-matrix-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const rows = await within(connectedCard).findAllByTestId("mcp-tool-row");
    expect(rows).toHaveLength(3);

    const allowRow = rows.find(
      (row) => row.getAttribute("data-tool-name") === "notes_search",
    )!;
    const allowEffect = within(allowRow).getByTestId("mcp-tool-effect-badge");
    expect(allowEffect.textContent).toBe("Allow");
    expect(allowEffect.className).toContain("text-caption-2");
    expect(allowEffect.className).toContain("text-text-success");
    const readOnlyBadge = within(allowRow).getByTestId(
      "mcp-tool-readonly-badge",
    );
    expect(readOnlyBadge.textContent).toBe("Read-only hint");
    expect(readOnlyBadge.className).toContain("text-caption-2");

    const askRow = rows.find(
      (row) => row.getAttribute("data-tool-name") === "notes_save",
    )!;
    const askEffect = within(askRow).getByTestId("mcp-tool-effect-badge");
    expect(askEffect.textContent).toBe("Ask");
    expect(askEffect.className).toContain("text-text-warning");
    const overrideBadge = within(askRow).getByTestId("mcp-tool-override-badge");
    expect(overrideBadge.textContent).toContain("Overridden");
    expect(overrideBadge.className).toContain("text-caption-2");
    expect(overrideBadge.className).toContain("text-accent");

    const denyRow = rows.find(
      (row) => row.getAttribute("data-tool-name") === "notes_delete",
    )!;
    const denyEffect = within(denyRow).getByTestId("mcp-tool-effect-badge");
    expect(denyEffect.textContent).toBe("Deny");
    expect(denyEffect.className).toContain("text-text-destructive");
  });
});

const THREADS: ThreadDto[] = [
  {
    id: "main",
    kind: "main",
    title: "Main Chat",
    pinned: true,
    titleManuallySet: false,
    archived: false,
    createdAt: "2026-03-01T00:00:00.000Z",
    updatedAt: "2026-03-01T00:00:00.000Z",
  },
];

function makeRoutine(overrides: Partial<RoutineDto> = {}): RoutineDto {
  return {
    id: "r1",
    name: "Morning report",
    scheduleType: "cron",
    cronExpression: "0 8 * * *",
    runAt: null,
    timezone: null,
    instruction: "Summarize important email.",
    threadId: "main",
    enabled: true,
    consecutiveFailures: 1,
    failureThreshold: 3,
    pausedReason: null,
    lastRunId: "run-abcdef123456",
    lastRunAt: "2026-12-27T08:00:00.000Z",
    lastStatus: "completed",
    lastError: null,
    nextRunAt: "2026-12-28T00:00:00.000Z",
    completedAt: null,
    createdAt: "2026-03-15T00:00:00.000Z",
    updatedAt: "2026-03-15T00:00:00.000Z",
    ...overrides,
  };
}

describe("Ticket 04 v9 Routines decomposition", () => {
  it("uses shared form fields and Badges, pauses a routine and expands its run history", async () => {
    let routines: RoutineDto[] = [makeRoutine()];
    const createdBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/routines" && method === "GET") {
          return jsonResponse({ routines });
        }
        if (url === "/api/routines" && method === "POST") {
          const body = JSON.parse(String(init?.body ?? "{}")) as Record<
            string,
            unknown
          >;
          createdBodies.push(body);
          const created = makeRoutine({
            id: "r3",
            name: String(body.name),
            scheduleType: "once",
            cronExpression: null,
            runAt: String(body.runAt),
            nextRunAt: String(body.runAt),
            instruction: String(body.instruction),
            consecutiveFailures: 0,
            lastRunId: null,
            lastRunAt: null,
            lastStatus: null,
          });
          routines = [created, ...routines];
          return jsonResponse({ routine: created }, 201);
        }
        if (url === "/api/routines/r1/pause" && method === "POST") {
          const paused = makeRoutine({
            id: "r1",
            enabled: false,
            pausedReason: "owner",
          });
          routines = routines.map((item) =>
            item.id === "r1" ? paused : item,
          );
          return jsonResponse({ routine: paused });
        }
        if (url.startsWith("/api/threads")) {
          return jsonResponse({ threads: THREADS });
        }
        if (url === "/api/settings/owner") {
          return jsonResponse({
            timezone: "Asia/Shanghai",
            updatedAt: "2026-03-15T00:00:00.000Z",
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <RoutinesView />
      </LocaleProvider>,
    );
    const card = await screen.findByTestId("routine-card");
    expect(
      screen.getByText("Name").closest("label")?.getAttribute("for"),
    ).toBe("routine-name-input");

    const statusBadge = within(card).getByTestId("routine-status");
    expect(statusBadge.textContent).toBe("Active");
    expect(statusBadge.className).toContain("text-caption-2");
    expect(statusBadge.className).toContain("text-text-success");
    expect(statusBadge.className).toContain("border");

    const historyPanel = within(card).getByTestId("routine-history-panel");
    expect((historyPanel as HTMLDetailsElement).open).toBe(false);
    fireEvent.click(within(card).getByTestId("routine-history-toggle"));
    await waitFor(() =>
      expect((historyPanel as HTMLDetailsElement).open).toBe(true),
    );
    const historyItem = within(card).getByTestId("routine-history-item");
    expect(historyItem.getAttribute("data-run-id")).toBe("run-abcdef123456");
    expect(historyItem.textContent).toContain("run-abcd");
    expect(historyItem.textContent).toContain("Completed");
    const historyStatus = within(historyItem).getByTestId(
      "routine-history-status",
    );
    expect(historyStatus.className).toContain("text-caption-2");
    expect(historyStatus.className).toContain("text-text-success");

    fireEvent.click(within(card).getByTestId("routine-pause"));
    await waitFor(() =>
      expect(within(card).getByTestId("routine-status").textContent).toBe(
        "paused by Owner",
      ),
    );
    const pausedBadge = within(card).getByTestId("routine-status");
    expect(pausedBadge.className).toContain("text-caption-2");
    expect(pausedBadge.className).toContain("text-text-warning");

    fireEvent.click(screen.getByTestId("routine-type-once"));
    fireEvent.change(screen.getByTestId("routine-name-input"), {
      target: { value: "Send package reminder" },
    });
    fireEvent.change(screen.getByTestId("routine-run-at-input"), {
      target: { value: "2026-12-28T09:15" },
    });
    fireEvent.change(screen.getByTestId("routine-instruction-input"), {
      target: { value: "Remind me to mail the package." },
    });
    fireEvent.click(screen.getByTestId("routine-submit"));
    await waitFor(() => expect(createdBodies).toHaveLength(1));
    expect(createdBodies[0]).toMatchObject({
      name: "Send package reminder",
      scheduleType: "once",
      instruction: "Remind me to mail the package.",
    });
    await waitFor(() =>
      expect(screen.getAllByTestId("routine-card")).toHaveLength(2),
    );
    const createdCard = screen
      .getAllByTestId("routine-card")
      .find((item) => item.getAttribute("data-routine-id") === "r3")!;
    expect(createdCard.getAttribute("data-schedule-type")).toBe("once");
    fireEvent.click(within(createdCard).getByTestId("routine-history-toggle"));
    await waitFor(() =>
      expect(within(createdCard).getByTestId("routine-history-empty").textContent).toBe(
        "No runs recorded yet.",
      ),
    );
  });
});

function artifact(overrides: Partial<ArtifactDto>): ArtifactDto {
  return {
    id: "art-md",
    title: "Weekly Report",
    fileName: "weekly.md",
    kind: "markdown",
    mimeType: "text/markdown",
    size: 128,
    threadId: "main",
    runId: "run-1",
    createdAt: "2026-12-27T08:00:00.000Z",
    ...overrides,
  };
}

describe("Ticket 04 v9 artifact preview single Markdown renderer and CSV preview", () => {
  it("renders Markdown artifacts through shared MarkdownContent and renders CSV rows as a table", async () => {
    const markdown =
      "# Weekly Report\n\n**Important** summary with `inline code`\n\n- First item\n- Second item";
    const csv =
      'name,note,amount\nAlice,"Hello, world",12\nBob,"She said ""hi""",34';
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/artifacts/art-md/content") {
          return new Response(markdown, {
            status: 200,
            headers: { "content-type": "text/markdown" },
          });
        }
        if (url === "/api/artifacts/art-csv/content") {
          return new Response(csv, {
            status: 200,
            headers: { "content-type": "text/csv" },
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const markdownView = render(
      <LocaleProvider>
        <ArtifactPreviewModal
          artifact={artifact({})}
          onClose={() => undefined}
        />
      </LocaleProvider>,
    );
    const markdownWrap = await screen.findByTestId("artifact-preview-markdown");
    const content = within(markdownWrap).getByTestId("markdown-content");
    expect(content.querySelector("h1")?.textContent).toBe("Weekly Report");
    expect(content.querySelector("strong")?.textContent).toBe("Important");
    expect(content.querySelector("code")?.textContent).toBe("inline code");
    expect(within(content).getByText("First item")).toBeTruthy();
    expect(within(content).getByText("Second item")).toBeTruthy();
    markdownView.unmount();

    render(
      <LocaleProvider>
        <ArtifactPreviewModal
          artifact={artifact({
            id: "art-csv",
            title: "Expense Report",
            fileName: "expenses.csv",
            kind: "csv",
            mimeType: "text/csv",
          })}
          onClose={() => undefined}
        />
      </LocaleProvider>,
    );
    const table = await screen.findByTestId("artifact-preview-csv-table");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((node) => node.textContent),
    ).toEqual(["name", "note", "amount"]);
    expect(
      within(table)
        .getAllByRole("cell")
        .map((node) => node.textContent),
    ).toEqual(["Alice", "Hello, world", "12", "Bob", 'She said "hi"', "34"]);
  });
});
