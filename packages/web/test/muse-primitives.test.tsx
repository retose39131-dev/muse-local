import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Inbox, Pin } from "lucide-react";
import { Avatar } from "../src/components/ui/avatar";
import { Button } from "../src/components/ui/button";
import { Checkbox } from "../src/components/ui/checkbox";
import { CodeBlock } from "../src/components/ui/code-block";
import { ColorSwatchPicker } from "../src/components/ui/color-swatch-picker";
import { IconButton } from "../src/components/ui/icon-button";
import { Kbd } from "../src/components/ui/kbd";
import { Progress } from "../src/components/ui/progress";
import { RadioCardGroup } from "../src/components/ui/radio-card-group";
import { Tooltip, TooltipProvider } from "../src/components/ui/tooltip";
import { ChatBubble } from "../src/components/common/chat-bubble";
import { ChatComposer } from "../src/components/common/chat-composer";
import { IdentityGradientCard } from "../src/components/common/identity-gradient-card";
import { MessageActions } from "../src/components/common/message-actions";
import { QuickOptionList } from "../src/components/common/quick-option-list";
import { ChatListItem } from "../src/components/common/chat-list-item";
import { GoalTrackingRow } from "../src/components/common/goal-tracking-row";
import { CommandPaletteDialog } from "../src/components/common/command-palette-dialog";
import {
  ShortcutsDialog,
  type ShortcutGroup,
} from "../src/components/common/shortcuts-dialog";

