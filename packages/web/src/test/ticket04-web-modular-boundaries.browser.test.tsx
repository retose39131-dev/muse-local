import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type {
  ActivityDto,
  ApprovalDto,
  ModelSettingsResponse,
  OwnerSettingsResponse,
  RunDetailResponse,
  RunDto,
  RunStepDetailDto,
  UsageOverviewResponse,
} from "@muse/shared";
import { LocaleProvider, setCurrentLocale } from "../lib/i18n";
import { ApprovalCard } from "../components/approval-card";
import { AssistantDrawer } from "../components/assistant-drawer";
import { TaskDetailModal } from "../components/task-detail-modal";
import { SettingsModal } from "../components/settings/settings-modal";
import { SettingsView } from "../components/views/settings-view";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  url: string;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => this.onopen?.());
  }

  close() {
    this.readyState = 3;
  }
}

function stubFetch(
  route: (url: string, init: RequestInit) => Response | undefined,
) {
  const calls: Array<{ method: string; url: string }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      const method = init.method ?? "GET";
      calls.push({ method, url });
      return (
        route(url, { ...init, method }) ??
        jsonResponse({ error: { message: "not found" } }, 404)
      );
    }),
  );
  return calls;
}

const NOW = "2026-12-18T10:00:00.000Z";

const PROFILE = {
  name: "Phoenix",
  locale: "zh-CN" as const,
  avatar: { kind: "preset" as const, preset: "phoenix" as const, url: null },
  updatedAt: NOW,
};

const ACTIVITY: ActivityDto = {
  runId: "run-drawer",
  threadId: "main",
  threadTitle: "主聊天",
  title: "整理 Apple Pay 买礼品卡清单",
  activitySummary: "创建了 Pockyt Shop 补货和 Apple Pay $25 礼品卡清单",
  statusPhrase: null,
  summary: "已创建清单",
  status: "completed",
  routineId: null,
  runKind: "chat",
  inputTokens: 1200,
  outputTokens: 300,
  createdAt: NOW,
  startedAt: NOW,
  completedAt: NOW,
};

const RUN: RunDto = {
  id: "run-1",
  threadId: "main",
  title: "整理 Apple Pay 买礼品卡清单",
  activitySummary: "创建了 Pockyt Shop 补货和 Apple Pay $25 礼品卡清单",
  statusPhrase: null,
  summary: "**重要**结论：已完成清单整理",
  status: "completed",
  triggerMessageId: 1,
  routineId: null,
  runKind: "chat",
  error: null,
  inputTokens: 1200,
  outputTokens: 300,
  createdAt: NOW,
  startedAt: NOW,
  completedAt: NOW,
  steps: [],
};

function makeStep(overrides: Partial<RunStepDetailDto> = {}): RunStepDetailDto {
  return {
    id: 1,
    runId: "run-1",
    stepIndex: 0,
    kind: "tool",
    status: "completed",
    provider: null,
    model: null,
    toolName: "web_search",
    inputTokens: null,
    outputTokens: null,
    detail: "搜索网页：Apple Pay 礼品卡",
    output: "搜索完成：找到 3 个可靠来源",
    error: null,
    durationMs: 20,
    subagentIndex: null,
    subagentLabel: null,
    iconKind: "search",
    startedAt: NOW,
    completedAt: NOW,
    artifacts: [],
    browserSnapshot: null,
    reasoning: null,
    summaryText: null,
    toolCallSummary: null,
    toolCalls: [],
    hasVisibleContent: false,
    isEmptyModelTurn: false,
    ...overrides,
  };
}

const RUN_DETAIL: RunDetailResponse = {
  run: RUN,
  runId: "run-1",
  threadId: "main",
  title: RUN.title,
  activitySummary: RUN.activitySummary,
  statusPhrase: null,
  summary: RUN.summary,
  status: "completed",
  routineId: null,
  runKind: "chat",
  inputTokens: 1200,
  outputTokens: 300,
  createdAt: NOW,
  startedAt: NOW,
  completedAt: NOW,
  mainSteps: [
    makeStep(),
    makeStep({
      id: 2,
      stepIndex: 1,
      toolName: "sandbox_run_command",
      detail: "运行沙箱命令",
      output: "命令输出：OK",
      iconKind: "terminal",
    }),
  ],
  subagents: [],
  artifacts: [],
  browser: null,
};

