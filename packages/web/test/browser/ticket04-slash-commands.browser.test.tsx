import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type {
  ChatMessageDto,
  MainChatStateResponse,
  ThreadCommandResponse,
  ThreadDto,
} from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { USAGE_DISPLAY_STORAGE_KEY } from "../../src/hooks/use-usage-display";
import { MainChatView } from "../../src/components/views/main-chat-view";
import { Shell } from "../../src/components/shell";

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

const THREAD: ThreadDto = {
  id: "main",
  kind: "main",
  title: "主聊天",
  pinned: false,
  titleManuallySet: false,
  archived: false,
  lastReadAt: null,
  unreadCount: 0,
  createdAt: "2026-12-18T10:00:00.000Z",
  updatedAt: "2026-12-18T10:00:00.000Z",
};

function makeMessage(overrides: Partial<ChatMessageDto> = {}): ChatMessageDto {
  return {
    id: 1,
    threadId: "main",
    role: "owner",
    content: "你好",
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
    createdAt: "2026-12-18T10:00:00.000Z",
    updatedAt: "2026-12-18T10:00:00.000Z",
    ...overrides,
  };
}

function makeState(
  messages: ChatMessageDto[],
  activeRun: MainChatStateResponse["activeRun"] = null,
): MainChatStateResponse {
  return {
    thread: THREAD,
    messages,
    activeRun,
    latestRun: activeRun,
    approvals: [],
    artifacts: [],
  };
}

function makeRun(overrides: Record<string, unknown> = {}) {
  return {
    id: "run-1",
    threadId: "main",
    title: "处理任务",
    activitySummary: null,
    statusPhrase: "正在思考…",
    summary: null,
    status: "running" as const,
    triggerMessageId: 1,
    routineId: null,
    runKind: "chat" as const,
    error: null,
    inputTokens: 0,
    outputTokens: 0,
    createdAt: "2026-12-18T10:00:00.000Z",
    startedAt: "2026-12-18T10:00:00.000Z",
    completedAt: null,
    steps: [],
    ...overrides,
  };
}

function stubMainChat(options: {
  state: MainChatStateResponse | (() => MainChatStateResponse);
  browserState?: unknown;
  onCommand?: (body: Record<string, unknown>) => Response | undefined;
  onMessage?: (body: Record<string, unknown>) => Response | undefined;
  onCancel?: (runId: string) => Response | undefined;
}) {
  const calls: Array<{ method: string; url: string; body?: unknown }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      let body: unknown;
      if (typeof init?.body === "string") {
        try {
          body = JSON.parse(init.body);
        } catch {
          body = init.body;
        }
      }
      calls.push({ method, url, body });
      if (method === "GET" && url === "/api/threads/main") {
        return jsonResponse(typeof options.state === "function" ? options.state() : options.state);
      }
      if (url.startsWith("/api/browser/state")) {
        return jsonResponse(options.browserState ?? BROWSER_STATE);
      }
      if (url.startsWith("/api/browser/thumbnail")) {
        return new Response(null, { status: 404 });
      }
      if (method === "POST" && url === "/api/threads/main/commands") {
        return (
          options.onCommand?.(body as Record<string, unknown>) ??
          jsonResponse({ error: { message: "unexpected command" } }, 400)
        );
      }
      if (method === "POST" && url === "/api/threads/main/messages") {
        return (
          options.onMessage?.(body as Record<string, unknown>) ??
          jsonResponse({ error: { message: "unexpected send" } }, 400)
        );
      }
      const cancelMatch = /^\/api\/runs\/([^/]+)\/cancel$/.exec(url);
      if (method === "POST" && cancelMatch) {
        return (
          options.onCancel?.(cancelMatch[1]!) ??
          jsonResponse(makeRun({ id: cancelMatch[1]!, status: "cancelled" }))
        );
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return calls;
}

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  window.localStorage.clear();
  await page.viewport(1280, 900);
});

