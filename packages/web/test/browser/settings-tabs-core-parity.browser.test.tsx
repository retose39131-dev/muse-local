import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import {
  BROWSER_PERMISSION_DEFAULTS,
  type BrowserPermissionMatrix,
  type PasskeyDto,
  type UsageOverviewResponse,
} from "@muse/shared";
import { LocaleProvider, setCurrentLocale } from "../../src/lib/i18n";
import { SettingsModal } from "../../src/components/settings/settings-modal";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeUsageOverview(exceeded = false): UsageOverviewResponse {
  return {
    budget: {
      maxStepsPerRun: 20,
      maxCostPerRunUsd: 2,
      dailyBudgetUsd: 10,
      monthlyBudgetUsd: 100,
      updatedAt: "2026-12-30T00:00:00.000Z",
    },
    totals: {
      inputTokens: 1500,
      outputTokens: 500,
      costUsd: exceeded ? 110 : 12.5,
      calls: 12,
    },
    today: {
      date: "2026-12-30",
      inputTokens: 500,
      outputTokens: 200,
      costUsd: exceeded ? 12 : 1.2,
      calls: 4,
      limitUsd: 10,
      ratio: exceeded ? 1.2 : 0.12,
      exceeded,
    },
    month: {
      month: "2026-12",
      inputTokens: 1500,
      outputTokens: 500,
      costUsd: exceeded ? 110 : 12.5,
      calls: 12,
      limitUsd: 100,
      ratio: exceeded ? 1.1 : 0.125,
      exceeded,
    },
    byDay: [
      {
        date: "2026-12-30",
        inputTokens: 500,
        outputTokens: 200,
        costUsd: 1.2,
        calls: 4,
      },
    ],
    byModel: [
      {
        provider: "openai",
        model: "gpt-4o",
        inputTokens: 1500,
        outputTokens: 500,
        costUsd: 12.5,
        calls: 12,
      },
    ],
    byRole: [],
    byThread: [
      {
        threadId: "main",
        threadTitle: "Main Chat",
        inputTokens: 1500,
        outputTokens: 500,
        costUsd: 12.5,
        calls: 12,
      },
    ],
    byRoutine: [],
  };
}

const PASSKEY: PasskeyDto = {
  id: "pk-1",
  name: "MacBook Touch ID",
  transports: ["internal"],
  deviceType: "multiDevice",
  backedUp: true,
  createdAt: "2026-12-29T00:00:00.000Z",
  lastUsedAt: null,
};

function stubGeneralFetch(options: { exceeded?: boolean } = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/usage/overview") {
        return jsonResponse(makeUsageOverview(options.exceeded ?? false));
      }
      if (url === "/api/settings/owner") {
        return jsonResponse({
          timezone: "Asia/Shanghai",
          updatedAt: "2026-12-30T00:00:00.000Z",
        });
      }
      if (url === "/api/settings/search") {
        return jsonResponse({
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
        });
      }
      if (url === "/api/auth/passkeys") {
        return jsonResponse({ passkeys: [PASSKEY] });
      }
      return jsonResponse({});
    }),
  );
}

beforeEach(() => {
  window.localStorage.setItem("muse.locale", "zh-CN");
  setCurrentLocale("zh-CN");
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  setCurrentLocale("zh-CN");
  document.documentElement.classList.remove("dark");
  await page.viewport(1280, 900);
});

