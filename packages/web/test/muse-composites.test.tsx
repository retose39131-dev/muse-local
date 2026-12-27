import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Clock, Inbox, Pin, Settings } from "lucide-react";
import { AppRail } from "../src/components/common/app-rail";
import { ChatDockPane } from "../src/components/common/chat-dock-pane";
import { ContextPanel } from "../src/components/common/context-panel";
import { EditorToolbar } from "../src/components/common/editor-toolbar";
import { EmailInboxPanel } from "../src/components/common/email-inbox-panel";
import { FeedPost } from "../src/components/common/feed-post";
import { FloatingAssistantAvatar } from "../src/components/common/floating-assistant-avatar";
import { GoalCategoryRow } from "../src/components/common/goal-category-row";
import { GoalCreateDialog } from "../src/components/common/goal-create-dialog";
import { IdeaRow } from "../src/components/common/idea-row";
import { ScheduledTasksDialog } from "../src/components/common/scheduled-tasks-dialog";
import { SettingRow, SettingsGroup } from "../src/components/common/setting-row";
import { SettingsNav } from "../src/components/common/settings-nav";
import { StatusDrawer } from "../src/components/common/status-drawer";
import { TooltipProvider } from "../src/components/ui/tooltip";
import { WorkspaceHeader } from "../src/components/common/workspace-header";