describe("Ticket 04 slash command menu in a real browser", () => {
  it("opens above the composer, filters, navigates with arrows and runs /status rendering the response", async () => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const statusText = [
      "model=claude-sonnet-4-5",
      "total_tokens=16",
      "session_tokens=16",
      "subagent_tokens=0",
      "context_used=11",
      "context_window=200000",
      "context_percent=0.0%",
      "context_available=199989",
      "usage=off",
      "cost=unavailable",
    ].join("\n");
    const calls = stubMainChat({
      state: makeState([makeMessage()]),
      onCommand: (body) => {
        const response: ThreadCommandResponse = {
          messages: [
            makeMessage({
              id: 101,
              role: "owner",
              content: String(body.command),
            }),
            makeMessage({
              id: 102,
              role: "assistant",
              content: statusText,
            }),
          ],
        };
        return jsonResponse(response);
      },
    });
    render(
      <LocaleProvider>
        <MainChatView threadId="main" />
      </LocaleProvider>,
    );
    await screen.findByText("你好");
    const textarea = screen.getByTestId("chat-composer") as HTMLTextAreaElement;
    const form = screen.getByTestId("chat-composer-form");

    fireEvent.change(textarea, { target: { value: "/" } });
    const menu = await screen.findByTestId("slash-command-menu");
    const items = screen.getAllByTestId("slash-command-item");
    expect(items).toHaveLength(7);
    expect(items[0]!.getAttribute("data-command")).toBe("/status");
    expect(items[0]!.textContent).toContain("查看当前会话状态");
    expect(items[0]!.textContent).toContain("会话");
    expect(items[3]!.textContent).toContain("/usage on | off");
    expect(items[6]!.textContent).toContain("打开活动面板");
    expect(items[6]!.textContent).toContain("视图");
    expect(items[0]!.getAttribute("data-active")).toBe("true");
    expect(items[1]!.getAttribute("data-active")).toBe("false");

    const menuRect = menu.getBoundingClientRect();
    const formRect = form.getBoundingClientRect();
    expect(menuRect.bottom).toBeLessThanOrEqual(formRect.top + 1);
    expect(Math.abs(menuRect.width - formRect.width)).toBeLessThanOrEqual(2);
    await waitFor(() => {
      const activeBg = getComputedStyle(items[0]!).backgroundColor;
      const inactiveBg = getComputedStyle(items[1]!).backgroundColor;
      expect(activeBg).not.toBe("rgba(0, 0, 0, 0)");
      expect(activeBg).not.toBe(inactiveBg);
    });

    fireEvent.change(textarea, { target: { value: "/c" } });
    await waitFor(() =>
      expect(screen.getAllByTestId("slash-command-item")).toHaveLength(2),
    );
    expect(
      screen.getAllByTestId("slash-command-item").map((item) => item.getAttribute("data-command")),
    ).toEqual(["/compact", "/clear"]);
    fireEvent.keyDown(textarea, { key: "ArrowDown" });
    expect(screen.getAllByTestId("slash-command-item")[1]!.getAttribute("data-active")).toBe(
      "true",
    );
    fireEvent.keyDown(textarea, { key: "ArrowUp" });
    expect(screen.getAllByTestId("slash-command-item")[0]!.getAttribute("data-active")).toBe(
      "true",
    );

    fireEvent.change(textarea, { target: { value: "/sta" } });
    await waitFor(() =>
      expect(screen.getAllByTestId("slash-command-item")).toHaveLength(1),
    );
    fireEvent.keyDown(textarea, { key: "Enter" });

    await screen.findByText(/model=claude-sonnet-4-5/);
    expect(screen.queryByTestId("slash-command-menu")).toBeNull();
    expect(textarea.value).toBe("");
    const commandCall = calls.find(
      (call) => call.method === "POST" && call.url === "/api/threads/main/commands",
    );
    expect(commandCall?.body).toEqual({ command: "/status", usageDisplay: false });
    expect(
      calls.some(
        (call) => call.method === "POST" && call.url === "/api/threads/main/messages",
      ),
    ).toBe(false);
  });

  it("fills /usage on selection, persists the toggle, renders the usage line and reports invalid or unknown commands", async () => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const calls = stubMainChat({
      state: makeState([
        makeMessage({ id: 1, content: "你好" }),
        makeMessage({
          id: 2,
          role: "assistant",
          content: "这是回答",
          inputTokens: 327_900,
          outputTokens: 741,
        }),
      ]),
    });
    render(
      <LocaleProvider>
        <MainChatView threadId="main" />
      </LocaleProvider>,
    );
    await screen.findByText("这是回答");
    expect(screen.queryByTestId("message-token-stats")).toBeNull();
    const textarea = screen.getByTestId("chat-composer") as HTMLTextAreaElement;

    fireEvent.change(textarea, { target: { value: "/us" } });
    const usageItem = await screen.findByTestId("slash-command-item");
    expect(usageItem.getAttribute("data-command")).toBe("/usage");
    fireEvent.keyDown(textarea, { key: "Tab" });
    expect(textarea.value).toBe("/usage ");
    expect(screen.queryByTestId("slash-command-menu")).toBeNull();
    expect(
      calls.some((call) => call.url === "/api/threads/main/commands"),
    ).toBe(false);

    fireEvent.change(textarea, { target: { value: "/usage ON" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(window.localStorage.getItem(USAGE_DISPLAY_STORAGE_KEY)).toBe("on");
    expect(screen.getByTestId("slash-command-notice").textContent).toContain(
      "已开启用量显示",
    );
    const usageLine = await screen.findByTestId("message-token-stats");
    expect(usageLine.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "327.9k in / 741 out",
    );
    expect(textarea.value).toBe("");

    fireEvent.change(textarea, { target: { value: "/usage maybe" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(screen.getByTestId("slash-command-notice").textContent).toContain(
      "用法：/usage on 或 /usage off",
    );
    expect(window.localStorage.getItem(USAGE_DISPLAY_STORAGE_KEY)).toBe("on");
    expect(textarea.value).toBe("/usage maybe");

    fireEvent.change(textarea, { target: { value: "/usage off" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(window.localStorage.getItem(USAGE_DISPLAY_STORAGE_KEY)).toBe("off");
    expect(screen.getByTestId("slash-command-notice").textContent).toContain(
      "已关闭用量显示",
    );
    await waitFor(() =>
      expect(screen.queryByTestId("message-token-stats")).toBeNull(),
    );

    fireEvent.change(textarea, { target: { value: "/nope" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(screen.getByTestId("slash-command-notice").textContent).toContain(
      "未知命令",
    );
    expect(textarea.value).toBe("/nope");
    expect(
      calls.some(
        (call) => call.method === "POST" && call.url === "/api/threads/main/messages",
      ),
    ).toBe(false);
  });

  it("closes the menu on Escape, stops the active Run with /stop and scrolls to bottom with /latest", async () => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const longMessages: ChatMessageDto[] = Array.from({ length: 28 }, (_, index) =>
      makeMessage({
        id: index + 1,
        role: index % 2 === 0 ? "owner" : "assistant",
        content: `第 ${index + 1} 条消息 ${"内容".repeat(12)}`,
        createdAt: `2026-12-18T10:${String(index).padStart(2, "0")}:00.000Z`,
        updatedAt: `2026-12-18T10:${String(index).padStart(2, "0")}:00.000Z`,
      }),
    );
    const activeRun = makeRun();
    const calls = stubMainChat({
      state: () => makeState(longMessages, activeRun),
      onCancel: (runId) => jsonResponse(makeRun({ id: runId, status: "cancelled" })),
    });
    render(
      <div data-testid="main-scroll" style={{ height: "620px", overflowY: "auto" }}>
        <LocaleProvider>
          <MainChatView threadId="main" />
        </LocaleProvider>
      </div>,
    );
    await screen.findByText(/第 28 条消息/);
    const textarea = screen.getByTestId("chat-composer") as HTMLTextAreaElement;

    fireEvent.change(textarea, { target: { value: "/st" } });
    await screen.findByTestId("slash-command-menu");
    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(screen.queryByTestId("slash-command-menu")).toBeNull();
    expect(textarea.value).toBe("/st");

    fireEvent.change(textarea, { target: { value: "/stop" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "POST" && call.url === "/api/runs/run-1/cancel",
        ),
      ).toBe(true),
    );
    expect(textarea.value).toBe("");

    const scroller = screen.getByTestId("main-scroll");
    scroller.scrollTop = 0;
    fireEvent.scroll(scroller);
    fireEvent.change(textarea, { target: { value: "/latest" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() => expect(scroller.scrollTop).toBeGreaterThan(0));
    expect(textarea.value).toBe("");
  });

  it("/activity opens the right Assistant drawer on its Activity tab from MainChatView inside Shell", async () => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const now = "2026-12-18T10:00:00.000Z";
    const state = makeState([makeMessage({ content: "主聊天消息" })]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.startsWith("/api/threads?archived=all")) {
          return jsonResponse({ threads: [THREAD] });
        }
        if (url === "/api/threads/main") return jsonResponse(state);
        if (url.startsWith("/api/browser/state")) return jsonResponse(BROWSER_STATE);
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
          return jsonResponse({
            profile: {
              name: "Phoenix",
              locale: "zh-CN",
              avatar: { kind: "preset", preset: "phoenix", url: null },
              updatedAt: now,
            },
          });
        }
        if (url === "/api/assistant/status") {
          return jsonResponse({
            status: "connected",
            profile: {
              name: "Phoenix",
              locale: "zh-CN",
              avatar: { kind: "preset", preset: "phoenix", url: null },
              updatedAt: now,
            },
            activeRunCount: 0,
            pendingApprovalCount: 0,
            updatedAt: now,
          });
        }
        if (url === "/api/artifacts" || url.startsWith("/api/artifacts?")) {
          return jsonResponse({ artifacts: [] });
        }
        if (url === "/api/approvals" || url.startsWith("/api/approvals?")) {
          return jsonResponse({ approvals: [] });
        }
        if (url === "/api/system-files") return jsonResponse({ files: [] });
        if (url === "/api/routines") return jsonResponse({ routines: [] });
        if (url.startsWith("/api/activities")) return jsonResponse({ groups: [] });
        if (url === "/api/sentinel/policies") return jsonResponse({ policies: [] });
        if (url === "/api/settings/owner") {
          return jsonResponse({
            timezone: "Asia/Shanghai",
            updatedAt: now,
          });
        }
        if (url === "/api/connectors") {
          return jsonResponse({ connectors: [], permissions: {} });
        }
        if (url === "/api/connectors/mcp") return jsonResponse({ servers: [] });
        if (url === "/api/threads/main/read" && method === "POST") {
          return jsonResponse({ thread: THREAD });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );
    render(
      <LocaleProvider>
        <Shell
          session={{
            authenticated: true,
            owner: { id: 1, createdAt: now },
          }}
          onSignOut={async () => undefined}
        />
      </LocaleProvider>,
    );
    await screen.findByText("主聊天消息");
    const drawer = screen.getByTestId("assistant-drawer");
    expect(drawer.getAttribute("data-open")).toBe("false");
    const textarea = screen.getByTestId("chat-composer") as HTMLTextAreaElement;

    fireEvent.change(textarea, { target: { value: "/activity" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() =>
      expect(screen.getByTestId("assistant-drawer").getAttribute("data-open")).toBe(
        "true",
      ),
    );
    expect(screen.getByTestId("assistant-drawer").getAttribute("data-tab")).toBe(
      "0",
    );
    expect(await screen.findByTestId("assistant-activities-panel")).toBeTruthy();
    expect(textarea.value).toBe("");
  });

  it("/clear immediately clears the visible chat screen, hides stale failed run/widgets, shows notice, and syncs thread.cleared via WebSocket", async () => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    let clearRefused = false;
    const failedRun = makeRun({
      id: "run-failed-before-clear",
      status: "failed",
      triggerMessageId: 1,
      error: "旧任务失败",
    });
    const staleWidget = {
      id: "widget-before-clear",
      threadId: "main",
      runId: "run-failed-before-clear",
      messageId: null,
      title: "旧内联卡片",
      caption: null,
      html: "<div>旧卡片内容</div>",
      height: 160,
      kind: "html" as const,
      createdAt: "2026-12-18T10:00:01.000Z",
    };
    const initialState: MainChatStateResponse = {
      ...makeState(
        [
          makeMessage({ id: 1, role: "owner", content: "旧问题" }),
          makeMessage({ id: 2, role: "assistant", content: "旧回答", runId: "run-failed-before-clear" }),
        ],
        null,
      ),
      latestRun: failedRun,
      widgets: [staleWidget],
    };
    const statusText = [
      "model=claude-sonnet-4-5",
      "total_tokens=83007",
      "session_tokens=0",
      "subagent_tokens=0",
      "context_used=0",
      "context_window=200000",
      "context_percent=0.0%",
      "context_available=200000",
      "usage=off",
      "cost=unavailable",
    ].join("\n");

    stubMainChat({
      state: initialState,
      browserState: {
        browser: {
          available: true,
          availability: "ready",
          activeRunId: null,
          activeThreadId: null,
          url: "https://example.com",
          title: "Example",
          takeoverLocked: false,
          takeoverThreadId: null,
          takeoverRunId: null,
          tabs: [
            {
              runId: "run-failed-before-clear",
              threadId: "main",
              url: "https://example.com",
              title: "Example",
              active: false,
            },
          ],
          vncPath: "/api/browser/vnc",
        },
      },
      onCommand: (body) => {
        if (body.command === "/clear" && clearRefused) {
          const refused: ThreadCommandResponse = {
            cleared: false,
            messages: [
              makeMessage({ id: 201, role: "owner", content: "/clear" }),
              makeMessage({
                id: 202,
                role: "assistant",
                content: "当前有任务正在运行，无法清除对话，请先停止当前任务。",
              }),
            ],
          };
          return jsonResponse(refused);
        }
        if (body.command === "/clear") {
          const cleared: ThreadCommandResponse = {
            cleared: true,
            clearedAfterMessageId: 102,
            messages: [
              makeMessage({ id: 101, role: "owner", content: "/clear" }),
              makeMessage({
                id: 102,
                role: "assistant",
                content: "对话已清除。",
                createdAt: "2026-12-18T10:05:00.000Z",
              }),
            ],
          };
          return jsonResponse(cleared);
        }
        const statusResp: ThreadCommandResponse = {
          messages: [
            makeMessage({ id: 103, role: "owner", content: "/status" }),
            makeMessage({ id: 104, role: "assistant", content: statusText }),
          ],
        };
        return jsonResponse(statusResp);
      },
    });

    render(
      <LocaleProvider>
        <MainChatView threadId="main" />
      </LocaleProvider>,
    );
    await screen.findByText("旧回答");
    expect(screen.getByTestId("run-status-minimal").getAttribute("data-status")).toBe("failed");
    expect(screen.getByText("旧内联卡片")).toBeTruthy();
    expect(await screen.findByTestId("browser-task-card")).toBeTruthy();

    const textarea = screen.getByTestId("chat-composer") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "/clear" } });
    fireEvent.keyDown(textarea, { key: "Enter" });

    await waitFor(() => {
      expect(screen.queryByText("旧问题")).toBeNull();
      expect(screen.queryByText("旧回答")).toBeNull();
      expect(screen.queryByTestId("run-status-minimal")).toBeNull();
      expect(screen.queryByText("旧内联卡片")).toBeNull();
      expect(screen.queryByTestId("browser-task-card")).toBeNull();
    });
    expect(screen.getByTestId("slash-command-notice").textContent).toContain("对话已清除");

    fireEvent.change(textarea, { target: { value: "/status" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await screen.findByText(/context_used=0/);
    expect(screen.queryByText("旧回答")).toBeNull();

    const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;
    ws.onmessage?.({
      data: JSON.stringify({
        type: "thread.cleared",
        threadId: "main",
        clearedAfterMessageId: 104,
        clearedAt: "2026-12-18T10:06:00.000Z",
      }),
    });
    await waitFor(() => {
      expect(screen.queryByText(/context_used=0/)).toBeNull();
    });

    // C4: Late out-of-order WS events for pre-clear messages, runs, or widgets must NOT resurrect them
    ws.onmessage?.({
      data: JSON.stringify({
        type: "run.updated",
        threadId: "main",
        run: failedRun,
      }),
    });
    ws.onmessage?.({
      data: JSON.stringify({
        type: "thread.message.created",
        threadId: "main",
        runId: null,
        message: makeMessage({ id: 99, role: "assistant", content: "幽灵旧消息" }),
      }),
    });
    ws.onmessage?.({
      data: JSON.stringify({
        type: "widget.created",
        threadId: "main",
        widget: staleWidget,
      }),
    });
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(screen.queryByTestId("run-status-minimal")).toBeNull();
    expect(screen.queryByText("幽灵旧消息")).toBeNull();
    expect(screen.queryByText("旧内联卡片")).toBeNull();

    clearRefused = true;
    ws.onmessage?.({
      data: JSON.stringify({
        type: "thread.message.created",
        threadId: "main",
        runId: null,
        message: makeMessage({ id: 200, role: "owner", content: "进行中任务" }),
      }),
    });
    await screen.findByText("进行中任务");

    fireEvent.change(textarea, { target: { value: "/clear" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await screen.findByText(/无法清除对话/);
    expect(screen.getByText("进行中任务")).toBeTruthy();
    expect(screen.queryByTestId("slash-command-notice")).toBeNull();
  });
});