function approvalFixture(overrides: Partial<ApprovalDto> = {}): ApprovalDto {
  return {
    id: "approval-1",
    runId: "run-1",
    threadId: "main",
    toolCallId: "call-1",
    toolName: "web_request",
    actionKind: "http",
    target: "example.com",
    method: "POST",
    path: "/submit",
    params: { to: "friend@example.com", subject: "Weekend plan" },
    editedParams: null,
    status: "pending",
    decisionKind: "pending",
    decision: "pending",
    decisionScope: "once",
    riskLevel: "normal",
    riskCategory: null,
    canAlwaysAllow: true,
    site: "example.com",
    feedback: null,
    remember: false,
    policyId: null,
    policyRevoked: false,
    humanTitle: "向 example.com 提交表单",
    humanDescription: "Muse 想要向 example.com 提交表单。",
    iconKind: "web",
    createdAt: NOW,
    expiresAt: "2026-12-19T10:00:00.000Z",
    decidedAt: null,
    ...overrides,
  };
}

const MODEL_SETTINGS: ModelSettingsResponse = {
  providers: [
    {
      id: "anthropic",
      kind: "builtin",
      label: "Anthropic",
      protocol: "anthropic",
      baseUrl: null,
      configured: true,
      keyMasked: "sk-***",
      headerNames: [],
      updatedAt: NOW,
      models: ["claude-sonnet-4"],
      defaultModel: "claude-sonnet-4",
      supportsEmbedding: false,
    },
    {
      id: "custom-gw",
      kind: "custom",
      label: "My Gateway",
      protocol: "openai-compatible",
      baseUrl: "https://gateway.example.com/v1",
      configured: true,
      keyMasked: "sk-***",
      headerNames: ["X-Test"],
      updatedAt: NOW,
      models: ["gpt-4o"],
      defaultModel: "gpt-4o",
      supportsEmbedding: true,
    },
  ],
  routes: {
    reasoning: {
      role: "reasoning",
      provider: "anthropic",
      model: "claude-sonnet-4",
      configured: true,
    },
    vision: {
      role: "vision",
      provider: "anthropic",
      model: "claude-sonnet-4",
      configured: true,
    },
    memory: {
      role: "memory",
      provider: "custom-gw",
      model: "gpt-4o",
      configured: true,
    },
  },
};

const USAGE_OVERVIEW: UsageOverviewResponse = {
  budget: {
    maxStepsPerRun: 16,
    maxCostPerRunUsd: 5,
    dailyBudgetUsd: 25,
    monthlyBudgetUsd: 200,
    updatedAt: NOW,
  },
  totals: { inputTokens: 1000, outputTokens: 500, costUsd: 1.25, calls: 4 },
  today: {
    date: "2026-12-18",
    inputTokens: 100,
    outputTokens: 50,
    costUsd: 0.25,
    calls: 1,
    limitUsd: 25,
    ratio: 0.01,
    exceeded: false,
  },
  month: {
    month: "2026-12",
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

const OWNER_SETTINGS: OwnerSettingsResponse = {
  timezone: "Asia/Shanghai",
  updatedAt: NOW,
};

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  window.localStorage.clear();
  setCurrentLocale("zh-CN");
  document.documentElement.classList.remove("dark");
  await page.viewport(1280, 900);
});

