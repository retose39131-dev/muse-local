import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { Inbox } from "lucide-react";
import type { ApprovalDto, AttachmentDto, SystemFileEntryDto } from "@muse/shared";
import { LocaleProvider } from "../../src/lib/i18n";
import { ApprovalHistoryItem } from "../../src/components/common/approval-history-item";
import { AttachmentGallery } from "../../src/components/common/attachment-gallery";
import { ChatBubble } from "../../src/components/common/chat-bubble";
import { ChatComposer } from "../../src/components/common/chat-composer";
import { CommandPaletteDialog } from "../../src/components/common/command-palette-dialog";
import { ContextPanel } from "../../src/components/common/context-panel";
import { FeedPost } from "../../src/components/common/feed-post";
import { GoalTrackingRow } from "../../src/components/common/goal-tracking-row";
import { IdeaRow } from "../../src/components/common/idea-row";
import { ShortcutsDialog } from "../../src/components/common/shortcuts-dialog";
import { SystemFileTable } from "../../src/components/common/system-file-table";

afterEach(async () => {
  cleanup();
  document.documentElement.classList.remove("dark");
  await page.viewport(1280, 900);
});

describe("Wave 2a Common Muse Components Visual & Standards Parity", () => {
  it("ChatBubble shrinks short assistant replies to fit content while capping long replies at 720px", async () => {
    await page.viewport(1280, 900);
    render(
      <div className="flex w-[720px] flex-col items-start gap-2">
        <ChatBubble role="assistant">好，这事就关了，不再提醒。</ChatBubble>
        <ChatBubble role="assistant">
          {"这是一段很长的助手回复，用来验证超过单行宽度后气泡仍然限制在 720px 内并且自动换行。".repeat(
            6,
          )}
        </ChatBubble>
        <ChatBubble role="owner">收到</ChatBubble>
      </div>,
    );

    const bubbles = screen.getAllByTestId("chat-bubble");
    const shortAssistant = bubbles[0]!;
    const longAssistant = bubbles[1]!;
    const shortOwner = bubbles[2]!;

    expect(shortAssistant.className).not.toContain("w-full");
    expect(shortAssistant.className).toContain("w-fit");
    expect(shortAssistant.className).toContain("text-body-muse");

    const shortRect = shortAssistant.getBoundingClientRect();
    const longRect = longAssistant.getBoundingClientRect();
    expect(shortRect.width).toBeLessThan(360);
    expect(shortRect.height).toBeGreaterThanOrEqual(44);
    expect(longRect.width).toBeLessThanOrEqual(720);
    expect(longRect.width).toBeGreaterThan(500);

    const style = getComputedStyle(shortAssistant);
    expect(style.backgroundColor).toBe("rgb(233, 234, 235)");
    expect(style.fontSize).toBe("16px");
    expect(style.lineHeight).toBe("24px");
    expect(style.paddingTop).toBe("11px");
    expect(style.paddingLeft).toBe("15px");

    expect(shortOwner.getBoundingClientRect().width).toBeLessThan(200);
  });

  it("ContextPanel honors chat (240px) vs library (280px) widths and frosted search pill", async () => {
    await page.viewport(1280, 900);
    const onSearch = vi.fn();
    const { rerender } = render(
      <div className="flex h-[710px] w-[1280px]">
        <ContextPanel
          variant="chat"
          collapsed={false}
          ariaLabel="Side Chats"
          searchValue=""
          onSearchChange={onSearch}
          searchPlaceholder="Search"
          searchTestId="context-search"
        >
          <div>Threads</div>
        </ContextPanel>
        <div className="flex-1" />
      </div>,
    );

    const aside = screen.getByTestId("sidebar");
    expect(Math.round(aside.getBoundingClientRect().width)).toBe(240);
    const searchInput = screen.getByTestId("context-search");
    const searchGroup = searchInput.closest('[data-slot="input-group"]') as HTMLElement;
    expect(searchGroup).toBeTruthy();
    expect(searchGroup.className).toContain("bg-fill-blur-thick");
    expect(searchGroup.className).toContain("border-fill-divider");
    expect(searchGroup.className).toContain("rounded-full");
    const searchStyle = getComputedStyle(searchGroup);
    expect(searchStyle.backgroundColor).toBe("rgba(255, 255, 255, 0.76)");

    rerender(
      <div className="flex h-[710px] w-[1280px]">
        <ContextPanel
          variant="library"
          collapsed={false}
          ariaLabel="Library"
          searchValue=""
          onSearchChange={onSearch}
          searchPlaceholder="Search"
          searchTestId="context-search"
        >
          <div>Spaces</div>
        </ContextPanel>
        <div className="flex-1" />
      </div>,
    );

    await waitFor(() =>
      expect(Math.round(aside.getBoundingClientRect().width)).toBe(280),
    );

    fireEvent.change(searchInput, { target: { value: "notes" } });
    expect(onSearch).toHaveBeenCalledWith("notes");
  });

  it("ShortcutsDialog renders Separators between groups, DialogHeader close button, font-semibold headers and Kbd key labels", () => {
    const onClose = vi.fn();
    render(
      <ShortcutsDialog
        title="键盘快捷键"
        closeLabel="关闭"
        onClose={onClose}
        groups={[
          { id: "window", label: "窗口管理", rows: [{ label: "搜索", keys: "⌘K" }] },
          { id: "general", label: "通用", rows: [{ label: "设置", keys: "⌘," }] },
          { id: "editor", label: "编辑框", rows: [{ label: "发送", keys: "Enter" }] },
          { id: "media", label: "影音内容", rows: [{ label: "播放", keys: "Space" }] },
        ]}
      />,
    );

    const dialog = screen.getByTestId("shortcuts-modal");
    expect(screen.getAllByRole("separator")).toHaveLength(3);

    const heading = screen.getByRole("heading", { level: 3, name: "窗口管理" });
    expect(getComputedStyle(heading).fontWeight).toBe("600");

    const kbds = dialog.querySelectorAll("kbd");
    expect(kbds).toHaveLength(4);
    expect(kbds[0]?.textContent).toBe("⌘K");

    const closeBtn = screen.getByTestId("shortcuts-close");
    expect(getComputedStyle(closeBtn).width).toBe("28px");
    expect(getComputedStyle(closeBtn).height).toBe("28px");
    expect(closeBtn.getAttribute("aria-label")).toBe("关闭");
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ApprovalHistoryItem uses a 32x32 rounded-8 square icon tile and preserves all contracts", () => {
    const onViewAuditRun = vi.fn();
    const approval: ApprovalDto = {
      id: "appr-parity-1",
      runId: "run-parity-1",
      threadId: "main",
      toolCallId: "call-1",
      toolName: "web_fetch",
      actionKind: "http",
      target: "example.com",
      method: "GET",
      path: "/data",
      params: { q: "muse" },
      editedParams: null,
      status: "approved",
      decisionKind: "approved_once",
      decision: "approved_once",
      decisionScope: "once",
      riskLevel: "normal",
      riskCategory: null,
      canAlwaysAllow: false,
      site: "example.com",
      feedback: null,
      remember: false,
      policyId: null,
      policyRevoked: false,
      humanTitle: "Share info with example.com",
      humanDescription: "Muse wants to read /data from example.com.",
      iconKind: "web",
      createdAt: "2026-12-18T10:00:00.000Z",
      expiresAt: "2026-12-19T10:00:00.000Z",
      decidedAt: "2026-12-18T10:00:00.000Z",
    };

    render(
      <LocaleProvider>
        <ApprovalHistoryItem
          approval={approval}
          now={new Date("2026-12-18T11:00:00.000Z")}
          onViewAuditRun={onViewAuditRun}
        />
      </LocaleProvider>,
    );

    const item = screen.getByTestId("approval-history-item");
    expect(item.getAttribute("data-approval-id")).toBe("appr-parity-1");
    expect(item.getAttribute("data-decision")).toBe("approved_once");

    const toggle = screen.getByTestId("approval-history-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const tile = toggle.firstElementChild as HTMLElement;
    const tileStyle = getComputedStyle(tile);
    expect(tileStyle.width).toBe("32px");
    expect(tileStyle.height).toBe("32px");
    expect(tileStyle.borderTopLeftRadius).toBe("8px");
    expect(tile.className).toContain("rounded-8");
    expect(tile.className).not.toContain("rounded-full");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("approval-history-details").textContent).toContain(
      '"q": "muse"',
    );
    fireEvent.click(screen.getByTestId("approval-history-view-audit"));
    expect(onViewAuditRun).toHaveBeenCalledWith("run-parity-1");
  });

  it("SystemFileTable uses muted secondary headers, Skeleton loading, EmptyState empty view, and rounded-16 row hover", () => {
    const entry: SystemFileEntryDto = {
      name: "SOUL.md",
      path: "SOUL.md",
      kind: "file",
      size: 256,
      updatedAt: "2026-12-18T10:00:00.000Z",
      description: "Persona",
      editable: true,
      isCore: true,
    };

    const { rerender } = render(
      <LocaleProvider>
        <SystemFileTable
          entries={[]}
          folderPath="."
          loading
          error={null}
          onOpen={() => undefined}
          onContextMenu={() => undefined}
          onUp={() => undefined}
          onRefresh={() => undefined}
        />
      </LocaleProvider>,
    );

    const loadingBox = screen.getByTestId("system-files-loading");
    expect(loadingBox.querySelectorAll(".animate-pulse-soft").length).toBeGreaterThanOrEqual(4);

    rerender(
      <LocaleProvider>
        <SystemFileTable
          entries={[]}
          folderPath="."
          loading={false}
          error={null}
          onOpen={() => undefined}
          onContextMenu={() => undefined}
          onUp={() => undefined}
          onRefresh={() => undefined}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("system-files-empty")).toBeTruthy();

    rerender(
      <LocaleProvider>
        <SystemFileTable
          entries={[entry]}
          folderPath="."
          loading={false}
          error={null}
          now={new Date("2026-12-18T11:00:00.000Z")}
          onOpen={() => undefined}
          onContextMenu={() => undefined}
          onUp={() => undefined}
          onRefresh={() => undefined}
        />
      </LocaleProvider>,
    );

    const headers = screen.getAllByRole("columnheader");
    expect(headers).toHaveLength(4);
    const headerStyle = getComputedStyle(headers[0]!);
    expect(headerStyle.fontWeight).toBe("500");
    expect(headerStyle.color).not.toBe("rgb(17, 17, 18)");

    const row = screen.getByTestId("system-file-row");
    expect(row.className).toContain("rounded-16");
    const cells = row.querySelectorAll("td");
    expect(getComputedStyle(cells[0]!).borderTopLeftRadius).toBe("16px");
    expect(getComputedStyle(cells[cells.length - 1]!).borderTopRightRadius).toBe("16px");
  });

  it("CommandPaletteDialog renders plain size-8 row icons without gray circle fill and uses IconButton for clear", () => {
    const onQueryChange = vi.fn();
    render(
      <CommandPaletteDialog
        open
        title="搜索"
        placeholder="搜索"
        closeLabel="清除"
        query="主聊天"
        onQueryChange={onQueryChange}
        onClose={() => undefined}
        emptyText="无结果"
        groups={[
          {
            id: "recent",
            label: "最近访问",
            items: [
              {
                id: "t-1",
                kind: "thread",
                title: "主聊天",
                subtitle: "最近对话",
                icon: Inbox,
                action: () => undefined,
              },
            ],
          },
        ]}
      />,
    );

    const row = screen.getByTestId("command-palette-result");
    const iconContainer = row.firstElementChild as HTMLElement;
    const iconStyle = getComputedStyle(iconContainer);
    expect(iconStyle.width).toBe("32px");
    expect(iconStyle.height).toBe("32px");
    expect(iconStyle.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(iconContainer.className).not.toContain("bg-fill-secondary");
    expect(iconContainer.className).not.toContain("rounded-full");

    const svg = iconContainer.querySelector("svg") as SVGElement;
    expect(getComputedStyle(svg).width).toBe("20px");
    expect(getComputedStyle(svg).height).toBe("20px");

    const clearBtn = screen.getByRole("button", { name: "清除" });
    expect(clearBtn.getAttribute("title")).toBe("清除");
    fireEvent.click(clearBtn);
    expect(onQueryChange).toHaveBeenCalledWith("");
  });

  it("FeedPost, IdeaRow and GoalTrackingRow match Muse geometry, authorHandle, line-clamp-4 and IconButton triggers", () => {
    const onFeedMore = vi.fn();
    const onIdeaMore = vi.fn();
    const onGoalMore = vi.fn();
    const onGoalDiscuss = vi.fn();

    render(
      <div className="flex w-[768px] flex-col gap-6 pl-16">
        <FeedPost
          testId="feed-card"
          title="Weekly AI Digest"
          body="Concise summary body."
          authorHandle="@muse_owner"
          timeLabel="2h ago"
          likeLabel="Like"
          discussLabel="Discuss"
          moreLabel="More options"
          onLike={() => undefined}
          onDiscuss={() => undefined}
          onMore={onFeedMore}
        />
        <IdeaRow
          id="idea-1"
          title="Summarize weekly notes"
          description="Collect notes across all threads and distill them into clean priorities every Sunday."
          iconPaletteClass="idea-icon-sparkles"
          moreLabel="More options"
          onStart={() => undefined}
          onDiscuss={() => undefined}
          onMore={onIdeaMore}
        />
        <GoalTrackingRow
          id="goal-1"
          kind="tracking"
          status="active"
          title="Run 3 times per week"
          description="Stay consistent"
          checked={false}
          toggleLabel="Toggle goal"
          discussLabel="Discuss"
          moreLabel="More options"
          onToggle={() => undefined}
          onDiscuss={onGoalDiscuss}
          onMore={onGoalMore}
        />
      </div>,
    );

    // FeedPost: 40px avatar, 36px more button, 40px like/discuss targets, authorHandle rendered
    const feedCard = screen.getByTestId("feed-card");
    const avatar = feedCard.firstElementChild as HTMLElement;
    expect(getComputedStyle(avatar).width).toBe("40px");
    expect(getComputedStyle(avatar).height).toBe("40px");

    const feedMore = screen.getByTestId("feed-post-more");
    expect(getComputedStyle(feedMore).width).toBe("36px");
    expect(getComputedStyle(feedMore).height).toBe("36px");

    const feedLike = screen.getByTestId("feed-post-like");
    expect(getComputedStyle(feedLike).width).toBe("40px");
    expect(getComputedStyle(feedLike).height).toBe("40px");

    const feedDiscuss = screen.getByTestId("feed-discuss");
    expect(getComputedStyle(feedDiscuss).height).toBe("40px");

    const handle = screen.getByText("@muse_owner");
    expect(handle.className).toContain("text-caption-2");
    expect(handle.className).toContain("text-text-secondary");

    // IdeaRow: 40px neutral icon circle, line-clamp-4 text-pretty description, IconButton more trigger
    const ideaRow = screen.getByTestId("idea-row");
    const ideaIcon = ideaRow.firstElementChild as HTMLElement;
    expect(getComputedStyle(ideaIcon).width).toBe("40px");
    expect(getComputedStyle(ideaIcon).height).toBe("40px");
    expect(ideaIcon.className).toContain("bg-fill-secondary");
    expect(ideaIcon.className).not.toContain("idea-icon-sparkles");

    const ideaDesc = screen.getByText(/Collect notes across all threads/);
    expect(ideaDesc.className).toContain("line-clamp-4");
    expect(ideaDesc.className).toContain("text-pretty");

    const ideaMore = screen.getByTestId("idea-more");
    expect(getComputedStyle(ideaMore).width).toBe("24px");
    fireEvent.click(ideaMore);
    expect(onIdeaMore).toHaveBeenCalledTimes(1);

    // GoalTrackingRow: IconButton discuss + IconButton more triggers
    const goalDiscuss = screen.getByTestId("goal-discuss");
    expect(goalDiscuss.getAttribute("title")).toBe("Discuss");
    fireEvent.click(goalDiscuss);
    expect(onGoalDiscuss).toHaveBeenCalledTimes(1);

    const goalMore = screen.getByTestId("goal-more");
    expect(getComputedStyle(goalMore).width).toBe("24px");
    fireEvent.click(goalMore);
    expect(onGoalMore).toHaveBeenCalledTimes(1);
  });

  it("AttachmentGallery inherits Muse modal squircle radius without rounded-3xl border override and uses semantic tokens", async () => {
    const attachments: AttachmentDto[] = [
      {
        id: "img-parity-1",
        threadId: "main",
        messageId: 1,
        name: "preview.png",
        workspacePath: "attachments/preview.png",
        mimeType: "image/png",
        size: 1024,
        createdAt: "2026-12-18T10:00:00.000Z",
      },
      {
        id: "vid-parity-1",
        threadId: "main",
        messageId: 1,
        name: "demo.mp4",
        workspacePath: "attachments/demo.mp4",
        mimeType: "video/mp4",
        size: 4096,
        createdAt: "2026-12-18T10:00:00.000Z",
      },
    ];

    render(
      <LocaleProvider>
        <AttachmentGallery attachments={attachments} />
      </LocaleProvider>,
    );

    const caption = screen.getByText("preview.png");
    expect(caption.className).not.toContain("from-black/");
    expect(caption.className).not.toContain("text-white");
    expect(caption.className).not.toContain("bg-black/");

    const video = screen.getByTestId("message-attachment-video");
    expect(video.className).not.toContain("bg-black");

    fireEvent.click(screen.getByTestId("message-attachment-image"));
    const lightbox = await screen.findByTestId("attachment-lightbox");
    const panel = lightbox.querySelector("section") as HTMLElement;
    expect(panel.className).not.toContain("rounded-3xl");
    expect(panel.className).not.toMatch(/(?:^|\s)border(?:\s|$)/);
    expect(Number.parseFloat(getComputedStyle(panel).borderTopLeftRadius)).toBeGreaterThanOrEqual(
      32,
    );
  });

  it("ChatComposer renders rounded-32 and a subtle disabled ArrowUp submit icon when empty (never Mic)", () => {
    const onSubmit = vi.fn();
    const { rerender } = render(
      <ChatComposer
        value=""
        onChange={() => undefined}
        onSubmit={onSubmit}
        placeholder="消息"
        attachLabel="添加附件"
        sendLabel="发送消息"
      />,
    );

    const form = screen.getByTestId("chat-composer-form");
    expect(form.className).toContain("rounded-32");
    expect(form.className).not.toContain("rounded-[32px]");
    expect(getComputedStyle(form).borderTopLeftRadius).toBe("32px");
    expect(Math.round(form.getBoundingClientRect().height)).toBe(58);

    const sendBtn = screen.getByTestId("send-message") as HTMLButtonElement;
    expect(sendBtn.disabled).toBe(true);
    expect(sendBtn.getAttribute("aria-label")).toBe("发送消息");
    expect(sendBtn.querySelector(".lucide-mic")).toBeNull();
    expect(sendBtn.querySelector(".lucide-arrow-up")).toBeTruthy();

    rerender(
      <ChatComposer
        value="你好"
        onChange={() => undefined}
        onSubmit={onSubmit}
        placeholder="消息"
        attachLabel="添加附件"
        sendLabel="发送消息"
      />,
    );

    expect(sendBtn.disabled).toBe(false);
    expect(sendBtn.querySelector(".lucide-arrow-up")).toBeTruthy();
    fireEvent.click(sendBtn);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
