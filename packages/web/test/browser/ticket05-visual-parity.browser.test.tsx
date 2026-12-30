import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type {
  FeedPostDto,
  GoalDto,
  IdeaDto,
  MainChatStateResponse,
  ThreadDto,
} from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { FeedView } from "../../src/components/views/feed-view";
import { GoalsView } from "../../src/components/views/goals-view";
import { IdeasView } from "../../src/components/views/ideas-view";
import { MainChatView } from "../../src/components/views/main-chat-view";
import { Shell } from "../../src/components/shell";
import { AssistantDrawer } from "../../src/components/assistant-drawer";
import { TaskDetailModal } from "../../src/components/task-detail-modal";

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
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

const NOW = "2026-12-18T10:00:00.000Z";

const THREAD: ThreadDto = {
  id: "main",
  kind: "main",
  title: "主聊天",
  pinned: false,
  titleManuallySet: false,
  archived: false,
  lastReadAt: null,
  unreadCount: 0,
  createdAt: NOW,
  updatedAt: NOW,
};

const PROFILE = {
  name: "Muse",
  locale: "zh-CN",
  avatar: { kind: "preset", preset: "phoenix", url: null },
  updatedAt: NOW,
};

const BROWSER_STATE = {
  browser: {
    available: false,
    activeRunId: null,
    activeThreadId: null,
    url: "",
    title: "",
    takeoverLocked: false,
    takeoverThreadId: null,
    takeoverRunId: null,
    tabs: [],
    vncPath: "/api/browser/vnc",
  },
};

const EMPTY_CHAT_STATE: MainChatStateResponse = {
  thread: THREAD,
  messages: [],
  activeRun: null,
  latestRun: null,
  approvals: [],
  artifacts: [],
};

const FEED_POST: FeedPostDto = {
  id: "post-1",
  title: "本周 AI 工具观察",
  content: "本地优先与自动化正在重新定义个人代理体验。",
  summary: "本地优先与自动化正在重新定义个人代理体验。",
  url: "https://example.com/ai",
  source: "每日简报",
  category: "人工智能",
  tags: ["本地优先"],
  threadId: null,
  runId: "run-1",
  liked: false,
  createdAt: NOW,
};

const IDEA: IdeaDto = {
  id: "idea-1",
  category: "效率提升",
  title: "把收件箱整理成每日行动清单",
  description: "每天早上整理收件箱，提炼出当天的行动项。",
  prompt: "每天早上帮我整理收件箱。",
  status: "active",
  source: "default",
  createdAt: NOW,
  updatedAt: NOW,
};

const GOAL: GoalDto = {
  id: "goal-1",
  title: "每周跑步三次",
  description: "循序渐进，先建立稳定习惯。",
  kind: "tracking",
  category: "health",
  status: "active",
  checkInCron: "0 9 * * 1",
  routineId: null,
  progress: 20,
  lastCheckInAt: NOW,
  createdAt: NOW,
  updatedAt: NOW,
};

const ACTIVITY = {
  runId: "run-activity-1",
  threadId: "main",
  threadTitle: "主聊天",
  title: "整理 Apple Pay 礼品卡清单",
  activitySummary: "创建了礼品卡补货清单",
  statusPhrase: null,
  summary: null,
  status: "completed",
  routineId: null,
  runKind: "chat",
  inputTokens: 10,
  outputTokens: 5,
  createdAt: NOW,
  startedAt: NOW,
  completedAt: NOW,
};

const ROUTINE = {
  id: "routine-1",
  name: "每日简报",
  scheduleType: "cron",
  cronExpression: "0 9 * * *",
  runAt: null,
  timezone: null,
  instruction: "汇总今日动态。",
  threadId: "main",
  enabled: true,
  consecutiveFailures: 0,
  failureThreshold: 3,
  pausedReason: null,
  lastRunId: null,
  lastRunAt: null,
  lastStatus: null,
  lastError: null,
  nextRunAt: "2026-12-18T11:00:00.000Z",
  completedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
};

