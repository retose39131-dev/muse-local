import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type {
  ConnectorListResponse,
  McpServerDto,
  StandInTokenDto,
  UsageOverviewResponse,
  WebsiteCredentialDto,
} from "@muse/shared";
import { LocaleProvider, setCurrentLocale } from "../../src/lib/i18n";
import { ConnectorsView } from "../../src/components/views/connectors-view";
import { SettingsModal } from "../../src/components/settings/settings-modal";
import {
  formatUsd as walletFormatUsd,
  WalletPanel,
} from "../../src/components/settings/wallet-panel";
import { formatUsd as sharedFormatUsd } from "../../src/components/usage/usage-format";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeConnectorResponse(
  overrides: Partial<ConnectorListResponse["connectors"][number]> = {},
): ConnectorListResponse {
  return {
    connectors: [
      {
        id: "google",
        name: "Google Workspace",
        configured: true,
        connected: false,
        needsReauth: false,
        status: "disconnected",
        clientIdMasked: "123456…apps.googleusercontent.com",
        redirectUri: "http://127.0.0.1:4310/api/connectors/google/callback",
        accountEmail: null,
        scopes: [],
        connectedAt: null,
        accessTokenExpiresAt: null,
        lastRefreshAt: null,
        lastError: null,
        ...overrides,
      },
    ],
    permissions: {
      gmail: { read: "allow", write: "ask" },
      calendar: { read: "allow", write: "ask" },
    },
  };
}

function makeMcpServer(id: string, name: string): McpServerDto {
  return {
    id,
    name,
    transport: "http",
    url: `https://${id}.example.com/mcp`,
    command: null,
    args: [],
    headerNames: ["Authorization"],
    envNames: [],
    enabled: true,
    status: "connected",
    lastError: null,
    serverName: name,
    serverVersion: "1.0",
    protocolVersion: "2025-03-26",
    restartCount: 0,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    tools: [
      {
        id: `${id}-tool-1`,
        serverId: id,
        name: "search_docs",
        agentToolName: `mcp_${id}_search_docs`,
        description: "Search indexed notes.",
        inputSchema: { type: "object", properties: {} },
        annotations: null,
        readOnly: true,
        defaultEffect: "allow",
        effect: "allow",
        policyId: null,
        isOverride: false,
        discoveredAt: "2026-12-30T00:00:00.000Z",
      },
    ],
  };
}

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setCurrentLocale("zh-CN");
  window.localStorage.clear();
  await page.viewport(1280, 900);
});