describe("Slice 1 — Settings Tab 1 (General) 1:1 Meta Muse parity", () => {
  it("renders the 4 calm Muse root blocks plus 2-row self-hosted group and drills into security, budgets, timezone, and search subviews", async () => {
    await page.viewport(1280, 900);
    stubGeneralFetch();

    render(
      <LocaleProvider>
        <SettingsModal
          onClose={() => undefined}
          theme="light"
          onSetTheme={() => undefined}
          accent="blue"
          onSetAccent={() => undefined}
          initialTab="general"
          onSignOut={() => undefined}
        />
      </LocaleProvider>,
    );

    const panel = await screen.findByTestId("settings-general-panel");
    await screen.findByTestId("usage-budget-today");

    // 1. Top Owner card: bare UserRound icon, no forbidden Account copy, min-h-16, chevron
    const ownerRow = screen.getByTestId("general-owner-account-jump");
    expect(ownerRow.textContent).toContain("主人与安全");
    expect(ownerRow.textContent).toContain("通行密钥、安全与个人详情");
    expect(ownerRow.textContent).not.toMatch(/账号|Account/i);
    await waitFor(() =>
      expect(Math.round(ownerRow.getBoundingClientRect().height)).toBeGreaterThanOrEqual(64),
    );
    const ownerIcons = ownerRow.querySelectorAll("svg");
    expect(ownerIcons.length).toBeGreaterThanOrEqual(2);
    expect(ownerIcons[0]!.parentElement?.className ?? "").not.toContain("rounded-full");
    expect(ownerIcons[0]!.parentElement?.className ?? "").not.toContain("bg-fill-secondary");

    // 2. Usage summary: SettingsGroup label "用量", 8px (h-2) progress bars, inset dividers, blue Manage budgets & breakdown footer link
    const usageSummary = screen.getByTestId("usage-summary");
    expect(within(usageSummary).getByRole("heading", { name: "用量" })).toBeTruthy();
    expect(usageSummary.textContent).not.toContain("预算内");
    expect(usageSummary.textContent).not.toContain("Within budget");
    const summarySeps = within(usageSummary).getAllByRole("separator");
    expect(summarySeps.length).toBeGreaterThanOrEqual(2);
    for (const sep of summarySeps) {
      expect(sep.className).toContain("mx-3");
    }
    const openBudgetsBtn = within(usageSummary).getByTestId("general-open-budgets");
    expect(openBudgetsBtn.textContent).toContain("管理预算与用量明细");
    const bars = within(usageSummary).getAllByRole("progressbar");
    expect(bars).toHaveLength(2);
    for (const bar of bars) {
      await waitFor(() =>
        expect(Math.round(bar.getBoundingClientRect().height)).toBe(8),
      );
    }

    // 3. Language: standalone SettingsGroup row min-h-14, no Globe icon, compact SegmentedControl
    const zhLangBtn = screen.getByTestId("settings-language-zh");
    const langRow = zhLangBtn.closest('[data-testid="general-language-row"]') as HTMLElement;
    expect(langRow).toBeTruthy();
    await waitFor(() =>
      expect(Math.round(langRow.getBoundingClientRect().height)).toBeGreaterThanOrEqual(56),
    );
    expect(langRow.querySelector("svg")).toBeNull();
    expect(zhLangBtn.closest('[role="tablist"]')).toBeTruthy();

    // 4. Appearance: single SettingsGroup divided with 16px body-muse Mode & Accent color rows
    const modeLabel = within(panel).getByText("模式");
    const accentLabel = within(panel).getByText("主题颜色");
    expect(getComputedStyle(modeLabel).fontSize).toBe("16px");
    expect(getComputedStyle(accentLabel).fontSize).toBe("16px");
    const appearanceGroup = modeLabel.closest("section")!;
    expect(within(appearanceGroup).getByRole("heading", { name: "外观" })).toBeTruthy();
    expect(within(appearanceGroup).getByRole("separator")).toBeTruthy();

    // 5. Compact 2-row Self-hosted instance group with live summary values & ZERO expanded forms on root
    const tzRow = screen.getByTestId("general-open-timezone");
    expect(tzRow.textContent).toContain("主人时区");
    await waitFor(() =>
      expect(screen.getByTestId("owner-timezone-current").textContent?.trim()).toBe(
        "Asia/Shanghai",
      ),
    );
    const searchRow = screen.getByTestId("general-open-search");
    expect(searchRow.textContent).toContain("联网搜索");
    expect(searchRow.textContent).toContain("DuckDuckGo");

    expect(screen.queryByTestId("usage-budget-form")).toBeNull();
    expect(screen.queryByTestId("owner-timezone-card")).toBeNull();
    expect(screen.queryByTestId("search-settings-card")).toBeNull();
    expect(screen.queryByTestId("passkey-settings-panel")).toBeNull();

    // Zero shadow-sm or uppercase dev headings across root view
    expect(panel.querySelector(".shadow-sm")).toBeNull();
    expect(panel.querySelector(".uppercase")).toBeNull();
    expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);

    // Drill into Security (Passkeys) subview and back
    fireEvent.click(ownerRow);
    const passkeyPanel = await screen.findByTestId("passkey-settings-panel");
    await screen.findByTestId("passkey-card");
    expect(passkeyPanel.className).not.toContain("mt-10");
    const passkeyHeading = within(passkeyPanel).getByRole("heading", { level: 2 });
    expect(passkeyHeading.className).not.toContain("uppercase");
    expect(screen.queryByTestId("usage-summary")).toBeNull();
    fireEvent.click(screen.getByTestId("general-subpage-back"));
    await screen.findByTestId("usage-summary");

    // Drill into Budgets subview and back
    fireEvent.click(screen.getByTestId("general-open-budgets"));
    expect(await screen.findByTestId("usage-dashboard")).toBeTruthy();
    expect(screen.getByTestId("usage-budget-form")).toBeTruthy();
    expect(screen.getByTestId("budget-daily")).toBeTruthy();
    expect(screen.getByTestId("budget-save")).toBeTruthy();
    fireEvent.click(screen.getByTestId("general-subpage-back"));
    await screen.findByTestId("usage-summary");

    // Drill into Owner timezone subview and back
    fireEvent.click(screen.getByTestId("general-open-timezone"));
    expect(await screen.findByTestId("owner-timezone-card")).toBeTruthy();
    expect(screen.getByTestId("owner-timezone-select").tagName).toBe("SELECT");
    fireEvent.click(screen.getByTestId("general-subpage-back"));
    await screen.findByTestId("general-open-timezone");

    // Drill into Web search subview and back
    fireEvent.click(screen.getByTestId("general-open-search"));
    expect(await screen.findByTestId("search-settings-card")).toBeTruthy();
    expect(screen.getByTestId("search-provider").tagName).toBe("SELECT");
    fireEvent.click(screen.getByTestId("general-subpage-back"));
    await screen.findByTestId("general-open-search");

    // Switch to English and confirm Owner & security copy has zero forbidden "Account"
    fireEvent.click(screen.getByTestId("settings-language-en"));
    await waitFor(() => {
      const enOwnerRow = screen.getByTestId("general-owner-account-jump");
      expect(enOwnerRow.textContent).toContain("Owner & security");
      expect(enOwnerRow.textContent).toContain("Passkeys, security & personal details");
      expect(enOwnerRow.textContent).not.toContain("Account");
      expect(screen.getByTestId("general-open-budgets").textContent).toContain(
        "Manage budgets & breakdown",
      );
    });
  });

  it("opens budgets subview directly when navigated from Wallet Open usage & budget", async () => {
    await page.viewport(1280, 900);
    stubGeneralFetch();

    render(
      <LocaleProvider>
        <SettingsModal
          onClose={() => undefined}
          theme="light"
          onSetTheme={() => undefined}
          accent="blue"
          onSetAccent={() => undefined}
          initialTab="wallet"
          onSignOut={() => undefined}
        />
      </LocaleProvider>,
    );

    const openUsageBtn = await screen.findByTestId("wallet-open-usage");
    fireEvent.click(openUsageBtn);
    await screen.findByTestId("usage-budget-form");
    expect(screen.getByTestId("general-subpage-back")).toBeTruthy();

    // Switching away and returning to General must land on the General root, not stay stuck on budgets.
    fireEvent.click(screen.getByTestId("settings-nav-wallet"));
    await screen.findByTestId("wallet-open-usage");
    fireEvent.click(screen.getByTestId("settings-nav-general"));
    await screen.findByTestId("general-owner-account-jump");
    expect(screen.queryByTestId("usage-budget-form")).toBeNull();
  });
});

