import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RunDetailResponse, RunStatus, RunStepDto } from "@muse/shared";
import { TaskDetailModal } from "../src/components/task-detail-modal";
import { LocaleProvider } from "../src/lib/i18n";
import { shouldShowSummaryBrowser } from "../src/lib/task-detail";
import { enrichStep, mergeStepDetail } from "../src/lib/task-detail-parser";
import {
  jsonResponse,
  makeFailedModelStep,
  makeFailedRun,
  makeRunDetailFixture,
  TaskDetailFakeWebSocket,
  UNAVAILABLE_EMPTY_BROWSER,
} from "./task-detail-test-helpers";

function stubDetailFetch(detail: RunDetailResponse) {
  vi.stubGlobal("WebSocket", TaskDetailFakeWebSocket);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === `/api/runs/${detail.runId}/detail`) {
        return jsonResponse(detail);
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  TaskDetailFakeWebSocket.reset();
  window.localStorage.clear();
});

describe("TaskDetailModal failed Run summary, error alert, step count, and browser panel visibility", () => {
  it("shows failed summary copy + run.error alert, keeps failed model step visible, and hides unrelated unavailable browser block", async () => {
    stubDetailFetch(makeRunDetailFixture());
    render(
      <LocaleProvider>
        <TaskDetailModal runId="run-fail-1" onClose={() => undefined} />
      </LocaleProvider>,
    );

    const summary = await screen.findByTestId("task-detail-summary-markdown");
    expect(screen.getByTestId("task-modal-status").textContent).toBe("失败");
    expect(summary.textContent).toContain("本次任务执行失败。");
    expect(summary.textContent).not.toContain("本次任务仍在进行中。");

    const errorAlert = screen.getByTestId("task-detail-error");
    expect(errorAlert.getAttribute("role")).toBe("alert");
    expect(errorAlert.textContent).toContain(
      "Tool result is missing for tool call call_ad1203eb0e244e9f9d36753c.",
    );

    // Failed step is visible in the timeline and matches the 1-step badge.
    const timeline = screen.getByTestId("task-timeline");
    expect(timeline.textContent).not.toContain("暂无步骤。");
    expect(screen.getAllByTestId("task-timeline-step")).toHaveLength(1);
    expect(screen.getByTestId("task-detail-step-count").textContent).toBe("1 步");

    // Terminal status indicator exposes danger tone semantics on failure.
    const terminalIndicator = screen.getByTestId("task-timeline-terminal");
    expect(terminalIndicator.getAttribute("data-status")).toBe("failed");
    expect(terminalIndicator.getAttribute("data-tone")).toBe("danger");

    // Unrelated non-browser Run must not display an empty unavailable Live Browser panel.
    expect(screen.queryByTestId("task-browser-block")).toBeNull();
  });

  it("renders status-accurate fallback summary copy for every non-completed status", async () => {
    const cases: Array<{ status: RunStatus; expected: string }> = [
      { status: "cancelled", expected: "本次任务已取消。" },
      { status: "paused", expected: "本次任务已暂停。" },
      { status: "budget_exceeded", expected: "本次任务因达到预算上限已暂停。" },
      { status: "waiting_approval", expected: "本次任务正在等待你的审批。" },
      { status: "waiting_takeover", expected: "本次任务正在等待人工接管浏览器。" },
      { status: "running", expected: "本次任务仍在进行中。" },
    ];

    for (const item of cases) {
      const run = makeFailedRun({
        id: `run-${item.status}`,
        status: item.status,
        error: null,
      });
      stubDetailFetch(makeRunDetailFixture({ run, mainSteps: [], browser: null }));
      const view = render(
        <LocaleProvider>
          <TaskDetailModal runId={run.id} onClose={() => undefined} />
        </LocaleProvider>,
      );
      const summary = await screen.findByTestId("task-detail-summary-markdown");
      expect(summary.textContent).toContain(item.expected);
      view.unmount();
    }
  });

  it("keeps the summary step counter aligned with visible timeline steps when toggling empty model turns", async () => {
    const emptyCompletedModelStep = makeFailedModelStep({
      id: 400,
      runId: "run-empty-turn",
      status: "completed",
      error: null,
      isEmptyModelTurn: true,
    });
    const run = makeFailedRun({
      id: "run-empty-turn",
      status: "completed",
      error: null,
      summary: "已完成",
    });
    stubDetailFetch(
      makeRunDetailFixture({
        run,
        mainSteps: [emptyCompletedModelStep],
        browser: null,
      }),
    );

    render(
      <LocaleProvider>
        <TaskDetailModal runId="run-empty-turn" onClose={() => undefined} />
      </LocaleProvider>,
    );

    await screen.findByTestId("task-detail-summary");
    expect(screen.getByTestId("task-timeline").textContent).toContain("暂无步骤。");
    expect(screen.getByTestId("task-detail-step-count").textContent).toBe("0 步");

    fireEvent.click(screen.getByTestId("task-toggle-model-turns"));
    await waitFor(() =>
      expect(screen.getByTestId("task-detail-step-count").textContent).toBe("1 步"),
    );
    expect(screen.getAllByTestId("task-timeline-step")).toHaveLength(1);
  });

  it("keeps browser block visible for browser-using Runs and prioritizes Unavailable over stale takeoverLocked", async () => {
    const browserStep = makeFailedModelStep({
      id: 501,
      runId: "run-browser-closed",
      kind: "tool",
      status: "completed",
      toolName: "browser_navigate",
      iconKind: "browser",
      error: null,
      detail: "打开网页：https://example.com",
    });
    const run = makeFailedRun({
      id: "run-browser-closed",
      status: "completed",
      error: null,
      summary: "已检查网页",
    });
    stubDetailFetch(
      makeRunDetailFixture({
        run,
        mainSteps: [browserStep],
        browser: {
          ...UNAVAILABLE_EMPTY_BROWSER,
          takeoverLocked: true,
        },
      }),
    );

    render(
      <LocaleProvider>
        <TaskDetailModal runId="run-browser-closed" onClose={() => undefined} />
      </LocaleProvider>,
    );

    const block = await screen.findByTestId("task-browser-block");
    expect(block.textContent).toContain("当前无活动页面");
    expect(block.textContent).toContain("about:blank");
    expect(block.textContent).toContain("实时浏览器不可用");

    const modeBadge = screen.getByTestId("task-browser-mode");
    expect(modeBadge.textContent).toContain("不可用");
    expect(modeBadge.textContent).not.toContain("仅查看");
    expect(modeBadge.textContent).not.toContain("接管进行中");
    expect(screen.queryByTestId("task-browser-release")).toBeNull();
    expect(
      screen.getByTestId("task-browser-takeover").hasAttribute("disabled"),
    ).toBe(true);
  });

  it("keeps realtime failed model steps visible via run.step and run.updated WebSocket merges", async () => {
    const runningRun = makeFailedRun({
      id: "run-live-fail",
      status: "running",
      error: null,
      completedAt: null,
    });
    stubDetailFetch(
      makeRunDetailFixture({
        run: runningRun,
        mainSteps: [],
        browser: null,
      }),
    );

    render(
      <LocaleProvider>
        <TaskDetailModal runId="run-live-fail" onClose={() => undefined} />
      </LocaleProvider>,
    );

    await screen.findByTestId("task-detail-summary");
    expect(screen.getByTestId("task-detail-step-count").textContent).toBe("0 步");

    const failedStepDto: RunStepDto = {
      id: 701,
      runId: "run-live-fail",
      stepIndex: 0,
      kind: "model",
      status: "failed",
      provider: "openai",
      model: "deepseek-v4.1-flash",
      toolName: null,
      inputTokens: null,
      outputTokens: null,
      detail: null,
      output: null,
      error: "Provider returned 500",
      durationMs: 25,
      subagentIndex: null,
      subagentLabel: null,
      iconKind: "model",
      startedAt: "2026-12-30T09:32:23.000Z",
      completedAt: "2026-12-30T09:32:23.025Z",
    };

    act(() => {
      TaskDetailFakeWebSocket.emit({
        type: "run.step",
        threadId: "main",
        runId: "run-live-fail",
        step: failedStepDto,
      });
      TaskDetailFakeWebSocket.emit({
        type: "run.updated",
        threadId: "main",
        run: {
          ...runningRun,
          status: "failed",
          error: "Provider returned 500",
          completedAt: "2026-12-30T09:32:23.025Z",
          steps: [failedStepDto],
        },
      });
    });

    await waitFor(() =>
      expect(screen.getByTestId("task-detail-step-count").textContent).toBe("1 步"),
    );
    expect(screen.getAllByTestId("task-timeline-step")).toHaveLength(1);
    expect(screen.getByTestId("task-detail-error").textContent).toContain(
      "Provider returned 500",
    );
  });

  it("isolates summary browser visibility across Runs on the same Thread and tolerates missing tabs", () => {
    const unrelatedFailed = makeRunDetailFixture({
      run: makeFailedRun({ id: "run-B", threadId: "main", status: "failed" }),
      mainSteps: [makeFailedModelStep({ runId: "run-B" })],
      browser: {
        ...UNAVAILABLE_EMPTY_BROWSER,
        available: true,
        activeRunId: "run-A",
        activeThreadId: "main",
        takeoverLocked: true,
        takeoverRunId: "run-A",
        takeoverThreadId: "main",
        url: "https://example.com",
        title: "Other Run Page",
      },
    });
    expect(shouldShowSummaryBrowser(unrelatedFailed)).toBe(false);

    const staleBrowserFromOtherRun = makeRunDetailFixture({
      run: makeFailedRun({ id: "run-B", threadId: "main", status: "completed" }),
      mainSteps: [],
      browser: {
        ...UNAVAILABLE_EMPTY_BROWSER,
        available: false,
        activeRunId: "run-A",
        activeThreadId: "main",
        url: "https://example.com/stale",
        title: "Stale Page",
      },
    });
    expect(shouldShowSummaryBrowser(staleBrowserFromOtherRun)).toBe(false);

    const browserWithoutTabs = { ...UNAVAILABLE_EMPTY_BROWSER };
    Reflect.deleteProperty(browserWithoutTabs, "tabs");
    const partialBrowserWithoutTabs = makeRunDetailFixture({
      run: makeFailedRun({ id: "run-B", threadId: "main", status: "failed" }),
      mainSteps: [],
      browser: browserWithoutTabs,
    });
    expect(shouldShowSummaryBrowser(partialBrowserWithoutTabs)).toBe(false);

    // Direct parser invariant checks for enrichStep & mergeStepDetail.
    const erroredCompletedStep = enrichStep({
      id: 801,
      runId: "run-B",
      stepIndex: 0,
      kind: "model",
      status: "completed",
      provider: "openai",
      model: "gpt",
      toolName: null,
      inputTokens: 0,
      outputTokens: 0,
      detail: null,
      output: null,
      error: "Partial stream error",
      durationMs: 10,
      subagentIndex: null,
      subagentLabel: null,
      iconKind: "model",
      startedAt: "2026-12-30T09:32:23.000Z",
      completedAt: "2026-12-30T09:32:23.010Z",
    });
    expect(erroredCompletedStep.isEmptyModelTurn).toBe(false);

    const mergedFailed = mergeStepDetail(undefined, {
      ...erroredCompletedStep,
      status: "failed",
      error: "Boom",
    });
    expect(mergedFailed.isEmptyModelTurn).toBe(false);
  });
});
