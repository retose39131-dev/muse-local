import {
  ACTIVE_RUN_STATUSES,
  type BrowserAvailability,
  type BrowserStateDto,
  type RunDto,
} from "@muse/shared";

export interface BrowserTaskState {
  visible: boolean;
  active: boolean;
  takeover: boolean;
  title: string;
  actionTitle: string;
  url: string;
  runId: string | null;
  anchorRunId: string | null;
  unavailable: boolean;
  availability: BrowserAvailability | undefined;
  detail: string;
  host: string;
}

const BROWSER_STEP_LABELS: Record<string, string> = {
  browser_navigate: "打开网页",
  browser_read: "读取页面",
  browser_snapshot: "读取页面快照",
  browser_click: "点击页面元素",
  browser_fill: "填写页面内容",
  browser_screenshot: "截取页面截图",
  browser_takeover_sync: "同步页面状态",
};

function activeBrowserStepLabel(run: RunDto | null): string | null {
  if (!run) return null;
  const steps = [...(run.steps ?? [])].reverse();
  for (const step of steps) {
    if (step.kind !== "tool") continue;
    const name = step.toolName ?? "";
    if (!name.startsWith("browser_")) continue;
    return BROWSER_STEP_LABELS[name] ?? "浏览器操作";
  }
  return null;
}

export function browserAvailability(
  browser: BrowserStateDto | null | undefined,
): BrowserAvailability | undefined {
  if (!browser) return undefined;
  if (browser.availability) return browser.availability;
  return browser.available ? "ready" : "browser_error";
}

export function browserIsAvailable(
  browser: BrowserStateDto | null | undefined,
): boolean {
  if (!browser?.available) return false;
  const availability = browserAvailability(browser);
  return !availability || availability === "ready";
}