const APPROVAL = {
  id: "approval-1",
  runId: "run-1",
  threadId: "main",
  toolCallId: "call-1",
  toolName: "web_fetch",
  actionKind: "http",
  target: "nodeseek.com",
  method: "GET",
  path: "/api/attendance",
  params: { query: "random=true", headers: { accept: "application/json" } },
  editedParams: null,
  status: "approved",
  decisionKind: "approved_always",
  decision: "approved_always",
  decisionScope: "always",
  riskLevel: "normal",
  riskCategory: null,
  canAlwaysAllow: true,
  site: "nodeseek.com",
  feedback: null,
  remember: true,
  policyId: "policy-1",
  policyRevoked: false,
  humanTitle: "把信息分享给 nodeseek.com",
  humanDescription: "Muse 想用脚本向 nodeseek.com 发送签到请求。",
  iconKind: "web",
  createdAt: "2026-12-17T14:00:00.000Z",
  expiresAt: "2026-12-18T14:00:00.000Z",
  decidedAt: "2026-12-17T14:00:00.000Z",
};

const SYSTEM_FILES = [
  {
    name: "SOUL.md",
    path: "SOUL.md",
    kind: "file",
    size: 16,
    updatedAt: NOW,
    description: "人格与边界",
    editable: true,
    isCore: true,
  },
  {
    name: "MEMORY.md",
    path: "MEMORY.md",
    kind: "file",
    size: 16,
    updatedAt: NOW,
    description: "长期记忆",
    editable: true,
    isCore: true,
  },
];

