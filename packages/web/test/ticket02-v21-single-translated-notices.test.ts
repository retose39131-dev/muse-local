import { createElement, type FormEvent, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GOOGLE_WORKSPACE_CONNECTOR_ID,
  type ApprovalDto,
  type ApprovalListResponse,
  type ApprovalResponse,
  type ApprovalRevokeResponse,
  type AuditLogListResponse,
  type ConnectorListResponse,
  type ConnectorPermissionsDto,
  type GoogleWorkspaceConnectorDto,
  type McpServerDto,
  type McpToolDto,
  type MemoryDto,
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
  type WebsiteCredentialDto,
} from "@muse/shared";
import { useConnectors } from "../src/hooks/use-connectors";
import { useMcpConnectors } from "../src/hooks/use-mcp-connectors";
import { useMemory } from "../src/hooks/use-memory";
import { useMemorySettings } from "../src/hooks/use-memory-settings";
import { usePassthroughDomains } from "../src/hooks/use-passthrough-domains";
import { usePermissionsSettings } from "../src/hooks/use-permissions-settings";
import { useRoutines } from "../src/hooks/use-routines";
import { useSandboxReset } from "../src/hooks/use-sandbox-reset";
import { useSentinel } from "../src/hooks/use-sentinel";
import { useUsage } from "../src/hooks/use-usage";
import { useWebsiteCredentials } from "../src/hooks/use-website-credentials";
import { LocaleProvider, setCurrentLocale, type Locale } from "../src/lib/i18n";
import {
  formatMcpCreateNotice,
  formatMcpRefreshNotice,
  formatMcpTestNotice,
} from "../src/lib/mcp-connector-status";
import { translateText } from "../src/lib/i18n";

const NOW = "2026-12-29T00:00:00.000Z";
const CJK_RE = /[\u3400-\u9fff]/;

