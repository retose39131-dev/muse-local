import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { TaskDetailModal } from "../../src/components/task-detail-modal";
import { LocaleProvider } from "../../src/lib/i18n";
import {
  jsonResponse,
  makeFailedRun,
  makeRunDetailFixture,
  TaskDetailFakeWebSocket,
} from "../task-detail-test-helpers";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  TaskDetailFakeWebSocket.reset();
  window.localStorage.clear();
  void page.viewport(1280, 900);
});

describe("TaskDetailModal real browser failed Run presentation", () => {
  it("renders failure reason, visible failed step, aligned step count, and no unrelated unavailable browser box", async () => {
    await page.viewport(1280, 900);
    vi.stubGlobal("WebSocket", TaskDetailFakeWebSocket);
    const detail = makeRunDetailFixture({
      run: makeFailedRun({ id: "run-failed-browser-check" }),
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/runs/run-failed-browser-check/detail") {
          return jsonResponse(detail);
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <TaskDetailModal
          runId="run-failed-browser-check"
          onClose={() => undefined}
        />
      </LocaleProvider>,
    );

    const summary = await screen.findByTestId("task-detail-summary-markdown");
    expect(summary.textContent).toContain("本次任务执行失败。");
    expect(summary.textContent).not.toContain("本次任务仍在进行中。");

    const errorAlert = screen.getByTestId("task-detail-error");
    expect(errorAlert.getBoundingClientRect().height).toBeGreaterThan(24);
    expect(errorAlert.textContent).toContain("call_ad1203eb0e244e9f9d36753c");

    expect(screen.queryByTestId("task-browser-block")).toBeNull();
    expect(screen.getByTestId("task-detail-step-count").textContent).toBe("1 步");

    // Clicking the visible failed step opens its step detail and shows its error.
    const stepButton = screen.getByTestId("task-timeline-step");
    fireEvent.click(stepButton);
    await waitFor(() =>
      expect(screen.getByTestId("task-detail-step").textContent).toContain(
        "call_ad1203eb0e244e9f9d36753c",
      ),
    );
  });
});
