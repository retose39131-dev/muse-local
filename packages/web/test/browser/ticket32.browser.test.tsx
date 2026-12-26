import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FeedPostDto, GoalDto, IdeaDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { FeedView } from "../../src/components/views/feed-view";
import { IdeasView } from "../../src/components/views/ideas-view";
import { GoalsView } from "../../src/components/views/goals-view";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const POST: FeedPostDto = {
  id: "p1",
  title: "本周 AI 工具观察",
  content:
    "**重点**：本地推理与自动化。\n\n| 工具 | 亮点 |\n| --- | --- |\n| Muse | 本地持久化 |",
  summary: null,
  url: "https://example.com/ai",
  source: "每日简报",
  category: "人工智能",
  tags: ["本地优先"],
  threadId: null,
  runId: null,
  liked: true,
  createdAt: "2026-12-18T08:00:00.000Z",
};

const GOAL: GoalDto = {
  id: "g1",
  title: "每周跑步三次",
  description: "循序渐进",
  kind: "tracking",
  category: "health",
  status: "active",
  checkInCron: "0 9 * * 1",
  routineId: "r1",
  progress: 20,
  lastCheckInAt: "2026-12-18T09:00:00.000Z",
  createdAt: "2026-12-18T08:00:00.000Z",
  updatedAt: "2026-12-18T08:00:00.000Z",
};

const IDEA: IdeaDto = {
  id: "i1",
  category: "日常生活",
  title: "把每周账单整理成清晰清单",
  description: "汇总账单与订阅",
  prompt: "帮我把本周账单整理成清单。",
  status: "active",
  source: "default",
  createdAt: "2026-12-18T08:00:00.000Z",
  updatedAt: "2026-12-18T08:00:00.000Z",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 32 real browser layout and rich rendering", () => {
  it("renders Feed Markdown in a real table and removes the persistent prompt card", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/feed/settings") {
          return jsonResponse({
            settings: { guidance: "关注本地优先工具。", updatedAt: null },
          });
        }
        if (url.startsWith("/api/feed")) return jsonResponse({ posts: [POST] });
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <FeedView onSendPrompt={() => undefined} />
      </LocaleProvider>,
    );
    await screen.findByTestId("feed-card");
    expect(screen.queryByTestId("feed-prompt-card")).toBeNull();
    const content = screen.getByTestId("feed-post-content");
    expect(content.querySelector("strong")?.textContent).toBe("重点");
    const table = screen.getByTestId("markdown-table");
    expect(table.tagName).toBe("TABLE");
    expect(table.querySelectorAll("tbody tr").length).toBe(1);
    expect(getComputedStyle(screen.getByTestId("markdown-table-scroll")).overflowX).toBe(
      "auto",
    );
    const link = screen.getByTestId("feed-post-link");
    expect(link.getAttribute("href")).toBe("https://example.com/ai");
  });

  it("centers Goals and Ideas at 768px and opens a real 420×210 quick-start dialog", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/goals") return jsonResponse({ goals: [GOAL] });
        if (url === "/api/routines") return jsonResponse({ routines: [] });
        if (url === "/api/ideas") return jsonResponse({ ideas: [IDEA] });
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    const goals = render(
      <LocaleProvider>
        <GoalsView onSendPrompt={() => undefined} />
      </LocaleProvider>,
    );
    await screen.findByTestId("goal-item");
    const goalsView = screen.getByTestId("goals-view");
    expect(Math.round(goalsView.getBoundingClientRect().width)).toBe(768);
    const goalsLeft = goalsView.getBoundingClientRect().left;
    const goalsRight = 1280 - goalsView.getBoundingClientRect().right;
    expect(Math.abs(goalsLeft - goalsRight)).toBeLessThanOrEqual(1);

    fireEvent.click(screen.getByTestId("goal-category-health"));
    const dialog = await screen.findByTestId("goal-quick-start-dialog");
    const panel = dialog.firstElementChild as HTMLElement;
    await waitFor(() =>
      expect(
        Math.abs(Math.round(panel.getBoundingClientRect().height) - 210),
      ).toBeLessThanOrEqual(1),
    );
    await waitFor(() =>
      expect(
        Math.abs(Math.round(panel.getBoundingClientRect().width) - 420),
      ).toBeLessThanOrEqual(1),
    );
    fireEvent.click(screen.getByTestId("goal-quick-advanced-toggle"));
    await waitFor(() =>
      expect(panel.getBoundingClientRect().height).toBeGreaterThan(210),
    );
    goals.unmount();

    render(
      <LocaleProvider>
        <IdeasView onSendPrompt={() => undefined} />
      </LocaleProvider>,
    );
    await screen.findByText("把每周账单整理成清晰清单");
    const ideasView = screen.getByTestId("ideas-view");
    expect(Math.round(ideasView.getBoundingClientRect().width)).toBe(768);
    const ideasLeft = ideasView.getBoundingClientRect().left;
    const ideasRight = 1280 - ideasView.getBoundingClientRect().right;
    expect(Math.abs(ideasLeft - ideasRight)).toBeLessThanOrEqual(1);
  });
});