const MODEL_SETTINGS_FIXTURE = {
  providers: [
    {
      id: "anthropic",
      kind: "builtin",
      label: "Anthropic",
      configured: true,
      keyMasked: "sk-ant-***99",
      headerNames: [],
      models: ["claude-sonnet-4-5", "claude-opus-4"],
      defaultModel: "claude-sonnet-4-5",
      supportsEmbedding: false,
      updatedAt: "2026-12-30T00:00:00.000Z",
    },
    {
      id: "openai",
      kind: "builtin",
      label: "OpenAI",
      configured: false,
      keyMasked: null,
      headerNames: [],
      models: ["gpt-4o", "gpt-4o-mini"],
      defaultModel: "gpt-4o",
      supportsEmbedding: true,
      updatedAt: null,
    },
    {
      id: "custom_gw",
      kind: "custom",
      label: "My Gateway",
      protocol: "openai-compatible",
      baseUrl: "https://gateway.example.com/v1",
      configured: true,
      keyMasked: "sk-gw-***",
      headerNames: ["X-Api-Key"],
      models: ["deepseek-r1"],
      defaultModel: "deepseek-r1",
      supportsEmbedding: false,
      updatedAt: "2026-12-30T00:00:00.000Z",
    },
  ],
  routes: {
    reasoning: {
      role: "reasoning",
      provider: "anthropic",
      model: "claude-sonnet-4-5",
      configured: true,
    },
    vision: {
      role: "vision",
      provider: "openai",
      model: "gpt-4o",
      configured: false,
    },
    memory: {
      role: "memory",
      provider: "custom_gw",
      model: "deepseek-r1",
      configured: true,
    },
  },
};

