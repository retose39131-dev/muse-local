import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  BrowserStateDto,
  ChatMessageDto,
  MainChatStateResponse,
  RunDto,
} from "@muse/shared";
import { MainChatView } from "../src/components/views/main-chat-view";
import {
  deriveBrowserTaskState,
  findBrowserAnchorMessageId,
  scopeBrowserStateForThread,
} from "../src/lib/browser-activity";
import { LocaleProvider } from "../src/lib/i18n";

vi.mock("@novnc/novnc", () => ({
  default: class FakeRfb {
    viewOnly = true;
    addEventListener() {}
    clipboardPasteFrom() {}
    disconnect() {}
  },
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  window.localStorage.clear();
});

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

describe("Browser thread isolation and task state derivation", () => {
  it("never leaks global browser.url or activeRunId from another thread into Main Chat", () => {
    const globalWithSideActive = makeBrowser({
      activeRunId: "run-side-9",
      activeThreadId: "side-1",
      url: "http://127.0.0.1:4173/blank",
      title: "Side Blank Page",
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
          title: "Side Blank Page",
        },
      ],
    });

    const state = deriveBrowserTaskState({
      browser: globalWithSideActive,
      run: makeRun({ id: "run-main-1", status: "completed" }),
      threadId: "main",
    });

    expect(state.visible).toBe(true);
    expect(state.active).toBe(false);
    expect(state.url).toBe("https://docs.example.com/guide");
    expect(state.host).toBe("docs.example.com");
    expect(state.runId).toBe("run-main-1");
    expect(state.anchorRunId).toBe("run-main-1");
  });

  it("hides the browser card completely when only another thread owns open tabs", () => {
    const sideOnly = makeBrowser({
      activeRunId: "run-side-9",
      activeThreadId: "side-1",
      url: "http://127.0.0.1:4173/blank",
      title: "Side Blank Page",
      tabs: [
        {
          runId: "run-side-9",
          threadId: "side-1",
          url: "http://127.0.0.1:4173/blank",
          title: "Side Blank Page",
        },
      ],
    });

    const state = deriveBrowserTaskState({
      browser: sideOnly,
      run: makeRun({ id: "run-main-2", status: "running", title: "聊聊天气" }),
      threadId: "main",
    });

    expect(state.visible).toBe(false);
    expect(state.active).toBe(false);
    expect(state.url).toBe("");
    expect(state.runId).toBeNull();
    expect(state.anchorRunId).toBeNull();
  });

  it("does not show fake Working status or hijack runId when an unrelated Run is active", () => {
    const unrelatedRunning = makeRun({
      id: "run-main-2",
      threadId: "main",
      title: "聊聊今天天气",
      status: "running",
      completedAt: null,
      steps: [
        {
          id: 10,
          runId: "run-main-2",
          stepIndex: 0,
          kind: "tool",
          status: "running",
          toolName: "memory_search",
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
          iconKind: "memory",
          startedAt: NOW,
          completedAt: null,
        },
      ],
    });

    const state = deriveBrowserTaskState({
      browser: makeBrowser(),
      run: unrelatedRunning,
      threadId: "main",
    });

    expect(state.visible).toBe(true);
    expect(state.active).toBe(false);
    expect(state.runId).toBe("run-main-1");
    expect(state.anchorRunId).toBe("run-main-1");
    expect(state.actionTitle).toBe("Example Guide");
    expect(state.actionTitle).not.toBe("聊聊今天天气");
  });

  it("marks active=true when the active Run has browser steps or owns the open browser tab", () => {
    const activeBrowserRun = makeRun({
      id: "run-main-3",
      status: "running",
      completedAt: null,
      title: "抓取网页摘要",
      steps: [
        {
          id: 11,
          runId: "run-main-3",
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

    const withBrowserStep = deriveBrowserTaskState({
      browser: makeBrowser(),
      run: activeBrowserRun,
      threadId: "main",
    });
    expect(withBrowserStep.visible).toBe(true);
    expect(withBrowserStep.active).toBe(true);
    expect(withBrowserStep.anchorRunId).toBe("run-main-1");

    const matchingSessionRun = deriveBrowserTaskState({
      browser: makeBrowser(),
      run: makeRun({ id: "run-main-1", status: "running", completedAt: null }),
      threadId: "main",
    });
    expect(matchingSessionRun.visible).toBe(true);
    expect(matchingSessionRun.active).toBe(true);
    expect(matchingSessionRun.anchorRunId).toBe("run-main-1");
  });

  it("finds the last assistant message for anchorRunId only when idle and not in takeover", () => {
    const messages: ChatMessageDto[] = [
      makeMessage({ id: 1, role: "owner", runId: "run-main-1", content: "打开文档" }),
      makeMessage({ id: 2, role: "assistant", runId: "run-main-1", content: "第一段" }),
      makeMessage({ id: 3, role: "assistant", runId: "run-main-1", content: "最终总结" }),
      makeMessage({ id: 4, role: "owner", runId: "run-main-2", content: "聊聊天气" }),
      makeMessage({ id: 5, role: "assistant", runId: "run-main-2", content: "今天晴天" }),
    ];

    const idleTask = deriveBrowserTaskState({
      browser: makeBrowser(),
      run: makeRun({ id: "run-main-2", status: "completed", title: "聊聊天气" }),
      threadId: "main",
    });
    expect(findBrowserAnchorMessageId(messages, idleTask)).toBe(3);

    const activeTask = { ...idleTask, active: true };
    expect(findBrowserAnchorMessageId(messages, activeTask)).toBeNull();

    const takeoverTask = { ...idleTask, takeover: true };
    expect(findBrowserAnchorMessageId(messages, takeoverTask)).toBeNull();

    const noAssistantMessages = [
      makeMessage({ id: 1, role: "owner", runId: "run-main-1", content: "打开文档" }),
    ];
    expect(findBrowserAnchorMessageId(noAssistantMessages, idleTask)).toBeNull();
  });

  it("scopes global realtime browser payloads strictly to the requested thread", () => {
    const globalWithSide = makeBrowser({
      activeRunId: "run-side-9",
      activeThreadId: "side-1",
      url: "http://127.0.0.1:4173/blank",
      title: "Side Blank",
      takeoverLocked: true,
      takeoverThreadId: "side-1",
      takeoverRunId: "run-side-9",
      tabs: [
        {
          runId: "run-side-9",
          threadId: "side-1",
          url: "http://127.0.0.1:4173/blank",
          title: "Side Blank",
        },
      ],
    });

    const scopedEmpty = scopeBrowserStateForThread(globalWithSide, "main");
    expect(scopedEmpty.tabs).toEqual([]);
    expect(scopedEmpty.activeRunId).toBeNull();
    expect(scopedEmpty.activeThreadId).toBeNull();
    expect(scopedEmpty.url).toBe("");
    expect(scopedEmpty.title).toBe("");
    expect(scopedEmpty.takeoverLocked).toBe(false);
    expect(scopedEmpty.takeoverThreadId).toBeNull();
    expect(scopedEmpty.takeoverRunId).toBeNull();

    const globalWithBoth = makeBrowser({
      activeRunId: "run-side-9",
      activeThreadId: "side-1",
      url: "http://127.0.0.1:4173/blank",
      title: "Side Blank",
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
    });
    const scopedMain = scopeBrowserStateForThread(globalWithBoth, "main");
    expect(scopedMain.tabs).toHaveLength(1);
    expect(scopedMain.activeRunId).toBe("run-main-1");
    expect(scopedMain.activeThreadId).toBe("main");
    expect(scopedMain.url).toBe("https://docs.example.com/guide");
    expect(scopedMain.title).toBe("Example Guide");
  });
});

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

describe("MainChatView inline browser anchoring and realtime thread isolation", () => {
  it("anchors an idle browser card directly beneath its Run's last assistant message even while an unrelated Run is active", async () => {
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
      React.createElement(
        LocaleProvider,
        null,
        React.createElement(MainChatView, { threadId: "main" }),
      ),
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
  });

  it("pins the browser card below RunIndicator while actively using the browser or during Takeover", async () => {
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

    const view = render(
      React.createElement(
        LocaleProvider,
        null,
        React.createElement(MainChatView, { threadId: "main" }),
      ),
    );

    const card = await screen.findByTestId("browser-task-card");
    const chatMessages = screen.getByTestId("chat-messages");
    expect(chatMessages.contains(card)).toBe(false);
    expect(screen.queryByTestId("inline-browser-task-card")).toBeNull();
    expect(screen.getByTestId("browser-task-card-subtitle").textContent).toContain(
      "正在工作 · docs.example.com",
    );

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
    view.unmount();
  });

  it("ignores other threads' realtime browser.updated payloads and clears stale state when switching threads", async () => {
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
      React.createElement(
        LocaleProvider,
        null,
        React.createElement(MainChatView, { threadId: "main" }),
      ),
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
      React.createElement(
        LocaleProvider,
        null,
        React.createElement(MainChatView, { threadId: "side-1" }),
      ),
    );
    await screen.findByTestId("browser-task-card");
    expect(screen.getByTestId("browser-task-card-subtitle").textContent).toBe("Side Blank");

    // Switch back to main: side-1's card must disappear immediately with no bleed.
    rerender(
      React.createElement(
        LocaleProvider,
        null,
        React.createElement(MainChatView, { threadId: "main" }),
      ),
    );
    await waitFor(() =>
      expect(screen.queryByTestId("browser-task-card")).toBeNull(),
    );
  });

  it("keeps Main Chat's open LiveBrowserPanel scoped to Main Chat when a Side Chat broadcasts browser.updated", async () => {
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
      React.createElement(
        LocaleProvider,
        null,
        React.createElement(MainChatView, { threadId: "main" }),
      ),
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
});
