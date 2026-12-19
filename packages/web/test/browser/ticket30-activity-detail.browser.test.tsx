import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { OwnerSettingsResponse, RoutineDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { AssistantDrawer } from "../../src/components/assistant-drawer";
import { TaskDetailModal } from "../../src/components/task-detail-modal";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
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

const ACTIVITY = {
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
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  window.localStorage.clear();
  document.documentElement.classList.remove("dark");
  void page.viewport(1280, 900);
});

describe("Ticket 30 real browser Activity drawer alignment", () => {
  it("renders scheduled Clock/Bell rows, the pill button immediately underneath and collapsible date-grouped AI activity rows", async () => {
    await page.viewport(1280, 900);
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
          return jsonResponse({
            routines: [
              makeRoutine(),
              makeRoutine({
                id: "r2",
                name: "NodeSeek NAT HK 第二十一弹开奖核对",
                scheduleType: "once",
                cronExpression: null,
                runAt: "2026-05-21T00:30:00.000Z",
                nextRunAt: "2026-05-21T00:30:00.000Z",
              }),
            ],
          });
        }
        if (url.startsWith("/api/activities")) {
          return jsonResponse({
            groups: [{ date: "2020-05-20", activities: [ACTIVITY] }],
          });
        }
        if (url === "/api/settings/owner") {
          const response: OwnerSettingsResponse = {
            timezone: "Asia/Shanghai",
            updatedAt: PROFILE.updatedAt,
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
    render(
      <LocaleProvider>
        <AssistantDrawer open onClose={() => undefined} />
      </LocaleProvider>,
    );
    await screen.findByTestId("drawer-routines-list");
    const scheduledRows = await screen.findAllByTestId("drawer-routine-item");
    expect(scheduledRows).toHaveLength(2);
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
    const group = await screen.findByTestId("drawer-activity-group");
    const listRect = routinesList.getBoundingClientRect();
    const viewAllRect = viewAll.getBoundingClientRect();
    const groupRect = group.getBoundingClientRect();
    expect(viewAllRect.top).toBeGreaterThanOrEqual(listRect.bottom - 1);
    expect(viewAllRect.top - listRect.bottom).toBeLessThan(20);
    expect(groupRect.top).toBeGreaterThan(viewAllRect.bottom);
    const viewAllStyle = getComputedStyle(viewAll);
    expect(parseFloat(viewAllStyle.borderTopLeftRadius)).toBeGreaterThanOrEqual(16);
    const pillBg = viewAllStyle.backgroundColor;
    expect(pillBg).not.toBe("rgba(0, 0, 0, 0)");

    const card = screen.getByTestId("activity-card");
    expect(card.textContent).toContain("整理 Apple Pay 买礼品卡清单");
    expect(card.textContent).toContain(
      "创建了 Pockyt Shop 补货和 Apple Pay $25 礼品卡清单",
    );
    expect(card.textContent).toContain("19:57");
    expect(group.textContent).toContain("5月20日");
    expect(
      card.querySelector("svg")?.getAttribute("class"),
    ).toContain("lucide-circle-check");

    fireEvent.click(screen.getByTestId("drawer-activity-toggle"));
    expect(screen.queryByTestId("activity-card")).toBeNull();
    fireEvent.click(screen.getByTestId("drawer-activity-toggle"));
    expect(screen.getByTestId("activity-card")).toBeTruthy();

    // Realtime status phrase drives the drawer header immediately.
    act(() => {
      FakeWebSocket.instances.at(-1)?.emit({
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
          createdAt: "2026-05-20T10:00:00.000Z",
          startedAt: "2026-05-20T10:00:00.000Z",
          completedAt: null,
          steps: [],
        },
      });
    });
    await waitFor(() =>
      expect(screen.getByTestId("assistant-live-task").textContent).toContain(
        "正在检索网页…",
      ),
    );
  });
});

describe("Ticket 30 real browser Task Detail modal geometry and live detail", () => {
  it("renders 960×646 squircle-32 panel with Markdown summary and live WebSocket step updates", async () => {
    await page.viewport(1280, 900);
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const step = {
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
      output: null,
      error: null,
      durationMs: 20,
      subagentIndex: null,
      subagentLabel: null,
      iconKind: "search",
      startedAt: "2026-05-20T10:00:01.000Z",
      completedAt: "2026-05-20T10:00:02.000Z",
    };
    const run = {
      id: "run-1",
      threadId: "main",
      title: "整理 Apple Pay 买礼品卡清单",
      activitySummary: "创建了 Pockyt Shop 补货和 Apple Pay $25 礼品卡清单",
      statusPhrase: null,
      summary: null,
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
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/runs/run-1/detail") {
          return jsonResponse({
            run,
            runId: "run-1",
            threadId: "main",
            title: run.title,
            activitySummary: run.activitySummary,
            statusPhrase: null,
            summary: "**重要**结论：已完成清单整理",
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
                ...step,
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
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <TaskDetailModal runId="run-1" onClose={() => undefined} />
      </LocaleProvider>,
    );
    const summary = await screen.findByTestId("task-detail-summary-markdown");
    expect(summary.textContent).toContain("重要结论");
    expect(summary.textContent).not.toContain("**");
    const strong = summary.querySelector("strong");
    expect(strong).toBeTruthy();
    expect(Number(getComputedStyle(strong!).fontWeight)).toBeGreaterThanOrEqual(600);

    const dialog = screen.getByTestId("task-detail-modal");
    const panel = dialog.firstElementChild as HTMLElement;
    await waitFor(() => {
      const width = panel.getBoundingClientRect().width;
      expect(Math.abs(width - 960)).toBeLessThanOrEqual(2);
    });
    const rect = panel.getBoundingClientRect();
    expect(Math.abs(rect.width - 960)).toBeLessThanOrEqual(2);
    expect(Math.abs(rect.height - 646)).toBeLessThanOrEqual(2);
    const panelStyle = getComputedStyle(panel);
    expect(Number.parseFloat(panelStyle.borderTopLeftRadius)).toBe(32);

    const timeline = screen.getByTestId("task-timeline");
    expect(timeline.textContent).toContain("搜索网页：Apple Pay 礼品卡");

    act(() => {
      FakeWebSocket.instances.at(-1)?.emit({
        type: "run.step",
        threadId: "main",
        runId: "run-1",
        step: {
          ...step,
          id: 9,
          stepIndex: 4,
          status: "running",
          toolName: "browser_navigate",
          detail: null,
          iconKind: "browser",
          startedAt: "2026-05-20T10:00:10.000Z",
          completedAt: null,
        },
      });
    });
    await waitFor(() =>
      expect(screen.getByTestId("task-timeline").textContent).toContain(
        "打开网页",
      ),
    );
    // Dark-mode surfaces remain semantic rather than legacy white cards.
    document.documentElement.classList.add("dark");
    const paneStyle = getComputedStyle(screen.getByTestId("task-detail-pane"));
    expect(paneStyle.backgroundColor).not.toBe("rgb(255, 255, 255)");
    expect(getComputedStyle(timeline).backgroundColor).not.toBe(
      "rgb(250, 250, 250)",
    );
  });
});
