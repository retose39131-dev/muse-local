import type { ReactNode } from "react";
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatMessageDto, MainChatStateResponse, ThreadDto } from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { formatDateSeparator } from "../src/lib/time";
import { ChatComposer } from "../src/components/common/chat-composer";
import { DateSeparator } from "../src/components/common/date-separator";
import { MessageActions } from "../src/components/common/message-actions";
import { QuickOptionList } from "../src/components/common/quick-option-list";
import { ChatListItem } from "../src/components/common/chat-list-item";
import { AppRail } from "../src/components/common/app-rail";
import { TooltipProvider } from "../src/components/ui/tooltip";
import { EmojiPicker } from "../src/components/ui/emoji-picker";
import { ConfirmDialog } from "../src/components/ui/confirm-dialog";
import { Sidebar } from "../src/components/sidebar";
import { MainChatView } from "../src/components/views/main-chat-view";
import { useThreads } from "../src/hooks/use-threads";
import { useThreadChat } from "../src/hooks/use-thread-chat";
import { useThreadSearch } from "../src/hooks/use-thread-search";
import {
  KEEP_PANEL_STORAGE_KEY,
  SHOW_ARCHIVED_STORAGE_KEY,
  useSidebarPreferences,
} from "../src/hooks/use-sidebar-preferences";

function wrapper({ children }: { children: ReactNode }) {
  return <LocaleProvider>{children}</LocaleProvider>;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

type Route = (url: string, init: RequestInit) => Response | Promise<Response> | undefined;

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
      const response = await route(url, { ...(init ?? {}), method });
      return response ?? jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return calls;
}

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  url: string;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => {
      this.readyState = 1;
      this.onopen?.();
    });
  }

  close() {
    this.readyState = 3;
  }

  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

function installWebSocket() {
  FakeWebSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  FakeWebSocket.instances = [];
});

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

