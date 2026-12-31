import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatMessageDto, RunDto, ThreadDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { DockedDiscussionPane } from "../../src/components/common/docked-discussion-pane";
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
  createdAt: "2026-12-18T10:00:00.000Z",
  updatedAt: "2026-12-18T10:00:00.000Z",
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

function makeMessage(
  id: number,
  content: string,
  role: "owner" | "assistant" = "owner",
  runId: string | null = null,
): ChatMessageDto {
  return {
    id,
    threadId: "main",
    role,
    content,
    status: "complete",
    runId,
    inputTokens: 0,
    outputTokens: 0,
    options: [],
    selectedOption: null,
    selectedOptionAt: null,
    replyToMessageId: null,
    replyTo: null,
    reactions: [],
    createdAt: "2026-12-18T10:01:00.000Z",
    updatedAt: "2026-12-18T10:01:00.000Z",
  };
}

function makeRun(id: string, triggerMessageId: number): RunDto {
  return {
    id,
    threadId: "main",
    title: "任务",
    activitySummary: null,
    statusPhrase: null,
    summary: null,
    status: "completed",
    triggerMessageId,
    routineId: null,
    runKind: "chat",
    error: null,
    inputTokens: 0,
    outputTokens: 0,
    createdAt: "2026-12-18T10:01:00.000Z",
    startedAt: "2026-12-18T10:01:00.000Z",
    completedAt: "2026-12-18T10:01:01.000Z",
    steps: [],
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
});