describe("Slice 1 — Tab 4 Connectors Meta Muse 1:1 parity", () => {
  it("renders InputGroup search pill with leading icon, 3 clickable 44px Featured cards, and divided category group with primary View all chevron", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    setCurrentLocale("zh-CN");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/connectors") {
          return jsonResponse(makeConnectorResponse());
        }
        if (url === "/api/connectors/mcp") {
          return jsonResponse({ servers: [] });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <div className="w-[527px]">
          <ConnectorsView embedded />
        </div>
      </LocaleProvider>,
    );

    const searchInput = await screen.findByTestId("connector-search");
    const searchGroup = searchInput.closest('[data-slot="input-group"]');
    expect(searchGroup).toBeTruthy();
    expect(searchGroup?.className).toContain("rounded-full");
    expect(searchGroup?.className).toContain("h-10");
    const startAddon = searchGroup?.querySelector(
      '[data-slot="input-group-addon"][data-align="start"]',
    );
    expect(startAddon?.querySelector("svg")).toBeTruthy();
    // Search row should not be crowded by a sibling Refresh button
    expect(searchGroup?.parentElement?.querySelector("button")).toBeNull();

    // 3 Featured cards are whole-card buttons with 44x44 semantic icon tiles
    const gmailCard = screen.getByTestId("connector-featured-gmail");
    const calendarCard = screen.getByTestId("connector-featured-calendar");
    const mcpCard = screen.getByTestId("connector-featured-mcp");
    expect(gmailCard.tagName).toBe("BUTTON");
    expect(calendarCard.tagName).toBe("BUTTON");
    expect(mcpCard.tagName).toBe("BUTTON");

    const gmailTile = gmailCard.querySelector("span");
    const calendarTile = calendarCard.querySelector("span");
    const mcpTile = mcpCard.querySelector("span");
    expect(Math.round(gmailTile!.getBoundingClientRect().width)).toBe(44);
    expect(Math.round(gmailTile!.getBoundingClientRect().height)).toBe(44);
    // Distinct semantic icon tile classes across the 3 featured cards
    expect(gmailTile!.className).not.toBe(calendarTile!.className);
    expect(calendarTile!.className).not.toBe(mcpTile!.className);

    // Category heading uses 效率提升 (Productivity) inside a divided SettingsGroup
    const catalog = screen.getByTestId("connector-catalog");
    expect(within(catalog).getByText("精选").className).toContain(
      "text-subheadline-emphasized",
    );
    const categoryHeading = within(catalog).getByText("效率提升");
    expect(categoryHeading.className).toContain("text-subheadline-emphasized");
    const catalogRow = screen.getByTestId("connector-catalog-row");
    expect(catalogRow.textContent).toContain("Google Workspace");
    expect(catalogRow.textContent).toContain("连接");

    // Embedded root renders ConnectorDirectory ONLY — ZERO Google OAuth guide or MCP form dumped below!
    expect(screen.queryByTestId("google-connector-card")).toBeNull();
    expect(screen.queryByTestId("google-oauth-guide")).toBeNull();
    expect(screen.queryByTestId("connector-permissions")).toBeNull();
    expect(screen.queryByTestId("mcp-connector-panel")).toBeNull();
  });

  it("renders divided category rows with primary 查看全部 > chevron and drills into Google and MCP subviews", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    setCurrentLocale("zh-CN");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/connectors") {
          return jsonResponse(makeConnectorResponse());
        }
        if (url === "/api/connectors/mcp") {
          return jsonResponse({
            servers: [
              makeMcpServer("s1", "Notes MCP"),
              makeMcpServer("s2", "Search MCP"),
            ],
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <div className="w-[527px]">
          <ConnectorsView embedded />
        </div>
      </LocaleProvider>,
    );

    await screen.findByTestId("connector-featured-gmail");

    // Root hides Google and MCP detail views until drilled into
    expect(screen.queryByTestId("connector-permissions")).toBeNull();
    expect(screen.queryByTestId("mcp-connector-panel")).toBeNull();

    // Connected tab shows 查看全部 with ChevronRight in primary text color + inset separator when expanded
    fireEvent.click(screen.getByTestId("connectors-tab-connected"));
    const viewAll = screen.getByTestId("connector-view-all");
    expect(viewAll.textContent).toContain("查看全部");
    expect(viewAll.className).toContain("text-text-primary");
    expect(viewAll.querySelector("svg")).toBeTruthy();

    fireEvent.click(viewAll);
    const rows = screen.getAllByTestId("connector-catalog-row");
    expect(rows).toHaveLength(2);
    const groupContainer = rows[0]!.parentElement!;
    expect(groupContainer.querySelectorAll('[role="separator"]')).toHaveLength(
      1,
    );

    // Drill into MCP subview via featured MCP card
    fireEvent.click(screen.getByTestId("connector-featured-mcp"));
    const mcpPanel = await screen.findByTestId("mcp-connector-panel");
    expect(screen.queryByTestId("connector-catalog")).toBeNull();
    const mcpHeading = within(mcpPanel).getByRole("heading", { level: 2 });
    expect(mcpHeading.className).toContain("text-subheadline-emphasized");
    expect(mcpHeading.className).not.toContain("text-[22px]");
    expect(mcpPanel.querySelector(".uppercase.tracking-\\[0\\.18em\\]")).toBeNull();

    const serverCards = screen.getAllByTestId("mcp-server-card");
    expect(serverCards).toHaveLength(2);
    expect(serverCards[0]!.querySelector("h3")?.textContent).toBe("Notes MCP");
    expect(serverCards[0]!.className).not.toContain("shadow-sm");
    fireEvent.click(
      within(serverCards[0]!).getByTestId("mcp-tool-matrix-toggle"),
    );
    const policySelect = await within(serverCards[0]!).findByTestId(
      "mcp-tool-policy",
    );
    expect(policySelect.tagName).toBe("SELECT");
    expect(policySelect.className).toContain("bg-transparent");
    await waitFor(() =>
      expect(screen.getByTestId("mcp-server-form").tagName).toBe("FORM"),
    );

    // Return to directory root and drill into Google Workspace subview
    fireEvent.click(screen.getByTestId("connectors-subpage-back"));
    await screen.findByTestId("connector-catalog");
    fireEvent.click(screen.getByTestId("connectors-tab-available"));
    fireEvent.click(screen.getByTestId("connector-featured-gmail"));

    await screen.findByTestId("google-connector-card");
    expect(screen.getByTestId("google-oauth-guide")).toBeTruthy();
    const perms = screen.getByTestId("connector-permissions");
    expect(perms.textContent).not.toContain("gmail 读取");
    expect(perms.textContent).not.toContain("calendar 写入");
    expect(perms.textContent).toContain("Gmail 读取");
    expect(perms.textContent).toContain("Google 日历 写入");
    const gmailReadSelect = screen.getByTestId(
      "connector-permission-gmail-read",
    );
    expect(gmailReadSelect.tagName).toBe("SELECT");
    expect(gmailReadSelect.className).toContain("appearance-none");
    expect(gmailReadSelect.className).toContain("bg-transparent");

    fireEvent.click(screen.getByTestId("connectors-subpage-back"));
    await screen.findByTestId("connector-catalog");

    // Clicking the Google Workspace catalog row also drills into the Google subview
    fireEvent.click(screen.getByTestId("connector-catalog-open-google-workspace"));
    await screen.findByTestId("google-connector-card");
    fireEvent.click(screen.getByTestId("connectors-subpage-back"));
    await screen.findByTestId("connector-catalog");
  });
});