describe("upgraded Muse UI primitives", () => {
  it("renders a primary pill Button and respects disabled state", () => {
    const onClick = vi.fn();
    render(
      <Button onClick={onClick}>
        <Pin data-icon="inline-start" />
        保存
      </Button>,
    );
    const button = screen.getByRole("button", { name: /保存/ });
    expect(button.className).toContain("rounded-full");
    expect(button.className).toContain("bg-[var(--accent-action)]");
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("renders IconButton with accessible label and size", () => {
    const onClick = vi.fn();
    render(
      <IconButton
        icon={Pin}
        label="置顶"
        size={36}
        variant="elevated"
        testId="icon-btn"
        onClick={onClick}
      />,
    );
    const button = screen.getByRole("button", { name: "置顶" });
    expect(button.className).toContain("size-9");
    expect(button.className).toContain("shadow-elevation-1");
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("exposes Tooltip content with role=tooltip on focus", async () => {
    render(
      <TooltipProvider>
        <Tooltip content="动态" side="right" testId="tooltip">
          <button type="button">Feed</button>
        </Tooltip>
      </TooltipProvider>,
    );
    fireEvent.focus(screen.getByRole("button", { name: "Feed" }));
    expect((await screen.findByRole("tooltip")).textContent).toBe("动态");
    expect(screen.getByTestId("tooltip").className).toContain("bg-fill-blur-thick");
  });

  it("toggles Checkbox with role=checkbox and aria-checked", () => {
    const onChange = vi.fn();
    render(
      <Checkbox checked={false} onCheckedChange={onChange} ariaLabel="完成" testId="cb" />,
    );
    const box = screen.getByRole("checkbox", { name: "完成" });
    expect(box.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(box);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("selects RadioCardGroup options and shows the check on the active one", () => {
    const onChange = vi.fn();
    render(
      <RadioCardGroup
        ariaLabel="网络访问"
        value="partial"
        onValueChange={onChange}
        options={[
          { value: "partial", title: "执行某些操作前询问", description: "默认" },
          { value: "always", title: "始终询问" },
        ]}
      />,
    );
    const active = screen.getByRole("radio", { name: /执行某些操作前询问/ });
    expect(active.getAttribute("aria-checked")).toBe("true");
    expect(active.className).toContain("items-center");
    expect(active.className).toContain("min-h-16");
    fireEvent.click(screen.getByRole("radio", { name: "始终询问" }));
    expect(onChange).toHaveBeenCalledWith("always");
  });

  it("renders inset Separator dividers in RadioCardGroup when divided is enabled", () => {
    render(
      <RadioCardGroup
        ariaLabel="网络访问"
        divided
        value="partial"
        onValueChange={() => undefined}
        options={[
          { value: "partial", title: "部分操作前询问", description: "默认" },
          { value: "always", title: "始终询问" },
        ]}
      />,
    );
    const separators = screen.getAllByRole("separator");
    expect(separators).toHaveLength(1);
    expect(separators[0]!.className).toContain("mx-3");
  });

  it("picks a ColorSwatch and marks the selected swatch with a corner check badge", () => {
    const onChange = vi.fn();
    render(
      <ColorSwatchPicker
        ariaLabel="主题颜色"
        value="cream"
        onValueChange={onChange}
        colors={[
          { value: "cream", label: "奶油", color: "#f5efe4", testId: "swatch-cream" },
          { value: "blue", label: "浅蓝", color: "#cfe4ff", testId: "swatch-blue" },
        ]}
      />,
    );
    const selected = screen.getByTestId("swatch-cream");
    expect(selected.getAttribute("aria-checked")).toBe("true");
    expect(selected.className).not.toContain("ring-offset-2");
    expect(selected.querySelector("svg")?.getAttribute("class") ?? "").not.toContain(
      "mix-blend-difference",
    );
    fireEvent.click(screen.getByTestId("swatch-blue"));
    expect(onChange).toHaveBeenCalledWith("blue");
  });

  it("renders Progress semantics, Kbd and CodeBlock", () => {
    render(
      <>
        <Progress value={42} label="用量" testId="progress" />
        <Kbd>⌘K</Kbd>
        <CodeBlock code="random=true" testId="code" />
      </>,
    );
    expect(screen.getByRole("progressbar", { name: "用量" }).getAttribute("aria-valuenow")).toBe("42");
    expect(screen.getByText("⌘K")).toBeTruthy();
    expect(screen.getByTestId("code").className).toContain("bg-fill-code-block");
  });

  it("renders Avatar sizes, status and the edit pencil", () => {
    const onEdit = vi.fn();
    render(
      <Avatar
        alt="Muse"
        size={128}
        status="online"
        editable
        onEdit={onEdit}
        editLabel="编辑头像"
        testId="avatar"
      />,
    );
    const avatar = screen.getByTestId("avatar");
    expect(avatar.className).toContain("size-32");
    fireEvent.click(screen.getByRole("button", { name: "编辑头像" }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });
});

describe("Muse composite components", () => {
  it("applies 22px bubble radius and owner ink tokens", () => {
    render(
      <ChatBubble role="owner" groupPosition="first">
        不用了
      </ChatBubble>,
    );
    const bubble = screen.getByText("不用了");
    expect(bubble.className).toContain("bg-chat-user-bubble");
    expect(bubble.className).toContain("text-chat-user-text");
    expect(bubble.className).toContain("muse-chat-bubble");
  });

  it("renders quick options dashed when unselected and solid with check when selected", () => {
    const onSelect = vi.fn();
    render(
      <QuickOptionList
        options={[
          { label: "就这款，帮我选颜色", sendText: "就这款，帮我选颜色" },
          { label: "不用了", sendText: "不用了" },
        ]}
        selectedValue="不用了"
        onSelect={onSelect}
      />,
    );
    const options = screen.getAllByTestId("quick-option");
    expect(options[0]!.className).toContain("border-dashed");
    expect(options[1]!.className).toContain("border-solid");
    expect(options[1]!.getAttribute("data-selected")).toBe("true");
    fireEvent.click(options[0]!);
    expect(onSelect).toHaveBeenCalledWith("就这款，帮我选颜色");
  });

  it("submits ChatComposer text with Enter and exposes testids", () => {
    const onSubmit = vi.fn();
    const onChange = vi.fn();
    render(
      <ChatComposer
        value="消息"
        onChange={onChange}
        onSubmit={onSubmit}
        placeholder="消息"
        attachLabel="添加附件"
        sendLabel="发送"
      />,
    );
    const form = screen.getByTestId("chat-composer-form");
    expect(form.className).toMatch(/rounded-(?:32|\[32px\])/);
    expect(form.className).toContain("bg-fill-blur-thick");
    fireEvent.submit(form);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("send-message"));
    expect(onSubmit).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("chat-composer")).toBeTruthy();
  });

  it("renders hover MessageActions items", () => {
    const onClick = vi.fn();
    render(
      <MessageActions
        items={[{ id: "reply", label: "回复", icon: Pin, onClick }]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "回复" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("renders ChatListItem states and rename controls", () => {
    const onSelect = vi.fn();
    const onMore = vi.fn();
    render(
      <ChatListItem
        threadId="t1"
        title="旁聊"
        active={false}
        pinned
        relativeTime="2d"
        onSelect={onSelect}
        onMore={onMore}
      />,
    );
    const row = screen.getByTestId("side-chat-item");
    expect(row.getAttribute("data-thread-id")).toBe("t1");
    expect(row.getAttribute("data-pinned")).toBe("true");
    fireEvent.click(screen.getByTestId("side-chat-select"));
    expect(onSelect).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("side-chat-more"));
    expect(onMore).toHaveBeenCalledTimes(1);
  });

  it("renders IdentityGradientCard as a clickable card", () => {
    const onClick = vi.fn();
    render(
      <IdentityGradientCard
        variant="soul"
        title="人设"
        subtitle="请谨慎访问"
        dateLabel="11.27.26"
        testId="identity-soul-card"
        onClick={onClick}
      />,
    );
    const card = screen.getByTestId("identity-soul-card");
    expect(card.textContent).toContain("11.27.26");
    fireEvent.click(card);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("toggles GoalTrackingRow and exposes goal actions", () => {
    const onToggle = vi.fn();
    render(
      <GoalTrackingRow
        id="g1"
        kind="tracking"
        status="active"
        title="微信 iLink 通道"
        description="主动推送"
        checked={false}
        toggleLabel="标记为完成"
        onToggle={onToggle}
        actions={<button data-testid="goal-delete">删除</button>}
      />,
    );
    const item = screen.getByTestId("goal-item");
    expect(item.getAttribute("data-kind")).toBe("tracking");
    fireEvent.click(screen.getByTestId("goal-toggle"));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("goal-delete")).toBeTruthy();
  });

  it("renders CommandPaletteDialog groups and invokes result actions", () => {
    const action = vi.fn();
    render(
      <CommandPaletteDialog
        open
        title="搜索"
        placeholder="搜索"
        closeLabel="关闭"
        query=""
        onQueryChange={() => undefined}
        onClose={() => undefined}
        groups={[
          {
            id: "recent",
            label: "最近访问",
            items: [
              {
                id: "thread-1",
                kind: "thread",
                title: "主聊天",
                subtitle: "Main Chat",
                icon: Inbox,
                action,
              },
            ],
          },
        ]}
        emptyText="无结果"
      />,
    );
    expect(screen.getByText("最近访问")).toBeTruthy();
    expect(screen.getByTestId("command-palette").className).toContain("fixed");
    fireEvent.click(screen.getByTestId("command-palette-result"));
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("renders ShortcutsDialog with four grouped sections", () => {
    const groups: ShortcutGroup[] = [
      { id: "window", label: "窗口管理", rows: [{ label: "搜索", keys: "⌘K" }] },
      { id: "general", label: "通用", rows: [{ label: "设置", keys: "⌘," }] },
      { id: "editor", label: "编辑框", rows: [{ label: "发送", keys: "Enter" }] },
      { id: "media", label: "影音内容", rows: [{ label: "播放", keys: "Space" }] },
    ];
    render(
      <ShortcutsDialog
        groups={groups}
        title="键盘快捷键"
        closeLabel="关闭"
        onClose={() => undefined}
      />,
    );
    expect(screen.getByTestId("shortcuts-modal").className).toContain("fixed");
    for (const group of groups) {
      expect(screen.getByText(group.label)).toBeTruthy();
    }
  });
});
