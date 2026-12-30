import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ArtifactDto,
  ConnectorListResponse,
  DataExportResponse,
  McpServerDto,
  ThreadDto,
  UsageOverviewResponse,
} from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { ModalDialog } from "../src/components/ui/modal-dialog";
import { CommandPalette } from "../src/components/command-palette";
import { ShortcutsModal } from "../src/components/shortcuts-modal";
import { SettingsModal } from "../src/components/settings/settings-modal";
import {
  DevicesPanel,
  HelpPanel,
  LegalPanel,
  WalletPanel,
} from "../src/components/settings/info-panels";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

type Route = (url: string, init: RequestInit) => Response | Promise<Response> | undefined;

function stubFetch(route: Route) {
  const calls: Array<{ method: string; url: string; body?: string }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({
        method,
        url,
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      const response = await route(url, { ...(init ?? {}), method });
      return response ?? jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return calls;
}

function renderLocale(node: React.ReactNode) {
  return render(<LocaleProvider>{node}</LocaleProvider>);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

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
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    tools: [],
  };
}

const USAGE_OVERVIEW: UsageOverviewResponse = {
  budget: {
    maxStepsPerRun: 16,
    maxCostPerRunUsd: 5,
    dailyBudgetUsd: 25,
    monthlyBudgetUsd: 200,
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  totals: {
    inputTokens: 1000,
    outputTokens: 500,
    costUsd: 1.25,
    calls: 4,
  },
  today: {
    date: "2026-03-15",
    inputTokens: 100,
    outputTokens: 50,
    costUsd: 0.25,
    calls: 1,
    limitUsd: 25,
    ratio: 0.01,
    exceeded: false,
  },
  month: {
    month: "2026-03",
    inputTokens: 1000,
    outputTokens: 500,
    costUsd: 12.5,
    calls: 4,
    limitUsd: 200,
    ratio: 0.0625,
    exceeded: false,
  },
  byDay: [],
  byModel: [],
  byRole: [],
  byThread: [],
  byRoutine: [],
};

const EXPORT_BUNDLE: DataExportResponse = {
  schemaVersion: 1,
  exportedAt: "2026-03-15T10:00:00.000Z",
  service: "muse-control",
  version: "test",
  owner: { id: 1, createdAt: "2026-01-01T00:00:00.000Z" },
  threads: [],
  messages: [],
  memories: [],
  goals: [],
  ideas: [],
  feed: [],
  routines: [],
  artifacts: [],
  systemFiles: [],
  settings: {
    assistant: {
      name: "Phoenix",
      locale: "zh-CN",
      avatar: { kind: "preset", preset: "phoenix", url: null },
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    models: {
      providers: [],
      routes: {
        reasoning: { role: "reasoning", provider: null, model: null, configured: false },
        vision: { role: "vision", provider: null, model: null, configured: false },
        memory: { role: "memory", provider: null, model: null, configured: false },
      },
    },
    owner: { timezone: "Asia/Shanghai", updatedAt: "2026-01-01T00:00:00.000Z" },
    memory: { autoExtract: true, embedding: { provider: null, model: null, configured: false } },
    notifications: {
      enabled: true,
      webPushEnabled: true,
      webhookEnabled: true,
      events: {
        approvalCreated: true,
        waitingTakeover: true,
        budgetExceeded: true,
        runCompleted: true,
        routinePaused: true,
      },
      quietHoursEnabled: false,
      quietStart: "23:00",
      quietEnd: "08:00",
      dedupWindowMinutes: 5,
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    browserPermissions: {
      visit: "allow",
      form: "ask",
      download: "allow",
      upload: "ask",
      credentials: "ask",
    },
    permissionPresets: { connectorDefault: "partial", networkDefault: "partial" },
    search: {
      provider: "duckduckgo",
      searxngUrl: null,
      endpoint: null,
      configured: true,
      hasApiKey: false,
      apiKeyMasked: null,
      keys: {
        tavily: { configured: false, apiKeyMasked: null },
        brave: { configured: false, apiKeyMasked: null },
      },
    },
    policies: [],
    passthroughDomains: [],
  },
};

const THREADS: ThreadDto[] = [
  {
    id: "main",
    kind: "main",
    title: "主聊天",
    pinned: false,
    titleManuallySet: false,
    archived: false,
    lastReadAt: null,
    unreadCount: 0,
    createdAt: "2026-03-01T00:00:00.000Z",
    updatedAt: "2026-03-01T00:00:00.000Z",
    preview: "旧会话摘要",
  },
  {
    id: "side-1",
    kind: "side",
    title: "最新旁聊",
    pinned: false,
    titleManuallySet: false,
    archived: false,
    lastReadAt: null,
    unreadCount: 0,
    createdAt: "2026-03-10T00:00:00.000Z",
    updatedAt: "2026-03-15T00:00:00.000Z",
    preview: "最新的对话摘要内容",
  },
];

const ARTIFACT: ArtifactDto = {
  id: "a1",
  title: "Report",
  fileName: "report.md",
  kind: "markdown",
  mimeType: "text/markdown",
  size: 42,
  threadId: "main",
  runId: "run-1",
  createdAt: "2026-03-01T00:00:00.000Z",
};

function settingsModal(
  tab: "data" | "connectors" | "devices" | "wallet" | "help" | "legal" | "general" = "data",
) {
  return renderLocale(
    <SettingsModal
      onClose={() => undefined}
      theme="light"
      onSetTheme={() => undefined}
      accent="blue"
      onSetAccent={() => undefined}
      initialTab={tab}
      onSignOut={() => undefined}
    />,
  );
}

describe("Ticket 34 ModalDialog focus trap and restoration", () => {
  it("traps Tab focus inside the dialog and restores the trigger on close", () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" data-testid="open" onClick={() => setOpen(true)}>
            Open
          </button>
          {open ? (
            <ModalDialog title="焦点测试" onClose={() => setOpen(false)} testId="focus-modal">
              <button type="button" data-testid="first">
                First
              </button>
              <button type="button" data-testid="last" onClick={() => setOpen(false)}>
                Last
              </button>
            </ModalDialog>
          ) : null}
        </div>
      );
    }
    render(<Harness />);
    const trigger = screen.getByTestId("open");
    trigger.focus();
    fireEvent.click(trigger);
    expect(document.activeElement).toBe(screen.getByTestId("first"));
    const last = screen.getByTestId("last");
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByTestId("first"));
    fireEvent.keyDown(screen.getByTestId("first"), { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
    fireEvent.click(last);
    expect(document.activeElement).toBe(trigger);
  });

  it("keeps Escape scoped to the topmost nested dialog", () => {
    const closeOuter = vi.fn();
    const closeInner = vi.fn();
    const globalKeydown = vi.fn();
    window.addEventListener("keydown", globalKeydown);
    try {
      render(
        <ModalDialog title="Outer" onClose={closeOuter} testId="outer-modal">
          <button type="button" data-testid="outer-button">
            Outer action
          </button>
          <ModalDialog title="Inner" onClose={closeInner} testId="inner-modal">
            <button type="button" data-testid="inner-button">
              Inner action
            </button>
          </ModalDialog>
        </ModalDialog>,
      );
      fireEvent.keyDown(screen.getByTestId("inner-modal"), { key: "Escape" });
      expect(closeInner).toHaveBeenCalledTimes(1);
      expect(closeOuter).not.toHaveBeenCalled();
      expect(globalKeydown).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", globalKeydown);
    }
  });
});

describe("Ticket 34 Settings data controls", () => {
  it("renders the four-card structure, exports all data and guards Reset Muse", async () => {
    const createObjectUrl = vi.fn(() => "blob:mock");
    const revokeObjectUrl = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createObjectUrl, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectUrl, configurable: true });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const calls = stubFetch((url, init) => {
      if (url === "/api/data/export") return jsonResponse(EXPORT_BUNDLE);
      if (url === "/api/data/reset" && init.method === "POST") {
        return jsonResponse({
          reset: true,
          resetAt: "2026-03-15T10:00:00.000Z",
          sandboxReset: true,
          preserved: { owner: true, masterKey: true },
        });
      }
      if (url === "/api/memories") return jsonResponse({ memories: [] });
      if (url === "/api/settings/memory") {
        return jsonResponse({
          autoExtract: true,
          embedding: { provider: null, model: null, configured: false },
        });
      }
      if (url === "/api/settings/models") {
        return jsonResponse({ providers: [], routes: {} });
      }
      return undefined;
    });

    settingsModal("data");
    expect(screen.getByTestId("data-privacy-card")).toBeTruthy();
    expect(screen.getByTestId("data-auto-extract-card")).toBeTruthy();
    expect(screen.getByTestId("data-memory-card")).toBeTruthy();
    expect(screen.getByTestId("data-export-card")).toBeTruthy();
    expect(screen.getByTestId("data-reset-card")).toBeTruthy();
    expect(screen.queryByTestId("memory-create-form")).toBeNull();
    expect(screen.queryByTestId("data-reset-confirmation")).toBeNull();

    fireEvent.click(screen.getByTestId("data-memory-open"));
    fireEvent.click(screen.getByTestId("memory-manage-open"));
    await waitFor(() => expect(screen.getByTestId("memory-create-form")).toBeTruthy());
    fireEvent.click(screen.getByTestId("memory-manager-close"));
    fireEvent.click(screen.getByTestId("data-subpage-back"));

    fireEvent.click(screen.getByTestId("data-export-all"));
    await waitFor(() =>
      expect(screen.getByTestId("data-controls-notice").textContent).toContain("已导出"),
    );
    expect(calls.some((call) => call.url === "/api/data/export")).toBe(true);
    expect(createObjectUrl).toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("data-reset-open"));
    const resetButton = screen.getByTestId("data-reset-submit") as HTMLButtonElement;
    expect(resetButton.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("data-reset-confirmation"), {
      target: { value: "nope" },
    });
    expect(resetButton.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("data-reset-confirmation"), {
      target: { value: "RESET" },
    });
    expect(resetButton.disabled).toBe(false);
    fireEvent.click(resetButton);
    await waitFor(() => expect(calls.some((call) => call.url === "/api/data/reset")).toBe(true));
    expect(calls.find((call) => call.url === "/api/data/reset")?.body).toBe(
      JSON.stringify({ confirmation: "RESET" }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("data-controls-notice").textContent).toContain("已重置"),
    );
  });
});

