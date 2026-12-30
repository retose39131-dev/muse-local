import { createRef, useState } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Clock, Pin } from "lucide-react";
import type {
  ChatMessageDto,
  FeedPostDto,
} from "@muse/shared";
import { LocaleProvider, setCurrentLocale } from "../lib/i18n";
import { StatusDrawer } from "../components/common/status-drawer";
import { ModalDialog } from "../components/ui/modal-dialog";
import { Tooltip, TooltipProvider } from "../components/ui/tooltip";
import { ChatMessageList } from "../components/views/main-chat/chat-message-list";
import { ChatEmptyState } from "../components/views/main-chat/chat-empty-state";
import { FeedView } from "../components/views/feed-view";
import { ShellMobileHeader } from "../components/shell/shell-mobile-chrome";
import { ShellDiagnosticsModal } from "../components/shell/shell-diagnostics-modal";
import { ShellRail } from "../components/shell/shell-rail";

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

const NOW = "2026-12-18T10:00:00.000Z";

const FEED_POST: FeedPostDto = {
  id: "post-1",
  title: "本周 AI 工具观察",
  content: "**重点**：本地优先与自动化正在重新定义个人代理体验。",
  summary: "本地优先的摘要上下文",
  url: "https://example.com/ai",
  source: "每日简报",
  category: "人工智能",
  tags: ["本地优先"],
  threadId: null,
  runId: "run-1",
  liked: false,
  createdAt: NOW,
};

