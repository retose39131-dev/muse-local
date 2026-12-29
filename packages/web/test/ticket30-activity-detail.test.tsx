import { render, renderHook, screen, waitFor, fireEvent, act } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ActiveRunSummary,
  OwnerSettingsResponse,
  RunDetailResponse,
  RunDto,
  RoutineDto,
} from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import {
  formatActivityDateLabel,
  formatActivityTime,
} from "../src/lib/schedule";
import { AssistantDrawer } from "../src/components/assistant-drawer";
import { TaskDetailModal } from "../src/components/task-detail-modal";
import { useShellStatus } from "../src/hooks/use-shell-status";
import { useApprovalAlerts } from "../src/hooks/use-approval-alerts";
import { Sidebar } from "../src/components/sidebar";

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

  emit(payload: unknown) {
    const data = JSON.stringify(payload);
    for (const socket of FakeWebSocket.instances) {
      if (socket.readyState !== 3) socket.onmessage?.({ data });
    }
  }
}

function emitToAll(payload: unknown) {
  for (const socket of FakeWebSocket.instances) {
    if (socket.readyState !== 3) socket.onmessage?.({ data: JSON.stringify(payload) });
  }
}

const PROFILE = {
  name: "Phoenix",
  locale: "zh-CN",
  avatar: { kind: "preset", preset: "phoenix", url: null },
  updatedAt: "2026-05-20T10:00:00.000Z",
};

function makeRoutine(overrides: Partial<RoutineDto> = {}): RoutineDto {
  return {
    id: "r1",
    name: "Gmail 账单通知",
    scheduleType: "cron",
    cronExpression: "0 */6 * * *",
    runAt: null,
    timezone: null,
    instruction: "汇总账单邮件。",
    threadId: "main",
    enabled: true,
    consecutiveFailures: 0,
    failureThreshold: 3,
    pausedReason: null,
    lastRunId: null,
    lastRunAt: null,
    lastStatus: null,
    lastError: null,
    nextRunAt: "2026-05-21T00:00:00.000Z",
    completedAt: null,
    createdAt: "2026-05-20T00:00:00.000Z",
    updatedAt: "2026-05-20T00:00:00.000Z",
    ...overrides,
  };
}

function makeActivity(overrides: Record<string, unknown> = {}) {
  return {
    runId: "run-1",
    threadId: "main",
    threadTitle: "Main Chat",
    title: "整理 Apple Pay 买礼品卡清单",
    activitySummary: "创建了 Pockyt Shop 补货和 Apple Pay $25 礼品卡清单",
    statusPhrase: null,
    summary: "已创建清单",
    status: "completed",
    routineId: null,
    runKind: "chat",
    inputTokens: 10,
    outputTokens: 5,
    createdAt: "2020-05-20T11:57:00.000Z",
    startedAt: "2020-05-20T11:56:00.000Z",
    completedAt: "2020-05-20T11:58:00.000Z",
    ...overrides,
  };
}