function wrapper({ children }: { children: ReactNode }) {
  return createElement(LocaleProvider, null, children);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function fakeSubmitEvent(): FormEvent<HTMLFormElement> {
  return {
    preventDefault: vi.fn(),
  } as unknown as FormEvent<HTMLFormElement>;
}

function setTestLocale(locale: Locale, syncCurrent = true) {
  window.localStorage.setItem("muse.locale", locale);
  if (syncCurrent) setCurrentLocale(locale);
}

function makeMcpTool(overrides: Partial<McpToolDto> = {}): McpToolDto {
  return {
    id: "tool-1",
    serverId: "mcp-1",
    name: "search",
    agentToolName: "mcp_acme_search",
    description: "Search docs",
    inputSchema: { type: "object", properties: {} },
    annotations: null,
    readOnly: true,
    defaultEffect: "ask",
    effect: "ask",
    policyId: null,
    isOverride: false,
    discoveredAt: NOW,
    ...overrides,
  };
}

function makeMcpServer(overrides: Partial<McpServerDto> = {}): McpServerDto {
  return {
    id: "mcp-1",
    name: "Acme",
    transport: "http",
    url: "https://mcp.example.com",
    command: null,
    args: [],
    headerNames: [],
    envNames: [],
    enabled: true,
    status: "connected",
    lastError: null,
    serverName: "Acme MCP",
    serverVersion: "1.0.0",
    protocolVersion: "2025-03-26",
    restartCount: 0,
    createdAt: NOW,
    updatedAt: NOW,
    tools: [makeMcpTool()],
    ...overrides,
  };
}

function makeGoogleConnector(
  overrides: Partial<GoogleWorkspaceConnectorDto> = {},
): GoogleWorkspaceConnectorDto {
  return {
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
    ...overrides,
  };
}

function makeConnectorPermissions(
  overrides: Partial<ConnectorPermissionsDto> = {},
): ConnectorPermissionsDto {
  return {
    gmail: { read: "allow", write: "ask" },
    calendar: { read: "allow", write: "ask" },
    ...overrides,
  };
}

function makeMemory(overrides: Partial<MemoryDto> = {}): MemoryDto {
  return {
    id: 1,
    content: "Prefers concise reports",
    category: "preference",
    pinned: false,
    sourceThreadId: null,
    sourceRunId: null,
    hasEmbedding: false,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeMemorySettings(
  overrides: Partial<MemorySettingsResponse> = {},
): MemorySettingsResponse {
  return {
    autoExtract: true,
    embedding: {
      provider: null,
      model: null,
      configured: false,
    },
    ...overrides,
  };
}

function makeRoutine(overrides: Partial<RoutineDto> = {}): RoutineDto {
  return {
    id: "rt-1",
    name: "Morning brief",
    scheduleType: "cron",
    cronExpression: "0 8 * * *",
    runAt: null,
    timezone: "Asia/Shanghai",
    instruction: "Summarize top updates",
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
    ...overrides,
  };
}

function makeThread(overrides: Partial<ThreadDto> = {}): ThreadDto {
  return {
    id: "main",
    kind: "main",
    title: "Main Chat",
    pinned: true,
    titleManuallySet: false,
    archived: false,
    lastReadAt: null,
    unreadCount: 0,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeApproval(overrides: Partial<ApprovalDto> = {}): ApprovalDto {
  return {
    id: "apr-1",
    runId: "run-1",
    threadId: "main",
    toolCallId: "tc-1",
    toolName: "http_request",
    actionKind: "http",
    target: "api.example.com",
    method: "POST",
    path: "/items",
    params: {},
    editedParams: null,
    status: "pending",
    decisionKind: "pending",
    decision: "pending",
    decisionScope: "once",
    riskLevel: "normal",
    riskCategory: null,
    canAlwaysAllow: true,
    site: "api.example.com",
    feedback: null,
    remember: false,
    policyId: null,
    policyRevoked: false,
    humanTitle: "Call api.example.com",
    humanDescription: "Send POST request",
    iconKind: "web",
    createdAt: NOW,
    expiresAt: "2026-12-30T00:00:00.000Z",
    decidedAt: null,
    ...overrides,
  };
}

function makePolicy(overrides: Partial<PolicyDto> = {}): PolicyDto {
  return {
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
    ...overrides,
  };
}

function makePassthroughDomain(
  overrides: Partial<PassthroughDomainDto> = {},
): PassthroughDomainDto {
  return {
    id: "pt-1",
    domain: "example.com",
    description: "Docs",
    enabled: true,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeCredential(
  overrides: Partial<WebsiteCredentialDto> = {},
): WebsiteCredentialDto {
  return {
    id: "cred-1",
    url: "https://example.com/login",
    host: "example.com",
    name: "Example",
    username: "owner@example.com",
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeUsageOverview(): UsageOverviewResponse {
  return {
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
}

const EMPTY_AUDIT: AuditLogListResponse = {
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
};

const DEFAULT_PRESETS: PermissionPresetsDto = {
  connectorDefault: "partial",
  networkDefault: "partial",
};

const EMPTY_OVERVIEW: PermissionsOverviewResponse = {
  groups: [],
};

const EMPTY_MODEL_SETTINGS: ModelSettingsResponse = {
  providers: [],
  routes: {
    reasoning: { role: "reasoning", provider: null, model: null, configured: false },
    vision: { role: "vision", provider: null, model: null, configured: false },
    memory: { role: "memory", provider: null, model: null, configured: false },
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState({}, "", "/");
  window.localStorage.clear();
  setCurrentLocale("zh-CN");
});

describe("Ticket 02 v21 hook-boundary single-translated notices", () => {
  for (const locale of ["zh-CN", "en"] as const) {
    it(`translates MCP connector notices once in ${locale}`, async () => {
      setTestLocale(locale);
      const t = (text: string, vars?: Record<string, string | number>) =>
        translateText(locale, text, vars);
      const connected = makeMcpServer();
      const failed = makeMcpServer({
        status: "error",
        lastError: "Unable to load usage overview.",
        tools: [],
      });
      const failedUnknown = makeMcpServer({
        status: "error",
        lastError: "ECONNREFUSED 127.0.0.1:9999",
        tools: [],
      });

      expect(formatMcpCreateNotice(connected, t).text).toBe(
        locale === "zh-CN"
          ? 'MCP 服务「Acme」已连接，发现 1 个工具。'
          : 'MCP server "Acme" connected with 1 discovered tool(s).',
      );
      expect(formatMcpCreateNotice(failed, t).text).toBe(
        locale === "zh-CN"
          ? 'MCP 服务「Acme」已保存但连接失败：无法加载用量总览。'
          : 'MCP server "Acme" saved but connection failed: Unable to load usage overview.',
      );
      expect(formatMcpTestNotice({ ok: false, error: null, tools: [] }, t).text).toBe(
        locale === "zh-CN"
          ? "连接测试失败：未知错误"
          : "Connection test failed: unknown error",
      );
      expect(formatMcpRefreshNotice(failedUnknown, t).text).toBe(
        locale === "zh-CN"
          ? 'MCP 服务「Acme」刷新失败：ECONNREFUSED 127.0.0.1:9999'
          : 'MCP server "Acme" refresh failed: ECONNREFUSED 127.0.0.1:9999',
      );

      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url === "/api/connectors/mcp" && method === "GET") {
            return Promise.resolve(jsonResponse({ servers: [connected] }));
          }
          if (url === "/api/connectors/mcp" && method === "POST") {
            return Promise.resolve(jsonResponse({ server: connected }));
          }
          if (
            url === "/api/connectors/mcp/mcp-1/tools/search/policy" &&
            method === "PUT"
          ) {
            return Promise.resolve(
              jsonResponse({
                server: connected,
                tool: makeMcpTool({ effect: "allow" }),
              }),
            );
          }
          if (url === "/api/connectors/mcp/mcp-1/test" && method === "POST") {
            return Promise.resolve(
              jsonResponse({ error: { message: "Name is required." } }, 400),
            );
          }
          return Promise.resolve(jsonResponse({}));
        }),
      );

      const { result } = renderHook(() => useMcpConnectors(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));

      act(() => {
        result.current.setName("Acme");
        result.current.setUrl("https://mcp.example.com");
      });
      await act(async () => {
        await result.current.handleCreate(fakeSubmitEvent());
      });
      expect(result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? 'MCP 服务「Acme」已连接，发现 1 个工具。'
          : 'MCP server "Acme" connected with 1 discovered tool(s).',
      );

      await act(async () => {
        await result.current.handlePolicyChange(connected, "search", "allow");
      });
      expect(result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "工具 search 的策略已设为 放行。"
          : "Policy for search set to Allow.",
      );

      await act(async () => {
        await result.current.handleTest(connected);
      });
      expect(result.current.notice?.text).toBe(
        locale === "zh-CN" ? "名称必填。" : "Name is required.",
      );
      if (locale === "en") expect(result.current.notice?.text).not.toMatch(CJK_RE);
    });

    it(`translates Connector notices via LocaleProvider even before currentLocale sync in ${locale}`, async () => {
      // Intentionally set localStorage only and invert global currentLocale
      // to verify useConnectors uses LocaleProvider's t() on query-param errors.
      window.localStorage.setItem("muse.locale", locale);
      setCurrentLocale(locale === "zh-CN" ? "en" : "zh-CN");
      window.history.replaceState(
        {},
        "",
        "/?view=connectors&google=error&message=Google%20authorization%20failed.%20Try%20connecting%20again.",
      );

      const connectorList: ConnectorListResponse = {
        connectors: [makeGoogleConnector()],
        permissions: makeConnectorPermissions(),
      };
      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url === "/api/connectors" && method === "GET") {
            return Promise.resolve(jsonResponse(connectorList));
          }
          if (url === "/api/connectors/google/permissions" && method === "PUT") {
            return Promise.resolve(
              jsonResponse({
                permissions: makeConnectorPermissions({
                  calendar: { read: "allow", write: "ask" },
                }),
              }),
            );
          }
          return Promise.resolve(jsonResponse({}));
        }),
      );

      const { result } = renderHook(() => useConnectors(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "Google 授权失败，请重新连接。"
          : "Google authorization failed. Try connecting again.",
      );

      await act(async () => {
        await result.current.handlePermissionChange("calendar", "write", "ask");
      });
      expect(result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "Google 日历 写入 操作现在使用 询问。"
          : "Google Calendar write actions now use Ask.",
      );
      if (locale === "en") expect(result.current.notice?.text).not.toMatch(CJK_RE);
    });

    it(`translates Memory and MemorySettings notices once in ${locale}`, async () => {
      setTestLocale(locale);
      const settings = makeMemorySettings();
      const mem = makeMemory();
      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url === "/api/memories" && method === "GET") {
            return Promise.resolve(jsonResponse({ memories: [mem] }));
          }
          if (url === "/api/memories/import" && method === "POST") {
            return Promise.resolve(
              jsonResponse({ imported: 3, skipped: 1, total: 4 }),
            );
          }
          if (url === "/api/settings/memory" && method === "GET") {
            return Promise.resolve(jsonResponse(settings));
          }
          if (url === "/api/settings/memory" && method === "PUT") {
            const body = JSON.parse(String(init?.body ?? "{}")) as Record<
              string,
              unknown
            >;
            if ("autoExtract" in body) {
              return Promise.resolve(
                jsonResponse(makeMemorySettings({ autoExtract: false })),
              );
            }
            return Promise.resolve(
              jsonResponse({
                error: { message: "Unable to load Memory settings." },
              }, 500),
            );
          }
          if (url === "/api/settings/models" && method === "GET") {
            return Promise.resolve(jsonResponse(EMPTY_MODEL_SETTINGS));
          }
          return Promise.resolve(jsonResponse({}));
        }),
      );

      const memoryHook = renderHook(() => useMemory(), { wrapper });
      await waitFor(() => expect(memoryHook.result.current.loading).toBe(false));
      await act(async () => {
        await memoryHook.result.current.importMarkdown("  ");
      });
      expect(memoryHook.result.current.notice?.text).toBe(
        locale === "zh-CN" ? "请粘贴要导入的 Markdown。" : "Paste Markdown to import.",
      );
      await act(async () => {
        await memoryHook.result.current.importMarkdown("- Prefers coffee");
      });
      expect(memoryHook.result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "已导入 3 条记忆（跳过 1 条重复）。"
          : "Imported 3 memories (1 duplicates skipped).",
      );
      if (locale === "en") {
        expect(memoryHook.result.current.notice?.text).not.toMatch(CJK_RE);
      }

      const settingsHook = renderHook(() => useMemorySettings(), { wrapper });
      await waitFor(() =>
        expect(settingsHook.result.current.loading).toBe(false),
      );
      await act(async () => {
        await settingsHook.result.current.handleToggleAuto();
      });
      expect(settingsHook.result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "已关闭自动记忆提炼。"
          : "Automatic Memory extraction disabled.",
      );
      await act(async () => {
        await settingsHook.result.current.handleSaveEmbedding();
      });
      expect(settingsHook.result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "无法加载记忆设置。"
          : "Unable to load Memory settings.",
      );
      if (locale === "en") {
        expect(settingsHook.result.current.notice?.text).not.toMatch(CJK_RE);
      }
    });

    it(`translates Routine notices once in ${locale}`, async () => {
      setTestLocale(locale);
      const routine = makeRoutine();
      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url === "/api/routines" && method === "GET") {
            return Promise.resolve(jsonResponse({ routines: [routine] }));
          }
          if (url === "/api/routines" && method === "POST") {
            return Promise.resolve(jsonResponse({ routine }));
          }
          if (url === "/api/routines/rt-1/pause" && method === "POST") {
            return Promise.resolve(
              jsonResponse({ routine: makeRoutine({ enabled: false }) }),
            );
          }
          if (url.startsWith("/api/threads")) {
            return Promise.resolve(jsonResponse({ threads: [makeThread()] }));
          }
          if (url === "/api/settings/owner") {
            return Promise.resolve(
              jsonResponse({ timezone: "Asia/Shanghai", updatedAt: NOW }),
            );
          }
          return Promise.resolve(jsonResponse({}));
        }),
      );

      const { result } = renderHook(() => useRoutines(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => {
        await result.current.handleCreate(fakeSubmitEvent());
      });
      expect(result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "请填写名称与指令。"
          : "Name and instruction are required.",
      );

      act(() => {
        result.current.setName("Morning brief");
        result.current.setInstruction("Summarize top updates");
      });
      await act(async () => {
        await result.current.handleCreate(fakeSubmitEvent());
      });
      expect(result.current.notice?.text).toBe(
        locale === "zh-CN" ? "预定任务已创建。" : "Routine scheduled.",
      );

      await act(async () => {
        await result.current.handleToggleEnabled(routine);
      });
      expect(result.current.notice?.text).toBe(
        locale === "zh-CN" ? "预定任务已暂停。" : "Routine paused.",
      );

      await act(async () => {
        await result.current.handleRefresh();
      });
      expect(result.current.notice?.text).toBe(
        locale === "zh-CN" ? "预定任务已刷新。" : "Routines refreshed.",
      );
      if (locale === "en") expect(result.current.notice?.text).not.toMatch(CJK_RE);
    });

    it(`translates Sentinel approval, policy, and audit export notices once in ${locale}`, async () => {
      setTestLocale(locale);
      const pending = makeApproval();
      const denied = makeApproval({ status: "denied", decidedAt: NOW });
      const revoked = makeApproval({
        status: "approved",
        policyRevoked: true,
        decidedAt: NOW,
      });
      const approvalsBody: ApprovalListResponse = { approvals: [pending] };

      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url === "/api/sentinel/policies" && method === "GET") {
            return Promise.resolve(jsonResponse({ policies: [] }));
          }
          if (url === "/api/sentinel/policies" && method === "POST") {
            return Promise.resolve(jsonResponse({ policy: makePolicy() }));
          }
          if (url.startsWith("/api/sentinel/audit/export")) {
            return Promise.resolve(
              jsonResponse({ error: { message: "Name is required." } }, 400),
            );
          }
          if (url.startsWith("/api/sentinel/audit")) {
            return Promise.resolve(jsonResponse(EMPTY_AUDIT));
          }
          if (url.startsWith("/api/approvals?status=all")) {
            return Promise.resolve(jsonResponse(approvalsBody));
          }
          if (url === "/api/approvals/apr-1/decision" && method === "POST") {
            const response: ApprovalResponse = { approval: denied };
            return Promise.resolve(jsonResponse(response));
          }
          if (url === "/api/approvals/apr-1/revoke" && method === "POST") {
            const response: ApprovalRevokeResponse = {
              approval: revoked,
              policyId: "pol-1",
              revoked: true,
            };
            return Promise.resolve(jsonResponse(response));
          }
          return Promise.resolve(jsonResponse({}));
        }),
      );

      const { result } = renderHook(() => useSentinel(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => {
        await result.current.handleDecideApproval("apr-1", {
          action: "deny",
          feedback: "Blocked in test",
        });
      });
      expect(result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "已对 api.example.com 作出审批：已拒绝。"
          : "Approval denied for api.example.com.",
      );

      await act(async () => {
        await result.current.handleRevokeApproval("apr-1");
      });
      expect(result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "已撤销 api.example.com 的持久始终允许策略。"
          : "Revoked persistent allow Policy for api.example.com.",
      );

      // Policy named "Feed" is also a dictionary key ("动态"); single translation preserves it intact.
      act(() => {
        result.current.setForm({
          ...result.current.form,
          name: "Feed",
          host: "api.example.com",
        });
      });
      await act(async () => {
        await result.current.handleSubmit(fakeSubmitEvent());
      });
      expect(result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "策略「Feed」已创建。"
          : 'Policy "Feed" created.',
      );

      await act(async () => {
        await result.current.handleExportAudit("csv");
      });
      expect(result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "导出审计日志失败：名称必填。"
          : "Failed to export audit log: Name is required.",
      );
      if (locale === "en") expect(result.current.notice?.text).not.toMatch(CJK_RE);
    });

    it(`translates Permissions and Passthrough domain notices once in ${locale}`, async () => {
      setTestLocale(locale);
      const domain = makePassthroughDomain();
      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url === "/api/settings/permission-presets") {
            return Promise.resolve(jsonResponse({ presets: DEFAULT_PRESETS }));
          }
          if (url === "/api/sentinel/passthrough" && method === "GET") {
            return Promise.resolve(jsonResponse({ passthroughDomains: [domain] }));
          }
          if (url === "/api/sentinel/passthrough/pt-1" && method === "PUT") {
            const body = JSON.parse(String(init?.body ?? "{}")) as {
              enabled: boolean;
            };
            return Promise.resolve(
              jsonResponse({
                passthroughDomain: makePassthroughDomain({ enabled: body.enabled }),
              }),
            );
          }
          if (url === "/api/settings/permissions-overview") {
            return Promise.resolve(jsonResponse(EMPTY_OVERVIEW));
          }
          if (url === "/api/settings/permissions/reset" && method === "POST") {
            return Promise.resolve(
              jsonResponse({
                permissions: {
                  visit: "allow",
                  download: "ask",
                  upload: "ask",
                  clipboard: "ask",
                  geolocation: "deny",
                  camera: "deny",
                  microphone: "deny",
                  notifications: "ask",
                  cookies: "allow",
                },
                presets: DEFAULT_PRESETS,
                policiesRemoved: 0,
              }),
            );
          }
          return Promise.resolve(jsonResponse({}));
        }),
      );

      const permissionsHook = renderHook(() => usePermissionsSettings(), {
        wrapper,
      });
      await waitFor(() =>
        expect(permissionsHook.result.current.loading).toBe(false),
      );
      await act(async () => {
        await permissionsHook.result.current.resetDefaults();
      });
      expect(permissionsHook.result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "已恢复默认审批设置。"
          : "Approval defaults restored.",
      );

      const passthroughHook = renderHook(() => usePassthroughDomains(), {
        wrapper,
      });
      await act(async () => {
        await passthroughHook.result.current.toggleDomain(domain, false);
      });
      expect(passthroughHook.result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "已暂停直连网络域名。"
          : "Passthrough domain paused.",
      );
      await act(async () => {
        await passthroughHook.result.current.toggleDomain(domain, true);
      });
      expect(passthroughHook.result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "已启用直连网络域名。"
          : "Passthrough domain enabled.",
      );
      if (locale === "en") {
        expect(passthroughHook.result.current.notice?.text).not.toMatch(CJK_RE);
      }
    });

    it(`translates WebsiteCredential, SandboxReset, and Usage notices once in ${locale}`, async () => {
      setTestLocale(locale);
      const cred = makeCredential();
      const usageOverview = makeUsageOverview();
      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url === "/api/credentials" && method === "GET") {
            return Promise.resolve(jsonResponse({ credentials: [cred] }));
          }
          if (url === "/api/credentials" && method === "POST") {
            return Promise.resolve(jsonResponse({ credential: cred }));
          }
          if (url === "/api/credentials/cred-1" && method === "PUT") {
            return Promise.resolve(jsonResponse({ credential: cred }));
          }
          if (url === "/api/credentials/cred-1" && method === "DELETE") {
            return Promise.resolve(new Response(null, { status: 204 }));
          }
          if (url === "/api/sandbox/reset" && method === "POST") {
            const body = JSON.parse(String(init?.body ?? "{}")) as {
              clearBrowserProfile?: boolean;
            };
            const response: SandboxResetResponse = {
              cleared: true,
              browserProfileCleared: body.clearBrowserProfile === true,
              artifactsPreserved: true,
            };
            return Promise.resolve(jsonResponse(response));
          }
          if (url === "/api/usage/overview" && method === "GET") {
            return Promise.resolve(jsonResponse(usageOverview));
          }
          if (url === "/api/usage/budgets" && method === "PUT") {
            return Promise.resolve(jsonResponse({ budget: usageOverview.budget }));
          }
          return Promise.resolve(jsonResponse({}));
        }),
      );

      const credHook = renderHook(() => useWebsiteCredentials(), { wrapper });
      await waitFor(() => expect(credHook.result.current.loading).toBe(false));
      await act(async () => {
        await credHook.result.current.submit(fakeSubmitEvent());
      });
      expect(credHook.result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "网址、名称和账号为必填项。"
          : "Website URL, name and username are required.",
      );
      act(() => {
        credHook.result.current.setField("url", "https://example.com/login");
        credHook.result.current.setField("name", "Example");
        credHook.result.current.setField("username", "owner@example.com");
        credHook.result.current.setField("password", "super-secret");
      });
      await act(async () => {
        await credHook.result.current.submit(fakeSubmitEvent());
      });
      expect(credHook.result.current.notice?.text).toBe(
        locale === "zh-CN" ? "网站凭证已保存。" : "Website credential saved.",
      );
      act(() => {
        credHook.result.current.startEdit(cred);
      });
      await act(async () => {
        await credHook.result.current.submit(fakeSubmitEvent());
      });
      expect(credHook.result.current.notice?.text).toBe(
        locale === "zh-CN" ? "网站凭证已更新。" : "Website credential updated.",
      );
      await act(async () => {
        await credHook.result.current.remove(cred);
      });
      expect(credHook.result.current.notice?.text).toBe(
        locale === "zh-CN" ? "网站凭证已删除。" : "Website credential deleted.",
      );

      const resetHook = renderHook(() => useSandboxReset(), { wrapper });
      await act(async () => {
        await resetHook.result.current.handleReset();
      });
      expect(resetHook.result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "已清空沙箱临时工作区并停止遗留进程。已发布的产物和浏览器登录状态均已保留。"
          : "Sandbox temporary workspace cleared and leftover processes stopped. Published Artifacts and browser login state were preserved.",
      );
      act(() => {
        resetHook.result.current.setClearBrowserProfile(true);
      });
      await act(async () => {
        await resetHook.result.current.handleReset();
      });
      expect(resetHook.result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "已清空沙箱临时工作区和浏览器登录状态。已发布的产物仍保留在资源库。"
          : "Sandbox temporary workspace and browser login state cleared. Published Artifacts remain in the Library.",
      );

      const usageHook = renderHook(() => useUsage(), { wrapper });
      await waitFor(() => expect(usageHook.result.current.loading).toBe(false));
      act(() => {
        usageHook.result.current.setDraft({
          maxStepsPerRun: "0",
          maxCostPerRunUsd: "2",
          dailyBudgetUsd: "10",
          monthlyBudgetUsd: "100",
        });
      });
      await act(async () => {
        await usageHook.result.current.handleSaveBudgets(fakeSubmitEvent());
      });
      expect(usageHook.result.current.notice?.text).toBe(
        locale === "zh-CN"
          ? "请输入有效的正整数步数阈值和非负 USD 预算。"
          : "Enter valid positive thresholds for steps and non-negative USD budgets.",
      );
      act(() => {
        usageHook.result.current.setDraft({
          maxStepsPerRun: "25",
          maxCostPerRunUsd: "2",
          dailyBudgetUsd: "10",
          monthlyBudgetUsd: "100",
        });
      });
      await act(async () => {
        await usageHook.result.current.handleSaveBudgets(fakeSubmitEvent());
      });
      expect(usageHook.result.current.notice?.text).toBe(
        locale === "zh-CN" ? "预算阈值已保存。" : "Budget thresholds saved.",
      );
      if (locale === "en") {
        expect(usageHook.result.current.notice?.text).not.toMatch(CJK_RE);
      }
    });
  }
});
