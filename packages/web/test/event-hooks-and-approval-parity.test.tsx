import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApprovalDto, ChatMessageDto, EventHookDto } from "@muse/shared";
import { ApprovalCard } from "../src/components/approval-card";
import { EventHookCard } from "../src/components/event-hooks/event-hook-card";
import { ChatMessageBubble } from "../src/components/views/main-chat/chat-message-bubble";
import { LocaleProvider } from "../src/lib/i18n";

function makeHookApproval(overrides: Partial<ApprovalDto> = {}): ApprovalDto {
  return {
    id: "ap-hook-1",
    runId: null,
    threadId: "main",
    toolCallId: null,
    toolName: "event_hook_fetch",
    actionKind: "http",
    target: "api.bilibili.com",
    method: "GET",
    path: "/x/web-interface/nav",
    params: {
      url: "https://api.bilibili.com/x/web-interface/nav",
      operation: "event_hook",
      policyDomain: "tool.hooks",
    },
    editedParams: null,
    status: "pending",
    decisionKind: "pending",
    decision: "pending",
    decisionScope: "once",
    riskLevel: "normal",
    riskCategory: null,
    canAlwaysAllow: true,
    site: "api.bilibili.com",
    feedback: null,
    remember: false,
    policyId: null,
    policyRevoked: false,
    policyDomain: "tool.hooks",
    sourceKind: "event_hook",
    sourceId: "hook-bili-1",
    sourceName: "Event Hook: bilibili 15049360 Watch",
    humanTitle: "允许 Muse 访问网页来完成这项定时任务？",
    humanDescription:
      "Muse 想要向 api.bilibili.com/x/web-interface/nav 发送 GET 请求。 该请求来自预定任务“Event Hook: bilibili 15049360 Watch”。",
    iconKind: "web",
    createdAt: "2026-05-01T10:00:00.000Z",
    expiresAt: "2026-05-02T10:00:00.000Z",
    decidedAt: null,
    ...overrides,
  };
}

function makeEventHook(overrides: Partial<EventHookDto> = {}): EventHookDto {
  return {
    id: "hook-bili-1",
    name: "bilibili 15049360 Watch",
    url: "https://api.bilibili.com/x/space/wbi/arc/search?mid=15049360",
    method: "GET",
    headerNames: [],
    body: null,
    cronExpression: "*/30 * * * *",
    timezone: "Asia/Shanghai",
    extractMode: "json_items",
    itemsPath: "data.list.vlist",
    idField: "bvid",
    titleField: "title",
    urlField: null,
    urlTemplate: "https://www.bilibili.com/video/{{bvid}}",
    summaryField: null,
    regexMatch: null,
    actionMode: "run",
    instruction: "有新视频通知我",
    threadId: "main",
    seedOnFirstRun: true,
    baselineStatus: "seeded",
    seenCount: 12,
    lastDigest: null,
    lastSnapshot: null,
    enabled: true,
    consecutiveFailures: 0,
    failureThreshold: 5,
    pausedReason: null,
    pendingApprovalId: null,
    triggerCount: 2,
    lastCheckedAt: "2026-05-01T10:00:00.000Z",
    lastTriggeredAt: "2026-05-01T09:30:00.000Z",
    lastRunId: "run-1",
    lastStatus: "no_change",
    lastError: null,
    nextCheckAt: "2026-05-01T10:30:00.000Z",
    createdAt: "2026-05-01T08:00:00.000Z",
    updatedAt: "2026-05-01T10:00:00.000Z",
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
});