function stubDrawerFetch(options: {
  routines?: RoutineDto[];
  groups?: Array<{ date: string; activities: ReturnType<typeof makeActivity>[] }>;
  timezone?: string;
  ownerStatusPhrase?: string | null;
} = {}) {
  vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/assistant/status") {
        return jsonResponse({
          status: "connected",
          profile: PROFILE,
          activeRunCount: 0,
          pendingApprovalCount: 0,
          updatedAt: PROFILE.updatedAt,
        });
      }
      if (url === "/api/routines") {
        return jsonResponse({ routines: options.routines ?? [] });
      }
      if (url.startsWith("/api/activities")) {
        return jsonResponse({
          groups: options.groups?.length
            ? options.groups
            : [
                {
                  date: "2020-05-20",
                  activities: [
                    makeActivity({
                      statusPhrase: options.ownerStatusPhrase ?? null,
                    }),
                  ],
                },
              ],
        });
      }
      if (url === "/api/settings/owner") {
        const response: OwnerSettingsResponse = {
          timezone: options.timezone ?? "Asia/Shanghai",
          updatedAt: "2026-05-20T00:00:00.000Z",
        };
        return jsonResponse(response);
      }
      if (url === "/api/system-files") return jsonResponse({ files: [] });
      if (url === "/api/assistant/soul") {
        return jsonResponse({ soulMarkdown: "", updatedAt: PROFILE.updatedAt });
      }
      if (url === "/api/sentinel/policies") return jsonResponse({ policies: [] });
      if (url.startsWith("/api/approvals")) return jsonResponse({ approvals: [] });
      if (url === "/api/system/overview") {
        return jsonResponse({ version: "test", sandbox: { status: "online" } });
      }
      if (url === "/api/connectors") {
        return jsonResponse({ connectors: [], permissions: {} });
      }
      if (url === "/api/connectors/mcp") return jsonResponse({ servers: [] });
      if (url.startsWith("/api/browser/state")) {
        return jsonResponse({ browser: { available: false } });
      }
      if (url === "/api/system/activity") {
        return jsonResponse({ pendingApprovals: 0, activeRuns: [] });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  window.localStorage.clear();
});