describe("Ticket 04 Web modular boundaries in a real browser", () => {
  it("switches all four AssistantDrawer tabs through the extracted panels", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    stubFetch((url) => {
      if (url === "/api/assistant/status") {
        return jsonResponse({
          status: "connected",
          profile: PROFILE,
          activeRunCount: 0,
          pendingApprovalCount: 0,
          updatedAt: NOW,
        });
      }
      if (url === "/api/routines") return jsonResponse({ routines: [] });
      if (url.startsWith("/api/activities")) {
        return jsonResponse({
          groups: [{ date: "2026-12-18", activities: [ACTIVITY] }],
        });
      }
      if (url === "/api/system-files") {
        return jsonResponse({
          files: [
            {
              name: "SOUL.md",
              path: "SOUL.md",
              kind: "file",
              size: 10,
              updatedAt: NOW,
              description: null,
              editable: true,
              isCore: true,
            },
            {
              name: "MEMORY.md",
              path: "MEMORY.md",
              kind: "file",
              size: 10,
              updatedAt: NOW,
              description: null,
              editable: true,
              isCore: true,
            },
          ],
        });
      }
      if (url === "/api/settings/owner") return jsonResponse(OWNER_SETTINGS);
      if (url === "/api/sentinel/policies") return jsonResponse({ policies: [] });
      if (url.startsWith("/api/approvals")) {
        return jsonResponse({ approvals: [] });
      }
      if (url === "/api/system/overview") {
        return jsonResponse({ version: "test", sandbox: { status: "online" } });
      }
      if (url === "/api/system/activity") {
        return jsonResponse({ pendingApprovals: 0, activeRuns: [] });
      }
      if (url.startsWith("/api/connectors/gmail/inbox")) {
        return jsonResponse({
          connected: true,
          accountEmail: "owner@example.com",
          messages: [
            {
              id: "msg-1",
              threadId: "thread-msg-1",
              sender: "Alice <alice@example.com>",
              subject: "Welcome",
              snippet: "Snippet for msg-1",
              date: NOW,
            },
          ],
        });
      }
      if (url === "/api/connectors") {
        return jsonResponse({ connectors: [], permissions: {} });
      }
      if (url === "/api/connectors/mcp") return jsonResponse({ servers: [] });
      if (url.startsWith("/api/browser/state")) {
        return jsonResponse({ browser: { available: false } });
      }
      return undefined;
    });

    render(
      <LocaleProvider>
        <AssistantDrawer open onClose={() => undefined} />
      </LocaleProvider>,
    );

    await screen.findByTestId("assistant-activities-panel");
    expect(screen.getByTestId("assistant-drawer").getAttribute("data-tab")).toBe("0");
    expect((await screen.findByTestId("activity-card")).textContent).toContain(
      "整理 Apple Pay 买礼品卡清单",
    );

    await user.click(screen.getByTestId("assistant-tab-1"));
    await screen.findByTestId("assistant-sentinel-panel");
    expect(screen.getByTestId("assistant-drawer").getAttribute("data-tab")).toBe("1");

    await user.click(screen.getByTestId("assistant-tab-2"));
    await screen.findByTestId("assistant-identity-panel");
    expect(screen.getByTestId("identity-soul-card").textContent).toContain("12.18.26");
    expect(screen.getByTestId("identity-memory-card")).toBeTruthy();
    expect(screen.getByTestId("assistant-drawer").getAttribute("data-tab")).toBe("2");

    await user.click(screen.getByTestId("assistant-tab-3"));
    await screen.findByTestId("assistant-email-panel");
    const emailItem = await screen.findByTestId("email-inbox-item");
    expect(emailItem.textContent).toContain("Welcome");
    expect(screen.getByTestId("assistant-drawer").getAttribute("data-tab")).toBe("3");
  });

  it("renders TaskDetailModal as a two-column timeline and detail pane", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    stubFetch((url) => {
      if (url === "/api/runs/run-1/detail") return jsonResponse(RUN_DETAIL);
      return undefined;
    });
    const user = userEvent.setup();
    render(
      <LocaleProvider>
        <TaskDetailModal runId="run-1" onClose={() => undefined} />
      </LocaleProvider>,
    );

    await screen.findByTestId("task-detail-summary-markdown");
    const timeline = screen.getByTestId("task-timeline");
    const pane = screen.getByTestId("task-detail-pane");
    const timelineRect = timeline.getBoundingClientRect();
    const paneRect = pane.getBoundingClientRect();
    expect(timelineRect.width).toBeGreaterThan(200);
    expect(paneRect.width).toBeGreaterThan(timelineRect.width);
    expect(timelineRect.right).toBeLessThanOrEqual(paneRect.left + 1);
    expect(Math.abs(timelineRect.top - paneRect.top)).toBeLessThanOrEqual(2);

    const steps = within(timeline).getAllByTestId("task-timeline-step");
    expect(steps).toHaveLength(2);
    await user.click(steps[0]!);
    const stepPane = await screen.findByTestId("task-detail-step");
    expect(stepPane.textContent).toContain("搜索网页：Apple Pay 礼品卡");
    expect(screen.getByTestId("task-step-output").textContent).toContain(
      "搜索完成：找到 3 个可靠来源",
    );

    await user.click(screen.getByTestId("task-summary-select"));
    await screen.findByTestId("task-detail-summary");
    expect(screen.getByTestId("task-detail-summary-markdown").textContent).toContain(
      "重要结论",
    );
  });

  it("drives all five ApprovalCard authorization tiers and the edit panel", async () => {
    const onDecide = vi.fn(async () => true);
    const user = userEvent.setup();
    render(
      <LocaleProvider>
        <ApprovalCard approval={approvalFixture()} pending={false} onDecide={onDecide} />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("approval-params").textContent).toContain("Weekend plan");
    await user.click(screen.getByTestId("approval-approve"));
    await waitFor(() =>
      expect(onDecide).toHaveBeenLastCalledWith("approval-1", {
        action: "approve",
        scope: "once",
      }),
    );
    await user.click(screen.getByTestId("approval-allow-task"));
    await waitFor(() =>
      expect(onDecide).toHaveBeenLastCalledWith("approval-1", {
        action: "approve",
        scope: "task",
      }),
    );
    await user.click(screen.getByTestId("approval-allow-site"));
    await waitFor(() =>
      expect(onDecide).toHaveBeenLastCalledWith("approval-1", {
        action: "approve",
        scope: "site",
      }),
    );
    await user.click(screen.getByTestId("approval-allow-always"));
    await waitFor(() =>
      expect(onDecide).toHaveBeenLastCalledWith("approval-1", {
        action: "approve",
        scope: "always",
      }),
    );
    await user.click(screen.getByTestId("approval-edit-toggle"));
    await screen.findByTestId("approval-edit-params");
    fireEvent.change(screen.getByTestId("approval-edit-params"), {
      target: { value: '{"to":"new@example.com","subject":"Updated"}' },
    });
    await user.click(screen.getByTestId("approval-edit-submit"));
    await waitFor(() =>
      expect(onDecide).toHaveBeenLastCalledWith("approval-1", {
        action: "edit_approve",
        params: { to: "new@example.com", subject: "Updated" },
        scope: "once",
      }),
    );
  });

  it("renders the extracted SettingsView sub-panels with working appearance controls", async () => {
    const onSetTheme = vi.fn();
    stubFetch((url) => {
      if (url === "/api/settings/models") return jsonResponse(MODEL_SETTINGS);
      if (url === "/api/settings/owner") return jsonResponse(OWNER_SETTINGS);
      if (url === "/api/settings/memory") {
        return jsonResponse({
          autoExtract: true,
          embedding: { provider: null, model: null, configured: false },
        });
      }
      if (url === "/api/auth/passkeys") return jsonResponse({ passkeys: [] });
      if (url === "/api/notifications/settings") {
        return jsonResponse({
          settings: {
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
            updatedAt: NOW,
          },
          vapidPublicKey: "test",
        });
      }
      if (url === "/api/notifications/webhooks") {
        return jsonResponse({ webhooks: [] });
      }
      if (url.startsWith("/api/notifications/logs")) {
        return jsonResponse({ logs: [] });
      }
      if (url === "/api/heartbeat/settings") {
        return jsonResponse({
          enabled: true,
          intervalMinutes: 30,
          nextCheckAt: null,
          lastCheckedAt: null,
          updatedAt: NOW,
        });
      }
      return undefined;
    });
    const user = userEvent.setup();
    render(
      <LocaleProvider>
        <SettingsView theme="light" onSetTheme={onSetTheme} />
      </LocaleProvider>,
    );

    await screen.findByTestId("provider-card-anthropic");
    expect(screen.getByTestId("settings-theme-light")).toBeTruthy();
    expect(screen.getByTestId("custom-providers-section")).toBeTruthy();
    expect(screen.getByTestId("custom-provider-card")).toBeTruthy();
    expect(screen.getByTestId("model-route-reasoning")).toBeTruthy();
    expect(screen.getByTestId("model-route-vision")).toBeTruthy();
    expect(screen.getByTestId("model-route-memory")).toBeTruthy();
    await user.click(screen.getByTestId("settings-theme-dark"));
    expect(onSetTheme).toHaveBeenCalledWith("dark");
  });

  it("renders extracted SettingsView panels and switches SettingsModal panels", async () => {
    const user = userEvent.setup();
    stubFetch((url) => {
      if (url === "/api/settings/models") return jsonResponse(MODEL_SETTINGS);
      if (url === "/api/usage/overview") return jsonResponse(USAGE_OVERVIEW);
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
      if (url === "/api/settings/owner") return jsonResponse(OWNER_SETTINGS);
      if (url === "/api/auth/passkeys") return jsonResponse({ passkeys: [] });
      return undefined;
    });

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

    await screen.findByTestId("models-open-builtin");
    expect(screen.getByTestId("custom-providers-section")).toBeTruthy();
    expect(screen.getByTestId("custom-provider-card").getAttribute("data-provider-id")).toBe(
      "custom-gw",
    );

    await user.click(screen.getByTestId("models-open-builtin"));
    await screen.findByTestId("provider-card-anthropic");
    expect(screen.getByTestId("provider-mask-anthropic").textContent).toContain("sk-***");
    await user.click(screen.getByTestId("models-subpage-back"));

    await user.click(screen.getByTestId("models-open-routes"));
    expect((await screen.findByTestId("model-route-reasoning")).textContent).toContain(
      "Anthropic",
    );
    await user.click(screen.getByTestId("models-subpage-back"));

    await user.click(screen.getByTestId("settings-nav-general"));
    await screen.findByTestId("settings-general-panel");
    expect(screen.queryByTestId("models-open-builtin")).toBeNull();

    await user.click(screen.getByTestId("settings-nav-models"));
    await screen.findByTestId("models-open-builtin");
    expect(screen.getByTestId("custom-provider-card")).toBeTruthy();
  });
});