function stubFeedApi(calls: Array<{ method: string; url: string; body?: string }>) {
  let nextMessageId = 1;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? init.body : undefined;
      calls.push({ method, url, ...(body === undefined ? {} : { body }) });
      if (url === "/api/feed/settings") {
        return jsonResponse({
          settings: { guidance: "关注本地优先工具。", updatedAt: null },
        });
      }
      if (url === "/api/feed" || url.startsWith("/api/feed?")) {
        return jsonResponse({ posts: [FEED_POST] });
      }
      if (url === "/api/threads" && method === "POST") {
        const parsed = body ? JSON.parse(body) : {};
        return jsonResponse(
          {
            thread: {
              id: "t1",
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
      if (url === "/api/feed/post-1" && method === "PATCH") {
        return jsonResponse({
          post: { ...FEED_POST, threadId: "t1" },
        });
      }
      if (url === "/api/threads/t1" && method === "GET") {
        return jsonResponse({
          thread: {
            id: "t1",
            kind: "side",
            title: "讨论",
            pinned: false,
            titleManuallySet: true,
            archived: false,
            lastReadAt: null,
            unreadCount: 0,
            createdAt: NOW,
            updatedAt: NOW,
          },
          messages: [],
          activeRun: null,
          latestRun: null,
          approvals: [],
          artifacts: [],
        });
      }
      if (url === "/api/threads/t1/messages" && method === "POST") {
        const parsed = body ? JSON.parse(body) : {};
        const id = nextMessageId++;
        return jsonResponse(
          {
            message: {
              id,
              threadId: "t1",
              role: "owner",
              content: parsed.content ?? "",
              status: "complete",
              runId: `run-${id}`,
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
              id: `run-${id}`,
              threadId: "t1",
              title: "讨论",
              activitySummary: null,
              statusPhrase: null,
              summary: null,
              status: "queued",
              triggerMessageId: id,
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
}

function localIso(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): string {
  return new Date(year, month - 1, day, hour, minute).toISOString();
}

function message(
  id: number,
  role: "owner" | "assistant",
  content: string,
  createdAt: string,
): ChatMessageDto {
  return {
    id,
    threadId: "main",
    role,
    content,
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
    createdAt,
    updatedAt: createdAt,
  };
}

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  window.localStorage.clear();
  setCurrentLocale("zh-CN");
  document.documentElement.classList.remove("dark");
  await page.viewport(1280, 900);
});

describe("Ticket 02 Radix primitives and shell closure in a real browser", () => {
  it("keeps StatusDrawer Radix Tabs content matched and fires onTabChange once", async () => {
    const user = userEvent.setup();
    const onTabChange = vi.fn();
    function Harness() {
      const [tab, setTab] = useState(0);
      return (
        <StatusDrawer
          open
          onClose={() => undefined}
          ariaLabel="Assistant"
          closeLabel="Close"
          header={<h2>Phoenix</h2>}
          tabs={[
            { id: 0, label: "Activity", icon: Clock, testId: "tab-0" },
            { id: 1, label: "Approvals", icon: Pin, testId: "tab-1" },
          ]}
          activeTab={tab}
          onTabChange={(next) => {
            onTabChange(next);
            setTab(next);
          }}
        >
          <div data-testid="tab-panel-content">panel-{tab}</div>
        </StatusDrawer>
      );
    }
    render(
      <LocaleProvider>
        <Harness />
      </LocaleProvider>,
    );
    const triggers = screen.getAllByRole("tab");
    expect(triggers).toHaveLength(2);
    for (const trigger of triggers) {
      const controls = trigger.getAttribute("aria-controls");
      expect(controls).toBeTruthy();
      const panel = document.getElementById(controls!);
      expect(panel).toBeTruthy();
      expect(panel?.getAttribute("role")).toBe("tabpanel");
      expect(panel?.getAttribute("aria-labelledby")).toBe(trigger.id);
    }
    await user.click(screen.getByTestId("tab-1"));
    await waitFor(() =>
      expect(screen.getByTestId("tab-panel-content").textContent).toBe(
        "panel-1",
      ),
    );
    expect(onTabChange).toHaveBeenCalledTimes(1);
    expect(onTabChange).toHaveBeenCalledWith(1);
    const activePanel = screen.getByRole("tabpanel");
    expect(activePanel.getAttribute("aria-labelledby")).toBe(
      screen.getByTestId("tab-1").id,
    );
  });

  it("splits ModalDialog overlay/content and always wires DialogPrimitive.Description", async () => {
    const onClose = vi.fn();
    render(
      <LocaleProvider>
        <ModalDialog
          title="设置"
          description="调整偏好设置"
          onClose={onClose}
          testId="a11y-modal"
        >
          <button type="button" data-testid="modal-action">
            OK
          </button>
        </ModalDialog>
      </LocaleProvider>,
    );
    const dialog = await screen.findByRole("dialog", { name: "设置" });
    const describedBy = dialog.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)?.textContent).toBe(
      "调整偏好设置",
    );
    const overlay = screen.getByTestId("a11y-modal-overlay");
    expect(overlay.className).toContain("bg-fill-dialog-overlay");
    expect(overlay.className).not.toContain("bg-black");

    cleanup();
    render(
      <LocaleProvider>
        <ModalDialog
          title="无描述标题"
          onClose={onClose}
          testId="fallback-modal"
        >
          <button type="button">OK</button>
        </ModalDialog>
      </LocaleProvider>,
    );
    const fallback = await screen.findByRole("dialog", {
      name: "无描述标题",
    });
    const fallbackDescription = document.getElementById(
      fallback.getAttribute("aria-describedby")!,
    );
    expect(fallbackDescription?.className).toContain("sr-only");
    expect(fallbackDescription?.textContent).toBe("无描述标题");
  });

  it("renders Tooltip under a single root TooltipProvider", async () => {
    render(
      <LocaleProvider>
        <TooltipProvider>
          <div>
            <Tooltip content="动态" side="right" testId="tooltip-a">
              <button type="button">Feed</button>
            </Tooltip>
            <Tooltip content="设置" side="right" testId="tooltip-b">
              <button type="button">Settings</button>
            </Tooltip>
          </div>
        </TooltipProvider>
      </LocaleProvider>,
    );
    fireEvent.focus(screen.getByRole("button", { name: "Feed" }));
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip.textContent).toBe("动态");
    expect(tooltip.id).toBe(
      screen.getByRole("button", { name: "Feed" }).getAttribute(
        "aria-describedby",
      ),
    );
  });

  it("keeps Shell mobile menu on FloatingMenu and closes it with Escape", async () => {
    await page.viewport(390, 844);
    const user = userEvent.setup();
    const onOpenSettings = vi.fn();
    const onOpenShortcuts = vi.fn();
    function Harness() {
      const [menuOpen, setMenuOpen] = useState(false);
      return (
        <ShellMobileHeader
          isMobile
          menuOpen={menuOpen}
          onOpenSidebar={() => undefined}
          onToggleMenu={() => setMenuOpen((value) => !value)}
          onCloseMenu={() => setMenuOpen(false)}
          onOpenShortcuts={onOpenShortcuts}
          onOpenSettings={onOpenSettings}
        />
      );
    }
    render(
      <LocaleProvider>
        <Harness />
      </LocaleProvider>,
    );
    await user.click(screen.getByTestId("mobile-more-button"));
    const menu = await screen.findByTestId("mobile-menu-popover");
    expect(menu.getAttribute("role")).toBe("menu");
    expect(menu.className).not.toContain("z-50");
    expect(menu.className).not.toContain("shadow-[");
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByTestId("mobile-menu-popover")).toBeNull(),
    );
    await user.click(screen.getByTestId("mobile-more-button"));
    await user.click(await screen.findByTestId("mobile-settings-button"));
    await waitFor(() => expect(onOpenSettings).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.queryByTestId("mobile-menu-popover")).toBeNull(),
    );
  });

  it("renders diagnostics through shared ModalDialog overlay/header and shared Toast feedback", async () => {
    const user = userEvent.setup();
    render(
      <LocaleProvider>
        <ShellDiagnosticsModal
          open
          onClose={() => undefined}
          version="1.2.3"
          sandboxStatus="online"
          ownerId={7}
        />
      </LocaleProvider>,
    );
    const dialog = await screen.findByTestId("diagnostics-modal");
    expect(dialog.className).toContain("fixed");
    expect(
      screen.getByTestId("diagnostics-modal-overlay").className,
    ).not.toContain("bg-black");
    expect(screen.getByTestId("diagnostics-close")).toBeTruthy();
    cleanup();

    render(
      <LocaleProvider>
        <TooltipProvider>
          <ShellRail
            profileName="Phoenix"
            avatarSlot={<span>avatar</span>}
            showAvatar={true}
            onAvatarClick={() => undefined}
            activeView="main"
            activeSpaceId={null}
            pinnedSpaces={[]}
            hasUnreadActivity={false}
            isMobile={false}
            menuOpen={true}
            onMenuOpenChange={() => undefined}
            onSelectMain={() => undefined}
            onSelectView={() => undefined}
            onSelectSpace={() => undefined}
            onCreateSpace={() => undefined}
            onOpenSearch={() => undefined}
            onOpenShortcuts={() => undefined}
            onOpenDiagnostics={() => undefined}
            onOpenSettings={() => undefined}
          />
        </TooltipProvider>
      </LocaleProvider>,
    );
    await user.click(await screen.findByTestId("rail-menu-install"));
    const toast = await screen.findByTestId("shell-rail-toast");
    expect(toast.getAttribute("role")).toBe("status");
    expect(toast.textContent).toContain("浏览器菜单");
  });

  it("groups consecutive chat bubbles per day and breaks groups across date separators", async () => {
    const messages = [
      message(1, "owner", "第一天", localIso(2026, 12, 17, 23, 59)),
      message(2, "owner", "第二天第一条", localIso(2026, 12, 18, 0, 1)),
      message(3, "owner", "第二天第二条", localIso(2026, 12, 18, 0, 2)),
    ];
    const noop = () => undefined;
    render(
      <LocaleProvider>
        <ChatMessageList
          messages={messages}
          sending={false}
          copiedMessageId={null}
          highlightMessageId={null}
          showUsage={false}
          isRunning={false}
          artifactsForMessages={new Map()}
          bottomRef={createRef()}
          onQuickOption={noop}
          onReply={noop}
          onCopy={noop}
          onToggleReaction={noop}
          onDeleteMessage={noop}
          onJumpToMessage={noop}
          onOpenArtifact={noop}
          onDeleteArtifact={noop}
        />
      </LocaleProvider>,
    );
    const bubbles = screen.getAllByTestId("chat-bubble");
    expect(bubbles.map((bubble) => bubble.getAttribute("data-group-position"))).toEqual([
      "single",
      "first",
      "last",
    ]);
    expect(screen.getAllByTestId("date-separator")).toHaveLength(2);
  });

  it("removes the banned conversation term from ChatEmptyState copy", async () => {
    window.localStorage.setItem("muse.locale", "en");
    render(
      <LocaleProvider>
        <ChatEmptyState
          isSideChat={false}
          ownerName="Owner"
          onSuggestion={() => undefined}
        />
      </LocaleProvider>,
    );
    const sentence = await screen.findByText(/This is your continuous thread/);
    expect(sentence.textContent).toContain("Thread");
    expect(sentence.textContent?.toLowerCase()).not.toContain("conversation");
  });

  it("keeps the docked discussion open after ignoring a quote", async () => {
    await page.viewport(1440, 710);
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    stubFeedApi(calls);
    const user = userEvent.setup();
    render(
      <LocaleProvider>
        <FeedView />
      </LocaleProvider>,
    );
    await screen.findByTestId("feed-card");
    await user.click(screen.getByTestId("feed-discuss"));
    const pane = await screen.findByTestId("chat-dock-pane");
    await waitFor(() =>
      expect(Math.round(pane.getBoundingClientRect().width)).toBe(378),
    );
    expect(within(pane).getByTestId("dock-reply-context")).toBeTruthy();
    await user.click(within(pane).getByTestId("dock-ignore-quote"));
    await waitFor(() =>
      expect(within(pane).queryByTestId("dock-reply-context")).toBeNull(),
    );
    expect(screen.getByTestId("chat-dock-pane")).toBe(pane);
    expect(Math.round(pane.getBoundingClientRect().width)).toBe(378);
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "POST" && call.url === "/api/threads",
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "PATCH" && call.url === "/api/feed/post-1",
        ),
      ).toBe(true),
    );
    const input = document.getElementById(
      "feed-dock-composer",
    ) as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: "忽略引用后继续讨论" } });
    fireEvent.submit(screen.getByTestId("feed-dock-composer-form"));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "POST" &&
            call.url === "/api/threads/t1/messages",
        ),
      ).toBe(true),
    );
    const sent = calls.find(
      (call) =>
        call.method === "POST" && call.url === "/api/threads/t1/messages",
    );
    const content = JSON.parse(sent?.body ?? "{}").content as string;
    expect(content).toContain("忽略引用后继续讨论");
    expect(content).not.toContain(FEED_POST.title);
  });

  it("injects structured quote context into the first message of a new Side Chat", async () => {
    await page.viewport(1440, 710);
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    stubFeedApi(calls);
    const user = userEvent.setup();
    render(
      <LocaleProvider>
        <FeedView />
      </LocaleProvider>,
    );
    await screen.findByTestId("feed-card");
    await user.click(screen.getByTestId("feed-discuss"));
    const pane = await screen.findByTestId("chat-dock-pane");
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.method === "PATCH" && call.url === "/api/feed/post-1",
        ),
      ).toBe(true),
    );
    const input = document.getElementById(
      "feed-dock-composer",
    ) as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: "这条动态讲了什么？" } });
    fireEvent.submit(screen.getByTestId("feed-dock-composer-form"));
    await waitFor(() =>
      expect(
        calls.filter(
          (call) =>
            call.method === "POST" &&
            call.url === "/api/threads/t1/messages",
        ),
      ).toHaveLength(1),
    );
    const firstBody = JSON.parse(
      calls.find(
        (call) =>
          call.method === "POST" &&
          call.url === "/api/threads/t1/messages",
      )?.body ?? "{}",
    );
    expect(firstBody.content).toContain(FEED_POST.title);
    expect(firstBody.content).toContain(FEED_POST.summary);
    expect(firstBody.content).toContain("这条动态讲了什么？");
    expect(firstBody.content).toContain("引用上下文");

    fireEvent.change(input, { target: { value: "第二次追问" } });
    fireEvent.submit(screen.getByTestId("feed-dock-composer-form"));
    await waitFor(() =>
      expect(
        calls.filter(
          (call) =>
            call.method === "POST" &&
            call.url === "/api/threads/t1/messages",
        ),
      ).toHaveLength(2),
    );
    const secondBody = JSON.parse(
      calls.filter(
        (call) =>
          call.method === "POST" &&
          call.url === "/api/threads/t1/messages",
      )[1]?.body ?? "{}",
    );
    expect(secondBody.content).toBe("第二次追问");
    expect(within(pane).getByTestId("dock-quote-title").textContent).toContain(
      FEED_POST.title,
    );
  });
});