describe("Ticket 30 activity feed formatting and drawer alignment", () => {
  it("formats Activity day labels and HH:MM timestamps in the Owner timezone", () => {
    const now = new Date("2026-05-21T02:00:00.000Z");
    expect(formatActivityDateLabel("2026-05-21", "zh-CN", "Asia/Shanghai", now)).toBe(
      "今天",
    );
    expect(formatActivityDateLabel("2026-05-20", "zh-CN", "Asia/Shanghai", now)).toBe(
      "昨天",
    );
    expect(formatActivityDateLabel("2026-05-18", "zh-CN", "Asia/Shanghai", now)).toBe(
      "5月18日",
    );
    // 11:57 UTC is 19:57 in Asia/Shanghai and 04:57 in Los Angeles.
    expect(formatActivityTime("2020-05-20T11:57:00.000Z", "zh-CN", "Asia/Shanghai")).toBe(
      "19:57",
    );
    expect(formatActivityTime("2020-05-20T11:57:00.000Z", "zh-CN", "America/Los_Angeles")).toBe(
      "04:57",
    );
  });

  it("puts View all scheduled routines directly under the scheduled list, distinguishes Clock/Bell cadence and groups activities by date in Owner timezone", async () => {
    stubDrawerFetch({
      routines: [
        makeRoutine(),
        makeRoutine({
          id: "r2",
          name: "NodeSeek 开奖核对",
          scheduleType: "once",
          cronExpression: null,
          runAt: "2026-05-21T00:30:00.000Z",
          nextRunAt: "2026-05-21T00:30:00.000Z",
        }),
      ],
      timezone: "Asia/Shanghai",
      groups: [
        {
          date: "2020-05-20",
          activities: [
            makeActivity({ createdAt: "2020-05-20T17:00:00.000Z" }),
            // 15:00 UTC is 23:00 in Shanghai but still 2020-05-20.
            makeActivity({
              runId: "run-2",
              title: "查询礼品卡付款选项",
              activitySummary: "创建了 Pockyt Shop 补货和 Apple Pay $25 礼品卡清单",
              createdAt: "2020-05-20T11:57:00.000Z",
            }),
          ],
        },
      ],
    });
    render(
      <LocaleProvider>
        <AssistantDrawer open onClose={() => undefined} />
      </LocaleProvider>,
    );
    await screen.findByTestId("drawer-routines-list");
    const scheduledRows = await screen.findAllByTestId("drawer-routine-item");
    expect(scheduledRows).toHaveLength(2);
    expect(scheduledRows[0]?.getAttribute("data-schedule-type")).toBe("cron");
    expect(scheduledRows[1]?.getAttribute("data-schedule-type")).toBe("once");
    expect(
      scheduledRows[0]?.querySelector("svg")?.getAttribute("class"),
    ).toContain("lucide-clock");
    expect(
      scheduledRows[1]?.querySelector("svg")?.getAttribute("class"),
    ).toContain("lucide-bell");
    expect(scheduledRows[0]?.textContent).toContain("每6小时");
    expect(scheduledRows[1]?.textContent).toContain("一次");

    const routinesList = screen.getByTestId("drawer-routines-list");
    const viewAll = screen.getByTestId("drawer-view-all-routines");
    const firstGroup = screen.getAllByTestId("drawer-activity-group")[0]!;
    expect(
      routinesList.compareDocumentPosition(viewAll) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      viewAll.compareDocumentPosition(firstGroup) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(viewAll.textContent).toContain("查看所有预定任务");
    expect(viewAll.className).toContain("rounded-full");

    // Activities are grouped by Owner timezone day: 17:00 UTC is already
    // 2020-05-21 in Shanghai, while 11:57 UTC stays on 2020-05-20.
    const groups = await screen.findAllByTestId("drawer-activity-group");
    expect(groups.map((group) => group.getAttribute("data-date"))).toEqual([
      "2020-05-21",
      "2020-05-20",
    ]);
    expect(groups[0]?.textContent).toContain("5月21日");
    expect(groups[1]?.textContent).toContain("5月20日");
    const cards = screen.getAllByTestId("activity-card");
    expect(cards[0]?.textContent).toContain("整理 Apple Pay 买礼品卡清单");
    expect(cards[0]?.textContent).toContain(
      "创建了 Pockyt Shop 补货和 Apple Pay $25 礼品卡清单",
    );
    expect(cards[1]?.textContent).toContain("查询礼品卡付款选项");
    expect(cards[1]?.textContent).toContain("19:57");

    // Each date section is collapsible.
    fireEvent.click(screen.getByTestId("drawer-activity-toggle"));
    expect(screen.getAllByTestId("activity-card").length).toBe(1);
    fireEvent.click(screen.getByTestId("drawer-activity-toggle"));
    expect(screen.getAllByTestId("activity-card").length).toBe(2);
  });

  it("updates the drawer status line and activity rows immediately from realtime WebSocket events", async () => {
    stubDrawerFetch({
      groups: [
        {
          date: "2020-05-20",
          activities: [
            makeActivity({
              runId: "run-live",
              title: "处理：查找 VPS",
              activitySummary: null,
              status: "running",
              statusPhrase: "正在思考…",
              completedAt: null,
            }),
          ],
        },
      ],
    });
    render(
      <LocaleProvider>
        <AssistantDrawer open onClose={() => undefined} />
      </LocaleProvider>,
    );
    await screen.findByTestId("assistant-live-task");
    expect(screen.getByTestId("assistant-live-task").textContent).toContain(
      "正在思考…",
    );
    const running = makeActivity({
      runId: "run-live",
      title: "处理：查找 VPS",
      activitySummary: null,
      status: "running",
      statusPhrase: "正在检索网页…",
      completedAt: null,
    });
    act(() => {
      emitToAll({
        type: "run.updated",
        threadId: "main",
        run: {
          id: "run-live",
          threadId: "main",
          title: "处理：查找 VPS",
          activitySummary: null,
          statusPhrase: "正在检索网页…",
          summary: null,
          status: "running",
          triggerMessageId: 1,
          routineId: null,
          runKind: "chat",
          error: null,
          inputTokens: 0,
          outputTokens: 0,
          createdAt: running.createdAt,
          startedAt: running.startedAt,
          completedAt: null,
          steps: [],
        },
      });
    });
    expect(screen.getByTestId("assistant-live-task").textContent).toContain(
      "正在检索网页…",
    );

    act(() => {
      emitToAll({
        type: "activity.updated",
        threadId: "main",
        activity: makeActivity({
          runId: "run-live",
          title: "整理 Apple Pay 买礼品卡清单",
          activitySummary: "创建了 Pockyt Shop 补货和 Apple Pay $25 礼品卡清单",
          status: "completed",
          statusPhrase: null,
        }),
      });
    });
    await waitFor(() =>
      expect(screen.getByTestId("activity-card").textContent).toContain(
        "整理 Apple Pay 买礼品卡清单",
      ),
    );
    expect(screen.getByTestId("activity-card").textContent).toContain(
      "创建了 Pockyt Shop 补货和 Apple Pay $25 礼品卡清单",
    );
  });
});

describe("Ticket 30 realtime shell status and sidebar active run indicators", () => {
  it("reflects live status phrases in useShellStatus and Sidebar active run indicator", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/system/overview") {
          return jsonResponse({ version: "test", sandbox: { status: "online" } });
        }
        if (url === "/api/assistant/profile") {
          return jsonResponse({ profile: PROFILE });
        }
        if (url === "/api/system/activity") {
          return jsonResponse({ pendingApprovals: 0, activeRuns: [] });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    const statusHook = renderHook(() => useShellStatus("zh-CN"), {
      wrapper: ({ children }) => <LocaleProvider>{children}</LocaleProvider>,
    });
    const alertsHook = renderHook(() => useApprovalAlerts(), {
      wrapper: ({ children }) => <LocaleProvider>{children}</LocaleProvider>,
    });
    const run: RunDto = {
      id: "run-live",
      threadId: "main",
      title: "处理：查找 VPS",
      activitySummary: null,
      statusPhrase: "正在检索网页…",
      summary: null,
      status: "running",
      triggerMessageId: 1,
      routineId: null,
      runKind: "chat",
      error: null,
      inputTokens: 0,
      outputTokens: 0,
      createdAt: "2026-05-20T10:00:00.000Z",
      startedAt: "2026-05-20T10:00:00.000Z",
      completedAt: null,
      steps: [],
    };
    act(() => {
      emitToAll({ type: "run.updated", threadId: "main", run });
    });
    expect(statusHook.result.current.liveStatusPhrase).toBe("正在检索网页…");
    expect(alertsHook.result.current.activeRuns[0]).toMatchObject({
      runId: "run-live",
      statusPhrase: "正在检索网页…",
    });

    const threads = [
      {
        id: "main",
        kind: "main" as const,
        title: "Main Chat",
        pinned: false,
        titleManuallySet: false,
        archived: false,
        lastReadAt: null,
        unreadCount: 0,
        createdAt: "2026-05-20T00:00:00.000Z",
        updatedAt: "2026-05-20T00:00:00.000Z",
      },
    ];
    const activeRuns: ActiveRunSummary[] = [
      {
        threadId: "main",
        runId: "run-live",
        status: "running",
        statusPhrase: "正在检索网页…",
        createdAt: "2026-05-20T10:00:00.000Z",
      },
    ];
    render(
      <LocaleProvider>
        <Sidebar
          collapsed={false}
          activeView="main"
          activeThreadId="main"
          threads={threads}
          activeRuns={activeRuns}
          keepPanelOpen={false}
          showArchived={false}
          libraryFilter="all"
          onKeepPanelOpenChange={() => undefined}
          onShowArchivedChange={() => undefined}
          onLibraryFilterChange={() => undefined}
          onClose={() => undefined}
          onSelect={() => undefined}
          onSelectThread={() => undefined}
          onCreateSideThread={() => undefined}
          onRenameThread={() => undefined}
          onTogglePinThread={() => undefined}
          onArchiveThread={() => undefined}
          onDeleteThread={() => undefined}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("main-active-run-phrase").textContent).toBe(
      "正在检索网页…",
    );
    expect(screen.getByTestId("main-active-run").getAttribute("data-status-phrase")).toBe(
      "正在检索网页…",
    );
  });
});

