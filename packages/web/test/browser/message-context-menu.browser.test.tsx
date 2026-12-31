import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatMessageDto, RunDetailResponse, ThreadDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { MainChatView } from "../../src/components/views/main-chat-view";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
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
}

const THREAD: ThreadDto = {
  id: "main",
  kind: "main",
  title: "主聊天",
  pinned: false,
  titleManuallySet: false,
  archived: false,
  lastReadAt: null,
  unreadCount: 0,
  createdAt: "2026-12-31T10:00:00.000Z",
  updatedAt: "2026-12-31T10:00:00.000Z",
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

function makeMessage(overrides: Partial<ChatMessageDto> = {}): ChatMessageDto {
  return {
    id: 1,
    threadId: "main",
    role: "assistant",
    content: "测试回复",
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
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeRunDetail(runId: string, steps: RunDetailResponse["mainSteps"]): RunDetailResponse {
  const now = new Date().toISOString();
  const run = {
    id: runId,
    threadId: "main",
    title: "网页检索任务",
    activitySummary: null,
    statusPhrase: null,
    summary: null,
    status: "completed" as const,
    triggerMessageId: 1,
    routineId: null,
    runKind: "chat" as const,
    error: null,
    inputTokens: 100,
    outputTokens: 50,
    createdAt: now,
    startedAt: now,
    completedAt: now,
    steps: [],
  };
  return {
    run,
    runId,
    threadId: "main",
    title: run.title,
    activitySummary: null,
    statusPhrase: null,
    summary: null,
    status: "completed",
    routineId: null,
    runKind: "chat",
    inputTokens: 100,
    outputTokens: 50,
    createdAt: now,
    startedAt: now,
    completedAt: now,
    mainSteps: steps,
    subagents: [],
    artifacts: [],
    browser: null,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  window.getSelection()?.removeAllRanges();
});

describe("Cloud Muse message context menu, share page, and view sources", () => {
  it("opens on bubble right-click with timestamp, quick reactions (+ expander), copies selected text, shares page, and views deduplicated web sources", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const copiedTexts: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn(async (text: string) => {
          copiedTexts.push(text);
        }),
      },
    });
    const reactionCalls: string[] = [];

    const sourcedMessage = makeMessage({
      id: 10,
      role: "assistant",
      runId: "run-sources-1",
      content:
        "参考 **重点** [Know Your Meme](https://knowyourmeme.com/memes/people/asmongold) 与 [Unsafe](javascript:alert(1)) 的报道整理如下。",
    });
    const plainMessage = makeMessage({
      id: 11,
      role: "assistant",
      runId: null,
      content: "这是一条没有外部网页来源的普通回复。",
    });
    const failingRunMessage = makeMessage({
      id: 12,
      role: "assistant",
      runId: "run-sources-fail",
      content: "这是一条来源接口报错的回复。",
    });
    const ownerStatusLikeMessage = makeMessage({
      id: 13,
      role: "owner",
      runId: null,
      content: [
        "model=gpt-5",
        "context_used=10",
        "context_window=200000",
        "usage=off",
      ].join("\n"),
    });
    const llmRunStatusLikeMessage = makeMessage({
      id: 14,
      role: "assistant",
      runId: "run-normal-llm",
      content: [
        "model=gpt-5",
        "context_used=10",
        "context_window=200000",
        "usage=off",
      ].join("\n"),
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (method === "GET" && url === "/api/threads/main") {
          return jsonResponse({
            thread: THREAD,
            messages: [
              sourcedMessage,
              plainMessage,
              failingRunMessage,
              ownerStatusLikeMessage,
              llmRunStatusLikeMessage,
            ],
            activeRun: null,
            latestRun: null,
            approvals: [],
            artifacts: [],
          });
        }
        if (url.startsWith("/api/browser/state")) return jsonResponse(BROWSER_STATE);
        if (method === "GET" && url === "/api/runs/run-sources-fail/detail") {
          return jsonResponse({ error: { message: "Run detail failed" } }, 500);
        }
        if (
          method === "POST" &&
          url === "/api/threads/main/messages/10/reactions"
        ) {
          const body = JSON.parse(String(init?.body ?? "{}")) as { emoji: string };
          reactionCalls.push(body.emoji);
          return jsonResponse({
            message: {
              ...sourcedMessage,
              reactions: [{ emoji: body.emoji, createdAt: new Date().toISOString() }],
            },
          });
        }
        if (method === "GET" && url === "/api/runs/run-sources-1/detail") {
          return jsonResponse(
            makeRunDetail("run-sources-1", [
              {
                id: 1,
                stepIndex: 0,
                kind: "tool",
                status: "completed",
                provider: null,
                model: null,
                toolName: "web_search",
                inputTokens: null,
                outputTokens: null,
                detail: "web_search",
                output: JSON.stringify({
                  results: [
                    {
                      title: "Know Your Meme - Asmongold",
                      url: "https://knowyourmeme.com/memes/people/asmongold",
                      snippet: "Biographical reference entry.",
                    },
                    {
                      title: "Twitch Profile",
                      url: "https://www.twitch.tv/kaise",
                      snippet: "Creator channel page.",
                    },
                  ],
                }),
                error: null,
                subagentIndex: null,
                subagentLabel: null,
                iconKind: "search",
                startedAt: new Date().toISOString(),
                completedAt: new Date().toISOString(),
                artifacts: [],
                browserSnapshot: null,
                reasoning: null,
                summaryText: null,
                toolCallSummary: null,
                toolCalls: [],
                hasVisibleContent: false,
                isEmptyModelTurn: false,
              },
            ]),
          );
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <MainChatView threadId="main" />
      </LocaleProvider>,
    );

    const firstBubble = (await screen.findAllByTestId("chat-bubble"))[0]!;
    expect(firstBubble.textContent).toContain("Know Your Meme");

    // 0. Owner and normal LLM Run messages containing status-like text are NOT hijacked into SlashStatusCard
    expect(screen.queryByTestId("slash-status-card")).toBeNull();

    // 1. Select text inside the bubble, right-click, verify menu anatomy, rounded corners & copy selected text
    const linkNode = screen.getByText("Know Your Meme");
    const range = document.createRange();
    range.selectNodeContents(linkNode);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);

    fireEvent.contextMenu(firstBubble, { clientX: 280, clientY: 220 });
    const menu = await screen.findByTestId("message-more-menu");
    expect(getComputedStyle(menu).borderRadius).toBe("20px");
    expect(screen.getByTestId("message-context-timestamp").textContent).toMatch(/今天|Today|\d+:\d+/);
    expect(screen.getByRole("button", { name: "👍" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "🙏" })).toBeTruthy();
    expect(screen.getByTestId("message-menu-more-reactions")).toBeTruthy();
    expect(screen.getByTestId("message-menu-reply").textContent).toContain("回复");
    expect(screen.getByTestId("message-menu-copy").textContent).toContain("复制");
    expect(screen.getByTestId("message-menu-share").textContent).toContain("共享页面");
    expect(screen.getByTestId("message-menu-sources").textContent).toContain("查看来源");
    expect(menu).toBeTruthy();

    fireEvent.click(screen.getByTestId("message-menu-copy"));
    await waitFor(() => expect(copiedTexts[0]).toBe("Know Your Meme"));

    // 1b. Clicking ⋯ More button also copies highlighted text inside bubble, and clicking ⋯ again toggles closed
    const moreButtons = screen.getAllByRole("button", { name: "更多选项" });
    const firstMore = moreButtons[0]!;
    selection?.removeAllRanges();
    const range2 = document.createRange();
    range2.selectNodeContents(linkNode);
    selection?.addRange(range2);
    fireEvent.mouseDown(firstMore);
    fireEvent.click(firstMore);
    await screen.findByTestId("message-more-menu");
    fireEvent.click(screen.getByTestId("message-menu-copy"));
    await waitFor(() => expect(copiedTexts[1]).toBe("Know Your Meme"));

    fireEvent.click(firstMore);
    await screen.findByTestId("message-more-menu");
    fireEvent.click(firstMore);
    await waitFor(() => expect(screen.queryByTestId("message-more-menu")).toBeNull());

    // 1c. Selection spanning outside the bubble does NOT leak outside text into Copy
    const secondBubble = screen.getAllByTestId("chat-bubble")[1]!;
    const crossRange = document.createRange();
    crossRange.setStart(firstBubble.firstChild!, 0);
    crossRange.setEnd(secondBubble.lastChild!, secondBubble.lastChild!.childNodes.length);
    selection?.removeAllRanges();
    selection?.addRange(crossRange);
    fireEvent.contextMenu(firstBubble, { clientX: 280, clientY: 220 });
    fireEvent.click(await screen.findByTestId("message-menu-copy"));
    await waitFor(() => expect(copiedTexts[2]).toBe(sourcedMessage.content));

    // 2. Right-click again, expand '+' more reactions, toggle 🎉
    selection?.removeAllRanges();
    fireEvent.contextMenu(firstBubble, { clientX: 280, clientY: 220 });
    await screen.findByTestId("message-more-menu");
    fireEvent.click(screen.getByTestId("message-menu-more-reactions"));
    fireEvent.click(await screen.findByRole("button", { name: "🎉" }));
    await waitFor(() => expect(reactionCalls).toEqual(["🎉"]));

    // 3. Open Share Page dialog -> copy Markdown, download rendered HTML, and copy local Thread link
    const downloadedBlobs: Blob[] = [];
    const origCreateObjectURL = URL.createObjectURL.bind(URL);
    vi.spyOn(URL, "createObjectURL").mockImplementation((blob: Blob | MediaSource) => {
      if (blob instanceof Blob) downloadedBlobs.push(blob);
      return origCreateObjectURL(blob);
    });
    fireEvent.contextMenu(firstBubble, { clientX: 280, clientY: 220 });
    fireEvent.click(await screen.findByTestId("message-menu-share"));
    const shareDialog = await screen.findByTestId("message-share-dialog");
    expect(shareDialog).toBeTruthy();
    fireEvent.click(screen.getByTestId("share-copy-markdown"));
    await waitFor(() =>
      expect(copiedTexts.some((entry) => entry.includes("Know Your Meme"))).toBe(true),
    );
    fireEvent.click(screen.getByTestId("share-download-html"));
    await waitFor(() => expect(downloadedBlobs).toHaveLength(1));
    const exportedHtml = await downloadedBlobs[0]!.text();
    expect(exportedHtml).toContain("<strong>重点</strong>");
    expect(exportedHtml).toContain("https://knowyourmeme.com/memes/people/asmongold");
    expect(exportedHtml).not.toContain("javascript:");

    fireEvent.click(screen.getByTestId("share-copy-link"));
    await waitFor(() =>
      expect(copiedTexts.some((entry) => entry.includes("/?thread=main"))).toBe(true),
    );
    fireEvent.keyDown(shareDialog, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByTestId("message-share-dialog")).toBeNull(),
    );

    // 4. Open View Sources dialog -> fetches run detail, deduplicates & sanitizes URLs
    fireEvent.contextMenu(firstBubble, { clientX: 280, clientY: 220 });
    fireEvent.click(await screen.findByTestId("message-menu-sources"));
    const sourcesDialog = await screen.findByTestId("message-sources-dialog");
    await waitFor(() => {
      expect(sourcesDialog.textContent).toContain("Know Your Meme - Asmongold");
      expect(sourcesDialog.textContent).toContain("Twitch Profile");
    });
    const links = Array.from(sourcesDialog.querySelectorAll("a"));
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "https://knowyourmeme.com/memes/people/asmongold",
      "https://www.twitch.tv/kaise",
    ]);
    fireEvent.keyDown(sourcesDialog, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByTestId("message-sources-dialog")).toBeNull(),
    );

    // 5. Plain message with no links/run shows clean empty state in View Sources
    fireEvent.contextMenu(secondBubble, { clientX: 280, clientY: 320 });
    fireEvent.click(await screen.findByTestId("message-menu-sources"));
    await screen.findByTestId("message-sources-empty");
    fireEvent.keyDown(screen.getByTestId("message-sources-dialog"), { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByTestId("message-sources-dialog")).toBeNull(),
    );

    // 6. Failing Run detail shows error alert without contradictory empty state
    const failingBubble = screen.getAllByTestId("chat-bubble")[2]!;
    fireEvent.contextMenu(failingBubble, { clientX: 280, clientY: 420 });
    fireEvent.click(await screen.findByTestId("message-menu-sources"));
    const errDialog = await screen.findByTestId("message-sources-dialog");
    await waitFor(() =>
      expect(errDialog.textContent).toContain("Run detail failed"),
    );
    expect(screen.queryByTestId("message-sources-empty")).toBeNull();
  });
});