function makeUsageOverview(exceeded = false): UsageOverviewResponse {
  return {
    budget: {
      maxStepsPerRun: 25,
      maxCostPerRunUsd: 5,
      dailyBudgetUsd: 10,
      monthlyBudgetUsd: 100,
      updatedAt: "2026-12-30T09:00:00.000Z",
    },
    totals: {
      inputTokens: 12000,
      outputTokens: 3400,
      costUsd: exceeded ? 120.25 : 12.5,
      calls: 42,
    },
    today: {
      date: "2026-12-30",
      inputTokens: 400,
      outputTokens: 120,
      costUsd: 0.0025,
      calls: 3,
      limitUsd: 10,
      ratio: 0.00025,
      exceeded: false,
    },
    month: {
      month: "2026-12",
      inputTokens: 12000,
      outputTokens: 3400,
      costUsd: exceeded ? 120.25 : 12.5,
      calls: 42,
      limitUsd: 100,
      ratio: exceeded ? 1.2025 : 0.125,
      exceeded,
    },
    byDay: [],
    byModel: [],
    byRole: [],
    byThread: [],
    byRoutine: [],
  };
}

describe("Slice 2 — Tab 5 Wallet Meta Muse 1:1 parity", () => {
  it("renders primary-color intro, 2 divided SettingsGroups without white KPI grid, bare Banknote icon, and deduplicated formatUsd", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    setCurrentLocale("zh-CN");
    expect(walletFormatUsd).toBe(sharedFormatUsd);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/usage/overview") {
          return jsonResponse(makeUsageOverview(false));
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const onOpenUsage = vi.fn();
    render(
      <LocaleProvider>
        <div className="w-[527px]">
          <WalletPanel onOpenUsage={onOpenUsage} />
        </div>
      </LocaleProvider>,
    );

    const panel = screen.getByTestId("settings-wallet-panel");
    const intro = within(panel).getByText(/无需支付方式/);
    expect(intro.className).toContain("text-text-primary");
    expect(intro.className).not.toContain("text-text-secondary");

    const monthSpend = await screen.findByTestId("wallet-month-spend");
    expect(monthSpend.textContent).toContain("$12.5000 / $100.0000");
    expect(monthSpend.textContent).toContain("42");
    expect(monthSpend.className).not.toContain("bg-fill-primary");
    expect(panel.querySelector(".sm\\:grid-cols-3")).toBeNull();

    const openUsageBtn = screen.getByTestId("wallet-open-usage");
    expect(openUsageBtn.className).toContain("text-accent");
    fireEvent.click(openUsageBtn);
    expect(onOpenUsage).toHaveBeenCalledTimes(1);

    // Two calm SettingsGroup sections: 支付方式 & 购买记录
    const headings = within(panel).getAllByRole("heading", { level: 3 });
    expect(headings.map((h) => h.textContent)).toEqual(["支付方式", "购买记录"]);
    for (const h of headings) {
      expect(h.className).toContain("text-subheadline-emphasized");
    }

    // Both sections have inset hairline separators
    expect(within(panel).getAllByRole("separator")).toHaveLength(2);
    expect(panel.textContent).toContain("外部支付方式");
    expect(panel.textContent).toContain("无需配置");
    expect(panel.textContent).toContain("预先批准的购买");
    expect(panel.textContent).toContain("暂无购买记录");
  });
});