function stubShellApi(overrides: {
  chatState?: MainChatStateResponse;
  approvals?: unknown[];
  routines?: unknown[];
  activities?: unknown[];
  feedPosts?: FeedPostDto[];
  ideas?: IdeaDto[];
  goals?: GoalDto[];
} = {}) {
  const calls: Array<{ method: string; url: string; body?: string }> = [];
  const chatState = overrides.chatState ?? EMPTY_CHAT_STATE;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? init.body : undefined;
      calls.push({ method, url, body });
      if (url.startsWith("/api/threads?archived=all")) {
        return jsonResponse({ threads: [THREAD] });
      }
      if (url === "/api/threads/main" && method === "GET") {
        return jsonResponse(chatState);
      }
      if (url === "/api/threads/main/read" && method === "POST") {
        return jsonResponse({ thread: THREAD });
      }
      if (url === "/api/threads" && method === "POST") {
        const parsed = body ? JSON.parse(body) : {};
        return jsonResponse(
          {
            thread: {
              id: "side-discuss-1",
              kind: "side",
              title: parsed.title ?? "讨论",
              pinned: false,
              titleManuallySet: true,
              archived: false,
              lastReadAt: null,
              unreadCount: 0,
              createdAt: NOW,
              updatedAt: NOW,
            },
          },
          201,
        );
      }
      if (url === "/api/threads/side-discuss-1" && method === "GET") {
        return jsonResponse({
          thread: {
            ...THREAD,
            id: "side-discuss-1",
            kind: "side",
            title: "讨论",
          },
          messages: [],
          activeRun: null,
          latestRun: null,
          approvals: [],
          artifacts: [],
        });
      }
      if (url.startsWith("/api/browser/state")) {
        return jsonResponse(BROWSER_STATE);
      }
      if (url === "/api/system/overview") {
        return jsonResponse({
          version: "test",
          sandbox: { status: "online" },
          vault: { unlocked: true },
        });
      }
      if (url === "/api/system/activity") {
        return jsonResponse({ pendingApprovals: 0, activeRuns: [] });
      }
      if (url === "/api/assistant/profile") {
        return jsonResponse({ profile: PROFILE });
      }
      if (url === "/api/assistant/status") {
        return jsonResponse({
          status: "connected",
          profile: PROFILE,
          activeRunCount: 0,
          pendingApprovalCount: 0,
          updatedAt: NOW,
        });
      }
      if (url === "/api/settings/owner") {
        return jsonResponse({ timezone: "Asia/Shanghai", updatedAt: NOW });
      }
      if (url.startsWith("/api/artifacts")) {
        return jsonResponse({ artifacts: [] });
      }
      if (url.startsWith("/api/approvals")) {
        return jsonResponse({ approvals: overrides.approvals ?? [] });
      }
      if (url === "/api/system-files") {
        return jsonResponse({ files: SYSTEM_FILES });
      }
      if (url.startsWith("/api/system-files/content")) {
        const pathParam = new URL(url, "http://localhost").searchParams.get(
          "path",
        );
        const found =
          SYSTEM_FILES.find((file) => file.path === pathParam) ??
          SYSTEM_FILES[0]!;
        return jsonResponse({
          ...found,
          content: `# ${found.name}\n\n这是 ${found.name} 的正文。`,
          isBinary: false,
          mimeType: "text/markdown",
          truncated: false,
        });
      }
      if (url === "/api/routines") {
        return jsonResponse({ routines: overrides.routines ?? [] });
      }
      if (url.startsWith("/api/activities")) {
        return jsonResponse({
          groups:
            overrides.activities?.length
              ? [{ date: NOW.slice(0, 10), activities: overrides.activities }]
              : [],
        });
      }
      if (url === "/api/sentinel/policies") {
        return jsonResponse({ policies: [] });
      }
      if (url === "/api/connectors") {
        return jsonResponse({ connectors: [], permissions: {} });
      }
      if (url === "/api/connectors/mcp") {
        return jsonResponse({ servers: [] });
      }
      if (url === "/api/feed/settings") {
        return jsonResponse({
          settings: { guidance: "关注本地优先工具。", updatedAt: null },
        });
      }
      if (url.startsWith("/api/feed/post-1/like") && method === "PATCH") {
        return jsonResponse({ post: FEED_POST });
      }
      if (url === "/api/feed/post-1" && method === "PATCH") {
        const parsed = body ? JSON.parse(body) : {};
        return jsonResponse({
          post: { ...FEED_POST, threadId: parsed.threadId ?? "side-discuss-1" },
        });
      }
      if (url === "/api/feed" || url.startsWith("/api/feed?")) {
        return jsonResponse({ posts: overrides.feedPosts ?? [FEED_POST] });
      }
      if (url === "/api/ideas") {
        return jsonResponse({ ideas: overrides.ideas ?? [IDEA] });
      }
      if (url === "/api/goals") {
        return jsonResponse({ goals: overrides.goals ?? [GOAL] });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return calls;
}

function renderShell() {
  return render(
    <LocaleProvider>
      <Shell
        session={{ authenticated: true, owner: { id: 1, createdAt: NOW } }}
        onSignOut={async () => undefined}
      />
    </LocaleProvider>,
  );
}

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
  document.documentElement.classList.remove("dark");
  await page.viewport(1280, 900);
});

