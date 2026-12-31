import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GoalDto } from "@muse/shared";
import { GoalsView } from "../src/components/views/goals-view";
import { LocaleProvider, useI18n } from "../src/lib/i18n";

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeGoal(overrides: Partial<GoalDto> = {}): GoalDto {
  return {
    id: "goal-v29",
    title: "Ship v29 goals",
    description: "Subgoal progress indicator proof",
    kind: "goal",
    category: "productivity",
    status: "active",
    checkInCron: null,
    routineId: null,
    progress: 50,
    lastCheckInAt: "2026-12-30T09:00:00.000Z",
    createdAt: "2026-12-29T08:00:00.000Z",
    updatedAt: "2026-12-30T09:00:00.000Z",
    subgoalCount: 2,
    completedSubgoalCount: 1,
    ...overrides,
  };
}

function LocaleSwitch() {
  const { setLocale } = useI18n();
  return (
    <button
      type="button"
      data-testid="switch-locale-en"
      onClick={() => setLocale("en")}
    >
      EN
    </button>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("Ticket 03 v29 goals subgoal progress indicator", () => {
  it("renders goal progress percentage and subgoal completion indicators bilingually", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const goals: GoalDto[] = [
      makeGoal(),
      makeGoal({
        id: "goal-no-subgoals",
        title: "Weekly review",
        progress: 25,
        subgoalCount: 0,
        completedSubgoalCount: 0,
      }),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/goals") return jsonResponse({ goals });
        if (url === "/api/routines") return jsonResponse({ routines: [] });
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <LocaleSwitch />
        <GoalsView onSendPrompt={() => undefined} />
      </LocaleProvider>,
    );
    await screen.findAllByTestId("goal-item");

    const row = document.querySelector<HTMLElement>(
      '[data-testid="goal-item"][data-goal-id="goal-v29"]',
    );
    expect(row).not.toBeNull();
    expect(row?.textContent).toContain("进度 50%");
    const indicator = row?.querySelector<HTMLElement>(
      '[data-testid="goal-subgoal-progress"]',
    );
    expect(indicator).not.toBeNull();
    expect(indicator?.textContent).toContain("子目标 1/2");
    expect(indicator?.getAttribute("data-completed-subgoals")).toBe("1");
    expect(indicator?.getAttribute("data-subgoal-count")).toBe("2");

    const rowWithoutSubgoals = document.querySelector<HTMLElement>(
      '[data-testid="goal-item"][data-goal-id="goal-no-subgoals"]',
    );
    expect(
      rowWithoutSubgoals?.querySelector(
        '[data-testid="goal-subgoal-progress"]',
      ),
    ).toBeNull();

    fireEvent.click(screen.getByTestId("switch-locale-en"));
    await screen.findByText("Progress 50%");
    const englishRow = document.querySelector<HTMLElement>(
      '[data-testid="goal-item"][data-goal-id="goal-v29"]',
    );
    expect(englishRow?.textContent).toContain("Progress 50%");
    expect(
      englishRow?.querySelector('[data-testid="goal-subgoal-progress"]')
        ?.textContent,
    ).toContain("Subgoals 1/2");
    expect(englishRow?.textContent ?? "").not.toMatch(CJK_RE);
  });
});
