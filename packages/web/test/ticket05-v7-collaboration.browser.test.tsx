import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SystemFileEntryDto } from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { DocumentEditor } from "../src/components/common/document-editor";
import { SystemFilesWorkspace } from "../src/components/views/system-files-workspace";
import { EmailInboxPanel } from "../src/components/common/email-inbox-panel";
import { DrawerEmailTab } from "../src/components/assistant/drawer-email-tab";
import type { EmailInboxController } from "../src/hooks/use-email-inbox";
import type { EmailInboxItem } from "../src/lib/email-inbox";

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
  }

  close() {
    this.readyState = 3;
  }

  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

const NOW = "2026-12-27T10:00:00.000Z";
const HEARTBEAT_TEXT = "# 巡检清单\n\n每日巡检重点：保持专注并记录进展。\n\n- [ ] 检查邮件";

const HEARTBEAT_ENTRY: SystemFileEntryDto = {
  name: "HEARTBEAT.md",
  path: "HEARTBEAT.md",
  kind: "file",
  size: HEARTBEAT_TEXT.length,
  updatedAt: NOW,
  description: "每 30 分钟巡检一次的待办清单",
  editable: true,
  isCore: true,
};

function contentResponse(entry: SystemFileEntryDto, content: string) {
  return {
    name: entry.name,
    path: entry.path,
    kind: "file",
    content,
    isBinary: false,
    mimeType: "text/markdown",
    size: content.length,
    truncated: false,
    updatedAt: entry.updatedAt,
    description: entry.description,
    editable: entry.editable,
    isCore: entry.isCore,
  };
}

function selectText(element: HTMLElement, phrase: string) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const text = node.textContent ?? "";
    const index = text.indexOf(phrase);
    if (index >= 0) {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + phrase.length);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
      window.dispatchEvent(new Event("mouseup"));
      return;
    }
    node = walker.nextNode();
  }
  throw new Error(`Unable to select phrase: ${phrase}`);
}

const EMAIL_ITEM: EmailInboxItem = {
  id: "msg-v7-1",
  sender: "Alice <alice@example.com>",
  subject: "季度计划确认",
  preview: "请确认下周三的季度计划会议时间与参会人。",
  body: "请确认下周三的季度计划会议时间与参会人，并回复确认。",
  time: "12月27日 16:00",
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
});

function renderEditorHarness(
  initial: string,
  onDiscussSelection?: (text: string) => void,
) {
  const onChangeSpy = vi.fn();
  function Harness() {
    const [value, setValue] = useState(initial);
    return (
      <DocumentEditor
        documentKey="notes.md"
        revision={0}
        title="notes.md"
        value={value}
        dirty={false}
        saving={false}
        onChange={(next) => {
          onChangeSpy(next);
          setValue(next);
        }}
        onSave={() => undefined}
        onRevert={() => undefined}
        onDownload={() => undefined}
        onDelete={() => undefined}
        onBack={() => undefined}
        onDiscussSelection={onDiscussSelection}
      />
    );
  }
  render(
    <LocaleProvider>
      <Harness />
    </LocaleProvider>,
  );
  return { onChangeSpy };
}