describe("Ticket 05 docked discussion pane across Feed, Ideas and Goals", () => {
  it("slides a 378px flex-sibling pane with reply context and reflows the main content", async () => {
    await page.viewport(1440, 710);
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    stubShellApi();
    const user = userEvent.setup();
    renderShell();
    await screen.findByTestId("chat-composer");

    // Feed: open docked discussion and verify flex reflow + reply context.
    await user.click(screen.getByTestId("rail-feed"));
    await screen.findByTestId("feed-card");
    await waitFor(() => {
      expect(
        Math.round(screen.getByTestId("sidebar").getBoundingClientRect().width),
      ).toBe(0);
    });
    const feedContent = screen.getByTestId("feed-content");
    const feedBefore = feedContent.getBoundingClientRect();
    await user.click(screen.getByTestId("feed-discuss"));
    const feedPane = await screen.findByTestId("chat-dock-pane");
    await waitFor(() => {
      expect(
        Math.round(feedPane.getBoundingClientRect().width),
      ).toBe(378);
    });
    const feedAfter = feedContent.getBoundingClientRect();
    const feedPaneRect = feedPane.getBoundingClientRect();
    expect(getComputedStyle(feedPane).position).not.toBe("fixed");
    expect(feedPaneRect.right).toBeLessThanOrEqual(feedAfter.left + 1);
    expect(feedAfter.left).toBeGreaterThan(feedBefore.left + 100);
    expect(Math.abs((feedAfter.left + feedAfter.right) / 2 - (feedPaneRect.right + 1440) / 2)).toBeLessThanOrEqual(2);
    const feedReply = within(feedPane).getByTestId("dock-reply-context");
    expect(feedReply.textContent).toContain("正在回复 Muse");
    expect(within(feedPane).getByTestId("dock-quote-title").textContent).toContain(
      FEED_POST.title,
    );
    expect(
      within(feedPane).getByTestId("dock-quote-snippet").textContent,
    ).toContain("本地优先");
    await user.click(within(feedPane).getByTestId("dock-ignore-quote"));
    await waitFor(() =>
      expect(within(feedPane).queryByTestId("dock-reply-context")).toBeNull(),
    );
    expect(screen.getByTestId("chat-dock-pane")).toBe(feedPane);
    await waitFor(() =>
      expect(Math.round(feedPane.getBoundingClientRect().width)).toBe(378),
    );
    await user.click(within(feedPane).getByTestId("dock-close"));
    await waitFor(() => expect(screen.queryByTestId("chat-dock-pane")).toBeNull());
    const feedRestored = feedContent.getBoundingClientRect();
    expect(Math.abs(feedRestored.left - feedBefore.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(feedRestored.width - feedBefore.width)).toBeLessThanOrEqual(1);

    // Ideas: discuss button opens the same docked pane with idea quote summary.
    await user.click(screen.getByTestId("rail-ideas"));
    await screen.findByTestId("idea-discuss");
    await waitFor(() => {
      expect(
        Math.round(screen.getByTestId("sidebar").getBoundingClientRect().width),
      ).toBe(0);
    });
    const ideasContent = screen.getByTestId("ideas-view");
    const ideasBefore = ideasContent.getBoundingClientRect();
    await user.click(screen.getByTestId("idea-discuss"));
    const ideasPane = await screen.findByTestId("chat-dock-pane");
    await waitFor(() => {
      expect(Math.round(ideasPane.getBoundingClientRect().width)).toBe(378);
    });
    expect(within(ideasPane).getByTestId("dock-quote-title").textContent).toContain(
      IDEA.title,
    );
    expect(within(ideasPane).getByTestId("dock-reply-context").textContent).toContain(
      "正在回复 Muse",
    );
    expect(ideasContent.getBoundingClientRect().left).toBeGreaterThan(
      ideasBefore.left + 100,
    );
    await user.click(within(ideasPane).getByTestId("dock-ignore-quote"));
    await waitFor(() =>
      expect(within(ideasPane).queryByTestId("dock-reply-context")).toBeNull(),
    );
    expect(screen.getByTestId("chat-dock-pane")).toBe(ideasPane);
    await user.click(within(ideasPane).getByTestId("dock-close"));
    await waitFor(() => expect(screen.queryByTestId("chat-dock-pane")).toBeNull());
    expect(
      Math.abs(ideasContent.getBoundingClientRect().left - ideasBefore.left),
    ).toBeLessThanOrEqual(1);

    // Goals: discuss button opens the same docked pane with goal quote summary.
    await user.click(screen.getByTestId("rail-goals"));
    await screen.findByTestId("goal-discuss");
    await waitFor(() => {
      expect(
        Math.round(screen.getByTestId("sidebar").getBoundingClientRect().width),
      ).toBe(0);
    });
    const goalsContent = screen.getByTestId("goals-view");
    const goalsBefore = goalsContent.getBoundingClientRect();
    await user.click(screen.getByTestId("goal-discuss"));
    const goalsPane = await screen.findByTestId("chat-dock-pane");
    await waitFor(() => {
      expect(Math.round(goalsPane.getBoundingClientRect().width)).toBe(378);
    });
    expect(within(goalsPane).getByTestId("dock-quote-title").textContent).toContain(
      GOAL.title,
    );
    expect(goalsContent.getBoundingClientRect().left).toBeGreaterThan(
      goalsBefore.left + 100,
    );
    await user.click(within(goalsPane).getByTestId("dock-ignore-quote"));
    await waitFor(() =>
      expect(within(goalsPane).queryByTestId("dock-reply-context")).toBeNull(),
    );
    expect(screen.getByTestId("chat-dock-pane")).toBe(goalsPane);
    await user.click(within(goalsPane).getByTestId("dock-close"));
    await waitFor(() => expect(screen.queryByTestId("chat-dock-pane")).toBeNull());
    expect(
      Math.abs(goalsContent.getBoundingClientRect().left - goalsBefore.left),
    ).toBeLessThanOrEqual(1);
  });

  it("keeps Feed, Ideas and Goals views usable standalone with dock props", () => {
    stubShellApi();
    render(
      <LocaleProvider>
        <FeedView onSendPrompt={() => undefined} />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("feed-view")).toBeTruthy();
    cleanup();
    render(
      <LocaleProvider>
        <IdeasView onSendPrompt={() => undefined} />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("ideas-view")).toBeTruthy();
    cleanup();
    render(
      <LocaleProvider>
        <GoalsView onSendPrompt={() => undefined} />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("goals-view")).toBeTruthy();
  });
});

describe("Ticket 05 Main Chat bubble, quick option and composer parity", () => {
  it("matches live bubble radii/colors, quick option states and 768px glass composer in light and dark", async () => {
    await page.viewport(1440, 710);
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const now = new Date("2026-12-18T10:00:00.000Z").toISOString();
    const older = new Date("2026-12-16T10:00:00.000Z").toISOString();
    const state: MainChatStateResponse = {
      thread: THREAD,
      messages: [
        {
          id: 1,
          threadId: "main",
          role: "owner",
          content: "推荐一下链接",
          status: "complete",
          runId: null,
          inputTokens: 0,
          outputTokens: 0,
          options: [],
          selectedOption: null,
          selectedOptionAt: null,
          replyToMessageId: null,
          replyTo: null,
          reactions: [],
          createdAt: older,
          updatedAt: older,
        },
        {
          id: 2,
          threadId: "main",
          role: "owner",
          content: "要轻量的",
          status: "complete",
          runId: null,
          inputTokens: 0,
          outputTokens: 0,
          options: [],
          selectedOption: null,
          selectedOptionAt: null,
          replyToMessageId: null,
          replyTo: null,
          reactions: [],
          createdAt: older,
          updatedAt: older,
        },
        {
          id: 3,
          threadId: "main",
          role: "assistant",
          content: "好的，先看看这两个选项：",
          status: "complete",
          runId: "run-1",
          inputTokens: 10,
          outputTokens: 5,
          options: [],
          selectedOption: null,
          selectedOptionAt: null,
          replyToMessageId: null,
          replyTo: null,
          reactions: [],
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 4,
          threadId: "main",
          role: "assistant",
          content: "你选哪个？",
          status: "complete",
          runId: "run-1",
          inputTokens: 10,
          outputTokens: 5,
          options: [
            { label: "买 RackNerd", sendText: "买 RackNerd 1GB" },
            { label: "等补货", sendText: "等 GreenCloud 补货" },
          ],
          selectedOption: "等 GreenCloud 补货",
          selectedOptionAt: now,
          replyToMessageId: null,
          replyTo: null,
          reactions: [],
          createdAt: now,
          updatedAt: now,
        },
      ],
      activeRun: null,
      latestRun: null,
      approvals: [],
      artifacts: [],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/threads/main") return jsonResponse(state);
        if (url.startsWith("/api/browser/state")) return jsonResponse(BROWSER_STATE);
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <MainChatView threadId="main" />
      </LocaleProvider>,
    );
    await screen.findByText("你选哪个？");

    const messages = Array.from(
      document.querySelectorAll<HTMLElement>('[data-testid="chat-message"]'),
    );
    expect(messages).toHaveLength(4);
    const ownerFirst = within(messages[0]!).getByTestId("chat-bubble");
    const ownerLast = within(messages[1]!).getByTestId("chat-bubble");
    const assistantFirst = within(messages[2]!).getByTestId("chat-bubble");
    const assistantLast = within(messages[3]!).getByTestId("chat-bubble");

    const ownerStyle = getComputedStyle(ownerFirst);
    expect(ownerStyle.backgroundColor).toBe("rgb(184, 219, 254)");
    expect(ownerStyle.color).toBe("rgb(17, 17, 18)");
    expect(ownerStyle.borderTopLeftRadius).toBe("min(22px, 60%)");
    expect(ownerStyle.borderBottomRightRadius).toBe("6px");
    expect(getComputedStyle(ownerLast).borderTopRightRadius).toBe("6px");

    const assistantStyle = getComputedStyle(assistantFirst);
    expect(assistantStyle.backgroundColor).toBe("rgb(233, 234, 235)");
    expect(assistantStyle.color).toBe("rgb(17, 17, 18)");
    expect(assistantStyle.borderTopLeftRadius).toBe("min(22px, 60%)");
    expect(assistantStyle.borderBottomLeftRadius).toBe("6px");
    expect(getComputedStyle(assistantLast).borderTopLeftRadius).toBe("6px");

    const options = screen.getAllByTestId("quick-option");
    const unselected = getComputedStyle(options[0]!);
    expect(unselected.borderTopWidth).toBe("1px");
    expect(unselected.borderTopStyle).toBe("dashed");
    const selected = getComputedStyle(options[1]!);
    expect(selected.borderTopWidth).toBe("2px");
    expect(selected.borderTopStyle).toBe("solid");
    expect(selected.borderTopColor).toBe("rgb(17, 17, 18)");
    const check = within(options[1]!).getByTestId("quick-option-check");
    expect(Math.round(check.getBoundingClientRect().width)).toBe(18);
    expect(Math.round(check.getBoundingClientRect().height)).toBe(18);

    const composer = screen.getByTestId("chat-composer-form");
    const composerRect = composer.getBoundingClientRect();
    expect(Math.abs(composerRect.width - 768)).toBeLessThanOrEqual(1);
    expect(Math.abs(composerRect.height - 58)).toBeLessThanOrEqual(1);
    const composerStyle = getComputedStyle(composer);
    expect(composerStyle.borderTopLeftRadius).toBe("32px");
    expect(composerStyle.backgroundColor).toBe("rgba(255, 255, 255, 0.76)");
    expect(composerStyle.backdropFilter).toBe("blur(36px)");
    expect(composerStyle.boxShadow).not.toBe("none");
    expect(getComputedStyle(document.body).backgroundColor).toBe(
      "rgb(252, 252, 252)",
    );

    document.documentElement.classList.add("dark");
    await waitFor(() =>
      expect(getComputedStyle(ownerFirst).backgroundColor).toBe(
        "rgb(31, 75, 115)",
      ),
    );
    expect(getComputedStyle(ownerFirst).color).toBe("rgb(250, 250, 250)");
    expect(getComputedStyle(assistantFirst).backgroundColor).toBe(
      "rgb(34, 35, 37)",
    );
    expect(getComputedStyle(assistantFirst).color).toBe("rgb(250, 250, 250)");
    await waitFor(() =>
      expect(getComputedStyle(composer).backgroundColor).toBe(
        "rgba(28, 28, 30, 0.76)",
      ),
    );
    expect(getComputedStyle(document.body).backgroundColor).toBe(
      "rgb(17, 17, 18)",
    );
  });
});

describe("Ticket 05 Right Status Drawer, Task Detail and mobile parity", () => {
  it("renders a 360px flex sibling drawer with 4 equal sliding tabs, 40px rows, monospace approval details and opens the SOUL editor from the gradient card", async () => {
    await page.viewport(1440, 710);
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    stubShellApi({
      approvals: [APPROVAL],
      routines: [ROUTINE],
      activities: [ACTIVITY],
    });
    const user = userEvent.setup();
    renderShell();
    await screen.findByTestId("chat-composer");
    await waitFor(() =>
      expect(
        Math.round(screen.getByTestId("sidebar").getBoundingClientRect().width),
      ).toBe(240),
    );
    const mainStage = screen.getByTestId("main-scroll");
    const before = mainStage.getBoundingClientRect();
    await user.click(screen.getByTestId("floating-assistant-avatar"));
    const drawer = await screen.findByTestId("assistant-drawer");
    await waitFor(() =>
      expect(Math.round(drawer.getBoundingClientRect().width)).toBe(360),
    );
    const drawerRect = drawer.getBoundingClientRect();
    const after = mainStage.getBoundingClientRect();
    expect(getComputedStyle(drawer).position).toBe("static");
    expect(drawerRect.right).toBeCloseTo(1440, 0);
    expect(drawerRect.left).toBeCloseTo(after.right, 0);
    expect(before.width - after.width).toBeGreaterThanOrEqual(358);

    const header = screen.getByTestId("assistant-drawer-header");
    expect(Math.round(header.getBoundingClientRect().height)).toBe(302);
    const avatar = screen.getByTestId("assistant-avatar-edit");
    const avatarRect = avatar.getBoundingClientRect();
    expect(Math.round(avatarRect.width)).toBe(128);
    expect(Math.round(avatarRect.height)).toBe(128);

    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(4);
    const widths = tabs.map((tab) => tab.getBoundingClientRect().width);
    for (const width of widths) {
      expect(Math.abs(width - widths[0]!)).toBeLessThanOrEqual(1);
      expect(Math.round(tabs[0]!.getBoundingClientRect().height)).toBe(28);
    }
    const indicator = await screen.findByTestId("status-drawer-tab-indicator");
    const indicatorRect = indicator.getBoundingClientRect();
    expect(Math.abs(indicatorRect.width - widths[0]!)).toBeLessThanOrEqual(1);
    expect(Math.round(indicatorRect.height)).toBe(28);
    const routineRow = await screen.findByTestId("drawer-routine-item");
    const routineIcon = routineRow.firstElementChild as HTMLElement;
    expect(Math.round(routineIcon.getBoundingClientRect().width)).toBe(40);
    expect(Math.round(routineIcon.getBoundingClientRect().height)).toBe(40);
    const activityRow = await screen.findByTestId("activity-card");
    expect(Math.round(activityRow.getBoundingClientRect().height)).toBe(74);
    expect(activityRow.textContent).toContain(ACTIVITY.title);
    expect(activityRow.textContent).toContain(ACTIVITY.activitySummary);
    const activityIcon = activityRow.firstElementChild as HTMLElement;
    expect(Math.round(activityIcon.getBoundingClientRect().width)).toBe(40);
    expect(Math.round(activityIcon.getBoundingClientRect().height)).toBe(40);

    const initialTransform = getComputedStyle(indicator).transform;
    await user.click(screen.getByTestId("assistant-tab-1"));
    await waitFor(() =>
      expect(getComputedStyle(indicator).transform).not.toBe(initialTransform),
    );
    await user.click(screen.getByTestId("approval-history-toggle"));
    const details = await screen.findByTestId("approval-history-details");
    const detailsStyle = getComputedStyle(details);
    expect(detailsStyle.fontFamily.toLowerCase()).toContain("mono");
    expect(detailsStyle.fontSize).toBe("13px");
    expect(detailsStyle.backgroundColor).toBe("rgb(243, 244, 245)");
    expect(detailsStyle.whiteSpace).toBe("pre");
    expect(details.textContent).toContain("random=true");

    await user.click(screen.getByTestId("assistant-tab-2"));
    const soul = await screen.findByTestId("identity-soul-card");
    const soulRect = soul.getBoundingClientRect();
    expect(Math.abs(soulRect.width - soulRect.height)).toBeLessThanOrEqual(1);
    await user.click(soul);
    await screen.findByTestId("document-editor");
    expect(screen.getByTestId("document-title").textContent).toBe("SOUL.md");
    await waitFor(() =>
      expect(screen.getByTestId("assistant-drawer").getAttribute("data-open")).toBe(
        "false",
      ),
    );
    expect(window.location.search).toContain("file=SOUL.md");
    expect(
      document.documentElement.scrollWidth,
    ).toBeLessThanOrEqual(window.innerWidth + 1);
  });

  it("keeps TaskDetail at 960x646 squircle-32 two-column layout in dark mode", async () => {
    await page.viewport(1440, 710);
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const run = {
      id: "run-1",
      threadId: "main",
      title: "调研报告",
      activitySummary: "完成调研",
      statusPhrase: null,
      summary: null,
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
    const detail = {
      run,
      runId: "run-1",
      threadId: "main",
      title: run.title,
      activitySummary: run.activitySummary,
      statusPhrase: null,
      summary: "**结论**：完成调研",
      status: "completed",
      routineId: null,
      runKind: "chat",
      inputTokens: 1200,
      outputTokens: 300,
      createdAt: NOW,
      startedAt: NOW,
      completedAt: NOW,
      mainSteps: [
        {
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
          detail: "搜索网页",
          output: null,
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
        },
      ],
      subagents: [],
      artifacts: [],
      browser: null,
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/runs/run-1/detail") {
          return jsonResponse(detail);
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    document.documentElement.classList.add("dark");
    render(
      <LocaleProvider>
        <TaskDetailModal runId="run-1" onClose={() => undefined} />
      </LocaleProvider>,
    );
    await screen.findByTestId("task-detail-summary-markdown");
    const dialog = screen.getByTestId("task-detail-modal");
    const panel = dialog.firstElementChild as HTMLElement;
    await waitFor(() => {
      const rect = panel.getBoundingClientRect();
      expect(Math.abs(rect.width - 960)).toBeLessThanOrEqual(2);
      expect(Math.abs(rect.height - 646)).toBeLessThanOrEqual(2);
    });
    expect(
      Number.parseFloat(getComputedStyle(panel).borderTopLeftRadius),
    ).toBe(38);
    const timeline = screen.getByTestId("task-timeline");
    const pane = screen.getByTestId("task-detail-pane");
    const timelineRect = timeline.getBoundingClientRect();
    const paneRect = pane.getBoundingClientRect();
    expect(timelineRect.right).toBeLessThanOrEqual(paneRect.left + 1);
    expect(Math.abs(timelineRect.top - paneRect.top)).toBeLessThanOrEqual(1);
    expect(getComputedStyle(pane).backgroundColor).not.toBe("rgb(255, 255, 255)");
    expect(getComputedStyle(timeline).backgroundColor).not.toBe(
      "rgb(250, 250, 250)",
    );
  });

  it("has no horizontal overflow at 390x844 across Main Chat, Feed, Ideas and Goals", async () => {
    await page.viewport(390, 844);
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    stubShellApi();
    const user = userEvent.setup();
    renderShell();
    await screen.findByTestId("chat-composer");
    expect(
      document.documentElement.scrollWidth,
    ).toBeLessThanOrEqual(window.innerWidth + 1);

    for (const [navId, target] of [
      ["mobile-nav-feed", "feed-card"],
      ["mobile-nav-ideas", "idea-discuss"],
      ["mobile-nav-goals", "goal-discuss"],
    ] as const) {
      await user.click(screen.getByTestId(navId));
      await screen.findByTestId(target);
      expect(
        document.documentElement.scrollWidth,
      ).toBeLessThanOrEqual(window.innerWidth + 1);
    }
    // Opening a docked discussion on mobile also stays within the viewport.
    await user.click(screen.getByTestId("goal-discuss"));
    await screen.findByTestId("chat-dock-pane");
    await waitFor(() =>
      expect(
        Math.round(screen.getByTestId("chat-dock-pane").getBoundingClientRect().width),
      ).toBeLessThanOrEqual(378),
    );
    expect(
      document.documentElement.scrollWidth,
    ).toBeLessThanOrEqual(window.innerWidth + 1);
  });
});