describe("new Muse composite components", () => {
  it("StatusDrawer renders tabs, badge, close and inner content", () => {
    const onClose = vi.fn();
    const onTab = vi.fn();
    render(
      <StatusDrawer
        open
        onClose={onClose}
        ariaLabel="Assistant"
        dataTab={0}
        closeLabel="Close"
        header={<h2>Phoenix</h2>}
        tabs={[
          { id: 0, label: "Activity", icon: Clock, testId: "assistant-tab-0" },
          {
            id: 1,
            label: "Approvals",
            icon: Pin,
            testId: "assistant-tab-1",
            badge: true,
            badgeTestId: "assistant-approval-dot",
          },
        ]}
        activeTab={0}
        onTabChange={onTab}
      >
        Body
      </StatusDrawer>,
    );
    const drawer = screen.getByTestId("assistant-drawer");
    expect(drawer.getAttribute("data-open")).toBe("true");
    expect(drawer.getAttribute("data-tab")).toBe("0");
    expect(screen.getByTestId("assistant-approval-dot")).toBeTruthy();
    fireEvent.click(screen.getByTestId("assistant-tab-1"));
    expect(onTab).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByTestId("assistant-drawer-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ContextPanel exposes collapse, search and close controls", () => {
    const onSearch = vi.fn();
    const onClose = vi.fn();
    render(
      <ContextPanel
        collapsed={false}
        ariaLabel="Side chats"
        searchValue=""
        onSearchChange={onSearch}
        searchPlaceholder="Search"
        searchTestId="side-chat-search"
        onClose={onClose}
      >
        <div>Rows</div>
      </ContextPanel>,
    );
    const aside = screen.getByTestId("sidebar");
    expect(aside.getAttribute("data-collapsed")).toBe("false");
    fireEvent.change(screen.getByTestId("side-chat-search"), {
      target: { value: "Tokyo" },
    });
    expect(onSearch).toHaveBeenCalledWith("Tokyo");
    fireEvent.click(screen.getByTestId("sidebar-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("AppRail renders items, menu trigger and bottom menu actions", () => {
    const onClick = vi.fn();
    const onMenuSelect = vi.fn();
    const onMenuOpenChange = vi.fn();
    render(
      <TooltipProvider>
        <AppRail
          ariaLabel="Workspace"
          profileName="Phoenix"
          avatarSlot={<span>avatar</span>}
          items={[
            { id: "main", label: "Chat", icon: Inbox, testId: "rail-chat", onClick },
          ]}
          menuOpen={false}
          onMenuOpenChange={onMenuOpenChange}
          menuItems={[
            { id: "shortcuts", label: "Shortcuts", icon: Pin, testId: "rail-menu-shortcuts" },
          ]}
          onMenuSelect={onMenuSelect}
          onPreferencesClick={() => undefined}
        />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByTestId("rail-chat"));
    expect(onClick).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("rail-menu"));
    expect(onMenuOpenChange).toHaveBeenCalledWith(true);
  });

  it("ScheduledTasksDialog lists tasks and has a visible X close button", () => {
    const onClose = vi.fn();
    render(
      <ScheduledTasksDialog
        open
        title="预定任务"
        closeLabel="关闭"
        onClose={onClose}
        tasks={[
          { id: "r1", title: "微信 iLink 看门狗", relative: "14分钟后", cadence: "每15分钟" },
        ]}
      />,
    );
    expect(screen.getByTestId("scheduled-tasks-dialog")).toBeTruthy();
    expect(screen.getByText("微信 iLink 看门狗")).toBeTruthy();
    const close = screen.getByTestId("scheduled-tasks-close");
    expect(close.className).not.toContain("sr-only");
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("FeedPost renders cardless article actions and more menu", () => {
    const onLike = vi.fn();
    const onDiscuss = vi.fn();
    const onMore = vi.fn();
    render(
      <FeedPost
        testId="feed-card"
        title="Hermes Agent"
        body="Body"
        timeLabel="10小时前"
        liked={false}
        likeLabel="Like"
        discussLabel="Discuss"
        onLike={onLike}
        onDiscuss={onDiscuss}
        onMore={onMore}
      />,
    );
    expect(screen.getByTestId("feed-card").textContent).toContain("Hermes Agent");
    fireEvent.click(screen.getByRole("button", { name: "Like" }));
    expect(onLike).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("feed-discuss"));
    expect(onDiscuss).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("feed-post-more"));
    expect(onMore).toHaveBeenCalledTimes(1);
  });

  it("IdeaRow starts the idea and opens the anchored menu", () => {
    const onStart = vi.fn();
    const onMore = vi.fn();
    render(
      <IdeaRow
        id="flights"
        title="Track my flights"
        description="Forward emails"
        onStart={onStart}
        onMore={onMore}
      />,
    );
    fireEvent.click(screen.getByTestId("idea-card"));
    expect(onStart).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("idea-more"));
    expect(onMore).toHaveBeenCalledTimes(1);
  });

  it("GoalCategoryRow selects a category", () => {
    const onClick = vi.fn();
    render(
      <GoalCategoryRow category="health" label="健康" icon={Inbox} onClick={onClick} />,
    );
    fireEvent.click(screen.getByTestId("goal-category-health"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("GoalCreateDialog exposes the full form and toggles routine checkbox", () => {
    const onChange = vi.fn();
    const onSubmit = vi.fn((event: { preventDefault: () => void }) =>
      event.preventDefault(),
    );
    const onCancel = vi.fn();
    render(
      <GoalCreateDialog
        open
        form={{
          id: null,
          title: "Run",
          description: "",
          kind: "tracking",
          category: "health",
          checkInCron: "0 9 * * 1",
          routineId: "",
          createRoutine: false,
        }}
        onChange={onChange}
        onSubmit={onSubmit}
        onCancel={onCancel}
        routines={[]}
        busy={false}
        categoryOptions={[{ value: "health", label: "Health" }]}
        labels={{
          title: "创建目标",
          close: "关闭",
          goalTitle: "标题",
          goalTitlePlaceholder: "标题",
          description: "描述",
          descriptionPlaceholder: "描述",
          type: "类型",
          tracking: "追踪",
          longTerm: "长期",
          category: "分类",
          checkInCron: "巡检",
          linkedRoutine: "例程",
          none: "无",
          createRoutine: "同时创建例程",
          submit: "创建",
          cancel: "取消",
        }}
      />,
    );
    expect(screen.getByTestId("goal-create-form")).toBeTruthy();
    fireEvent.change(screen.getByTestId("goal-title-input"), {
      target: { value: "New" },
    });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ title: "New" }),
    );
    fireEvent.click(screen.getByTestId("goal-create-routine"));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ createRoutine: true }),
    );
    fireEvent.submit(screen.getByTestId("goal-create-form"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("goal-cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("ChatDockPane renders docked content and composer only when open", () => {
    const { rerender } = render(
      <ChatDockPane open={false} onClose={() => undefined} title="讨论">
        Content
      </ChatDockPane>,
    );
    expect(screen.queryByTestId("chat-dock-pane")).toBeNull();
    rerender(
      <ChatDockPane
        open
        onClose={() => undefined}
        title="讨论"
        composer={<div>Composer</div>}
      >
        Content
      </ChatDockPane>,
    );
    expect(screen.getByTestId("chat-dock-pane").textContent).toContain("Content");
    expect(screen.getByText("Composer")).toBeTruthy();
  });

  it("EditorToolbar emits formatting commands for all buttons", () => {
    const onCommand = vi.fn();
    render(
      <EditorToolbar
        onCommand={onCommand}
        boldLabel="bold"
        italicLabel="italic"
        ulLabel="ul"
        olLabel="ol"
        quoteLabel="quote"
        codeLabel="code"
        codeBlockLabel="codeBlock"
        hrLabel="hr"
      />,
    );
    for (const id of [
      "bold",
      "italic",
      "h1",
      "h2",
      "h3",
      "ul",
      "ol",
      "quote",
      "code",
      "codeBlock",
      "hr",
    ]) {
      fireEvent.click(screen.getByTestId(`document-toolbar-${id}`));
    }
    expect(onCommand).toHaveBeenCalledTimes(11);
    expect(onCommand).toHaveBeenCalledWith("bold");
    expect(onCommand).toHaveBeenCalledWith("formatBlock", "h1");
    expect(onCommand).toHaveBeenCalledWith("formatBlock", "blockquote");
    expect(onCommand).toHaveBeenCalledWith("inlineCode");
    expect(onCommand).toHaveBeenCalledWith("insertCodeBlock");
    expect(onCommand).toHaveBeenCalledWith("insertHorizontalRule");
  });

  it("EmailInboxPanel renders skeleton rows while loading and items after", () => {
    const { rerender } = render(<EmailInboxPanel title="收件箱" settingsLabel="设置" loading />);
    expect(screen.getByTestId("email-inbox-panel")).toBeTruthy();
    rerender(
      <EmailInboxPanel
        title="收件箱"
        settingsLabel="设置"
        items={[
          {
            id: "m1",
            sender: "Muse",
            subject: "晨报",
            preview: "今日计划",
            time: "08:00",
          },
        ]}
      />,
    );
    expect(screen.getByText("晨报")).toBeTruthy();
  });

  it("SettingsNav switches sections and signs out; SettingRow/SettingsGroup render structure", () => {
    const onSelect = vi.fn();
    const onSignOut = vi.fn();
    render(
      <SettingsNav
        title="Settings"
        items={[{ id: "general", label: "General", icon: Settings }]}
        activeId="general"
        onSelect={onSelect}
        signOutLabel="Sign out"
        onSignOut={onSignOut}
      />,
    );
    fireEvent.click(screen.getByTestId("settings-nav-general"));
    expect(onSelect).toHaveBeenCalledWith("general");
    fireEvent.click(screen.getByTestId("settings-sign-out"));
    expect(onSignOut).toHaveBeenCalledTimes(1);
    render(
      <SettingsGroup label="Group">
        <SettingRow label="Row" description="Desc" />
      </SettingsGroup>,
    );
    expect(screen.getByText("Row")).toBeTruthy();
  });

  it("WorkspaceHeader renders the 34px title and actions", () => {
    render(
      <WorkspaceHeader
        title="Goals"
        subtitle="Sub"
        actions={<button type="button">New</button>}
      />,
    );
    expect(screen.getByRole("heading", { name: "Goals" }).className).toContain("text-page-title");
    expect(screen.getByRole("button", { name: "New" })).toBeTruthy();
  });

  it("FloatingAssistantAvatar exposes open state and name/status pill", () => {
    const onOpen = vi.fn();
    render(
      <FloatingAssistantAvatar
        name="Phoenix"
        statusLabel="Connected"
        avatarSlot={<span>avatar</span>}
        onOpen={onOpen}
        open={false}
        openLabel="Open assistant panel"
      />,
    );
    const button = screen.getByTestId("floating-assistant-avatar");
    expect(button.getAttribute("data-open")).toBe("false");
    expect(button.textContent).toContain("Phoenix");
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