describe("Slice 2 — Settings Tab 2 (Models & providers) Muse parity and 495px route layout fix", () => {
  it("renders 3 calm root summary groups and drills into model routing, built-in providers, and custom provider form subviews", async () => {
    await page.viewport(1280, 900);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/settings/models") {
          return jsonResponse(MODEL_SETTINGS_FIXTURE);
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
          initialTab="models"
          onSignOut={() => undefined}
        />
      </LocaleProvider>,
    );

    const modal = screen.getByTestId("settings-modal");
    const openRoutes = await screen.findByTestId("models-open-routes");
    const openBuiltin = screen.getByTestId("models-open-builtin");
    const openCustomAdd = screen.getByTestId("custom-provider-open-add");

    // Root view shows 3 crisp summary sections and ZERO permanently expanded forms/API key inputs
    expect(screen.queryByTestId("model-route-reasoning")).toBeNull();
    expect(screen.queryByTestId("provider-card-anthropic")).toBeNull();
    expect(screen.queryByTestId("custom-provider-form")).toBeNull();

    expect(modal.textContent).toContain("claude-sonnet-4-5");
    expect(modal.textContent).toContain("sk-ant-***99");
    expect(modal.textContent).toContain("未配置");

    const customCard = screen.getByTestId("custom-provider-card");
    expect(customCard.getAttribute("data-provider-id")).toBe("custom_gw");
    expect(customCard.querySelector("h3")?.textContent?.trim()).toBe("My Gateway");

    // Zero shadow-sm or uppercase headings on root
    expect(modal.querySelector(".shadow-sm")).toBeNull();
    expect(modal.querySelector(".uppercase")).toBeNull();
    const scrollPane = openRoutes.closest(".muse-scrollbar") as HTMLElement;
    expect(scrollPane.scrollWidth).toBeLessThanOrEqual(scrollPane.clientWidth + 1);

    // 1. Drill into Model routing and verify 495px layout crush fix (>= 180px selects)
    fireEvent.click(openRoutes);
    const reasoningRoute = await screen.findByTestId("model-route-reasoning");
    const providerSelect = within(reasoningRoute).getByLabelText("推理服务商");
    const modelSelect = within(reasoningRoute).getByLabelText("推理模型");
    await waitFor(() => {
      expect(providerSelect.getBoundingClientRect().width).toBeGreaterThanOrEqual(180);
      expect(modelSelect.getBoundingClientRect().width).toBeGreaterThanOrEqual(180);
    });
    expect(screen.queryByTestId("custom-provider-card")).toBeNull();
    fireEvent.click(screen.getByTestId("models-subpage-back"));
    await screen.findByTestId("models-open-builtin");

    // 2. Drill into Built-in providers
    fireEvent.click(screen.getByTestId("models-open-builtin"));
    const anthropicCard = await screen.findByTestId("provider-card-anthropic");
    const builtinSection = anthropicCard.closest("section")!;
    expect(builtinSection.className).not.toContain("mt-9");
    expect(within(builtinSection).getByRole("separator")).toBeTruthy();
    fireEvent.click(screen.getByTestId("models-subpage-back"));
    await screen.findByTestId("custom-provider-open-add");

    // 3. Drill into Add custom provider subpage and back
    fireEvent.click(screen.getByTestId("custom-provider-open-add"));
    const customForm = await screen.findByTestId("custom-provider-form");
    expect(customForm.getAttribute("data-editing")).toBe("false");
    expect(customForm.className).toContain("rounded-2xl");
    expect(customForm.className).toContain("backdrop-blur");
    expect(customForm.className).toContain("text-text-primary");
    const headersTextarea = screen.getByTestId("custom-provider-headers");
    expect(headersTextarea.className).not.toContain("border-fill-divider");
    fireEvent.click(screen.getByTestId("custom-provider-subpage-back"));
    await screen.findByTestId("custom-provider-card");

    // 4. Clicking Edit on a custom provider opens edit subpage, Cancel returns to root
    fireEvent.click(screen.getByTestId("custom-provider-edit"));
    const editForm = await screen.findByTestId("custom-provider-form");
    expect(editForm.getAttribute("data-editing")).toBe("true");
    fireEvent.click(screen.getByTestId("custom-provider-edit-cancel"));
    await screen.findByTestId("custom-provider-card");
    expect(screen.queryByTestId("custom-provider-form")).toBeNull();

    // 5. Clicking individual summary rows also drills into routes and built-in subviews
    fireEvent.click(screen.getByTestId("models-route-summary-reasoning"));
    await screen.findByTestId("model-route-reasoning");
    fireEvent.click(screen.getByTestId("models-subpage-back"));
    fireEvent.click(await screen.findByTestId("models-builtin-summary-anthropic"));
    await screen.findByTestId("provider-card-anthropic");
    fireEvent.click(screen.getByTestId("models-subpage-back"));
    await screen.findByTestId("models-open-routes");
  });
});