function makeCredential(id: string, name: string): WebsiteCredentialDto {
  return {
    id,
    url: `https://${id}.example.com/login`,
    host: `${id}.example.com`,
    name,
    username: `${id}@example.com`,
    createdAt: "2026-12-30T08:00:00.000Z",
    updatedAt: "2026-12-30T08:00:00.000Z",
  };
}

function makeStandInToken(id: string, label: string): StandInTokenDto {
  return {
    id,
    label,
    tokenPrefix: `muse_st_${id}`,
    allowedHosts: ["api.github.com"],
    allowedMethods: null,
    vaultScope: "vault",
    vaultName: "github_pat",
    createdAt: "2026-12-30T08:00:00.000Z",
  };
}

describe("Slice 3 — Tab 6 Secure Store / Vault Meta Muse 1:1 parity", () => {
  it("renders calm 1:1 root layout with solid primary Add pill, no always-expanded forms, and drills into website credential and Stand-in Token subviews", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    setCurrentLocale("zh-CN");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/credentials") {
          return jsonResponse({
            credentials: [
              makeCredential("cred-1", "GitHub"),
              makeCredential("cred-2", "Linear"),
            ],
          });
        }
        if (url === "/api/settings/models") {
          return jsonResponse({
            providers: [
              {
                id: "openai",
                label: "OpenAI",
                configured: true,
                keyMasked: "sk-••9999",
              },
              {
                id: "anthropic",
                label: "Anthropic",
                configured: false,
                keyMasked: null,
              },
            ],
            routes: {},
          });
        }
        if (url === "/api/connectors") {
          return jsonResponse(makeConnectorResponse());
        }
        if (url === "/api/connectors/mcp") {
          return jsonResponse({ servers: [makeMcpServer("s1", "Docs MCP")] });
        }
        if (url === "/api/sentinel/standin-tokens") {
          return jsonResponse({
            standInTokens: [
              makeStandInToken("st-1", "GitHub PAT"),
              makeStandInToken("st-2", "Linear Token"),
            ],
          });
        }
        return jsonResponse({});
      }),
    );

    render(
      <LocaleProvider>
        <SettingsModal
          onClose={() => undefined}
          theme="light"
          onSetTheme={() => undefined}
          accent="blue"
          onSetAccent={() => undefined}
          initialTab="vault"
          onSignOut={() => undefined}
        />
      </LocaleProvider>,
    );

    const vaultPanel = await screen.findByTestId("vault-panel");

    // Single modal heading — NO duplicate header or duplicate close/back buttons
    expect(screen.getAllByText("安全凭证存储空间")).toHaveLength(1);
    expect(screen.queryByTestId("secure-credential-back")).toBeNull();
    expect(screen.queryByTestId("secure-credential-close")).toBeNull();

    // 46-settings-secure-storage.png top row: primary intro + solid blue primary Add pill CTA
    const storage = screen.getByTestId("secure-credential-storage");
    const intro = within(storage).getByText("安全存储密码以供你的智能体使用。");
    expect(intro.className).toContain("text-text-primary");
    const addBtn = screen.getByTestId("secure-credential-add");
    expect(addBtn.textContent).toBe("添加");
    expect(addBtn.className).toContain("rounded-full");
    expect(addBtn.className).toContain("bg-[var(--accent-action)]");
    expect(addBtn.className).toContain("text-accent-foreground");

    // Root has NO always-expanded forms & NO double Add button
    expect(screen.queryByTestId("website-credential-form")).toBeNull();
    expect(screen.queryByTestId("standin-token-form")).toBeNull();

    // Website credentials list uses SettingsGroup divided without white row cards
    await waitFor(() =>
      expect(screen.getAllByTestId("website-credential-row")).toHaveLength(2),
    );
    const credList = screen.getByTestId("website-credential-list");
    expect(within(credList).getAllByRole("separator")).toHaveLength(1);
    const credRows = within(credList).getAllByTestId("website-credential-row");
    expect(credRows[0]!.className).not.toContain("bg-fill-primary");

    // Stored credentials and Stand-in Tokens use SettingsGroup divided with zero shadow-sm
    await waitFor(() =>
      expect(screen.getAllByTestId("vault-credential-row")).toHaveLength(2),
    );
    await waitFor(() =>
      expect(screen.getAllByTestId("standin-token-row")).toHaveLength(2),
    );
    expect(vaultPanel.querySelector(".shadow-sm")).toBeNull();

    const storedHeading = within(vaultPanel).getByRole("heading", {
      level: 3,
      name: "已存储凭据",
    });
    expect(storedHeading.className).toContain("text-subheadline-emphasized");
    const standinHeading = within(vaultPanel).getByRole("heading", {
      level: 3,
      name: "替身令牌",
    });
    expect(standinHeading.className).toContain("text-subheadline-emphasized");
    expect(screen.getByTestId("standin-open-add")).toBeTruthy();

    const deleteBtns = screen.getAllByTestId("standin-delete");
    expect(deleteBtns[0]!.className).toContain("text-text-destructive");
    expect(deleteBtns[0]!.className).toContain("size-7");

    // Drill into Add Website Credential subview via solid blue Add pill
    fireEvent.click(addBtn);
    const form = await screen.findByTestId("website-credential-form");
    expect(form.getAttribute("data-editing")).toBe("false");
    expect(form.className).toContain("rounded-16");
    expect(form.className).not.toContain("rounded-[28px]");
    const urlLabel = form.querySelector('label[for="website-credential-url"]')!;
    expect(urlLabel.className).toContain("text-body-muse");
    expect(getComputedStyle(urlLabel).fontSize).toBe("16px");
    expect(getComputedStyle(urlLabel).lineHeight).toBe("22px");
    expect(screen.queryByTestId("standin-token-row")).toBeNull();
    fireEvent.click(screen.getByTestId("vault-subpage-back"));
    await screen.findByTestId("website-credential-list");

    // Drill into Edit Website Credential subview and return via Cancel
    fireEvent.click(screen.getAllByTestId("website-credential-edit")[0]!);
    expect(
      (await screen.findByTestId("website-credential-form")).getAttribute(
        "data-editing",
      ),
    ).toBe("true");
    fireEvent.click(screen.getByTestId("website-credential-cancel"));
    await screen.findByTestId("website-credential-list");
    expect(screen.queryByTestId("website-credential-form")).toBeNull();

    // Drill into Create Stand-in Token subview and return via Back
    fireEvent.click(screen.getByTestId("standin-open-add"));
    expect(await screen.findByTestId("standin-token-form")).toBeTruthy();
    fireEvent.click(screen.getByTestId("vault-subpage-back"));
    await screen.findByTestId("standin-open-add");
    expect(screen.queryByTestId("standin-token-form")).toBeNull();
  });

  it("auto-returns to Vault root after creating a website credential and stays in subview on validation error", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    setCurrentLocale("zh-CN");
    let credentials: WebsiteCredentialDto[] = [makeCredential("cred-1", "GitHub")];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/credentials" && method === "GET") {
          return jsonResponse({ credentials });
        }
        if (url === "/api/credentials" && method === "POST") {
          const created = makeCredential("cred-3", "GitLab");
          credentials = [...credentials, created];
          return jsonResponse({ credential: created }, 201);
        }
        if (url === "/api/settings/models") return jsonResponse({ providers: [], routes: {} });
        if (url === "/api/connectors") return jsonResponse(makeConnectorResponse());
        if (url === "/api/connectors/mcp") return jsonResponse({ servers: [] });
        if (url === "/api/sentinel/standin-tokens") return jsonResponse({ standInTokens: [] });
        return jsonResponse({});
      }),
    );

    render(
      <LocaleProvider>
        <SettingsModal
          onClose={() => undefined}
          theme="light"
          onSetTheme={() => undefined}
          accent="blue"
          onSetAccent={() => undefined}
          initialTab="vault"
          onSignOut={() => undefined}
        />
      </LocaleProvider>,
    );

    await screen.findByTestId("website-credential-row");
    fireEvent.click(screen.getByTestId("secure-credential-add"));
    const form = await screen.findByTestId("website-credential-form");

    // Missing password keeps user inside the form subview with error notice
    fireEvent.change(screen.getByTestId("website-credential-url"), {
      target: { value: "https://gitlab.example.com/login" },
    });
    fireEvent.change(screen.getByTestId("website-credential-name"), {
      target: { value: "GitLab" },
    });
    fireEvent.change(screen.getByTestId("website-credential-username"), {
      target: { value: "owner@gitlab.example.com" },
    });
    fireEvent.submit(form);
    expect(await screen.findByTestId("website-credential-notice")).toBeTruthy();
    expect(screen.getByTestId("website-credential-form")).toBeTruthy();

    // Providing password saves and auto-returns to root list with updated rows
    fireEvent.change(screen.getByTestId("website-credential-password"), {
      target: { value: "super-secret" },
    });
    fireEvent.submit(form);
    await waitFor(() =>
      expect(screen.queryByTestId("website-credential-form")).toBeNull(),
    );
    expect(screen.getAllByTestId("website-credential-row")).toHaveLength(2);
    expect(screen.getByTestId("website-credential-notice")).toBeTruthy();
  });

  it("renders Connectors, Wallet, and Vault tabs with zero horizontal overflow at 390px mobile viewport", async () => {
    await page.viewport(390, 844);
    window.localStorage.setItem("muse.locale", "zh-CN");
    setCurrentLocale("zh-CN");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/connectors") {
          return jsonResponse(makeConnectorResponse());
        }
        if (url === "/api/connectors/mcp") {
          return jsonResponse({ servers: [makeMcpServer("s1", "Docs MCP")] });
        }
        if (url === "/api/usage/overview") {
          return jsonResponse(makeUsageOverview(false));
        }
        if (url === "/api/credentials") {
          return jsonResponse({
            credentials: [makeCredential("cred-1", "GitHub")],
          });
        }
        if (url === "/api/settings/models") {
          return jsonResponse({ providers: [], routes: {} });
        }
        if (url === "/api/sentinel/standin-tokens") {
          return jsonResponse({
            standInTokens: [makeStandInToken("st-1", "GitHub PAT")],
          });
        }
        return jsonResponse({});
      }),
    );

    render(
      <LocaleProvider>
        <SettingsModal
          onClose={() => undefined}
          theme="light"
          onSetTheme={() => undefined}
          accent="blue"
          onSetAccent={() => undefined}
          initialTab="connectors"
          onSignOut={() => undefined}
        />
      </LocaleProvider>,
    );

    await screen.findByTestId("connector-search");
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      window.innerWidth + 1,
    );

    fireEvent.click(screen.getByTestId("settings-mobile-tab-wallet"));
    await screen.findByTestId("wallet-month-spend");
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      window.innerWidth + 1,
    );

    fireEvent.click(screen.getByTestId("settings-mobile-tab-vault"));
    await screen.findByTestId("secure-credential-add");
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      window.innerWidth + 1,
    );
    fireEvent.click(screen.getByTestId("secure-credential-add"));
    await screen.findByTestId("website-credential-form");
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      window.innerWidth + 1,
    );
  });
});