describe("Ticket 05 v7 DocumentEditor selection discuss and drawer email reader", () => {
  it("formats blockquote, inline code, code block and horizontal rule from EditorToolbar", () => {
    const cases = [
      {
        button: "document-toolbar-quote",
        phrase: "引用内容",
        htmlCheck: (surface: HTMLElement) =>
          surface.querySelector("blockquote")?.textContent?.includes("引用内容") ?? false,
        markdown: "> 引用内容",
      },
      {
        button: "document-toolbar-code",
        phrase: "行内文字",
        htmlCheck: (surface: HTMLElement) =>
          surface.querySelector("code")?.textContent === "行内文字",
        markdown: "`行内文字`",
      },
      {
        button: "document-toolbar-codeBlock",
        phrase: "代码内容",
        htmlCheck: (surface: HTMLElement) =>
          surface.querySelector("pre code")?.textContent === "代码内容",
        markdown: "```\n代码内容\n```",
      },
      {
        button: "document-toolbar-hr",
        phrase: "分割位置",
        htmlCheck: (surface: HTMLElement) =>
          Boolean(surface.querySelector("hr")),
        markdown: "---",
      },
    ];
    for (const entry of cases) {
      const { onChangeSpy } = renderEditorHarness(entry.phrase);
      const surface = screen.getByTestId("document-editor-content");
      selectText(surface, entry.phrase);
      fireEvent.click(screen.getByTestId(entry.button));
      expect(entry.htmlCheck(surface)).toBe(true);
      expect(onChangeSpy).toHaveBeenCalled();
      expect(onChangeSpy.mock.calls.at(-1)?.[0]).toContain(entry.markdown);
      cleanup();
    }
  });

  it("surfaces selection discuss from document-source textarea selections", () => {
    const onDiscussSelection = vi.fn();
    renderEditorHarness("第一行内容\n第二行内容", onDiscussSelection);
    fireEvent.click(screen.getByTestId("document-more-menu"));
    fireEvent.click(screen.getByTestId("document-menu-source"));
    const source = screen.getByTestId("document-source") as HTMLTextAreaElement;
    source.focus();
    source.setSelectionRange(0, 5);
    fireEvent.select(source);
    fireEvent.click(screen.getByTestId("document-selection-discuss"));
    expect(onDiscussSelection).toHaveBeenCalledWith("第一行内容");
  });

  it("quotes a selected editor excerpt into the 378px docked discussion and its first turn", async () => {
    const sentMessages: string[] = [];
    let createdThreads = 0;
    const thread = {
      id: "side-doc-1",
      kind: "side",
      title: "讨论：HEARTBEAT.md",
      pinned: false,
      titleManuallySet: true,
      archived: false,
      lastReadAt: null,
      unreadCount: 0,
      createdAt: NOW,
      updatedAt: NOW,
    };
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        if (url === "/api/system-files") {
          return jsonResponse({ files: [HEARTBEAT_ENTRY] });
        }
        if (url.startsWith("/api/system-files/content") && method === "GET") {
          return jsonResponse(contentResponse(HEARTBEAT_ENTRY, HEARTBEAT_TEXT));
        }
        if (url === "/api/threads" && method === "POST") {
          createdThreads += 1;
          return jsonResponse({ thread }, 201);
        }
        if (url === `/api/threads/${thread.id}` && method === "GET") {
          return jsonResponse({
            thread,
            messages: [],
            activeRun: null,
            latestRun: null,
            approvals: [],
            artifacts: [],
          });
        }
        if (url === `/api/threads/${thread.id}/messages` && method === "POST") {
          const parsed = JSON.parse(body ?? "{}") as { content: string };
          sentMessages.push(parsed.content);
          return jsonResponse(
            {
              message: {
                id: 1,
                threadId: thread.id,
                role: "owner",
                content: parsed.content,
                status: "complete",
                runId: "run-doc-1",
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
              },
              run: {
                id: "run-doc-1",
                threadId: thread.id,
                title: "讨论",
                activitySummary: null,
                statusPhrase: null,
                summary: null,
                status: "queued",
                triggerMessageId: 1,
                routineId: null,
                runKind: "chat",
                error: null,
                inputTokens: 0,
                outputTokens: 0,
                createdAt: NOW,
                startedAt: null,
                completedAt: null,
              },
              steering: false,
            },
            201,
          );
        }
        return jsonResponse({ error: { message: "not found" } }, 404);
      }),
    );

    render(
      <LocaleProvider>
        <SystemFilesWorkspace openFilePath="HEARTBEAT.md" />
      </LocaleProvider>,
    );

    const surface = await screen.findByTestId("document-editor-content");
    const excerpt = "保持专注并记录进展";
    selectText(surface, excerpt);

    const discuss = await screen.findByTestId("document-selection-discuss");
    expect(discuss.textContent).toContain("与 Muse 讨论选中内容");
    fireEvent.click(discuss);

    const pane = await screen.findByTestId("chat-dock-pane");
    await waitFor(() => expect(createdThreads).toBe(1));
    await waitFor(() =>
      expect(Math.round(pane.getBoundingClientRect().width)).toBe(378),
    );
    expect(within(pane).getByTestId("dock-quote-title").textContent).toBe(
      "HEARTBEAT.md",
    );
    expect(within(pane).getByTestId("dock-quote-snippet").textContent).toContain(
      excerpt,
    );
    expect(screen.queryByTestId("document-selection-discuss")).toBeNull();

    const composer = pane.querySelector("textarea");
    expect(composer).toBeTruthy();
    fireEvent.change(composer as HTMLTextAreaElement, {
      target: { value: "请帮我总结这段巡检重点" },
    });
    await waitFor(() =>
      expect(
        within(pane).getByTestId("send-message") as HTMLButtonElement,
      ).not.toBeDisabled(),
    );
    fireEvent.click(within(pane).getByTestId("send-message"));

    await waitFor(() => expect(sentMessages).toHaveLength(1));
    expect(sentMessages[0]).toContain("引用上下文");
    expect(sentMessages[0]).toContain("HEARTBEAT.md");
    expect(sentMessages[0]).toContain(excerpt);
    expect(sentMessages[0]).toContain("请帮我总结这段巡检重点");
  });

  it("renders a pure inline email detail reader with back, discuss and draft reply actions", () => {
    const onDiscuss = vi.fn();
    const onDraftReply = vi.fn();
    const onRefresh = vi.fn();
    const onOpenSettings = vi.fn();
    const { rerender } = render(
      <LocaleProvider>
        <EmailInboxPanel
          title="收件箱"
          settingsLabel="邮箱设置"
          connected={false}
          onRefresh={onRefresh}
          onOpenSettings={onOpenSettings}
          onDiscuss={onDiscuss}
          onDraftReply={onDraftReply}
          backLabel="返回收件箱"
          discussLabel="与 Muse 讨论"
          draftReplyLabel="起草回复"
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("email-inbox-disconnected")).toBeTruthy();
    expect(screen.getByTestId("drawer-email-refresh")).toBeTruthy();
    fireEvent.click(screen.getByTestId("drawer-email-settings"));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <EmailInboxPanel
          title="收件箱"
          settingsLabel="邮箱设置"
          connected
          items={[EMAIL_ITEM]}
          onRefresh={onRefresh}
          onOpenSettings={onOpenSettings}
          onDiscuss={onDiscuss}
          onDraftReply={onDraftReply}
          backLabel="返回收件箱"
          discussLabel="与 Muse 讨论"
          draftReplyLabel="起草回复"
        />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId("email-inbox-item"));
    const detail = screen.getByTestId("email-inbox-detail");
    expect(detail.textContent).toContain(EMAIL_ITEM.sender);
    expect(detail.textContent).toContain(EMAIL_ITEM.time);
    expect(detail.textContent).toContain(EMAIL_ITEM.subject);
    expect(detail.textContent).toContain(EMAIL_ITEM.body ?? "");
    expect(screen.getByTestId("email-detail-back").textContent).toContain(
      "返回收件箱",
    );

    fireEvent.click(screen.getByTestId("email-detail-discuss"));
    expect(onDiscuss).toHaveBeenCalledWith(EMAIL_ITEM);
    fireEvent.click(screen.getByTestId("email-detail-draft-reply"));
    expect(onDraftReply).toHaveBeenCalledWith(EMAIL_ITEM);

    fireEvent.click(screen.getByTestId("email-detail-back"));
    expect(screen.queryByTestId("email-inbox-detail")).toBeNull();
    expect(screen.getByTestId("email-inbox-item").textContent).toContain(
      EMAIL_ITEM.subject,
    );
  });

  it("passes localized structured discuss and draft-reply prompts from DrawerEmailTab", () => {
    const onSendPrompt = vi.fn();
    const emailInbox: EmailInboxController = {
      connected: true,
      loading: false,
      refreshing: false,
      error: null,
      messages: [EMAIL_ITEM],
      refresh: vi.fn(async () => undefined),
      loadMessageDetail: vi.fn(async () => undefined),
      loadingDetailId: null,
      detailError: null,
    };
    render(
      <LocaleProvider>
        <DrawerEmailTab
          emailInbox={emailInbox}
          onSendPrompt={onSendPrompt}
        />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId("email-inbox-item"));
    expect(screen.getByTestId("email-inbox-detail")).toBeTruthy();

    fireEvent.click(screen.getByTestId("email-detail-discuss"));
    expect(onSendPrompt).toHaveBeenCalledTimes(1);
    expect(onSendPrompt.mock.calls[0]?.[0]).toContain(EMAIL_ITEM.subject);
    expect(onSendPrompt.mock.calls[0]?.[0]).toContain("Alice");
    expect(onSendPrompt.mock.calls[0]?.[0]).toContain("讨论");

    fireEvent.click(screen.getByTestId("email-detail-draft-reply"));
    expect(onSendPrompt).toHaveBeenCalledTimes(2);
    expect(onSendPrompt.mock.calls[1]?.[0]).toContain(EMAIL_ITEM.subject);
    expect(onSendPrompt.mock.calls[1]?.[0]).toContain("起草");
  });
});
