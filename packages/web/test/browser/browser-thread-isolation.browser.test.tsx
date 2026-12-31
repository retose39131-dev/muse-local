import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type {
  BrowserStateDto,
  ChatMessageDto,
  MainChatStateResponse,
  RunDto,
} from "@muse/shared";
import { MainChatView } from "../../src/components/views/main-chat-view";
import { LocaleProvider } from "../../src/lib/i18n";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(public url: string) {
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

class FakeRfb {
  static instances: FakeRfb[] = [];
  viewOnly = true;
  listeners = new Map<string, () => void>();
  constructor(
    public target: HTMLElement,
    public url: string,
  ) {
    FakeRfb.instances.push(this);
  }
  addEventListener(name: string, callback: () => void) {
    this.listeners.set(name, callback);
  }
  clipboardPasteFrom() {}
  disconnect() {}
}

vi.mock("@novnc/novnc", () => ({ default: FakeRfb }));

const NOW = "2026-12-31T09:00:00.000Z";

function makeBrowser(overrides: Partial<BrowserStateDto> = {}): BrowserStateDto {
  return {
    available: true,
    availability: "ready",
    activeRunId: "run-main-1",
    activeThreadId: "main",
    url: "https://docs.example.com/guide",
    title: "Example Guide",
    takeoverLocked: false,
    takeoverThreadId: null,
    takeoverRunId: null,
    tabs: [
      {
        runId: "run-main-1",
        threadId: "main",
        url: "https://docs.example.com/guide",
        title: "Example Guide",
      },
    ],
    vncPath: "/api/browser/vnc",
    ...overrides,
  };
}

function makeRun(overrides: Partial<RunDto> = {}): RunDto {
  return {
    id: "run-main-1",
    threadId: "main",
    title: "查阅示例文档",
    activitySummary: null,
    statusPhrase: null,
    summary: null,
    status: "completed",
    triggerMessageId: 1,
    routineId: null,
    runKind: "chat",
    error: null,
    inputTokens: 10,
    outputTokens: 5,
    createdAt: NOW,
    startedAt: NOW,
    completedAt: NOW,
    steps: [],
    ...overrides,
  };
}

function makeMessage(overrides: Partial<ChatMessageDto> = {}): ChatMessageDto {
  return {
    id: 1,
    threadId: "main",
    role: "assistant",
    content: "已完成",
    status: "complete",
    runId: "run-main-1",
    inputTokens: 0,
    outputTokens: 0,
    options: [],
    selectedOption: null,
    selectedOptionAt: null,
    replyToMessageId: null,
    replyTo: null,
    reactions: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeThreadResponse(
  threadId: string,
  messages: ChatMessageDto[],
  activeRun: RunDto | null,
  latestRun: RunDto | null,
): MainChatStateResponse {
  return {
    thread: {
      id: threadId,
      kind: threadId === "main" ? "main" : "side",
      title: threadId === "main" ? "主聊天" : "旁聊",
      pinned: false,
      titleManuallySet: false,
      archived: false,
      lastReadAt: null,
      unreadCount: 0,
      createdAt: NOW,
      updatedAt: NOW,
    },
    messages,
    activeRun,
    latestRun,
    approvals: [],
    artifacts: [],
  };
}

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  FakeRfb.instances = [];
  window.localStorage.clear();
  await page.viewport(1280, 900);
});

describe("MainChatView browser isolation, inline anchoring, and lifecycle in a real browser", () => {
  it("anchors an idle browser card directly beneath its Run's last assistant message even while an unrelated Run is active", async () => {
    await page.viewport(1440, 800);
    const messages: ChatMessageDto[] = [
      makeMessage({ id: 1, role: "owner", runId: "run-main-1", content: "打开示例文档" }),
      makeMessage({ id: 2, role: "assistant", runId: "run-main-1", content: "已打开示例文档" }),
      makeMessage({ id: 3, role: "owner", runId: "run-main-2", content: "今天天气如何" }),
      makeMessage({ id: 4, role: "assistant", runId: "run-main-2", content: "正在查询天气" }),
    ];
    const unrelatedRunning = makeRun({
      id: "run-main-2",
      threadId: "main",
      title: "查询今天天气",
      status: "running",
      completedAt: null,
      steps: [],
    });

    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/threads/main") {
          return jsonResponse(
            makeThreadResponse("main", messages, unrelatedRunning, unrelatedRunning),
          );
        }
        if (url.startsWith("/api/browser/state")) {
          return jsonResponse({ browser: makeBrowser() });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <MainChatView threadId="main" />
      </LocaleProvider>,
    );

    const card = await screen.findByTestId("browser-task-card");
    expect(screen.getAllByTestId("browser-task-card")).toHaveLength(1);

    const inlineWrapper = screen.getByTestId("inline-browser-task-card");
    expect(inlineWrapper.getAttribute("data-anchor-message-id")).toBe("2");
    expect(inlineWrapper.contains(card)).toBe(true);

    const messageNodes = screen.getAllByTestId("chat-message");
    const assistantMsg2 = messageNodes.find(
      (node) => node.getAttribute("data-message-id") === "2",
    )!;
    const ownerMsg3 = messageNodes.find(
      (node) => node.getAttribute("data-message-id") === "3",
    )!;
    expect(
      assistantMsg2.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      card.compareDocumentPosition(ownerMsg3) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const subtitle = screen.getByTestId("browser-task-card-subtitle").textContent ?? "";
    expect(subtitle).not.toContain("正在工作");
    expect(subtitle).not.toContain("Working");
    expect(subtitle).toBe("Example Guide");

    const thumbImg = screen.getByTestId("browser-task-card-thumbnail-image");
    expect(thumbImg.getAttribute("src")).toContain("runId=run-main-1");
    expect(thumbImg.getAttribute("src")).not.toContain("run-main-2");

    fireEvent.click(screen.getByTestId("browser-task-card-open"));
    expect(await screen.findByTestId("browser-panel")).toBeTruthy();
    // Opening an idle browser panel while an unrelated chat Run executes must NOT expose Stop Run.
    expect(screen.queryByTestId("browser-stop-run")).toBeNull();
  });

  it("pins the browser card below RunIndicator while actively using the browser or during Takeover, and gates onStop on active browser runs", async () => {
    await page.viewport(1440, 800);
    const messages: ChatMessageDto[] = [
      makeMessage({ id: 1, role: "owner", runId: "run-main-1", content: "打开示例文档" }),
      makeMessage({ id: 2, role: "assistant", runId: "run-main-1", content: "正在操作" }),
    ];
    const activeBrowserRun = makeRun({
      id: "run-main-1",
      threadId: "main",
      title: "查阅示例文档",
      status: "running",
      completedAt: null,
      steps: [
        {
          id: 1,
          runId: "run-main-1",
          stepIndex: 0,
          kind: "tool",
          status: "running",
          toolName: "browser_navigate",
          detail: null,
          output: null,
          error: null,
          provider: null,
          model: null,
          inputTokens: null,
          outputTokens: null,
          durationMs: null,
          subagentIndex: null,
          subagentLabel: null,
          iconKind: "browser",
          startedAt: NOW,
          completedAt: null,
        },
      ],
    });

    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/threads/main") {
          return jsonResponse(
            makeThreadResponse("main", messages, activeBrowserRun, activeBrowserRun),
          );
        }
        if (url.startsWith("/api/browser/state")) {
          return jsonResponse({ browser: makeBrowser() });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <MainChatView threadId="main" />
      </LocaleProvider>,
    );

    const card = await screen.findByTestId("browser-task-card");
    const chatMessages = screen.getByTestId("chat-messages");
    expect(chatMessages.contains(card)).toBe(false);
    expect(screen.queryByTestId("inline-browser-task-card")).toBeNull();
    expect(screen.getByTestId("browser-task-card-subtitle").textContent).toContain(
      "正在工作 · docs.example.com",
    );

    fireEvent.click(screen.getByTestId("browser-task-card-open"));
    await screen.findByTestId("browser-panel");
    expect(screen.getByTestId("browser-stop-run")).toBeTruthy();

    // Transition to completed Run with Takeover locked -> must stay pinned below RunIndicator.
    act(() => {
      FakeWebSocket.instances.at(-1)?.emit({
        type: "run.updated",
        threadId: "main",
        run: { ...activeBrowserRun, status: "completed", completedAt: NOW },
      });
      FakeWebSocket.instances.at(-1)?.emit({
        type: "browser.updated",
        threadId: "main",
        browser: makeBrowser({
          takeoverLocked: true,
          takeoverThreadId: "main",
          takeoverRunId: "run-main-1",
        }),
      });
    });

    await waitFor(() =>
      expect(screen.getByTestId("browser-task-card-subtitle").textContent).toContain(
        "人工接管中 · docs.example.com",
      ),
    );
    expect(screen.queryByTestId("inline-browser-task-card")).toBeNull();
    expect(screen.queryByTestId("browser-stop-run")).toBeNull();
  });

  it("does not render Stop Run in the browser panel during a browser_deep_research Run when an older tab is open", async () => {
    await page.viewport(1440, 800);
    const messages: ChatMessageDto[] = [
      makeMessage({ id: 1, role: "owner", runId: "run-main-1", content: "打开示例文档" }),
      makeMessage({ id: 2, role: "assistant", runId: "run-main-1", content: "已打开" }),
    ];
    const deepResearchRun = makeRun({
      id: "run-main-2",
      threadId: "main",
      title: "调研前沿模型",
      status: "running",
      completedAt: null,
      steps: [
        {
          id: 2,
          runId: "run-main-2",
          stepIndex: 0,
          kind: "tool",
          status: "running",
          toolName: "browser_deep_research",
          detail: null,
          output: null,
          error: null,
          provider: null,
          model: null,
          inputTokens: null,
          outputTokens: null,
          durationMs: null,
          subagentIndex: null,
          subagentLabel: null,
          iconKind: "browser",
          startedAt: NOW,
          completedAt: null,
        },
      ],
    });

    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/threads/main") {
          return jsonResponse(
            makeThreadResponse("main", messages, deepResearchRun, deepResearchRun),
          );
        }
        if (url.startsWith("/api/browser/state")) {
          return jsonResponse({ browser: makeBrowser() });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <MainChatView threadId="main" />
      </LocaleProvider>,
    );

    await screen.findByTestId("browser-task-card");
    expect(screen.getByTestId("browser-task-card-subtitle").textContent).toBe(
      "Example Guide",
    );
    fireEvent.click(screen.getByTestId("browser-task-card-open"));
    await screen.findByTestId("browser-panel");
    expect(screen.queryByTestId("browser-stop-run")).toBeNull();
  });

  it("ignores other threads' realtime browser.updated payloads and clears stale state when switching threads", async () => {
    await page.viewport(1440, 800);
    const mainMessages: ChatMessageDto[] = [
      makeMessage({ id: 1, role: "owner", runId: "run-main-1", content: "打开示例文档" }),
      makeMessage({ id: 2, role: "assistant", runId: "run-main-1", content: "已打开" }),
    ];
    const sideMessages: ChatMessageDto[] = [
      makeMessage({
        id: 10,
        threadId: "side-1",
        role: "owner",
        runId: "run-side-9",
        content: "旁聊打开本地页面",
      }),
    ];
    const emptyBrowser = makeBrowser({
      activeRunId: null,
      activeThreadId: null,
      url: "",
      title: "",
      tabs: [],
    });
    const sideBrowser = makeBrowser({
      activeRunId: "run-side-9",
      activeThreadId: "side-1",
      url: "http://127.0.0.1:4173/blank",
      title: "Side Blank",
      tabs: [
        {
          runId: "run-side-9",
          threadId: "side-1",
          url: "http://127.0.0.1:4173/blank",
          title: "Side Blank",
        },
      ],
    });

    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/threads/main") {
          return jsonResponse(makeThreadResponse("main", mainMessages, null, null));
        }
        if (url === "/api/threads/side-1") {
          return jsonResponse(makeThreadResponse("side-1", sideMessages, null, null));
        }
        if (url === "/api/browser/state?threadId=main") {
          return jsonResponse({ browser: emptyBrowser });
        }
        if (url === "/api/browser/state?threadId=side-1") {
          return jsonResponse({ browser: sideBrowser });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const { rerender } = render(
      <LocaleProvider>
        <MainChatView threadId="main" />
      </LocaleProvider>,
    );

    await screen.findByText("已打开");
    expect(screen.queryByTestId("browser-task-card")).toBeNull();

    // Realtime broadcast from side-1 must NOT cause a browser card to appear in main.
    act(() => {
      FakeWebSocket.instances.at(-1)?.emit({
        type: "browser.updated",
        threadId: "side-1",
        browser: sideBrowser,
      });
    });
    expect(screen.queryByTestId("browser-task-card")).toBeNull();

    // Switch to side-1: side-1 sees its own browser card.
    rerender(
      <LocaleProvider>
        <MainChatView threadId="side-1" />
      </LocaleProvider>,
    );
    await screen.findByTestId("browser-task-card");
    expect(screen.getByTestId("browser-task-card-subtitle").textContent).toBe("Side Blank");

    // Switch back to main: side-1's card must disappear immediately with no bleed.
    rerender(
      <LocaleProvider>
        <MainChatView threadId="main" />
      </LocaleProvider>,
    );
    await waitFor(() =>
      expect(screen.queryByTestId("browser-task-card")).toBeNull(),
    );
  });

  it("keeps Main Chat's open LiveBrowserPanel scoped to Main Chat when a Side Chat broadcasts browser.updated", async () => {
    await page.viewport(1440, 800);
    const mainMessages: ChatMessageDto[] = [
      makeMessage({ id: 1, role: "owner", runId: "run-main-1", content: "打开示例文档" }),
      makeMessage({ id: 2, role: "assistant", runId: "run-main-1", content: "已打开" }),
    ];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/threads/main") {
          return jsonResponse(
            makeThreadResponse(
              "main",
              mainMessages,
              null,
              makeRun({ id: "run-main-1", status: "completed" }),
            ),
          );
        }
        if (url.startsWith("/api/browser/state")) {
          return jsonResponse({ browser: makeBrowser() });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <MainChatView threadId="main" />
      </LocaleProvider>,
    );

    await screen.findByTestId("browser-task-card");
    fireEvent.click(screen.getByTestId("browser-task-card-open"));
    await screen.findByTestId("browser-panel");
    expect(screen.getByTestId("browser-page-url").textContent).toBe(
      "https://docs.example.com/guide",
    );

    // Side chat broadcasts global browser.updated with side-1 active + takeover locked.
    act(() => {
      FakeWebSocket.instances.at(-1)?.emit({
        type: "browser.updated",
        threadId: "side-1",
        browser: makeBrowser({
          activeRunId: "run-side-9",
          activeThreadId: "side-1",
          url: "http://127.0.0.1:4173/blank",
          title: "Side Blank",
          takeoverLocked: true,
          takeoverThreadId: "side-1",
          takeoverRunId: "run-side-9",
          tabs: [
            {
              runId: "run-main-1",
              threadId: "main",
              url: "https://docs.example.com/guide",
              title: "Example Guide",
            },
            {
              runId: "run-side-9",
              threadId: "side-1",
              url: "http://127.0.0.1:4173/blank",
              title: "Side Blank",
            },
          ],
        }),
      });
    });

    expect(screen.getByTestId("browser-page-url").textContent).toBe(
      "https://docs.example.com/guide",
    );
    expect(screen.getByTestId("browser-page-title").textContent).toBe(
      "Example Guide",
    );
    expect(screen.getByTestId("browser-panel").getAttribute("data-takeover")).toBe(
      "false",
    );
  });

  it("resets open browser modal/panel and pendingBrowserOpen cleanly when switching threads", async () => {
    await page.viewport(1440, 800);
    const unavailableBrowser = makeBrowser({
      available: false,
      availability: "sandbox_not_configured",
      activeRunId: null,
      activeThreadId: null,
      url: "",
      title: "",
      tabs: [],
    });
    const sideBrowser = makeBrowser({
      activeRunId: "run-side-9",
      activeThreadId: "side-1",
      url: "https://side.example.com/app",
      title: "Side App",
      tabs: [
        {
          runId: "run-side-9",
          threadId: "side-1",
          url: "https://side.example.com/app",
          title: "Side App",
        },
      ],
    });
    const pendingMainBrowser = deferred<Response>();
    let mainUnavailable = false;
    let sideUnavailable = false;

    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/threads/main") {
          return jsonResponse(
            makeThreadResponse("main", [makeMessage({ id: 1, content: "主消息" })], null, null),
          );
        }
        if (url === "/api/threads/side-1") {
          return jsonResponse(
            makeThreadResponse(
              "side-1",
              [makeMessage({ id: 2, threadId: "side-1", runId: "run-side-9", content: "旁聊消息" })],
              null,
              null,
            ),
          );
        }
        if (url === "/api/browser/state?threadId=main") {
          return mainUnavailable
            ? jsonResponse({ browser: unavailableBrowser })
            : pendingMainBrowser.promise;
        }
        if (url === "/api/browser/state?threadId=side-1") {
          return jsonResponse({
            browser: sideUnavailable ? unavailableBrowser : sideBrowser,
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    // 1. Trigger browserOpenNonce on main while main's browser state is still pending,
    //    then switch to side-1 before main finishes loading -> side-1 must NOT auto-open!
    const { rerender } = render(
      <LocaleProvider>
        <MainChatView threadId="main" browserOpenNonce={1} />
      </LocaleProvider>,
    );
    await screen.findByText("主消息");

    rerender(
      <LocaleProvider>
        <MainChatView threadId="side-1" browserOpenNonce={1} />
      </LocaleProvider>,
    );
    await screen.findByTestId("browser-task-card");
    expect(screen.getByTestId("browser-task-card-subtitle").textContent).toBe("Side App");
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(screen.queryByTestId("browser-panel")).toBeNull();

    // 2. Open the unavailable modal on main (browserTaskKey === null), then switch to side-1
    //    (also unavailable, browserTaskKey === null): modal must close on thread switch!
    mainUnavailable = true;
    sideUnavailable = true;
    pendingMainBrowser.resolve(jsonResponse({ browser: unavailableBrowser }));
    rerender(
      <LocaleProvider>
        <MainChatView threadId="main" browserOpenNonce={2} />
      </LocaleProvider>,
    );
    const modal = await screen.findByTestId("browser-panel");
    expect(modal.getAttribute("data-mode")).toBe("modal");

    rerender(
      <LocaleProvider>
        <MainChatView threadId="side-1" browserOpenNonce={2} />
      </LocaleProvider>,
    );
    await screen.findByText("旁聊消息");
    await waitFor(() => expect(screen.queryByTestId("browser-panel")).toBeNull());
  });

  it("ignores stale out-of-order browserState responses and scopes Takeover pending locks per thread", async () => {
    await page.viewport(1440, 800);
    const staleMainFetch = deferred<Response>();
    let mainFetchCount = 0;
    const takeoverMainDeferred = deferred<Response>();
    const takeoverRequests: Array<{ threadId?: string }> = [];

    const mainBrowserFresh = makeBrowser({
      url: "https://fresh.example.com/page",
      title: "Fresh Main Page",
      tabs: [
        {
          runId: "run-main-1",
          threadId: "main",
          url: "https://fresh.example.com/page",
          title: "Fresh Main Page",
        },
      ],
    });
    const mainBrowserStale = makeBrowser({
      url: "https://stale.example.com/old",
      title: "Stale Main Page",
      tabs: [
        {
          runId: "run-main-1",
          threadId: "main",
          url: "https://stale.example.com/old",
          title: "Stale Main Page",
        },
      ],
    });
    const sideBrowser = makeBrowser({
      activeRunId: "run-side-9",
      activeThreadId: "side-1",
      url: "https://side.example.com/app",
      title: "Side App",
      tabs: [
        {
          runId: "run-side-9",
          threadId: "side-1",
          url: "https://side.example.com/app",
          title: "Side App",
        },
      ],
    });

    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/threads/main") {
          return jsonResponse(
            makeThreadResponse("main", [makeMessage({ id: 1, content: "主消息" })], null, null),
          );
        }
        if (url === "/api/threads/side-1") {
          return jsonResponse(
            makeThreadResponse(
              "side-1",
              [makeMessage({ id: 2, threadId: "side-1", runId: "run-side-9", content: "旁聊消息" })],
              null,
              null,
            ),
          );
        }
        if (url === "/api/browser/state?threadId=main") {
          mainFetchCount += 1;
          if (mainFetchCount === 1) return staleMainFetch.promise;
          return jsonResponse({ browser: mainBrowserFresh });
        }
        if (url === "/api/browser/state?threadId=side-1") {
          return jsonResponse({ browser: sideBrowser });
        }
        if (url === "/api/browser/takeover" && method === "POST") {
          const body = JSON.parse(String(init?.body ?? "{}")) as { threadId?: string };
          takeoverRequests.push(body);
          if (body.threadId === "main") return takeoverMainDeferred.promise;
          return jsonResponse({
            browser: {
              ...sideBrowser,
              takeoverLocked: true,
              takeoverThreadId: "side-1",
              takeoverRunId: "run-side-9",
            },
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    const { rerender } = render(
      <LocaleProvider>
        <MainChatView threadId="main" />
      </LocaleProvider>,
    );

    // First fetch for main stays in-flight; switch main -> side-1 -> main so main gets a newer fetch.
    await screen.findByText("主消息");
    rerender(
      <LocaleProvider>
        <MainChatView threadId="side-1" />
      </LocaleProvider>,
    );
    await screen.findByTestId("browser-task-card");

    rerender(
      <LocaleProvider>
        <MainChatView threadId="main" />
      </LocaleProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("browser-task-card-subtitle").textContent).toBe(
        "Fresh Main Page",
      ),
    );

    // Now the stale first fetch for main finally resolves: it MUST NOT overwrite Fresh Main Page!
    await act(async () => {
      staleMainFetch.resolve(jsonResponse({ browser: mainBrowserStale }));
      await Promise.resolve();
    });
    expect(screen.getByTestId("browser-task-card-subtitle").textContent).toBe(
      "Fresh Main Page",
    );

    // Rapid double-click on Takeover on main must only fire ONE POST /api/browser/takeover.
    fireEvent.click(screen.getByTestId("browser-task-card-open"));
    await screen.findByTestId("browser-panel");
    const mainTakeoverBtn = screen.getByTestId("browser-takeover");
    fireEvent.click(mainTakeoverBtn);
    fireEvent.click(mainTakeoverBtn);
    expect(takeoverRequests).toEqual([{ threadId: "main" }]);

    // While main's Takeover POST is STILL in-flight, switch to side-1 and click Takeover:
    // main's pending action must NOT block side-1!
    rerender(
      <LocaleProvider>
        <MainChatView threadId="side-1" />
      </LocaleProvider>,
    );
    await screen.findByTestId("browser-task-card");
    fireEvent.click(screen.getByTestId("browser-task-card-open"));
    const sideTakeoverBtn = await screen.findByTestId("browser-takeover");
    expect((sideTakeoverBtn as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(sideTakeoverBtn);

    await waitFor(() =>
      expect(takeoverRequests).toEqual([
        { threadId: "main" },
        { threadId: "side-1" },
      ]),
    );
    await waitFor(() =>
      expect(screen.getByTestId("browser-panel").getAttribute("data-takeover")).toBe(
        "true",
      ),
    );

    // Finish main's old takeover POST while still on side-1: must NOT disturb side-1.
    await act(async () => {
      takeoverMainDeferred.resolve(
        jsonResponse({
          browser: {
            ...mainBrowserFresh,
            takeoverLocked: true,
            takeoverThreadId: "main",
            takeoverRunId: "run-main-1",
          },
        }),
      );
      await Promise.resolve();
    });
    expect(screen.getByTestId("browser-page-title").textContent).toBe("Side App");
  });

  it("does not allow an in-flight refreshBrowser response to overwrite a newer realtime browser.updated payload", async () => {
    await page.viewport(1440, 800);
    const slowInitialFetch = deferred<Response>();

    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/threads/main") {
          return jsonResponse(
            makeThreadResponse("main", [makeMessage({ id: 1, content: "主消息" })], null, null),
          );
        }
        if (url.startsWith("/api/browser/state")) {
          return slowInitialFetch.promise;
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <MainChatView threadId="main" />
      </LocaleProvider>,
    );

    await screen.findByText("主消息");

    // Realtime update arrives BEFORE the initial GET /api/browser/state resolves.
    act(() => {
      FakeWebSocket.instances.at(-1)?.emit({
        type: "browser.updated",
        threadId: "main",
        browser: makeBrowser({
          url: "https://realtime.example.com/latest",
          title: "Realtime Latest",
          tabs: [
            {
              runId: "run-main-1",
              threadId: "main",
              url: "https://realtime.example.com/latest",
              title: "Realtime Latest",
            },
          ],
        }),
      });
    });

    await waitFor(() =>
      expect(screen.getByTestId("browser-task-card-subtitle").textContent).toBe(
        "Realtime Latest",
      ),
    );

    // Slow initial fetch resolves afterwards with older data: MUST be ignored!
    await act(async () => {
      slowInitialFetch.resolve(
        jsonResponse({
          browser: makeBrowser({
            url: "https://older.example.com/stale",
            title: "Older Stale",
            tabs: [
              {
                runId: "run-main-1",
                threadId: "main",
                url: "https://older.example.com/stale",
                title: "Older Stale",
              },
            ],
          }),
        }),
      );
      await Promise.resolve();
    });
    expect(screen.getByTestId("browser-task-card-subtitle").textContent).toBe(
      "Realtime Latest",
    );
  });
});
