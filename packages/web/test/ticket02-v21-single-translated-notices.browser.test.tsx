import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GOOGLE_WORKSPACE_CONNECTOR_ID,
  type ConnectorListResponse,
  type MemorySettingsResponse,
  type ModelSettingsResponse,
  type PassthroughDomainDto,
  type PermissionPresetsDto,
  type PermissionsOverviewResponse,
  type PolicyDto,
  type RoutineDto,
  type SandboxResetResponse,
  type ThreadDto,
  type UsageOverviewResponse,
} from "@muse/shared";
import {
  McpConnectorPanelView,
  type McpConnectorsController,
} from "../src/components/connectors/mcp-connector-panel";
import { PermissionDetailPage } from "../src/components/settings/permissions/permissions-detail-page";
import { PermissionsOverview } from "../src/components/settings/permissions/permissions-overview";
import { PermissionsSettingsPanel } from "../src/components/settings/permissions-settings-panel";
import { SecureCredentialStorage } from "../src/components/settings/secure-credential-storage";
import { ConnectorsView } from "../src/components/views/connectors-view";
import { MemorySettingsPanel } from "../src/components/views/memory-settings-panel";
import { MemoryView } from "../src/components/views/memory-view";
import { RoutinesView } from "../src/components/views/routines-view";
import { SandboxResetPanel } from "../src/components/views/sandbox-reset-panel";
import { SentinelView } from "../src/components/views/sentinel-view";
import { UsageView } from "../src/components/views/usage-view";
import { LocaleProvider, setCurrentLocale, type Locale } from "../src/lib/i18n";

const NOW = "2026-12-29T00:00:00.000Z";
const CJK_RE = /[\u3400-\u9fff]/;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function setLocale(locale: Locale) {
  window.localStorage.setItem("muse.locale", locale);
  setCurrentLocale(locale);
}

const USAGE_OVERVIEW: UsageOverviewResponse = {
  budget: {
    maxStepsPerRun: 25,
    maxCostPerRunUsd: 2,
    dailyBudgetUsd: 10,
    monthlyBudgetUsd: 100,
    updatedAt: NOW,
  },
  totals: { inputTokens: 1000, outputTokens: 200, costUsd: 0.5, calls: 2 },
  today: {
    date: "2026-12-29",
    inputTokens: 1000,
    outputTokens: 200,
    costUsd: 0.5,
    calls: 2,
    limitUsd: 10,
    ratio: 0.05,
    exceeded: false,
  },
  month: {
    month: "2026-12",
    inputTokens: 1000,
    outputTokens: 200,
    costUsd: 0.5,
    calls: 2,
    limitUsd: 100,
    ratio: 0.005,
    exceeded: false,
  },
  byDay: [],
  byModel: [],
  byRole: [],
  byThread: [],
  byRoutine: [],
};

const CONNECTOR_LIST: ConnectorListResponse = {
  connectors: [
    {
      id: GOOGLE_WORKSPACE_CONNECTOR_ID,
      name: "Google Workspace",
      configured: true,
      connected: true,
      needsReauth: false,
      status: "connected",
      clientIdMasked: "1234…apps",
      redirectUri: "http://localhost:3100/api/connectors/google/callback",
      accountEmail: "owner@example.com",
      scopes: ["gmail.readonly", "calendar.readonly"],
      connectedAt: NOW,
      accessTokenExpiresAt: NOW,
      lastRefreshAt: NOW,
      lastError: null,
    },
  ],
  permissions: {
    gmail: { read: "allow", write: "ask" },
    calendar: { read: "allow", write: "allow" },
  },
};

const MEMORY_SETTINGS: MemorySettingsResponse = {
  autoExtract: true,
  embedding: { provider: null, model: null, configured: false },
};

const MODEL_SETTINGS: ModelSettingsResponse = {
  providers: [],
  routes: {
    main: { provider: null, model: null, fallback: null, configured: false },
    fast: { provider: null, model: null, fallback: null, configured: false },
    vision: { provider: null, model: null, fallback: null, configured: false },
    memory: { provider: null, model: null, fallback: null, configured: false },
  },
};