describe("ApprovalCard provenance metadata & one-click deny", () => {
  it("renders stacked Host / Method / Path / Policy metadata, Event Hook provenance, and supports one-click deny without mandatory feedback", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const onDecide = vi.fn().mockResolvedValue(true);

    render(
      <LocaleProvider>
        <ApprovalCard
          approval={makeHookApproval()}
          pending={false}
          onDecide={onDecide}
          density="compact"
        />
      </LocaleProvider>,
    );

    expect(screen.getByText("允许 Muse 访问网页来完成这项定时任务？")).toBeTruthy();

    // Expand details to inspect structured Host / Method / Path / Policy metadata
    fireEvent.click(screen.getByTestId("approval-compact-expand"));
    const meta = screen.getByTestId("approval-metadata-rows");
    expect(meta.textContent).toContain("api.bilibili.com");
    expect(meta.textContent).toContain("GET");
    expect(meta.textContent).toContain("/x/web-interface/nav");
    expect(meta.textContent).toContain("tool.hooks");
    expect(screen.getByTestId("approval-source-attribution").textContent).toContain(
      "Event Hook: bilibili 15049360 Watch",
    );

    // Clicking immediate Deny submits { action: "deny" } in one click
    fireEvent.click(screen.getByTestId("approval-deny-now"));
    await waitFor(() =>
      expect(onDecide).toHaveBeenCalledWith("ap-hook-1", { action: "deny" }),
    );
  });

  it("renders quick-reply dashed buttons embedded inside the assistant ChatBubble", () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const onQuickOption = vi.fn();
    const message: ChatMessageDto = {
      id: 42,
      threadId: "main",
      role: "assistant",
      content: "基线还没种上——点下面我立刻再试一轮。",
      status: "complete",
      runId: "run-1",
      inputTokens: 100,
      outputTokens: 50,
      options: [
        {
          label: "现在重试，我盯着批准卡",
          sendText: "现在重试，我盯着批准卡",
        },
      ],
      selectedOption: null,
      selectedOptionAt: null,
      replyToMessageId: null,
      replyTo: null,
      reactions: [],
      createdAt: "2026-05-01T10:00:00.000Z",
      updatedAt: "2026-05-01T10:00:00.000Z",
    };

    render(
      <LocaleProvider>
        <ChatMessageBubble
          message={message}
          groupPosition="single"
          sending={false}
          copied={false}
          highlighted={false}
          showUsage={false}
          onQuickOption={onQuickOption}
          onReply={() => undefined}
          onCopy={() => undefined}
          onToggleReaction={() => undefined}
          onDeleteMessage={() => undefined}
          onJumpToMessage={() => undefined}
        />
      </LocaleProvider>,
    );

    const bubble = screen.getByTestId("chat-bubble");
    const option = within(bubble).getByTestId("quick-option");
    expect(option.textContent).toContain("现在重试，我盯着批准卡");
    fireEvent.click(option);
    expect(onQuickOption).toHaveBeenCalledWith(42, "现在重试，我盯着批准卡");
  });
});

describe("EventHookCard pure presentation component", () => {
  it("renders baseline status, seen cursor count, trigger count, and invokes callbacks without side effects", () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const onCheckNow = vi.fn();
    const onToggleEnabled = vi.fn();
    const onDelete = vi.fn();

    render(
      <LocaleProvider>
        <EventHookCard
          hook={makeEventHook()}
          ownerTimezone="Asia/Shanghai"
          threadLabel="主聊天"
          busy={null}
          onCheckNow={onCheckNow}
          onToggleEnabled={onToggleEnabled}
          onDelete={onDelete}
        />
      </LocaleProvider>,
    );

    const card = screen.getByTestId("event-hook-card");
    expect(card.textContent).toContain("bilibili 15049360 Watch");
    expect(within(card).getByTestId("event-hook-baseline").textContent).toContain(
      "基线已建立",
    );
    expect(card.textContent).toContain("12");

    fireEvent.click(within(card).getByTestId("event-hook-check-now"));
    expect(onCheckNow).toHaveBeenCalledTimes(1);
    fireEvent.click(within(card).getByTestId("event-hook-pause"));
    expect(onToggleEnabled).toHaveBeenCalledTimes(1);
    fireEvent.click(within(card).getByTestId("event-hook-delete"));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});