export function browserHost(url: string | null | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

export function browserAvailabilityReason(
  availability: BrowserAvailability | undefined,
): string {
  switch (availability) {
    case "sandbox_not_configured":
      return "Sandbox browser is not configured. Start the Sandbox or set MUSE_SANDBOX_URL.";
    case "sandbox_unreachable":
      return "Sandbox is not running or unreachable.";
    case "browser_unsupported":
      return "This Sandbox does not support the browser.";
    case "browser_error":
    case "ready":
    case undefined:
      return "The browser is unavailable right now.";
  }
}

export function scopeBrowserStateForThread(
  browser: BrowserStateDto,
  threadId: string,
): BrowserStateDto {
  if (!browserIsAvailable(browser)) {
    if (browser.activeThreadId && browser.activeThreadId !== threadId) {
      return {
        ...browser,
        activeRunId: null,
        activeThreadId: null,
        url: "",
        title: "",
        takeoverLocked: false,
        takeoverThreadId: null,
        takeoverRunId: null,
        tabs: [],
      };
    }
    return browser;
  }

  const threadTabs = (browser.tabs ?? []).filter(
    (tab) => tab.threadId === threadId,
  );
  const takeoverForThread =
    Boolean(browser.takeoverLocked) &&
    (browser.takeoverThreadId === threadId || browser.takeoverThreadId === null);
  const takeoverRunBelongsToOtherThread =
    browser.takeoverRunId !== null &&
    (browser.tabs ?? []).some(
      (tab) =>
        tab.runId === browser.takeoverRunId &&
        tab.threadId !== null &&
        tab.threadId !== threadId,
    );
  const scopedTakeoverRunId =
    takeoverForThread && !takeoverRunBelongsToOtherThread
      ? browser.takeoverRunId
      : null;
  const scopedTakeoverThreadId = takeoverForThread
    ? browser.takeoverThreadId
    : null;
  const activeMatchesThread = browser.activeThreadId === threadId;
  const fallbackTab =
    (scopedTakeoverRunId
      ? threadTabs.find((tab) => tab.runId === scopedTakeoverRunId)
      : undefined) ?? threadTabs[threadTabs.length - 1];

  return {
    ...browser,
    activeRunId: activeMatchesThread
      ? browser.activeRunId
      : (fallbackTab?.runId ?? null),
    activeThreadId: activeMatchesThread
      ? threadId
      : fallbackTab
        ? threadId
        : null,
    url: activeMatchesThread ? browser.url : (fallbackTab?.url ?? ""),
    title: activeMatchesThread ? browser.title : (fallbackTab?.title ?? ""),
    takeoverLocked: takeoverForThread,
    takeoverThreadId: scopedTakeoverThreadId,
    takeoverRunId: scopedTakeoverRunId,
    tabs: threadTabs,
  };
}

export function deriveBrowserTaskState(input: {
  browser: BrowserStateDto | null;
  run: RunDto | null;
  threadId: string;
  assistantOpen?: boolean;
}): BrowserTaskState {
  const { browser, run, threadId } = input;
  const availability = browserAvailability(browser);
  const detail = browser?.detail ?? "";
  const empty: BrowserTaskState = {
    visible: false,
    active: false,
    takeover: false,
    title: "浏览器",
    actionTitle: "",
    url: "",
    runId: null,
    anchorRunId: null,
    unavailable: false,
    availability,
    detail,
    host: "",
  };

  const runForThread = run !== null && run.threadId === threadId ? run : null;
  const runIsActive =
    runForThread !== null &&
    ACTIVE_RUN_STATUSES.includes(runForThread.status);
  const hasBrowserStep =
    runForThread !== null &&
    (runForThread.steps ?? []).some(
      (step) =>
        step.kind === "tool" &&
        (step.iconKind === "browser" ||
          (step.toolName ?? "").startsWith("browser_")),
    );

  const browserAvailable = browserIsAvailable(browser);
  if (!browserAvailable) {
    if (!browser) return empty;
    if (runIsActive && hasBrowserStep) {
      const url =
        browser.activeThreadId === threadId ? (browser.url ?? "") : "";
      const runId = runForThread?.id ?? null;
      return {
        visible: true,
        active: true,
        takeover: false,
        title: "浏览器",
        actionTitle:
          runForThread?.title?.trim() ||
          activeBrowserStepLabel(runForThread) ||
          "浏览器不可用",
        url,
        runId,
        anchorRunId: runId,
        unavailable: true,
        availability: availability ?? "browser_error",
        detail,
        host: browserHost(url),
      };
    }
    return empty;
  }

  const takeoverForThread =
    Boolean(browser?.takeoverLocked) &&
    (browser?.takeoverThreadId === threadId ||
      browser?.takeoverThreadId === null);
  const tabs = browser?.tabs ?? [];
  const threadTab =
    tabs.find(
      (tab) => tab.threadId === threadId && tab.runId === browser?.activeRunId,
    ) ?? tabs.find((tab) => tab.threadId === threadId);
  const activeMatchesThread = browser?.activeThreadId === threadId;
  const hasSession =
    browser != null &&
    (activeMatchesThread || takeoverForThread || threadTab !== undefined);

  if (!hasSession) return empty;

  const url = activeMatchesThread
    ? browser.url || threadTab?.url || ""
    : threadTab?.url || "";
  const tabTitle =
    (activeMatchesThread ? browser.title : "") || threadTab?.title || "";
  const sessionRunId =
    (activeMatchesThread ? browser.activeRunId : null) ??
    threadTab?.runId ??
    (takeoverForThread ? browser.takeoverRunId : null);
  const browserActive =
    runIsActive &&
    (hasBrowserStep ||
      (sessionRunId !== null && runForThread?.id === sessionRunId));
  const anchorRunId =
    sessionRunId ?? (runIsActive && hasBrowserStep ? runForThread.id : null);
  const runMatchesSession =
    runForThread !== null &&
    (hasBrowserStep ||
      (sessionRunId !== null && runForThread.id === sessionRunId) ||
      (sessionRunId === null && takeoverForThread));
  const actionTitle =
    (runMatchesSession
      ? runForThread.title?.trim() || activeBrowserStepLabel(runForThread)
      : "") ||
    (takeoverForThread ? "人工接管中" : tabTitle || browserHost(url) || "浏览器");

  return {
    visible: true,
    active: browserActive,
    takeover: takeoverForThread,
    title: "浏览器",
    actionTitle,
    url,
    runId: anchorRunId,
    anchorRunId,
    unavailable: false,
    availability: "ready",
    detail,
    host: browserHost(url),
  };
}

export function findBrowserAnchorMessageId(
  messages: ReadonlyArray<{
    id: number;
    role: string;
    runId: string | null;
    status?: string;
    content?: string;
  }>,
  task: Pick<
    BrowserTaskState,
    "visible" | "active" | "takeover" | "anchorRunId" | "runId"
  >,
): number | null {
  if (!task.visible || task.active || task.takeover) return null;
  const targetRunId = task.anchorRunId ?? task.runId;
  if (!targetRunId) return null;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (
      message &&
      message.role === "assistant" &&
      message.runId === targetRunId &&
      !(message.status === "failed" && message.content === "")
    ) {
      return message.id;
    }
  }
  return null;
}