describe("Ticket 30 Task Detail modal live subscription and localized timeline", () => {
  const run: RunDto = {
    id: "run-1",
    threadId: "main",
    title: "整理 Apple Pay 买礼品卡清单",
    activitySummary: "创建了 Pockyt Shop 补货和 Apple Pay $25 礼品卡清单",
    statusPhrase: "正在思考…",
    summary: "**重要**结论：已完成清单整理",
    status: "completed",
    triggerMessageId: 1,
    routineId: null,
    runKind: "chat",
    error: null,
    inputTokens: 1200,
    outputTokens: 300,
    createdAt: "2026-05-20T10:00:00.000Z",
    startedAt: "2026-05-20T10:00:00.000Z",
    completedAt: "2026-05-20T10:01:00.000Z",
    steps: [],
  };

  function makeStep(overrides: Record<string, unknown> = {}) {
    return {
      id: 1,
      runId: "run-1",
      stepIndex: 0,
      kind: "tool" as const,
      status: "completed" as const,
      provider: null,
      model: null,
      toolName: "web_search",
      inputTokens: null,
      outputTokens: null,
      detail: "搜索网页：Apple Pay 礼品卡",
      output: null,
      error: null,
      durationMs: 20,
      subagentIndex: null,
      subagentLabel: null,
      iconKind: "search" as const,
      startedAt: "2026-05-20T10:00:01.000Z",
      completedAt: "2026-05-20T10:00:02.000Z",
      ...overrides,
    };
  }

  function makeDetail(overrides: Partial<RunDetailResponse> = {}): RunDetailResponse {
    return {
      run,
      runId: "run-1",
      threadId: "main",
      title: run.title,
      activitySummary: run.activitySummary,
      statusPhrase: run.statusPhrase,
      summary: run.summary,
      status: "completed",
      routineId: null,
      runKind: "chat",
      inputTokens: 1200,
      outputTokens: 300,
      createdAt: "2026-05-20T10:00:00.000Z",
      startedAt: "2026-05-20T10:00:00.000Z",
      completedAt: "2026-05-20T10:01:00.000Z",
      mainSteps: [
        {
          ...makeStep(),
          artifacts: [],
          browserSnapshot: null,
          reasoning: null,
          summaryText: null,
          toolCallSummary: null,
          toolCalls: [],
          hasVisibleContent: false,
          isEmptyModelTurn: false,
        },
      ],
      subagents: [],
      artifacts: [],
      browser: null,
      ...overrides,
    };
  }

  it("renders the 960×646 modal shell, Markdown summary and localized describeStep titles", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const detail = makeDetail({
      mainSteps: [
        {
          ...makeStep(),
          artifacts: [],
          browserSnapshot: null,
          reasoning: null,
          summaryText: null,
          toolCallSummary: null,
          toolCalls: [],
          hasVisibleContent: false,
          isEmptyModelTurn: false,
        },
        {
          ...makeStep({
            id: 2,
            stepIndex: 1,
            toolName: "sandbox_run_command",
            detail: null,
            iconKind: "terminal",
          }),
          artifacts: [],
          browserSnapshot: null,
          reasoning: null,
          summaryText: null,
          toolCallSummary: null,
          toolCalls: [],
          hasVisibleContent: false,
          isEmptyModelTurn: false,
        },
        {
          ...makeStep({
            id: 3,
            stepIndex: 2,
            toolName: "create_reminder",
            detail: null,
            iconKind: "routine",
          }),
          artifacts: [],
          browserSnapshot: null,
          reasoning: null,
          summaryText: null,
          toolCallSummary: null,
          toolCalls: [],
          hasVisibleContent: false,
          isEmptyModelTurn: false,
        },
        {
          ...makeStep({
            id: 4,
            stepIndex: 3,
            toolName: "dismiss_idea",
            detail: null,
            iconKind: "tool",
          }),
          artifacts: [],
          browserSnapshot: null,
          reasoning: null,
          summaryText: null,
          toolCallSummary: null,
          toolCalls: [],
          hasVisibleContent: false,
          isEmptyModelTurn: false,
        },
      ],
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/runs/run-1/detail") return jsonResponse(detail);
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <TaskDetailModal runId="run-1" onClose={() => undefined} />
      </LocaleProvider>,
    );
    const summary = await screen.findByTestId("task-detail-summary-markdown");
    expect(summary.innerHTML).toContain("<strong");
    expect(summary.textContent).toContain("重要");
    expect(summary.textContent).not.toContain("**");

    const timelineText = screen.getByTestId("task-timeline").textContent ?? "";
    expect(timelineText).toContain("搜索网页：Apple Pay 礼品卡");
    expect(timelineText).toContain("运行沙箱命令");
    expect(timelineText).toContain("创建一次性提醒");
    expect(timelineText).toContain("忽略点子");
    expect(timelineText).not.toContain("web_search");
  });

  it("subscribes to run.step, run.subagent, run.updated and browser.updated while open", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/runs/run-1/detail") {
          return jsonResponse(makeDetail());
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <TaskDetailModal runId="run-1" onClose={() => undefined} />
      </LocaleProvider>,
    );
    await screen.findByTestId("task-detail-summary-markdown");

    act(() => {
      emitToAll({
        type: "run.step",
        threadId: "main",
        runId: "run-1",
        step: makeStep({
          id: 10,
          stepIndex: 5,
          kind: "tool",
          status: "running",
          toolName: "browser_navigate",
          detail: null,
          iconKind: "browser",
          output: null,
        }),
      });
    });
    await waitFor(() =>
      expect(screen.getByTestId("task-timeline").textContent).toContain(
        "打开网页",
      ),
    );

    act(() => {
      emitToAll({
        type: "run.subagent",
        threadId: "main",
        runId: "run-1",
        subagent: {
          index: 1,
          number: "01",
          label: "子智能体 01",
          task: "核对 Apple Pay 礼品卡清单",
          status: "running",
          statusPhrase: "子智能体 01：正在检索网页…",
          summary: null,
          inputTokens: 0,
          outputTokens: 0,
          startedAt: "2026-05-20T10:00:03.000Z",
          completedAt: null,
        },
      });
    });
    const subagentGroup = await screen.findByTestId("task-subagent-group");
    expect(subagentGroup.textContent).toContain("子智能体 01");
    expect(subagentGroup.textContent).toContain("核对 Apple Pay 礼品卡清单");

    act(() => {
      emitToAll({
        type: "run.step",
        threadId: "main",
        runId: "run-1",
        step: makeStep({
          id: 11,
          stepIndex: 6,
          kind: "tool",
          status: "running",
          toolName: "sandbox_read_file",
          detail: null,
          iconKind: "file",
          subagentIndex: 1,
          subagentLabel: "子智能体 01",
        }),
      });
    });
    await waitFor(() =>
      expect(
        screen.getByTestId("task-subagent-group").textContent,
      ).toContain("读取沙箱文件"),
    );

    act(() => {
      emitToAll({
        type: "browser.updated",
        threadId: "main",
        browser: {
          available: false,
          activeRunId: "run-1",
          activeThreadId: "main",
          url: "https://example.com/checkout",
          title: "礼品卡结账页面",
          takeoverLocked: false,
          takeoverThreadId: null,
          takeoverRunId: null,
          tabs: [],
          vncPath: "/api/browser/vnc",
        },
      });
    });
    await waitFor(() =>
      expect(screen.getByTestId("task-browser-block").textContent).toContain(
        "礼品卡结账页面",
      ),
    );

    act(() => {
      emitToAll({
        type: "run.updated",
        threadId: "main",
        run: {
          ...run,
          status: "running",
          statusPhrase: "正在整理结果…",
          completedAt: null,
        },
      });
    });
    await waitFor(() =>
      expect(screen.getByTestId("task-modal-status").textContent).toBe(
        "执行中",
      ),
    );
  });
});