const ROUTINE: RoutineDto = {
  id: "rt-1",
  name: "Morning brief",
  scheduleType: "cron",
  cronExpression: "0 8 * * *",
  runAt: null,
  timezone: "Asia/Shanghai",
  instruction: "Summarize updates",
  threadId: "main",
  enabled: true,
  consecutiveFailures: 0,
  failureThreshold: 3,
  pausedReason: null,
  lastRunId: null,
  lastRunAt: null,
  lastStatus: null,
  lastError: null,
  nextRunAt: NOW,
  completedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
};

const MAIN_THREAD: ThreadDto = {
  id: "main",
  kind: "main",
  title: "Main Chat",
  pinned: true,
  archived: false,
  lastMessageAt: NOW,
  createdAt: NOW,
  updatedAt: NOW,
  unreadCount: 0,
  activeRunId: null,
};

const POLICY_FEED: PolicyDto = {
  id: "pol-1",
  name: "Feed",
  effect: "ask",
  target: "api.example.com",
  connector: null,
  action: null,
  host: "api.example.com",
  method: "GET",
  path: null,
  description: null,
  enabled: true,
  priority: 1,
  createdAt: NOW,
  updatedAt: NOW,
};

const PASSTHROUGH_DOMAIN: PassthroughDomainDto = {
  id: "pt-1",
  domain: "example.com",
  description: "Docs",
  enabled: true,
  createdAt: NOW,
  updatedAt: NOW,
};

const PRESETS: PermissionPresetsDto = {
  connectorDefault: "partial",
  networkDefault: "partial",
};

const OVERVIEW: PermissionsOverviewResponse = {
  groups: [
    {
      id: "direct_network",
      count: 1,
      items: [],
    },
  ],
};

function makeMcpController(): McpConnectorsController {
  return {
    servers: [],
    loading: false,
    busy: null,
    editingId: null,
    // Dictionary key "Allow" maps to "放行" in zh-CN; must render literally.
    notice: { kind: "ok", text: "Allow" },
    name: "",
    setName: vi.fn(),
    transport: "http",
    setTransport: vi.fn(),
    url: "",
    setUrl: vi.fn(),
    headersText: "",
    setHeadersText: vi.fn(),
    command: "",
    setCommand: vi.fn(),
    argsText: "",
    setArgsText: vi.fn(),
    envText: "",
    setEnvText: vi.fn(),
    editingHeaderNames: [],
    editingEnvNames: [],
    clearHeaders: false,
    setClearHeaders: vi.fn(),
    clearEnv: false,
    setClearEnv: vi.fn(),
    load: vi.fn(async () => undefined),
    beginEdit: vi.fn(),
    cancelEdit: vi.fn(),
    handleCreate: vi.fn(async () => undefined),
    handleUpdate: vi.fn(async () => undefined),
    handleTest: vi.fn(async () => undefined),
    handleToggle: vi.fn(async () => undefined),
    handleRefresh: vi.fn(async () => undefined),
    handleDelete: vi.fn(async () => undefined),
    handlePolicyChange: vi.fn(async () => undefined),
  };
}