function message(overrides: Partial<ChatMessageDto> = {}): ChatMessageDto {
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

function mainState(messages: ChatMessageDto[]): MainChatStateResponse {
  return {
    thread: THREAD,
    messages,
    activeRun: null,
    latestRun: null,
    approvals: [],
    artifacts: [],
  };
}

function stubBrowserState() {
  return {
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
}

describe("Ticket 29 ChatComposer without voice and with IME/stop guards", () => {
  it("removes the fake microphone and renders a disabled send arrow when empty", () => {
    render(
      <ChatComposer
        value=""
        onChange={() => undefined}
        onSubmit={() => undefined}
        placeholder="消息"
        attachLabel="添加附件"
        sendLabel="发送消息"
      />,
    );
    const send = screen.getByTestId("send-message") as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(send.getAttribute("aria-label")).toBe("发送消息");
    expect(screen.queryByLabelText(/语音/)).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });

  it("shows a Stop button while a Run is active", () => {
    const onStop = vi.fn();
    render(
      <ChatComposer
        value=""
        onChange={() => undefined}
        onSubmit={() => undefined}
        placeholder="消息"
        attachLabel="添加附件"
        sendLabel="发送消息"
        running
        onStop={onStop}
        stopLabel="停止任务"
      />,
    );
    fireEvent.click(screen.getByTestId("composer-stop-run"));
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("submits with Enter but ignores IME composition confirmation", () => {
    const onSubmit = vi.fn();
    render(
      <ChatComposer
        value="中文草稿"
        onChange={() => undefined}
        onSubmit={onSubmit}
        placeholder="消息"
        attachLabel="添加附件"
        sendLabel="发送消息"
      />,
    );
    const textarea = screen.getByTestId("chat-composer");
    fireEvent.keyDown(textarea, { key: "Enter", keyCode: 229 });
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.keyDown(textarea, {
      key: "Enter",
      keyCode: 13,
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("renders a structured composer quote with a dismiss button", () => {
    const onDismiss = vi.fn();
    render(
      <ChatComposer
        value="继续"
        onChange={() => undefined}
        onSubmit={() => undefined}
        placeholder="消息"
        attachLabel="添加附件"
        sendLabel="发送消息"
        quote={{
          label: "Muse: 这里是引用",
          dismissLabel: "取消引用",
          onDismiss,
        }}
      />,
    );
    expect(screen.getByTestId("composer-quote").textContent).toContain(
      "Muse: 这里是引用",
    );
    fireEvent.click(screen.getByLabelText("取消引用"));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe("Ticket 29 date separators", () => {
  it("formats today and older calendar days", () => {
    const now = new Date(2026, 11, 18, 18, 0, 0);
    expect(
      formatDateSeparator(new Date(2026, 11, 18, 10, 59).toISOString(), now, "zh-CN"),
    ).toBe("今天 10:59");
    expect(
      formatDateSeparator(new Date(2026, 11, 17, 14, 20).toISOString(), now, "zh-CN"),
    ).toBe("12月17日 14:20");
  });

  it("renders a DateSeparator component", () => {
    render(<DateSeparator label="今天 10:59" />);
    expect(screen.getByTestId("date-separator").textContent).toContain(
      "今天 10:59",
    );
  });
});

describe("Ticket 29 message hover actions and quick options", () => {
  it("reveals hidden hover actions via focus-within and keeps them out of pointer events", () => {
    render(
      <MessageActions
        visible={false}
        items={[{ id: "reply", label: "回复", icon: () => <span />, onClick: () => undefined }]}
      />,
    );
    const container = screen.getByTestId("message-actions");
    expect(container.className).toContain("opacity-0");
    expect(container.className).toContain("focus-within:opacity-100");
  });

  it("disables quick option groups once disabled", () => {
    const onSelect = vi.fn();
    render(
      <QuickOptionList
        options={[{ label: "买 RackNerd", sendText: "买 RackNerd" }]}
        selectedValue={null}
        onSelect={onSelect}
        disabled
      />,
    );
    const button = screen.getByTestId("quick-option") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("renders unread ChatListItem title weight and dot", () => {
    render(
      <ChatListItem
        threadId="side-1"
        title="甜点计划"
        active={false}
        relativeTime="2分钟"
        unreadCount={2}
        onSelect={() => undefined}
      />,
    );
    const row = screen.getByTestId("side-chat-item");
    expect(row.getAttribute("data-unread")).toBe("true");
    expect(screen.getByTestId("side-chat-unread-dot")).toBeTruthy();
    expect(screen.getByTestId("side-chat-title").className).toContain("font-semibold");
  });

  it("shows a blue rail badge when the AppRail item has unread", () => {
    render(
      <TooltipProvider>
        <AppRail
          ariaLabel="工作区"
          profileName="Phoenix"
          avatarSlot={<span>avatar</span>}
          items={[
            {
              id: "main",
              label: "主聊天",
              icon: () => <span />,
              testId: "rail-chat",
              badge: true,
              onClick: () => undefined,
            },
          ]}
          menuOpen={false}
          onMenuOpenChange={() => undefined}
          menuItems={[]}
          onMenuSelect={() => undefined}
        />
      </TooltipProvider>,
    );
    expect(screen.getByTestId("rail-chat-badge")).toBeTruthy();
  });

  it("selects emojis from the picker and closes on Escape", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <EmojiPicker position={{ x: 20, y: 30 }} onSelect={onSelect} onClose={onClose} />,
    );
    fireEvent.click(screen.getByLabelText("👍"));
    expect(onSelect).toHaveBeenCalledWith("👍");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders a confirmation dialog and invokes confirm/cancel", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        open
        title="删除旁聊？"
        description="此操作无法撤销。"
        confirmLabel="删除"
        cancelLabel="取消"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByTestId("confirm-dialog-confirm"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("confirm-dialog-cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe("Ticket 29 hook data flows", () => {
  it("useThreads tracks unread updates and marks a thread read", async () => {
    installWebSocket();
    let thread = { ...THREAD, kind: "side" as const, id: "side-1", unreadCount: 2 };
    const calls = stubFetch((url, init) => {
      if (url.startsWith("/api/threads") && init.method === "GET") {
        return jsonResponse({ threads: [THREAD, thread] });
      }
      if (url === "/api/threads/side-1/read" && init.method === "POST") {
        thread = { ...thread, unreadCount: 0, lastReadAt: "2026-12-18T12:00:00.000Z" };
        return jsonResponse({ thread });
      }
      return undefined;
    });
    const { result } = renderHook(() => useThreads(), { wrapper });
    await waitFor(() =>
      expect(result.current.threads.find((item) => item.id === "side-1")?.unreadCount).toBe(2),
    );
    act(() => {
      FakeWebSocket.instances[0]!.emit({ type: "thread.updated", thread: { ...thread, unreadCount: 3 } });
    });
    await waitFor(() =>
      expect(result.current.threads.find((item) => item.id === "side-1")?.unreadCount).toBe(3),
    );
    await act(async () => {
      await result.current.markRead("side-1");
    });
    expect(
      calls.some((call) => call.method === "POST" && call.url === "/api/threads/side-1/read"),
    ).toBe(true);
    expect(result.current.threads.find((item) => item.id === "side-1")?.unreadCount).toBe(0);
  });

  it("useThreadChat answers a quick option once and handles reaction/deleted events", async () => {
    installWebSocket();
    const assistant = message({
      id: 2,
      role: "assistant",
      content: "你选哪个？",
      options: [
        { label: "买 RackNerd", sendText: "买 RackNerd 1GB" },
        { label: "等补货", sendText: "等 GreenCloud 补货" },
      ],
    });
    let selected = false;
    const calls = stubFetch((url, init) => {
      if (url === "/api/threads/main" && init.method === "GET") {
        return jsonResponse(mainState([message(), assistant]));
      }
      if (url === "/api/threads/main/messages/2/selected-option" && init.method === "POST") {
        if (selected) {
          return jsonResponse({
            message: { ...assistant, selectedOption: "买 RackNerd 1GB" },
            selected: false,
          });
        }
        selected = true;
        return jsonResponse({
          message: { ...assistant, selectedOption: "买 RackNerd 1GB" },
          selected: true,
        });
      }
      if (url === "/api/threads/main/messages" && init.method === "POST") {
        return jsonResponse({
          message: message({ id: 3, content: "买 RackNerd 1GB" }),
          run: { id: "run-1", threadId: "main", status: "queued", steps: [] },
          steering: false,
        });
      }
      if (url.startsWith("/api/browser/state")) return jsonResponse(stubBrowserState());
      return undefined;
    });
    const { result } = renderHook(() => useThreadChat("main"), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => {
      await result.current.answerQuickOption(2, "买 RackNerd 1GB");
    });
    await waitFor(() =>
      expect(result.current.state?.messages.find((item) => item.id === 2)?.selectedOption).toBe(
        "买 RackNerd 1GB",
      ),
    );
    const sendCalls = calls.filter(
      (call) => call.method === "POST" && call.url === "/api/threads/main/messages",
    );
    expect(sendCalls).toHaveLength(1);
    expect(sendCalls[0]!.body).toContain("买 RackNerd 1GB");

    act(() => {
      FakeWebSocket.instances[0]!.emit({
        type: "message.reaction.updated",
        threadId: "main",
        messageId: 2,
        reactions: [{ emoji: "👍", createdAt: "2026-12-18T10:01:00.000Z" }],
      });
    });
    await waitFor(() =>
      expect(result.current.state?.messages.find((item) => item.id === 2)?.reactions).toHaveLength(1),
    );
    act(() => {
      FakeWebSocket.instances[0]!.emit({
        type: "thread.message.deleted",
        threadId: "main",
        messageId: 2,
      });
    });
    await waitFor(() =>
      expect(result.current.state?.messages.some((item) => item.id === 2)).toBe(false),
    );
  });

  it("polls browser state while a Browser Session is alive and stops after idle destruction", async () => {
    installWebSocket();
    let browserAvailable = true;
    const calls = stubFetch((url) => {
      if (url === "/api/threads/main") return jsonResponse(mainState([]));
      if (url.startsWith("/api/browser/state")) {
        return jsonResponse({
          browser: {
            available: browserAvailable,
            availability: browserAvailable ? "ready" : "browser_error",
            activeRunId: browserAvailable ? "run-1" : null,
            activeThreadId: browserAvailable ? "main" : null,
            url: browserAvailable ? "https://example.com" : "",
            title: browserAvailable ? "Example" : "",
            takeoverLocked: false,
            takeoverThreadId: null,
            takeoverRunId: null,
            tabs: browserAvailable
              ? [
                  {
                    runId: "run-1",
                    threadId: "main",
                    url: "https://example.com",
                    title: "Example",
                  },
                ]
              : [],
            vncPath: "/api/browser/vnc",
          },
        });
      }
      return undefined;
    });
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useThreadChat("main"), { wrapper });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(result.current.browser?.available).toBe(true);
      const browserCalls = () =>
        calls.filter((call) => call.url.startsWith("/api/browser/state")).length;
      const initial = browserCalls();
      expect(initial).toBeGreaterThanOrEqual(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
      });
      expect(browserCalls()).toBe(initial + 1);

      browserAvailable = false;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
      });
      expect(result.current.browser?.available).toBe(false);
      const afterDestroy = browserCalls();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(browserCalls()).toBe(afterDestroy);
    } finally {
      vi.useRealTimers();
    }
  });

  it("debounces server thread search and returns message-content matches", async () => {
    const calls = stubFetch((url) => {
      if (url.startsWith("/api/threads?")) {
        return jsonResponse({
          threads: [
            {
              ...THREAD,
              id: "side-1",
              kind: "side",
              title: "甜点计划",
            },
          ],
        });
      }
      return undefined;
    });
    const { result, rerender } = renderHook(
      ({ query }) => useThreadSearch(query),
      { wrapper, initialProps: { query: "" } },
    );
    rerender({ query: "提拉米苏" });
    await waitFor(() => expect(result.current.results).toHaveLength(1), {
      timeout: 2_000,
    });
    expect(result.current.results[0]?.title).toBe("甜点计划");
    expect(
      calls.some(
        (call) =>
          call.method === "GET" &&
          call.url.includes("/api/threads?") &&
          call.url.includes(encodeURIComponent("提拉米苏")),
      ),
    ).toBe(true);
  });

  it("persists sidebar keep-panel and archived visibility preferences", () => {
    window.localStorage.setItem(KEEP_PANEL_STORAGE_KEY, "true");
    window.localStorage.setItem(SHOW_ARCHIVED_STORAGE_KEY, "true");
    const { result } = renderHook(() => useSidebarPreferences(), { wrapper });
    expect(result.current.keepPanelOpen).toBe(true);
    expect(result.current.showArchived).toBe(true);
    act(() => {
      result.current.setKeepPanelOpen(false);
      result.current.setShowArchived(false);
    });
    expect(window.localStorage.getItem(KEEP_PANEL_STORAGE_KEY)).toBe("false");
    expect(window.localStorage.getItem(SHOW_ARCHIVED_STORAGE_KEY)).toBe("false");
  });
});

describe("Ticket 29 MainChatView interactions", () => {
  it("persists selected quick options and prevents resubmission", async () => {
    installWebSocket();
    const assistant = message({
      id: 2,
      role: "assistant",
      content: "你选哪个？",
      selectedOption: "等 GreenCloud 补货",
      selectedOptionAt: "2026-12-18T10:01:00.000Z",
      options: [
        { label: "买 RackNerd", sendText: "买 RackNerd 1GB" },
        { label: "等补货", sendText: "等 GreenCloud 补货" },
      ],
    });
    const calls = stubFetch((url) => {
      if (url === "/api/threads/main") return jsonResponse(mainState([message(), assistant]));
      if (url.startsWith("/api/browser/state")) return jsonResponse(stubBrowserState());
      return undefined;
    });
    render(<MainChatView threadId="main" />, { wrapper });
    const options = await screen.findAllByTestId("quick-option");
    expect(options[1]!.getAttribute("data-selected")).toBe("true");
    expect((options[0] as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(options[0]!);
    expect(
      calls.some((call) => call.method === "POST" && call.url.includes("selected-option")),
    ).toBe(false);
  });

  it("handles reactions, copy feedback, delete and structured reply quotes", async () => {
    installWebSocket();
    const clipboardWrite = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: clipboardWrite },
      configurable: true,
    });
    const owner = message({ id: 1, content: "分析品牌" });
    const assistant = message({
      id: 2,
      role: "assistant",
      content: "这里是分析结论。",
    });
    let messages = [owner, assistant];
    const calls = stubFetch((url, init) => {
      if (url === "/api/threads/main" && init.method === "GET") {
        return jsonResponse(mainState(messages));
      }
      if (url === "/api/threads/main/messages/2/reactions" && init.method === "POST") {
        const emoji = JSON.parse(String(init.body)).emoji as string;
        const updated = {
          ...assistant,
          reactions: [{ emoji, createdAt: "2026-12-18T10:02:00.000Z" }],
        };
        messages = [owner, updated];
        return jsonResponse({ message: updated });
      }
      if (url === "/api/threads/main/messages/2" && init.method === "DELETE") {
        messages = [owner];
        return new Response(null, { status: 204 });
      }
      if (url === "/api/threads/main/messages" && init.method === "POST") {
        const body = JSON.parse(String(init.body));
        const sent = message({
          id: 3,
          content: body.content,
          replyToMessageId: body.replyToMessageId ?? null,
          replyTo:
            body.replyToMessageId === 2
              ? { id: 2, role: "assistant", content: "这里是分析结论。" }
              : null,
        });
        messages = [...messages, sent];
        return jsonResponse({
          message: sent,
          run: { id: "run-2", threadId: "main", status: "queued", steps: [] },
          steering: false,
        });
      }
      if (url.startsWith("/api/browser/state")) return jsonResponse(stubBrowserState());
      return undefined;
    });
    render(<MainChatView threadId="main" />, { wrapper });
    await screen.findByText("这里是分析结论。");

    fireEvent.click(screen.getByLabelText("留下心情"));
    fireEvent.click(await screen.findByLabelText("👍"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "POST" &&
            call.url === "/api/threads/main/messages/2/reactions" &&
            call.body?.includes("👍"),
        ),
      ).toBe(true),
    );
    expect(await screen.findByTestId("message-reaction-pill")).toBeTruthy();

    const moreButtons = screen.getAllByLabelText("更多选项");
    fireEvent.click(moreButtons[moreButtons.length - 1]!);
    fireEvent.click(await screen.findByTestId("message-menu-copy"));
    expect(clipboardWrite).toHaveBeenCalledWith("这里是分析结论。");
    expect(await screen.findByTestId("copy-feedback")).toBeTruthy();

    const assistantRow = screen
      .getByText("这里是分析结论。")
      .closest('[data-testid="chat-message"]') as HTMLElement;
    fireEvent.click(within(assistantRow).getByLabelText("回复"));
    await waitFor(() =>
      expect(screen.getByTestId("composer-quote").textContent).toContain(
        "这里是分析结论。",
      ),
    );
    fireEvent.change(screen.getByTestId("chat-composer"), {
      target: { value: "继续推进" },
    });
    fireEvent.keyDown(screen.getByTestId("chat-composer"), {
      key: "Enter",
      keyCode: 13,
    });
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "POST" &&
            call.url === "/api/threads/main/messages" &&
            call.body?.includes('"replyToMessageId":2'),
        ),
      ).toBe(true),
    );
    expect(await screen.findByTestId("message-reply-quote")).toBeTruthy();
    expect(screen.queryByTestId("message-token-stats")).toBeNull();

    const assistantRowAfter = document.querySelector(
      '[data-testid="chat-message"][data-role="assistant"]',
    ) as HTMLElement;
    fireEvent.click(within(assistantRowAfter).getByLabelText("更多选项"));
    fireEvent.click(await screen.findByTestId("message-menu-delete"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "DELETE" && call.url === "/api/threads/main/messages/2",
        ),
      ).toBe(true),
    );
  });

  it("removes the composer footer and shows a compact run indicator with Stop", async () => {
    installWebSocket();
    const state: MainChatStateResponse = {
      ...mainState([message()]),
      activeRun: {
        id: "run-1",
        threadId: "main",
        title: "调研",
        summary: null,
        status: "running",
        triggerMessageId: 1,
        routineId: null,
        error: null,
        inputTokens: 0,
        outputTokens: 0,
        createdAt: "2026-12-18T10:00:00.000Z",
        startedAt: "2026-12-18T10:00:00.000Z",
        completedAt: null,
        steps: [],
      },
    };
    stubFetch((url, init) => {
      if (url === "/api/threads/main") return jsonResponse(state);
      if (url === "/api/runs/run-1/cancel" && init.method === "POST") {
        return jsonResponse({ ...state.activeRun, status: "cancelled" });
      }
      if (url.startsWith("/api/browser/state")) return jsonResponse(stubBrowserState());
      return undefined;
    });
    render(<MainChatView threadId="main" />, { wrapper });
    expect(await screen.findByTestId("composer-stop-run")).toBeTruthy();
    expect(screen.queryByText(/沙箱隔离执行/)).toBeNull();
    expect(screen.getByTestId("chat-composer-form").textContent).not.toContain(
      "沙箱隔离执行",
    );
    expect(screen.getByTestId("run-status-minimal")).toBeTruthy();
    expect(screen.getByTestId("open-task-detail")).toBeTruthy();
  });
});

describe("Ticket 29 Sidebar search, preferences and delete confirmation", () => {
  const sideThread: ThreadDto = {
    ...THREAD,
    id: "side-1",
    kind: "side",
    title: "甜点计划",
    unreadCount: 2,
  };

  function renderSidebar(overrides: Partial<React.ComponentProps<typeof Sidebar>> = {}) {
    const props = {
      collapsed: false,
      activeView: "main" as const,
      activeThreadId: "main",
      threads: [THREAD, sideThread],
      activeRuns: [],
      libraryFilter: "all" as const,
      keepPanelOpen: false,
      showArchived: false,
      onKeepPanelOpenChange: vi.fn(),
      onShowArchivedChange: vi.fn(),
      onLibraryFilterChange: vi.fn(),
      onClose: vi.fn(),
      onSelect: vi.fn(),
      onSelectThread: vi.fn(),
      onCreateSideThread: vi.fn(),
      onRenameThread: vi.fn(),
      onTogglePinThread: vi.fn(),
      onArchiveThread: vi.fn(),
      onDeleteThread: vi.fn(),
      ...overrides,
    };
    render(<Sidebar {...props} />, { wrapper });
    return props;
  }

  it("uses server search for message content matches and shows unread side chat state", async () => {
    const calls = stubFetch((url) => {
      if (url.startsWith("/api/threads?")) {
        return jsonResponse({ threads: [sideThread] });
      }
      return undefined;
    });
    renderSidebar();
    expect(screen.getByTestId("side-chat-unread-dot")).toBeTruthy();
    expect(screen.getByTestId("side-chat-title").className).toContain("font-semibold");
    fireEvent.change(screen.getByTestId("side-chat-search"), {
      target: { value: "提拉米苏" },
    });
    await waitFor(
      () =>
        expect(
          calls.some(
            (call) =>
              call.url.startsWith("/api/threads?") &&
              call.url.includes(encodeURIComponent("提拉米苏")),
          ),
        ).toBe(true),
      { timeout: 2_000 },
    );
    expect(await screen.findByText("甜点计划")).toBeTruthy();
  });

  it("toggles keep-panel and archived preferences from the options menu", async () => {
    const props = renderSidebar();
    fireEvent.click(screen.getByTestId("side-chat-options"));
    fireEvent.click(await screen.findByTestId("side-chat-options-keep"));
    expect(props.onKeepPanelOpenChange).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByTestId("side-chat-options"));
    fireEvent.click(await screen.findByTestId("side-chat-options-archived"));
    expect(props.onShowArchivedChange).toHaveBeenCalledWith(true);
  });

  it("requires confirmation before deleting a Side Chat", async () => {
    const props = renderSidebar();
    fireEvent.click(screen.getByTestId("side-chat-more"));
    fireEvent.click(await screen.findByTestId("side-chat-menu-delete"));
    expect(props.onDeleteThread).not.toHaveBeenCalled();
    const confirm = await screen.findByTestId("confirm-dialog");
    expect(confirm.textContent).toContain("甜点计划");
    fireEvent.click(screen.getByTestId("confirm-dialog-cancel"));
    expect(props.onDeleteThread).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("side-chat-more"));
    fireEvent.click(await screen.findByTestId("side-chat-menu-delete"));
    fireEvent.click(await screen.findByTestId("confirm-dialog-confirm"));
    expect(props.onDeleteThread).toHaveBeenCalledWith("side-1");
  });
});