describe("Composer focus retention and duplicate submit protection", () => {
  it("keeps focus in textarea across Enter, Send click, and /clear, blocks double-submit and attach while sending, and never steals focus from other inputs or /activity", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    let nextId = 10;
    let sendCalls = 0;
    let holdDeferred: ((response: Response) => void) | null = null;
    let failNextSend = false;
    let activityOpened = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (method === "GET" && url === "/api/threads/main") {
          return jsonResponse({
            thread: THREAD,
            messages: [],
            activeRun: null,
            latestRun: null,
            approvals: [],
            artifacts: [],
          });
        }
        if (url.startsWith("/api/browser/state")) return jsonResponse(BROWSER_STATE);
        if (method === "POST" && url === "/api/threads/main/messages") {
          sendCalls += 1;
          const body = JSON.parse(String(init?.body ?? "{}")) as { content: string };
          if (holdDeferred === null && (sendCalls === 1 || sendCalls === 3 || failNextSend)) {
            const shouldFail = failNextSend;
            failNextSend = false;
            return new Promise<Response>((resolve) => {
              holdDeferred = resolve;
              if (shouldFail) {
                (holdDeferred as unknown as { __fail?: boolean }).__fail = true;
              }
            });
          }
          const id = nextId++;
          return jsonResponse(
            {
              message: makeMessage(id, body.content, "owner", `run-${id}`),
              run: makeRun(`run-${id}`, id),
              steering: false,
            },
            201,
          );
        }
        if (method === "POST" && url === "/api/threads/main/commands") {
          const ownerId = nextId++;
          const assistantId = nextId++;
          return jsonResponse({
            cleared: true,
            clearedAfterMessageId: assistantId,
            messages: [
              makeMessage(ownerId, "/clear", "owner"),
              makeMessage(assistantId, "对话已清除。", "assistant"),
            ],
          });
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <div>
          <input data-testid="external-search-input" aria-label="外部输入框" />
          <MainChatView
            threadId="main"
            onOpenActivity={() => {
              activityOpened = true;
              screen.getByTestId("external-search-input").focus();
            }}
          />
        </div>
      </LocaleProvider>,
    );

    const textarea = (await screen.findByTestId("chat-composer")) as HTMLTextAreaElement;
    const attachButton = screen.getByTestId("attach-files") as HTMLButtonElement;
    const externalInput = screen.getByTestId("external-search-input") as HTMLInputElement;
    textarea.focus();
    expect(document.activeElement).toBe(textarea);

    // 1. Enter keeps textarea enabled & focused, disables attach, and blocks duplicate submit while in-flight
    fireEvent.change(textarea, { target: { value: "第一条消息" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() => expect(sendCalls).toBe(1));
    expect(textarea.disabled).toBe(false);
    expect(attachButton.disabled).toBe(true);
    expect(document.activeElement).toBe(textarea);

    // Rapid second Enter while sending must not trigger a duplicate POST
    fireEvent.change(textarea, { target: { value: "排队中的草稿" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(sendCalls).toBe(1);

    const resolve1 = holdDeferred!;
    holdDeferred = null;
    const id1 = nextId++;
    resolve1(
      jsonResponse(
        {
          message: makeMessage(id1, "第一条消息", "owner", `run-${id1}`),
          run: makeRun(`run-${id1}`, id1),
          steering: false,
        },
        201,
      ),
    );
    await screen.findByText("第一条消息");
    await waitFor(() => expect(attachButton.disabled).toBe(false));
    expect(document.activeElement).toBe(textarea);
    expect(textarea.value).toBe("排队中的草稿");

    // 2. Clicking Send keeps focus in textarea without dropping to body
    const sendButton = screen.getByTestId("send-message") as HTMLButtonElement;
    fireEvent.mouseDown(sendButton);
    fireEvent.click(sendButton);
    await screen.findByText("排队中的草稿");
    await waitFor(() => expect(document.activeElement).toBe(textarea));

    // 3. If user moves focus to another input while send is in-flight, do NOT steal focus back
    fireEvent.change(textarea, { target: { value: "第三条消息" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() => expect(sendCalls).toBe(3));
    externalInput.focus();
    expect(document.activeElement).toBe(externalInput);
    const resolve3 = holdDeferred!;
    holdDeferred = null;
    const id3 = nextId++;
    resolve3(
      jsonResponse(
        {
          message: makeMessage(id3, "第三条消息", "owner", `run-${id3}`),
          run: makeRun(`run-${id3}`, id3),
          steering: false,
        },
        201,
      ),
    );
    await screen.findByText("第三条消息");
    await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)));
    expect(document.activeElement).toBe(externalInput);

    // 4. Failed send does NOT overwrite newly typed draft
    textarea.focus();
    failNextSend = true;
    fireEvent.change(textarea, { target: { value: "会失败的消息" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() => expect(holdDeferred).not.toBeNull());
    fireEvent.change(textarea, { target: { value: "用户继续输入的新内容" } });
    const resolveFail = holdDeferred!;
    holdDeferred = null;
    resolveFail(jsonResponse({ error: { message: "boom" } }, 500));
    await screen.findByTestId("chat-error");
    expect(textarea.value).toBe("用户继续输入的新内容");

    // 5. /clear renders confirmation bubble without wiping screen and keeps focus; /activity does NOT steal focus
    fireEvent.change(textarea, { target: { value: "/clear" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await screen.findByText("对话已清除。");
    expect(screen.getByText("第三条消息")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(textarea));

    fireEvent.change(textarea, { target: { value: "/activity" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(activityOpened).toBe(true);
    await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)));
    expect(document.activeElement).toBe(externalInput);
  });

  it("keeps focus in DockedDiscussionPane composer after clicking Send and prevents duplicate submit while sending", async () => {
    let submitted: string[] = [];
    function Harness() {
      const [draft, setDraft] = useState("");
      const [sending, setSending] = useState(false);
      return (
        <LocaleProvider>
          <DockedDiscussionPane
            open
            targetTitle="测试条目"
            messages={[]}
            loading={false}
            sending={sending}
            error={null}
            draft={draft}
            onDraftChange={setDraft}
            onSubmit={() => {
              submitted.push(draft);
              setSending(true);
              setDraft("");
            }}
            onClose={() => undefined}
            inputId="docked-input"
            formTestId="docked-form"
            messageTestId="docked-msg"
          />
        </LocaleProvider>
      );
    }
    render(<Harness />);
    const textarea = screen.getByTestId("chat-composer") as HTMLTextAreaElement;
    const sendBtn = screen.getByTestId("send-message") as HTMLButtonElement;
    textarea.focus();
    fireEvent.change(textarea, { target: { value: "讨论内容" } });
    fireEvent.mouseDown(sendBtn);
    fireEvent.click(sendBtn);
    expect(submitted).toEqual(["讨论内容"]);
    expect(document.activeElement).toBe(textarea);

    // Pressing Enter while sending=true must be blocked by ChatComposer.handleSubmit
    fireEvent.change(textarea, { target: { value: "重复提交" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(submitted).toEqual(["讨论内容"]);
  });
});
