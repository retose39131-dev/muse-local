import {
  ACTIVE_RUN_STATUSES,
  type BrowserAvailability,
  type BrowserStateDto,
  type RunDto,
  type RunStepStatus,
} from "@muse/shared";

export interface BrowserTaskState {
  visible: boolean;
  active: boolean;
  takeover: boolean;
  title: string;
  actionTitle: string;
  url: string;
  runId: string | null;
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

const ACTIVE_BROWSER_STEP_STATUSES = new Set<RunStepStatus>([
  "running",
  "waiting_approval",
  "waiting_takeover",
]);

export function isBrowserTabTool(name: string | null | undefined): boolean {
  const normalized = name?.trim() ?? "";
  return (
    normalized.startsWith("browser_") && normalized !== "browser_deep_research"
  );
}

function isBrowserTabStep(step: {
  kind: string;
  toolName?: string | null;
  iconKind?: string | null;
}): boolean {
  if (step.kind !== "tool") return false;
  const toolName = step.toolName?.trim();
  if (toolName) return isBrowserTabTool(toolName);
  return step.iconKind === "browser";
}

function activeBrowserStepLabel(run: RunDto | null): string | null {
  if (!run) return null;
  const steps = [...(run.steps ?? [])].reverse();
  for (const step of steps) {
    if (step.kind !== "tool") continue;
    const name = step.toolName?.trim() ?? "";
    if (!isBrowserTabTool(name)) continue;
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
  const threadTabs = (browser.tabs ?? []).filter(
    (tab) => tab.threadId === threadId,
  );
  const activeMatchesThread = browser.activeThreadId === threadId;

  if (!browserIsAvailable(browser)) {
    return {
      ...browser,
      activeRunId: activeMatchesThread ? (browser.activeRunId ?? null) : null,
      activeThreadId: activeMatchesThread ? threadId : null,
      url: activeMatchesThread ? (browser.url ?? "") : "",
      title: activeMatchesThread ? (browser.title ?? "") : "",
      takeoverLocked: false,
      takeoverThreadId: null,
      takeoverRunId: null,
      tabs: threadTabs,
    };
  }

  const takeoverForThread =
    Boolean(browser.takeoverLocked) &&
    (browser.takeoverThreadId === threadId ||
      (browser.takeoverThreadId === null && threadTabs.length > 0));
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
    unavailable: false,
    availability,
    detail,
    host: "",
  };

  const runForThread = run !== null && run.threadId === threadId ? run : null;
  const runIsActive =
    runForThread !== null &&
    ACTIVE_RUN_STATUSES.includes(runForThread.status);
  const steps = runForThread?.steps ?? [];
  const hasBrowserStep = steps.some(isBrowserTabStep);
  const hasActiveBrowserStep = steps.some(
    (step) =>
      isBrowserTabStep(step) && ACTIVE_BROWSER_STEP_STATUSES.has(step.status),
  );

  if (!browser) return empty;
  const scoped = scopeBrowserStateForThread(browser, threadId);

  if (!browserIsAvailable(scoped)) {
    if (runIsActive && hasBrowserStep) {
      const url = scoped.url;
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
        unavailable: true,
        availability: availability ?? "browser_error",
        detail,
        host: browserHost(url),
      };
    }
    return empty;
  }

  const threadTabs = scoped.tabs;
  const takeoverForThread = Boolean(scoped.takeoverLocked);
  const activeMatchesThread = scoped.activeThreadId === threadId;
  const threadTab =
    (scoped.activeRunId
      ? threadTabs.find((tab) => tab.runId === scoped.activeRunId)
      : undefined) ??
    (scoped.takeoverRunId
      ? threadTabs.find((tab) => tab.runId === scoped.takeoverRunId)
      : undefined) ??
    threadTabs[threadTabs.length - 1];
  const hasSession =
    activeMatchesThread || takeoverForThread || threadTab !== undefined;

  if (!hasSession) return empty;

  const url = scoped.url || threadTab?.url || "";
  const tabTitle = scoped.title || threadTab?.title || "";
  const sessionRunId =
    scoped.activeRunId ??
    threadTab?.runId ??
    (takeoverForThread ? scoped.takeoverRunId : null);
  const browserActive =
    runIsActive &&
    (sessionRunId !== null
      ? runForThread.id === sessionRunId || hasActiveBrowserStep
      : hasBrowserStep);
  const runId =
    sessionRunId ?? (runIsActive && hasBrowserStep ? runForThread.id : null);
  const runMatchesSession =
    runForThread !== null &&
    (sessionRunId !== null
      ? runForThread.id === sessionRunId
      : hasBrowserStep);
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
    runId,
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
  task: Pick<BrowserTaskState, "visible" | "active" | "takeover" | "runId">,
): number | null {
  if (!task.visible || task.active || task.takeover) return null;
  if (!task.runId) return null;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (
      message &&
      message.role === "assistant" &&
      message.runId === task.runId &&
      !(message.status === "failed" && message.content === "")
    ) {
      return message.id;
    }
  }
  return null;
}