describe("Ticket 02 v21 single-translated notices (browser)", () => {
  beforeEach(() => {
    setLocale("zh-CN");
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
    setCurrentLocale("zh-CN");
  });

  it("never double-translates dictionary-key notice text in pure presentational components", () => {
    setLocale("zh-CN");
    render(
      <LocaleProvider>
        <SecureCredentialStorage
          credentials={[]}
          loading={false}
          form={{ url: "", name: "", username: "", password: "" }}
          editingId={null}
          showFormPassword={false}
          busy={false}
          revealingId={null}
          revealed={{}}
          notice={{ kind: "ok", text: "Allow" }}
          onFieldChange={vi.fn()}
          onToggleShowFormPassword={vi.fn()}
          onSubmit={vi.fn()}
          onCancelEdit={vi.fn()}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onToggleReveal={vi.fn()}
        />
        <PermissionsOverview
          connectorDefault="partial"
          networkDefault="partial"
          onConnectorDefaultChange={vi.fn()}
          onNetworkDefaultChange={vi.fn()}
          notice={{ kind: "ok", text: "Allow" }}
          loading={false}
          rows={[]}
          onOpenDetail={vi.fn()}
        />
        <PermissionDetailPage
          title="Direct network"
          notice={{ kind: "ok", text: "Allow" }}
          onBack={vi.fn()}
        >
          <div />
        </PermissionDetailPage>
        <McpConnectorPanelView controller={makeMcpController()} />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("website-credential-notice").textContent).toBe(
      "Allow",
    );
    const permissionNotices = screen.getAllByTestId("permissions-notice");
    expect(permissionNotices.map((el) => el.textContent)).toEqual([
      "Allow",
      "Allow",
    ]);
    expect(screen.getByTestId("mcp-notice").textContent).toBe("Allow");
  });

  for (const locale of ["zh-CN", "en"] as const) {
    it(`renders single-translated notices across Usage, Connectors, Memory, and SandboxReset in ${locale}`, async () => {
      setLocale(locale);
      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url === "/api/usage/overview" && method === "GET") {
            return Promise.resolve(
              jsonResponse(
                { error: { message: "Unable to load usage overview." } },
                500,
              ),
            );
          }
          return Promise.resolve(jsonResponse({}));
        }),
      );

      render(
        <LocaleProvider>
          <UsageView />
        </LocaleProvider>,
      );
      const loadError = await screen.findByTestId("usage-load-error");
      expect(loadError.textContent).toBe(
        locale === "zh-CN"
          ? "无法加载用量总览。"
          : "Unable to load usage overview.",
      );
      if (locale === "en") expect(loadError.textContent).not.toMatch(CJK_RE);
      cleanup();

      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url === "/api/usage/overview" && method === "GET") {
            return Promise.resolve(jsonResponse(USAGE_OVERVIEW));
          }
          if (url === "/api/usage/budgets" && method === "PUT") {
            return Promise.resolve(jsonResponse({ budget: USAGE_OVERVIEW.budget }));
          }
          if (url === "/api/connectors" && method === "GET") {
            return Promise.resolve(jsonResponse(CONNECTOR_LIST));
          }
          if (url === "/api/connectors/google/permissions" && method === "PUT") {
            return Promise.resolve(
              jsonResponse({
                permissions: {
                  gmail: { read: "allow", write: "ask" },
                  calendar: { read: "allow", write: "ask" },
                },
              }),
            );
          }
          if (url === "/api/connectors/mcp" && method === "GET") {
            return Promise.resolve(jsonResponse({ servers: [] }));
          }
          if (url === "/api/memories" && method === "GET") {
            return Promise.resolve(jsonResponse({ memories: [] }));
          }
          if (url === "/api/memories" && method === "POST") {
            return Promise.resolve(
              jsonResponse({
                memory: {
                  id: 1,
                  content: "Prefer dark roast",
                  category: "fact",
                  pinned: false,
                  sourceThreadId: null,
                  sourceRunId: null,
                  hasEmbedding: false,
                  createdAt: NOW,
                  updatedAt: NOW,
                },
              }),
            );
          }
          if (url === "/api/settings/memory" && method === "GET") {
            return Promise.resolve(jsonResponse(MEMORY_SETTINGS));
          }
          if (url === "/api/settings/memory" && method === "PUT") {
            return Promise.resolve(
              jsonResponse({ ...MEMORY_SETTINGS, autoExtract: false }),
            );
          }
          if (url === "/api/settings/models" && method === "GET") {
            return Promise.resolve(jsonResponse(MODEL_SETTINGS));
          }
          if (url === "/api/sandbox/reset" && method === "POST") {
            const response: SandboxResetResponse = {
              cleared: true,
              browserProfileCleared: false,
            };
            return Promise.resolve(jsonResponse(response));
          }
          return Promise.resolve(jsonResponse({}));
        }),
      );

      render(
        <LocaleProvider>
          <UsageView />
        </LocaleProvider>,
      );
      fireEvent.click(await screen.findByTestId("budget-save"));
      const usageNotice = await screen.findByTestId("usage-notice");
      expect(usageNotice.textContent).toBe(
        locale === "zh-CN" ? "预算阈值已保存。" : "Budget thresholds saved.",
      );
      if (locale === "en") expect(usageNotice.textContent).not.toMatch(CJK_RE);
      cleanup();

      render(
        <LocaleProvider>
          <ConnectorsView />
        </LocaleProvider>,
      );
      const calendarWrite = await screen.findByTestId(
        "connector-permission-calendar-write",
      );
      fireEvent.change(calendarWrite, { target: { value: "ask" } });
      const connectorNotice = await screen.findByTestId("connector-notice");
      expect(connectorNotice.textContent).toBe(
        locale === "zh-CN"
          ? "Google 日历 写入 操作现在使用 询问。"
          : "Google Calendar write actions now use Ask.",
      );
      fireEvent.click(screen.getByTestId("mcp-submit"));
      const mcpNotice = await screen.findByTestId("mcp-notice");
      expect(mcpNotice.textContent).toBe(
        locale === "zh-CN" ? "名称必填。" : "Name is required.",
      );
      if (locale === "en") {
        expect(connectorNotice.textContent).not.toMatch(CJK_RE);
        expect(mcpNotice.textContent).not.toMatch(CJK_RE);
      }
      cleanup();

      render(
        <LocaleProvider>
          <MemoryView />
        </LocaleProvider>,
      );
      fireEvent.change(await screen.findByTestId("memory-create-content"), {
        target: { value: "Prefer dark roast" },
      });
      fireEvent.click(screen.getByTestId("memory-create-submit"));
      const memoryNotice = await screen.findByTestId("memory-notice");
      expect(memoryNotice.textContent).toBe(
        locale === "zh-CN" ? "记忆已添加。" : "Memory added.",
      );
      if (locale === "en") expect(memoryNotice.textContent).not.toMatch(CJK_RE);
      cleanup();

      render(
        <LocaleProvider>
          <MemorySettingsPanel />
        </LocaleProvider>,
      );
      fireEvent.click(await screen.findByTestId("memory-auto-extract-toggle"));
      const memorySettingsNotice = await screen.findByTestId(
        "memory-settings-notice",
      );
      expect(memorySettingsNotice.textContent).toBe(
        locale === "zh-CN"
          ? "已关闭自动记忆提炼。"
          : "Automatic Memory extraction disabled.",
      );
      if (locale === "en") {
        expect(memorySettingsNotice.textContent).not.toMatch(CJK_RE);
      }
      cleanup();

      render(
        <LocaleProvider>
          <SandboxResetPanel />
        </LocaleProvider>,
      );
      fireEvent.click(screen.getByTestId("sandbox-reset-submit"));
      const resetNotice = await screen.findByTestId("sandbox-reset-notice");
      expect(resetNotice.textContent).toBe(
        locale === "zh-CN"
          ? "已清空沙箱临时工作区并停止遗留进程。已发布的产物和浏览器登录状态均已保留。"
          : "Sandbox temporary workspace cleared and leftover processes stopped. Published Artifacts and browser login state were preserved.",
      );
      if (locale === "en") expect(resetNotice.textContent).not.toMatch(CJK_RE);
    });

    it(`renders single-translated notices across Routines, Sentinel, and Permissions in ${locale}`, async () => {
      setLocale(locale);
      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url === "/api/routines" && method === "GET") {
            return Promise.resolve(jsonResponse({ routines: [ROUTINE] }));
          }
          if (url.startsWith("/api/threads")) {
            return Promise.resolve(jsonResponse({ threads: [MAIN_THREAD] }));
          }
          if (url === "/api/settings/owner") {
            return Promise.resolve(
              jsonResponse({ timezone: "Asia/Shanghai", updatedAt: NOW }),
            );
          }
          if (url === "/api/sentinel/policies" && method === "GET") {
            return Promise.resolve(jsonResponse({ policies: [] }));
          }
          if (url === "/api/sentinel/policies" && method === "POST") {
            return Promise.resolve(jsonResponse({ policy: POLICY_FEED }));
          }
          if (url.startsWith("/api/sentinel/audit")) {
            return Promise.resolve(
              jsonResponse({
                entries: [],
                total: 0,
                summary: {
                  total: 0,
                  allow: 0,
                  ask: 0,
                  deny: 0,
                  security: 0,
                  promptInjection: 0,
                },
              }),
            );
          }
          if (url.startsWith("/api/approvals?status=all")) {
            return Promise.resolve(jsonResponse({ approvals: [] }));
          }
          if (url === "/api/settings/permission-presets") {
            return Promise.resolve(jsonResponse({ presets: PRESETS }));
          }
          if (url === "/api/sentinel/passthrough" && method === "GET") {
            return Promise.resolve(
              jsonResponse({ passthroughDomains: [PASSTHROUGH_DOMAIN] }),
            );
          }
          if (url === "/api/sentinel/passthrough/pt-1" && method === "PUT") {
            return Promise.resolve(
              jsonResponse({
                passthroughDomain: { ...PASSTHROUGH_DOMAIN, enabled: false },
              }),
            );
          }
          if (url === "/api/settings/permissions-overview") {
            return Promise.resolve(jsonResponse(OVERVIEW));
          }
          return Promise.resolve(jsonResponse({}));
        }),
      );

      render(
        <LocaleProvider>
          <RoutinesView />
        </LocaleProvider>,
      );
      fireEvent.click(await screen.findByTestId("routines-refresh"));
      const routineNotice = await screen.findByTestId("routine-notice");
      expect(routineNotice.textContent).toBe(
        locale === "zh-CN" ? "预定任务已刷新。" : "Routines refreshed.",
      );
      if (locale === "en") expect(routineNotice.textContent).not.toMatch(CJK_RE);
      cleanup();

      render(
        <LocaleProvider>
          <SentinelView />
        </LocaleProvider>,
      );
      fireEvent.change(await screen.findByTestId("policy-name-input"), {
        target: { value: "Feed" },
      });
      fireEvent.change(screen.getByTestId("policy-host-input"), {
        target: { value: "api.example.com" },
      });
      fireEvent.click(screen.getByTestId("policy-submit"));
      const sentinelNotice = await screen.findByTestId("sentinel-notice");
      expect(sentinelNotice.textContent).toBe(
        locale === "zh-CN"
          ? "策略「Feed」已创建。"
          : 'Policy "Feed" created.',
      );
      if (locale === "en") expect(sentinelNotice.textContent).not.toMatch(CJK_RE);
      cleanup();

      render(
        <LocaleProvider>
          <PermissionsSettingsPanel />
        </LocaleProvider>,
      );
      fireEvent.click(
        await screen.findByTestId("permissions-group-direct_network"),
      );
      const toggle = await screen.findByTestId("passthrough-domain-toggle");
      fireEvent.click(toggle);
      await waitFor(() =>
        expect(screen.getByTestId("permissions-notice").textContent).toBe(
          locale === "zh-CN"
            ? "已暂停直连网络域名。"
            : "Passthrough domain paused.",
        ),
      );
      if (locale === "en") {
        expect(screen.getByTestId("permissions-notice").textContent).not.toMatch(
          CJK_RE,
        );
      }
      cleanup();

      // Overview API error path renders single-translated permissions-notice.
      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL) => {
          const url = String(input);
          if (url === "/api/settings/permission-presets") {
            return Promise.resolve(
              jsonResponse(
                { error: { message: "Unable to load usage overview." } },
                500,
              ),
            );
          }
          if (url === "/api/sentinel/passthrough") {
            return Promise.resolve(jsonResponse({ passthroughDomains: [] }));
          }
          if (url === "/api/settings/permissions-overview") {
            return Promise.resolve(jsonResponse({ groups: [] }));
          }
          return Promise.resolve(jsonResponse({}));
        }),
      );
      render(
        <LocaleProvider>
          <PermissionsSettingsPanel />
        </LocaleProvider>,
      );
      const overviewError = await screen.findByTestId("permissions-notice");
      expect(overviewError.textContent).toBe(
        locale === "zh-CN"
          ? "无法加载用量总览。"
          : "Unable to load usage overview.",
      );
      if (locale === "en") expect(overviewError.textContent).not.toMatch(CJK_RE);
    });
  }
});
