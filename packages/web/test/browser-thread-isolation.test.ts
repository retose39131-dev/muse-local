import { describe, expect, it } from "vitest";
import type { BrowserStateDto, ChatMessageDto, RunDto } from "@muse/shared";
import {
  deriveBrowserTaskState,
  findBrowserAnchorMessageId,
  scopeBrowserStateForThread,
} from "../src/lib/browser-activity";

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

function makeToolStep(
  overrides: Partial<NonNullable<RunDto["steps"]>[number]> = {},
): NonNullable<RunDto["steps"]>[number] {
  return {
    id: 10,
    runId: "run-main-2",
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
    expect("anchorRunId" in state).toBe(false);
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
  });

  it("does not show fake Working status or hijack runId when an unrelated Run is active", () => {
    const unrelatedRunning = makeRun({
      id: "run-main-2",
      threadId: "main",
      title: "聊聊今天天气",
      status: "running",
      completedAt: null,
      steps: [
        makeToolStep({
          runId: "run-main-2",
          toolName: "memory_search",
          iconKind: "memory",
        }),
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
    expect(state.actionTitle).toBe("Example Guide");
    expect(state.actionTitle).not.toBe("聊聊今天天气");
  });

  it("excludes browser_deep_research from browser tab steps so it never marks an older tab Working or shows fake unavailable", () => {
    const deepResearchRun = makeRun({
      id: "run-main-2",
      threadId: "main",
      title: "深度调研大模型",
      status: "running",
      completedAt: null,
      steps: [
        makeToolStep({
          runId: "run-main-2",
          toolName: "browser_deep_research",
          iconKind: "browser",
          status: "running",
        }),
      ],
    });

    const withExistingTab = deriveBrowserTaskState({
      browser: makeBrowser(),
      run: deepResearchRun,
      threadId: "main",
    });

    expect(withExistingTab.visible).toBe(true);
    expect(withExistingTab.active).toBe(false);
    expect(withExistingTab.runId).toBe("run-main-1");
    expect(withExistingTab.actionTitle).toBe("Example Guide");

    const whenUnavailable = deriveBrowserTaskState({
      browser: makeBrowser({
        available: false,
        availability: "sandbox_not_configured",
        activeRunId: null,
        activeThreadId: null,
        url: "",
        title: "",
        tabs: [],
      }),
      run: deepResearchRun,
      threadId: "main",
    });

    expect(whenUnavailable.visible).toBe(false);
    expect(whenUnavailable.active).toBe(false);
  });

  it("prevents a later non-tab or failed-tab Run from overwriting run-1's card title or marking run-1 Working", () => {
    const deniedNavigateRunning = makeRun({
      id: "run-main-2",
      threadId: "main",
      title: "尝试打开受限页面",
      status: "running",
      completedAt: null,
      steps: [
        makeToolStep({
          runId: "run-main-2",
          toolName: "browser_navigate",
          iconKind: "browser",
          status: "denied",
          completedAt: NOW,
        }),
      ],
    });

    const runningState = deriveBrowserTaskState({
      browser: makeBrowser(),
      run: deniedNavigateRunning,
      threadId: "main",
    });

    expect(runningState.visible).toBe(true);
    expect(runningState.active).toBe(false);
    expect(runningState.runId).toBe("run-main-1");
    expect(runningState.actionTitle).toBe("Example Guide");

    const completedState = deriveBrowserTaskState({
      browser: makeBrowser(),
      run: { ...deniedNavigateRunning, status: "completed", completedAt: NOW },
      threadId: "main",
    });

    expect(completedState.visible).toBe(true);
    expect(completedState.active).toBe(false);
    expect(completedState.runId).toBe("run-main-1");
    expect(completedState.actionTitle).toBe("Example Guide");
    expect(completedState.actionTitle).not.toBe("尝试打开受限页面");
  });

  it("marks active=true when the active Run has an active browser tab step or owns the open browser tab", () => {
    const activeBrowserRun = makeRun({
      id: "run-main-3",
      status: "running",
      completedAt: null,
      title: "抓取网页摘要",
      steps: [
        makeToolStep({
          id: 11,
          runId: "run-main-3",
          toolName: "browser_navigate",
          iconKind: "browser",
          status: "running",
        }),
      ],
    });

    const withBrowserStep = deriveBrowserTaskState({
      browser: makeBrowser(),
      run: activeBrowserRun,
      threadId: "main",
    });
    expect(withBrowserStep.visible).toBe(true);
    expect(withBrowserStep.active).toBe(true);
    expect(withBrowserStep.runId).toBe("run-main-1");

    const matchingSessionRun = deriveBrowserTaskState({
      browser: makeBrowser(),
      run: makeRun({ id: "run-main-1", status: "running", completedAt: null }),
      threadId: "main",
    });
    expect(matchingSessionRun.visible).toBe(true);
    expect(matchingSessionRun.active).toBe(true);
    expect(matchingSessionRun.runId).toBe("run-main-1");
  });

  it("picks the newest thread tab consistently across deriveBrowserTaskState and scopeBrowserStateForThread", () => {
    const multiTabWithSideActive = makeBrowser({
      activeRunId: "run-side-9",
      activeThreadId: "side-1",
      url: "http://127.0.0.1:4173/blank",
      title: "Side Blank",
      tabs: [
        {
          runId: "run-main-old",
          threadId: "main",
          url: "https://old.example.com",
          title: "Old Page",
        },
        {
          runId: "run-main-new",
          threadId: "main",
          url: "https://new.example.com",
          title: "Newest Page",
        },
        {
          runId: "run-side-9",
          threadId: "side-1",
          url: "http://127.0.0.1:4173/blank",
          title: "Side Blank",
        },
      ],
    });

    const scoped = scopeBrowserStateForThread(multiTabWithSideActive, "main");
    expect(scoped.activeRunId).toBe("run-main-new");
    expect(scoped.url).toBe("https://new.example.com");
    expect(scoped.title).toBe("Newest Page");

    const derived = deriveBrowserTaskState({
      browser: multiTabWithSideActive,
      run: null,
      threadId: "main",
    });
    expect(derived.visible).toBe(true);
    expect(derived.runId).toBe("run-main-new");
    expect(derived.url).toBe("https://new.example.com");
    expect(derived.actionTitle).toBe("Newest Page");
  });

  it("isolates orphaned takeoverThreadId=null to threads that actually own tabs", () => {
    const orphanedTakeover = makeBrowser({
      activeRunId: "run-side-9",
      activeThreadId: "side-1",
      url: "http://127.0.0.1:4173/blank",
      title: "Side Blank",
      takeoverLocked: true,
      takeoverThreadId: null,
      takeoverRunId: null,
      tabs: [
        {
          runId: "run-side-9",
          threadId: "side-1",
          url: "http://127.0.0.1:4173/blank",
          title: "Side Blank",
        },
      ],
    });

    const scopedMain = scopeBrowserStateForThread(orphanedTakeover, "main");
    expect(scopedMain.takeoverLocked).toBe(false);
    expect(scopedMain.takeoverThreadId).toBeNull();
    expect(scopedMain.takeoverRunId).toBeNull();
    expect(scopedMain.tabs).toEqual([]);

    const derivedMain = deriveBrowserTaskState({
      browser: orphanedTakeover,
      run: null,
      threadId: "main",
    });
    expect(derivedMain.visible).toBe(false);
    expect(derivedMain.takeover).toBe(false);

    const scopedSide = scopeBrowserStateForThread(orphanedTakeover, "side-1");
    expect(scopedSide.takeoverLocked).toBe(true);
    const derivedSide = deriveBrowserTaskState({
      browser: orphanedTakeover,
      run: null,
      threadId: "side-1",
    });
    expect(derivedSide.visible).toBe(true);
    expect(derivedSide.takeover).toBe(true);
  });

  it("clears cross-thread tabs and takeover fields when browser is unavailable", () => {
    const unavailableWithNullThread = makeBrowser({
      available: false,
      availability: "browser_error",
      activeRunId: "run-side-9",
      activeThreadId: null,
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

    const scoped = scopeBrowserStateForThread(unavailableWithNullThread, "main");
    expect(scoped.available).toBe(false);
    expect(scoped.activeRunId).toBeNull();
    expect(scoped.activeThreadId).toBeNull();
    expect(scoped.url).toBe("");
    expect(scoped.title).toBe("");
    expect(scoped.takeoverLocked).toBe(false);
    expect(scoped.takeoverThreadId).toBeNull();
    expect(scoped.takeoverRunId).toBeNull();
    expect(scoped.tabs).toEqual([]);

    const unavailableMatchingMain = makeBrowser({
      available: false,
      availability: "browser_error",
      activeRunId: "run-main-1",
      activeThreadId: "main",
      url: "https://docs.example.com/guide",
      title: "Example Guide",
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
    });
    const scopedMain = scopeBrowserStateForThread(unavailableMatchingMain, "main");
    expect(scopedMain.tabs).toEqual([
      {
        runId: "run-main-1",
        threadId: "main",
        url: "https://docs.example.com/guide",
        title: "Example Guide",
      },
    ]);
    expect(scopedMain.takeoverLocked).toBe(false);
    expect(scopedMain.takeoverThreadId).toBeNull();
    expect(scopedMain.takeoverRunId).toBeNull();
  });

  it("finds the last assistant message for runId only when idle and not in takeover", () => {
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