describe("Slice 3 — Settings Tab 3 (Browser) 1:1 43-settings-browser.png parity", () => {
  it("renders Read, Write & delete, and Sandbox browser groups with inline selects, reset-to-defaults, and destructive cookies confirm", async () => {
    await page.viewport(1280, 900);
    let permissions: BrowserPermissionMatrix = {
      visit: "deny",
      form: "allow",
      download: "deny",
      upload: "allow",
      credentials: "deny",
    };
    const putPatches: Array<Record<string, string>> = [];
    const onOpenBrowser = vi.fn();
    window.addEventListener("muse-open-browser", onOpenBrowser);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/browser-permissions" && method === "GET") {
          return jsonResponse({ permissions });
        }
        if (url === "/api/settings/browser-permissions" && method === "PUT") {
          const patch = JSON.parse(String(init?.body ?? "{}")) as Partial<BrowserPermissionMatrix>;
          putPatches.push(patch as Record<string, string>);
          permissions = { ...permissions, ...patch };
          return jsonResponse({ permissions });
        }
        if (url.startsWith("/api/browser/state")) {
          return jsonResponse({
            browser: {
              available: false,
              availability: "missing_binary",
              detail: "Chromium not installed",
              activeRunId: null,
              activeThreadId: null,
              url: "",
              title: "",
              takeoverActive: false,
              tabs: [],
            },
          });
        }
        if (url === "/api/browser/clear-cookies" && method === "POST") {
          return jsonResponse({ cleared: true });
        }
        return jsonResponse({});
      }),
    );

    try {
      render(
        <LocaleProvider>
          <SettingsModal
            onClose={() => undefined}
            theme="light"
            onSetTheme={() => undefined}
            accent="blue"
            onSetAccent={() => undefined}
            initialTab="browser"
            onSignOut={() => undefined}
          />
        </LocaleProvider>,
      );

      const panel = await screen.findByTestId("settings-browser-panel");
      const visitSelect = screen.getByTestId("browser-permission-visit") as HTMLSelectElement;
      await waitFor(() => expect(visitSelect.disabled).toBe(false));

      // 3 grouped sections matching 43-settings-browser.png
      const readHeading = within(panel).getByRole("heading", { name: "读取权限" });
      const writeHeading = within(panel).getByRole("heading", { name: "写入和删除权限" });
      const sandboxHeading = within(panel).getByRole("heading", { name: "沙箱浏览器" });

      const readGroup = readHeading.closest("section")!;
      const writeGroup = writeHeading.closest("section")!;
      const sandboxGroup = sandboxHeading.closest("section")!;

      // Group 1: Read permissions -> Visit websites with inline select & zh-CN 允许/请求/拒绝
      expect(within(readGroup).getByTestId("browser-permission-visit")).toBe(visitSelect);
      expect(visitSelect.tagName).toBe("SELECT");
      expect(visitSelect.className).toContain("bg-transparent");
      expect(Array.from(visitSelect.options).map((o) => o.textContent)).toEqual([
        "允许",
        "请求",
        "拒绝",
      ]);

      // Group 2: Write & delete permissions -> exact order credentials, form, download, upload
      const writeSelects = Array.from(
        writeGroup.querySelectorAll<HTMLSelectElement>('select[data-testid^="browser-permission-"]'),
      );
      expect(writeSelects.map((el) => el.getAttribute("data-testid"))).toEqual([
        "browser-permission-credentials",
        "browser-permission-form",
        "browser-permission-download",
        "browser-permission-upload",
      ]);
      expect(writeGroup.textContent).toContain("填写预存凭证");
      expect(within(writeGroup).getAllByRole("separator")).toHaveLength(3);

      // Group 3: Sandbox browser -> Live Browser + Reset to defaults + Clear browser cookies
      expect(within(sandboxGroup).getByTestId("settings-browser-availability")).toBeTruthy();
      const openBtn = within(sandboxGroup).getByTestId("settings-open-browser");
      expect(openBtn.className).toContain("rounded-full");
      expect(openBtn.className).toContain("h-8");
      fireEvent.click(openBtn);
      expect(onOpenBrowser).toHaveBeenCalledTimes(1);

      const resetBtn = within(sandboxGroup).getByTestId("browser-reset-defaults");
      fireEvent.click(resetBtn);
      await waitFor(() => {
        expect((screen.getByTestId("browser-permission-visit") as HTMLSelectElement).value).toBe(
          BROWSER_PERMISSION_DEFAULTS.visit,
        );
        expect((screen.getByTestId("browser-permission-form") as HTMLSelectElement).value).toBe(
          BROWSER_PERMISSION_DEFAULTS.form,
        );
        expect((screen.getByTestId("browser-permission-download") as HTMLSelectElement).value).toBe(
          BROWSER_PERMISSION_DEFAULTS.download,
        );
        expect((screen.getByTestId("browser-permission-upload") as HTMLSelectElement).value).toBe(
          BROWSER_PERMISSION_DEFAULTS.upload,
        );
        expect((screen.getByTestId("browser-permission-credentials") as HTMLSelectElement).value).toBe(
          BROWSER_PERMISSION_DEFAULTS.credentials,
        );
      });
      expect(putPatches.length).toBeGreaterThanOrEqual(1);

      // Destructive Clear browser cookies row + ConfirmBar
      const clearRowLabel = within(sandboxGroup).getByText("清除浏览器 Cookie");
      expect(clearRowLabel.className).toContain("text-text-destructive");
      const clearBtn = within(sandboxGroup).getByTestId("browser-clear-cookies");
      expect(clearBtn.getAttribute("aria-busy")).toBe("false");
      expect(clearBtn.querySelector('svg[data-icon="inline-start"]')).toBeNull();
      fireEvent.click(clearBtn);
      const confirmBar = await screen.findByTestId("browser-clear-cookies-confirm");
      expect(within(confirmBar).getAllByRole("button")).toHaveLength(2);
      fireEvent.click(within(confirmBar).getByRole("button", { name: "清除 Cookie" }));
      await waitFor(() =>
        expect(screen.getByTestId("browser-settings-notice")).toBeTruthy(),
      );

      // Zero shadow-sm or horizontal overflow (desktop & 390px mobile)
      expect(panel.querySelector(".shadow-sm")).toBeNull();
      expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);

      await page.viewport(390, 844);
      await waitFor(() => {
        expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
      });

      // Verify English locale renders canonical Allow/Ask/Deny & English group labels
      cleanup();
      window.localStorage.setItem("muse.locale", "en");
      setCurrentLocale("en");
      render(
        <LocaleProvider>
          <SettingsModal
            onClose={() => undefined}
            theme="light"
            onSetTheme={() => undefined}
            accent="blue"
            onSetAccent={() => undefined}
            initialTab="browser"
            onSignOut={() => undefined}
          />
        </LocaleProvider>,
      );
      const enPanel = await screen.findByTestId("settings-browser-panel");
      expect(within(enPanel).getByRole("heading", { name: "Read permissions" })).toBeTruthy();
      expect(
        within(enPanel).getByRole("heading", { name: "Write & delete permissions" }),
      ).toBeTruthy();
      expect(within(enPanel).getByRole("heading", { name: "Sandbox browser" })).toBeTruthy();
      const enVisit = screen.getByTestId("browser-permission-visit") as HTMLSelectElement;
      expect(Array.from(enVisit.options).map((o) => o.textContent)).toEqual([
        "Allow",
        "Ask",
        "Deny",
      ]);
    } finally {
      window.removeEventListener("muse-open-browser", onOpenBrowser);
    }
  });
});
