import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { FeedPostDto, GoalDto, IdeaDto } from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { FeedView } from "../src/components/views/feed-view";
import { IdeasView } from "../src/components/views/ideas-view";
import { GoalsView } from "../src/components/views/goals-view";

function wrapper({ children }: { children: ReactNode }) {
  return <LocaleProvider>{children}</LocaleProvider>;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

type Route = (
  url: string,
  init: RequestInit,
) => Response | Promise<Response> | undefined;

function stubFetch(route: Route) {
  const calls: Array<{ method: string; url: string; body?: string }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({
        method,
        url,
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      const response = await route(url, {
        ...(init ?? {}),
        method: method,
      });
      return response ?? jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

const POST: FeedPostDto = {
  id: "p1",
  title: "本周 AI 工具观察",
  content:
    "**重点**：本地推理与自动化。\n\n| 工具 | 亮点 |\n| --- | --- |\n| Muse | 本地持久化 |",
  summary: null,
  url: "https://example.com/ai",
  source: "每日简报",
  category: "人工智能",
  tags: ["本地优先", "开源"],
  threadId: null,
  runId: "run-1",
  liked: false,
  createdAt: "2026-12-18T08:00:00.000Z",
};

describe("Ticket 32 Feed rich rendering, persistence, provenance and docked discussion", () => {
  it("renders Markdown, metadata, persists likes/deletes, shows provenance and keeps discussion docked", async () => {
    let post = { ...POST };
    const calls = stubFetch((url, init) => {
      if (url === "/api/feed/settings") {
        return jsonResponse({
          settings: { guidance: "关注本地优先工具。", updatedAt: null },
        });
      }
      if (url.startsWith("/api/feed/p1/like") && init.method === "PATCH") {
        const body = JSON.parse(String(init.body)) as { liked: boolean };
        post = { ...post, liked: body.liked };
        return jsonResponse({ post });
      }
      if (url === "/api/feed/p1/provenance") {
        return jsonResponse({
          provenance: {
            postId: "p1",
            title: post.title,
            source: post.source,
            category: post.category,
            tags: post.tags,
            threadId: "main",
            threadTitle: "主聊天",
            runId: "run-1",
            runTitle: "每日研究",
            runStatus: "completed",
            routineId: "r1",
            routineName: "每日简报",
            goalId: null,
            goalTitle: null,
            explanation: "由例行任务「每日简报」自动生成并发布。",
            createdAt: post.createdAt,
          },
        });
      }
      if (url === "/api/feed/p1" && init.method === "PATCH") {
        const body = JSON.parse(String(init.body)) as { threadId: string };
        post = { ...post, threadId: body.threadId };
        return jsonResponse({ post });
      }
      if (url === "/api/feed/p1" && init.method === "DELETE") {
        return jsonResponse(null, 204);
      }
      if (url === "/api/feed" || url.startsWith("/api/feed?")) {
        return jsonResponse({ posts: [post] });
      }
      if (url === "/api/threads" && init.method === "POST") {
        return jsonResponse(
          {
            thread: {
              id: "t1",
              kind: "side",
              title: "讨论：本周 AI 工具观察",
              pinned: false,
              titleManuallySet: true,
              archived: false,
              createdAt: "2026-12-18T09:00:00.000Z",
              updatedAt: "2026-12-18T09:00:00.000Z",
            },
          },
          201,
        );
      }
      if (url === "/api/threads/t1/messages" && init.method === "POST") {
        return jsonResponse(
          {
            message: {
              id: 9,
              threadId: "t1",
              role: "owner",
              content: "这条动态的来源是什么？",
              status: "complete",
              runId: "run-2",
              inputTokens: 0,
              outputTokens: 0,
              options: [],
              createdAt: "2026-12-18T09:05:00.000Z",
              updatedAt: "2026-12-18T09:05:00.000Z",
            },
            run: {
              id: "run-2",
              threadId: "t1",
              title: "讨论",
              summary: null,
              status: "queued",
              triggerMessageId: 9,
              routineId: null,
              error: null,
              inputTokens: 0,
              outputTokens: 0,
              createdAt: "2026-12-18T09:05:00.000Z",
              startedAt: null,
              completedAt: null,
              steps: [],
            },
            steering: false,
          },
          201,
        );
      }
      return undefined;
    });

    render(<FeedView onSendPrompt={() => undefined} />, { wrapper });
    await screen.findByTestId("feed-card");

    // Persistent hint card removed; gear modal still available.
    expect(screen.queryByTestId("feed-prompt-card")).toBeNull();
    expect(screen.queryByTestId("feed-edit-hint")).toBeNull();
    expect(screen.getByTestId("feed-guidance-open")).toBeTruthy();

    // Markdown, metadata and links rendered.
    const content = screen.getByTestId("feed-post-content");
    expect(within(content).getByText("重点").tagName).toBe("STRONG");
    expect(within(content).getByTestId("markdown-table")).toBeTruthy();
    expect(screen.getByText("每日简报")).toBeTruthy();
    expect(screen.getByText("人工智能")).toBeTruthy();
    expect(screen.getByText("#本地优先")).toBeTruthy();
    const link = screen.getByTestId("feed-post-link");
    expect(link.getAttribute("href")).toBe("https://example.com/ai");

    // Like persists through PATCH /like.
    const likeButton = screen.getByTestId("feed-post-like");
    fireEvent.click(likeButton);
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "PATCH" && call.url === "/api/feed/p1/like",
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(likeButton.getAttribute("aria-pressed")).toBe("true"),
    );

    // Provenance popover/dialog shows real explanation.
    fireEvent.click(screen.getByTestId("feed-post-more"));
    fireEvent.click(screen.getByTestId("feed-post-menu-why"));
    await screen.findByTestId("feed-why-explanation");
    expect(screen.getByTestId("feed-why-explanation").textContent).toContain(
      "每日简报",
    );
    expect(screen.getByTestId("feed-why-dialog").textContent).toContain(
      "每日研究",
    );
    fireEvent.click(screen.getByTestId("feed-why-close"));

    // Docked discussion creates a dedicated side chat thread and sends messages.
    fireEvent.click(screen.getByTestId("feed-discuss"));
    await waitFor(() =>
      expect(calls.some((call) => call.url === "/api/threads" && call.method === "POST")).toBe(true),
    );
    await waitFor(() =>
      expect(
        calls.some(
          (call) => call.url === "/api/feed/p1" && call.method === "PATCH",
        ),
      ).toBe(true),
    );
    const input = document.getElementById(
      "feed-dock-composer",
    ) as HTMLTextAreaElement;
    await waitFor(() => expect(input).toBeTruthy());
    fireEvent.change(input, { target: { value: "这条动态的来源是什么？" } });
    fireEvent.submit(screen.getByTestId("feed-dock-composer-form"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "POST" && call.url === "/api/threads/t1/messages",
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(screen.getByTestId("feed-dock-message").textContent).toContain(
        "这条动态的来源是什么？",
      ),
    );
    expect(screen.getByTestId("chat-dock-pane")).toBeTruthy();

    // Delete persists through DELETE /api/feed/:id and removes the post.
    fireEvent.click(screen.getByTestId("feed-post-more"));
    fireEvent.click(screen.getByTestId("feed-post-menu-delete"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "DELETE" && call.url === "/api/feed/p1",
        ),
      ).toBe(true),
    );
    await waitFor(() => expect(screen.queryByTestId("feed-card")).toBeNull());
  });
});

const IDEAS: IdeaDto[] = [
  {
    id: "i1",
    category: "日常生活",
    title: "把每周账单整理成清晰清单",
    description: "汇总账单与订阅",
    prompt: "帮我把本周账单整理成清单。",
    status: "active",
    source: "default",
    createdAt: "2026-12-18T08:00:00.000Z",
    updatedAt: "2026-12-18T08:00:00.000Z",
  },
  {
    id: "i2",
    category: "效率提升",
    title: "把收件箱整理成每日行动清单",
    description: "每天早上整理收件箱",
    prompt: "每天早上帮我整理收件箱。",
    status: "active",
    source: "default",
    createdAt: "2026-12-18T07:00:00.000Z",
    updatedAt: "2026-12-18T07:00:00.000Z",
  },
];

describe("Ticket 32 Ideas persistence, generation and 768px layout", () => {
  it("renders server Chinese ideas in a 768 column, dismisses persistently and generates new ideas", async () => {
    let ideas = [...IDEAS];
    const calls = stubFetch((url, init) => {
      if (url === "/api/ideas" && init.method === "GET") {
        return jsonResponse({ ideas });
      }
      if (url === "/api/ideas/generate" && init.method === "POST") {
        const generated: IdeaDto = {
          id: "i3",
          category: "个性化推荐",
          title: "结合目标生成每周复盘",
          description: "根据目标与记忆生成",
          prompt: "帮我结合目标生成每周复盘。",
          status: "active",
          source: "agent",
          createdAt: "2026-12-18T10:00:00.000Z",
          updatedAt: "2026-12-18T10:00:00.000Z",
        };
        ideas = [generated, ...ideas];
        return jsonResponse({ ideas: [generated], generated: 1 }, 201);
      }
      if (url.startsWith("/api/ideas/i") && init.method === "PATCH") {
        const id = url.split("/")[3]!;
        const body = JSON.parse(String(init.body)) as {
          status: IdeaDto["status"];
        };
        const target = ideas.find((item) => item.id === id)!;
        const updated = { ...target, status: body.status };
        ideas = ideas.map((item) => (item.id === id ? updated : item));
        return jsonResponse({ idea: updated });
      }
      return undefined;
    });
    const onSendPrompt = vi.fn();
    render(<IdeasView onSendPrompt={onSendPrompt} />, { wrapper });
    await screen.findByText("把每周账单整理成清晰清单");

    // Refresh generates new personalized ideas.
    fireEvent.click(screen.getByTestId("ideas-refresh"));
    await screen.findByText("结合目标生成每周复盘");
    expect(
      calls.some(
        (call) =>
          call.method === "POST" && call.url === "/api/ideas/generate",
      ),
    ).toBe(true);

    // Dismiss persists through PATCH and removes the idea.
    const i1Row = screen.getByText("把每周账单整理成清晰清单").closest("div")!
      .parentElement!;
    fireEvent.click(within(i1Row).getByTestId("idea-more"));
    fireEvent.click(screen.getByTestId("idea-menu-hide"));
    await waitFor(() =>
      expect(screen.queryByText("把每周账单整理成清晰清单")).toBeNull(),
    );
    expect(
      calls.some(
        (call) =>
          call.method === "PATCH" &&
          call.url === "/api/ideas/i1" &&
          call.body?.includes('"dismissed"'),
      ),
    ).toBe(true);

    // Starting an idea marks it started and sends its prompt.
    fireEvent.click(screen.getByText("把收件箱整理成每日行动清单"));
    await waitFor(() =>
      expect(onSendPrompt).toHaveBeenCalledWith("每天早上帮我整理收件箱。"),
    );
    expect(
      calls.some(
        (call) =>
          call.method === "PATCH" &&
          call.url === "/api/ideas/i2" &&
          call.body?.includes('"started"'),
      ),
    ).toBe(true);
  });
});

const GOAL: GoalDto = {
  id: "g1",
  title: "每周跑步三次",
  description: "循序渐进",
  kind: "tracking",
  category: "health",
  status: "active",
  checkInCron: "0 9 * * 1",
  routineId: null,
  progress: 20,
  lastCheckInAt: "2026-12-18T09:00:00.000Z",
  createdAt: "2026-12-18T08:00:00.000Z",
  updatedAt: "2026-12-18T08:00:00.000Z",
};

describe("Ticket 32 Goals 768px column, row menu and 420x210 quick-start", () => {
  it("opens the quick-start dialog with advanced Cron and manages rows through a compact menu", async () => {
    let goal = { ...GOAL };
    const calls = stubFetch((url, init) => {
      if (url === "/api/goals" && init.method === "GET") {
        return jsonResponse({ goals: [goal] });
      }
      if (url === "/api/goals" && init.method === "POST") {
        const body = JSON.parse(String(init.body)) as {
          title: string;
          category: GoalDto["category"];
          checkInCron: string | null;
        };
        const created: GoalDto = {
          ...GOAL,
          id: "g2",
          title: body.title,
          category: body.category,
          checkInCron: body.checkInCron,
          routineId: "r2",
          progress: 0,
          lastCheckInAt: null,
        };
        goal = created;
        return jsonResponse({ goal: created }, 201);
      }
      if (url === "/api/goals/g1" && init.method === "PATCH") {
        const body = JSON.parse(String(init.body)) as { status: GoalDto["status"] };
        goal = { ...goal, status: body.status };
        return jsonResponse({ goal });
      }
      if (url === "/api/routines") return jsonResponse({ routines: [] });
      return undefined;
    });
    const onSendPrompt = vi.fn();
    render(<GoalsView onSendPrompt={onSendPrompt} />, { wrapper });
    await screen.findByTestId("goal-item");

    // Row actions live in the compact "..." menu.
    fireEvent.click(screen.getByTestId("goal-more"));
    expect(screen.getByTestId("goal-menu-edit")).toBeTruthy();
    expect(screen.getByTestId("goal-menu-pause")).toBeTruthy();
    expect(screen.getByTestId("goal-menu-track")).toBeTruthy();
    expect(screen.getByTestId("goal-menu-delete")).toBeTruthy();
    fireEvent.click(screen.getByTestId("goal-menu-pause"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "PATCH" &&
            call.url === "/api/goals/g1" &&
            call.body?.includes('"paused"'),
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(screen.getByTestId("goal-item").getAttribute("data-status")).toBe(
        "paused",
      ),
    );

    // Category click opens the crisp 420×210 quick-start dialog.
    fireEvent.click(screen.getByTestId("goal-category-health"));
    const dialog = screen.getByTestId("goal-quick-start-dialog");
    expect(dialog).toBeTruthy();
    expect(screen.getByTestId("goal-quick-submit").textContent).toContain(
      "立即开始",
    );
    expect(screen.queryByTestId("goal-quick-cron-input")).toBeNull();
    fireEvent.click(screen.getByTestId("goal-quick-advanced-toggle"));
    fireEvent.change(screen.getByTestId("goal-quick-title-input"), {
      target: { value: "每天步行 8000 步" },
    });
    fireEvent.change(screen.getByTestId("goal-quick-cron-input"), {
      target: { value: "0 20 * * *" },
    });
    fireEvent.submit(screen.getByTestId("goal-quick-form"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) => call.method === "POST" && call.url === "/api/goals",
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(onSendPrompt).toHaveBeenCalledWith(
        expect.stringContaining("每天步行 8000 步"),
      ),
    );
    expect(
      calls.find(
        (call) => call.method === "POST" && call.url === "/api/goals",
      )?.body,
    ).toContain('"checkInCron":"0 20 * * *"');
  });
});
