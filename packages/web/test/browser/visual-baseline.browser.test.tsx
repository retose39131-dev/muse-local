import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../src/lib/i18n";
import {
  ACCENT_OPTIONS,
  applyAccent,
  type AccentColor,
} from "../../src/lib/theme";
import { Button } from "../../src/components/ui/button";
import { Input } from "../../src/components/ui/input";
import { EditorToolbar } from "../../src/components/common/editor-toolbar";
import { TaskDetailModal } from "../../src/components/task-detail-modal";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const ACCENT_STYLE_VARS = [
  "--accent",
  "--accent-hover",
  "--accent-action",
  "--accent-soft",
  "--color-accent",
  "--color-accent-hover",
  "--color-accent-action",
  "--color-accent-soft",
] as const;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const name of ACCENT_STYLE_VARS) {
    document.documentElement.style.removeProperty(name);
  }
  delete document.documentElement.dataset.accent;
  document.documentElement.classList.remove("dark");
  window.localStorage.clear();
});

describe("Muse visual baseline computed styles", () => {
  it("lets Tailwind font utilities override the base font: inherit rule", () => {
    render(
      <LocaleProvider>
        <div>
          <Button data-testid="baseline-button">保存</Button>
          <Input
            data-testid="baseline-command-input"
            className="text-[17px] leading-[22px]"
          />
          <EditorToolbar
            onCommand={() => undefined}
            boldLabel="粗体"
            italicLabel="斜体"
            ulLabel="无序列表"
            olLabel="有序列表"
          />
        </div>
      </LocaleProvider>,
    );

    const buttonStyle = getComputedStyle(screen.getByTestId("baseline-button"));
    expect(buttonStyle.fontSize).toBe("14px");
    expect(buttonStyle.lineHeight).toBe("20px");
    expect(buttonStyle.fontWeight).toBe("500");

    const inputStyle = getComputedStyle(
      screen.getByTestId("baseline-command-input"),
    );
    expect(inputStyle.fontSize).toBe("17px");
    expect(inputStyle.lineHeight).toBe("22px");

    const headingLabel = screen.getByTestId("document-toolbar-h1")
      .firstElementChild as HTMLElement;
    const headingStyle = getComputedStyle(headingLabel);
    expect(headingStyle.fontSize).toBe("12px");
    expect(headingStyle.lineHeight).toBe("16px");
    expect(headingStyle.fontWeight).toBe("600");
  });

  it("applies all eight Muse brand accents to semantic and legacy tokens", () => {
    expect(ACCENT_OPTIONS).toHaveLength(8);
    const ids = new Set(ACCENT_OPTIONS.map((option) => option.id));
    expect(ids.size).toBe(8);

    render(
      <LocaleProvider>
        <div>
          <span data-testid="accent-text" className="text-accent">
            强调色
          </span>
          <Button
            data-testid="accent-button"
            style={{ transition: "none" }}
          >
            主按钮
          </Button>
        </div>
      </LocaleProvider>,
    );
    const text = screen.getByTestId("accent-text");
    const button = screen.getByTestId("accent-button");

    applyAccent("blue");
    const baselineText = getComputedStyle(text).color;
    const baselineButton = getComputedStyle(button).backgroundColor;

    for (const option of ACCENT_OPTIONS) {
      applyAccent(option.id as AccentColor);
      const rootStyle = document.documentElement.style;
      expect(rootStyle.getPropertyValue("--color-accent").trim()).toBe(option.main);
      expect(rootStyle.getPropertyValue("--color-accent-hover").trim()).toBe(
        option.hover,
      );
      expect(rootStyle.getPropertyValue("--color-accent-action").trim()).toBe(
        option.action,
      );
      expect(rootStyle.getPropertyValue("--color-accent-soft").trim()).toBe(
        option.soft,
      );
      expect(rootStyle.getPropertyValue("--accent").trim()).toBe(option.main);
      expect(rootStyle.getPropertyValue("--accent-hover").trim()).toBe(
        option.hover,
      );
      expect(rootStyle.getPropertyValue("--accent-action").trim()).toBe(
        option.action,
      );
      expect(rootStyle.getPropertyValue("--accent-soft").trim()).toBe(
        option.soft,
      );
      expect(document.documentElement.dataset.accent).toBe(option.id);
    }

    const rose = ACCENT_OPTIONS.find((option) => option.id === "rose")!;
    applyAccent("rose");
    expect(getComputedStyle(text).color).not.toBe(baselineText);
    expect(getComputedStyle(button).backgroundColor).not.toBe(baselineButton);
    expect(getComputedStyle(button).backgroundColor).toBe(
      hexToRgb(rose.action),
    );
  });

  it("renders Task Detail with dark semantic surfaces instead of white cards", async () => {
    const run = {
      id: "run-1",
      threadId: "main",
      title: "调研报告",
      summary: "完成调研",
      status: "completed",
      triggerMessageId: 1,
      routineId: null,
      error: null,
      inputTokens: 1200,
      outputTokens: 300,
      createdAt: "2026-12-18T10:00:00.000Z",
      startedAt: "2026-12-18T10:00:00.000Z",
      completedAt: "2026-12-18T10:01:00.000Z",
      steps: [],
    };
    const detail = {
      run,
      runId: "run-1",
      threadId: "main",
      title: "调研报告",
      summary: "完成调研",
      status: "completed",
      routineId: null,
      inputTokens: 1200,
      outputTokens: 300,
      createdAt: "2026-12-18T10:00:00.000Z",
      startedAt: "2026-12-18T10:00:00.000Z",
      completedAt: "2026-12-18T10:01:00.000Z",
      mainSteps: [],
      subagents: [],
      artifacts: [],
      browser: null,
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/runs/run-1/detail") return jsonResponse(detail);
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    document.documentElement.classList.add("dark");
    render(
      <LocaleProvider>
        <TaskDetailModal runId="run-1" onClose={() => undefined} />
      </LocaleProvider>,
    );
    const timeline = await screen.findByTestId("task-timeline");
    const pane = screen.getByTestId("task-detail-pane");
    expect(getComputedStyle(timeline).backgroundColor).not.toBe(
      "rgb(250, 250, 250)",
    );
    expect(getComputedStyle(pane).backgroundColor).not.toBe(
      "rgb(255, 255, 255)",
    );
    // Modal size should no longer be clamped to the 512px default.
    const dialog = screen.getByTestId("task-detail-modal");
    const panel = dialog.firstElementChild as HTMLElement;
    const panelWidth = panel.getBoundingClientRect().width;
    expect(panelWidth).toBeGreaterThan(900);
    expect(panelWidth).toBeLessThanOrEqual(961);
    fireEvent.click(screen.getByTestId("task-modal-close"));
  });
});

function hexToRgb(hex: string): string {
  const normalized = hex.replace("#", "");
  const value =
    normalized.length === 3
      ? normalized
          .split("")
          .map((part) => part + part)
          .join("")
      : normalized;
  const red = parseInt(value.slice(0, 2), 16);
  const green = parseInt(value.slice(2, 4), 16);
  const blue = parseInt(value.slice(4, 6), 16);
  return `rgb(${red}, ${green}, ${blue})`;
}