describe("Ticket 34 Memory palette routing", () => {
  it("opens the Memory manager dialog directly when routed from the palette", async () => {
    stubFetch((url) => {
      if (url === "/api/memories") return jsonResponse({ memories: [] });
      if (url === "/api/settings/memory") {
        return jsonResponse({
          autoExtract: true,
          embedding: { provider: null, model: null, configured: false },
        });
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
        initialTab="data"
        openMemoryManager
        onOpenMemoryManagerHandled={() => undefined}
        onSignOut={() => undefined}
      />,
    );
    await waitFor(() => expect(screen.getByTestId("memory-manager-dialog")).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId("memory-create-form")).toBeTruthy());
  });
});

describe("Ticket 34 unified Connectors catalog", () => {
  it("filters and expands all data-driven integrations and edits MCP servers", async () => {
    let mcpServers = [mcpServer("s1", "Notes MCP"), mcpServer("s2", "Search MCP")];
    const calls = stubFetch((url, init) => {
      if (url === "/api/connectors") return jsonResponse(CONNECTOR_RESPONSE);
      if (url === "/api/connectors/mcp") return jsonResponse({ servers: mcpServers });
      if (url === "/api/connectors/mcp/s1" && init.method === "PUT") {
        const updated = { ...mcpServers[0]!, name: "Renamed MCP" };
        mcpServers = [updated, mcpServers[1]!];
        return jsonResponse({ server: updated });
      }
      return undefined;
    });
    settingsModal("connectors");
    await waitFor(() => expect(screen.getByTestId("connector-featured-gmail")).toBeTruthy());
    expect(screen.getAllByTestId("connectors-view")).toHaveLength(1);
    expect(screen.getByTestId("connector-featured-calendar")).toBeTruthy();
    // Two MCP servers are connected, so the MCP integration moves to the Connected tab.
    expect(screen.queryByTestId("connector-featured-mcp")).toBeNull();
    expect(screen.getAllByTestId("connector-catalog-row")).toHaveLength(1);
    expect(screen.queryByTestId("connector-view-all")).toBeNull();
    fireEvent.change(screen.getByTestId("connector-search"), { target: { value: "Notes" } });
    expect(screen.queryAllByTestId("connector-catalog-row")).toHaveLength(0);
    fireEvent.change(screen.getByTestId("connector-search"), { target: { value: "" } });

    fireEvent.click(screen.getByTestId("connectors-tab-connected"));
    expect(screen.getByTestId("connector-featured-mcp")).toBeTruthy();
    expect(screen.getAllByTestId("connector-catalog-row")).toHaveLength(1);
    expect(screen.getByTestId("connector-view-all").textContent).toContain("查看全部");
    fireEvent.click(screen.getByTestId("connector-view-all"));
    expect(screen.getAllByTestId("connector-catalog-row")).toHaveLength(2);

    fireEvent.click(screen.getByTestId("connectors-tab-available"));
    await waitFor(() => expect(screen.getByTestId("connector-featured-gmail")).toBeTruthy());
    expect(screen.getByTestId("connector-catalog-row").textContent).toContain("Google Workspace");
    expect(screen.queryByTestId("mcp-server-form")).toBeNull();

    fireEvent.click(screen.getByTestId("connectors-tab-connected"));
    fireEvent.click(screen.getByTestId("connector-featured-mcp"));
    const edit = (await screen.findAllByTestId("mcp-server-edit"))[0]!;
    fireEvent.click(edit);
    await waitFor(() =>
      expect(screen.getByTestId("mcp-server-form").getAttribute("data-editing")).toBe("true"),
    );
    fireEvent.change(screen.getByTestId("mcp-name-input"), {
      target: { value: "Renamed MCP" },
    });
    fireEvent.submit(screen.getByTestId("mcp-server-form"));
    await waitFor(() =>
      expect(
        calls.some((call) => call.method === "PUT" && call.url === "/api/connectors/mcp/s1"),
      ).toBe(true),
    );
    fireEvent.click(screen.getByTestId("connectors-subpage-back"));
    await waitFor(() => expect(screen.getByTestId("connector-catalog")).toBeTruthy());
  });
});

describe("Ticket 34 interactive settings panels", () => {
  it("lists real Owner sessions and revokes a session through the API", async () => {
    const calls = stubFetch((url, init) => {
      if (url === "/api/auth/sessions" && init.method === "GET") {
        return jsonResponse({
          sessions: [
            {
              id: "s-current",
              createdAt: "2026-03-01T00:00:00.000Z",
              lastSeenAt: "2026-03-15T09:00:00.000Z",
              expiresAt: "2026-04-01T00:00:00.000Z",
              current: true,
              userAgent:
                "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
            },
            {
              id: "s-other",
              createdAt: "2026-03-02T00:00:00.000Z",
              lastSeenAt: "2026-03-14T09:00:00.000Z",
              expiresAt: "2026-04-01T00:00:00.000Z",
              current: false,
              userAgent: "SecondDevice/2.0",
            },
          ],
        });
      }
      if (url === "/api/auth/sessions/s-other" && init.method === "DELETE") {
        return jsonResponse(null, 204);
      }
      return undefined;
    });
    renderLocale(<DevicesPanel />);
    await waitFor(() => expect(screen.getAllByTestId("session-row")).toHaveLength(2));
    expect(screen.getByText(/Chrome · Linux/)).toBeTruthy();
    const otherRow = screen
      .getAllByTestId("session-row")
      .find((row) => row.textContent?.includes("SecondDevice/2.0"))!;
    fireEvent.click(otherRow);
    fireEvent.click(await screen.findByTestId("session-revoke"));
    await waitFor(() => expect(screen.getAllByTestId("session-row")).toHaveLength(1));
    expect(
      calls.some((call) => call.method === "DELETE" && call.url === "/api/auth/sessions/s-other"),
    ).toBe(true);
  });

  it("shows real wallet spend and jumps to usage & budget", async () => {
    stubFetch((url) => {
      if (url === "/api/usage/overview") return jsonResponse(USAGE_OVERVIEW);
      return undefined;
    });
    const onOpenUsage = vi.fn();
    renderLocale(<WalletPanel onOpenUsage={onOpenUsage} />);
    await waitFor(() =>
      expect(screen.getByTestId("wallet-month-spend").textContent).toContain("$12.5000"),
    );
    expect(screen.getByText(/无需支付方式/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("wallet-open-usage"));
    expect(onOpenUsage).toHaveBeenCalledTimes(1);
  });

  it("makes Help and Legal rows interactive and copies diagnostics", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    stubFetch((url) => {
      if (url === "/api/system/overview") {
        return jsonResponse({
          service: "muse-control",
          version: "1.2.3",
          owner: { id: 1, createdAt: "2026-01-01T00:00:00.000Z" },
          vault: { unlocked: true, algorithm: "aes-256-gcm" },
          sandbox: { status: "online", version: "0.9", latencyMs: 5 },
          assistant: {
            status: "connected",
            profile: {
              name: "Phoenix",
              locale: "zh-CN",
              avatar: { kind: "preset", preset: "phoenix", url: null },
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
          },
        });
      }
      return undefined;
    });
    const { unmount } = renderLocale(<HelpPanel />);
    await waitFor(() =>
      expect(screen.getByTestId("help-copy-diagnostics").textContent).toContain("1.2.3"),
    );
    fireEvent.click(screen.getByTestId("help-copy-diagnostics"));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(String(writeText.mock.calls[0]?.[0])).toContain('"version": "1.2.3"');
    await waitFor(() => expect(screen.getByTestId("help-notice").textContent).toContain("已复制"));
    fireEvent.click(screen.getByTestId("help-security-architecture"));
    expect(screen.getByTestId("settings-info-modal").textContent).toContain("控制面");
    const docsLink = screen.getByTestId("help-docs-link");
    expect(docsLink.tagName).toBe("A");
    expect(docsLink.getAttribute("href")).toContain("github.com");
    expect(docsLink.getAttribute("target")).toBe("_blank");
    unmount();

    renderLocale(<LegalPanel />);
    const rows = screen.getAllByTestId(/^legal-row-/);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.tagName).toBe("BUTTON");
    fireEvent.click(screen.getByTestId("legal-row-terms"));
    expect(screen.getByTestId("settings-info-modal").textContent).toContain("自托管软件");
    expect(screen.getByTestId("legal-docs-link").tagName).toBe("A");
  });
});

describe("Ticket 34 CommandPalette keyboard navigation and search", () => {
  it("shows recent chats, navigates with arrows/Home/End and opens system files", async () => {
    stubFetch((url) => {
      if (url === "/api/artifacts") return jsonResponse({ artifacts: [ARTIFACT] });
      if (url === "/api/goals") return jsonResponse({ goals: [] });
      if (url === "/api/system-files") {
        return jsonResponse({
          files: [
            {
              name: "SOUL.md",
              path: "SOUL.md",
              kind: "file",
              size: 12,
              updatedAt: "2026-01-01T00:00:00.000Z",
              description: "Identity",
              editable: true,
              isCore: true,
            },
          ],
        });
      }
      if (url === "/api/memories") return jsonResponse({ memories: [] });
      if (url === "/api/routines") return jsonResponse({ routines: [] });
      return undefined;
    });
    const onClose = vi.fn();
    const onSelectThread = vi.fn();
    const onOpenSystemFile = vi.fn();
    renderLocale(
      <CommandPalette
        open
        onClose={onClose}
        threads={THREADS}
        onSelectThread={onSelectThread}
        onOpenSystemFile={onOpenSystemFile}
        onOpenArtifact={vi.fn()}
        onOpenGoal={vi.fn()}
        onOpenRoutine={vi.fn()}
        onOpenMemory={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getAllByTestId("command-palette-result").length).toBe(2));
    const results = screen.getAllByTestId("command-palette-result");
    expect(results[0]?.textContent).toContain("最新旁聊");
    expect(results[0]?.textContent).toContain("最新的对话摘要内容");
    expect(results[0]?.getAttribute("data-active")).toBe("true");
    const input = screen.getByTestId("command-palette-input");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getAllByTestId("command-palette-result")[1]?.getAttribute("data-active")).toBe(
      "true",
    );
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(screen.getAllByTestId("command-palette-result")[0]?.getAttribute("data-active")).toBe(
      "true",
    );
    fireEvent.keyDown(input, { key: "End" });
    expect(screen.getAllByTestId("command-palette-result")[1]?.getAttribute("data-active")).toBe(
      "true",
    );
    fireEvent.keyDown(input, { key: "Home" });
    expect(screen.getAllByTestId("command-palette-result")[0]?.getAttribute("data-active")).toBe(
      "true",
    );

    fireEvent.change(input, { target: { value: "SOUL" } });
    await waitFor(() =>
      expect(screen.getByTestId("command-palette-result").getAttribute("data-kind")).toBe(
        "system_file",
      ),
    );
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onOpenSystemFile).toHaveBeenCalledWith("SOUL.md");
    expect(onClose).toHaveBeenCalledTimes(1);
    onClose.mockClear();

    fireEvent.change(input, { target: { value: "zzz-no-match" } });
    await waitFor(() => expect(screen.getByTestId("command-palette-empty")).toBeTruthy());
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelectThread).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("Ticket 34 Shortcuts modal matches real handlers", () => {
  it("lists only implemented shortcuts with live-matched keycaps and no media keys", () => {
    const onClose = vi.fn();
    renderLocale(<ShortcutsModal onClose={onClose} />);
    const text = screen.getByTestId("shortcuts-modal").textContent ?? "";
    for (const key of ["⌘K", "⌘,", "⌘/", "⌘J", "⌘B", "Shift+Esc", "Esc", "Enter", "Shift+Enter"]) {
      expect(text).toContain(key);
    }
    expect(text).not.toContain("Ctrl+K");
    expect(text).not.toContain("Media");
    expect(text).not.toContain("Space");
    expect(text).not.toContain("→");
    expect(text).not.toContain("←");
    expect(text).not.toContain("⌘A");
    fireEvent.click(screen.getByTestId("shortcuts-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
