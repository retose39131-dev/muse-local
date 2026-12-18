import { ACTIVE_RUN_STATUSES, type BrowserStateDto, type RunDto } from "@muse/shared";

export interface BrowserPillState {
  visible: boolean;
  takeover: boolean;
  title: string;
  actionTitle: string;
  url: string;
  runId: string | null;
}

const BROWSER_STEP_LABELS: Record<string, string> = {
  browser_navigate: "打开网页",
  browser_read: "读取页面",
  browser_click: "点击页面元素",
  browser_fill: "填写页面内容",
  browser_screenshot: "截取页面截图",
  browser_takeover_sync: "同步页面状态",
};

function activeBrowserStepLabel(run: RunDto | null): string | null {
  if (!run) return null;
  const steps = [...run.steps].reverse();
  for (const step of steps) {
    if (step.kind !== "tool") continue;
    const name = step.toolName ?? "";
    if (!name.startsWith("browser_")) continue;
    return BROWSER_STEP_LABELS[name] ?? "浏览器操作";
  }
  return null;
}

export function browserPillActionLabel(toolName: string | null | undefined): string {
  return BROWSER_STEP_LABELS[toolName ?? ""] ?? "浏览器操作";
}

export function deriveBrowserPillState(input: {
  browser: BrowserStateDto | null;
  run: RunDto | null;
  threadId: string;
  assistantOpen?: boolean;
}): BrowserPillState {
  const { browser, run, threadId } = input;
  const empty: BrowserPillState = {
    visible: false,
    takeover: false,
    title: "浏览器",
    actionTitle: "",
    url: "",
    runId: null,
  };
  if (!browser?.available) return empty;

  const takeoverForThread =
    browser.takeoverLocked &&
    (browser.takeoverThreadId === threadId || browser.takeoverThreadId === null);
  const runForThread =
    run !== null &&
    run.threadId === threadId &&
    ACTIVE_RUN_STATUSES.includes(run.status);
  const browserBelongsToThread =
    browser.activeThreadId === threadId ||
    browser.takeoverThreadId === threadId ||
    browser.tabs.some((tab) => tab.threadId === threadId);

  if (!takeoverForThread && !(runForThread && browserBelongsToThread)) {
    return empty;
  }

  const hasBrowserStep =
    run !== null &&
    run.steps.some(
      (step) =>
        step.kind === "tool" &&
        (step.iconKind === "browser" || (step.toolName ?? "").startsWith("browser_")),
    );
  const hasSession =
    browserBelongsToThread &&
    (browser.tabs.length > 0 ||
      browser.activeThreadId === threadId ||
      hasBrowserStep ||
      takeoverForThread);

  if (!takeoverForThread && !(runForThread && hasSession)) {
    return empty;
  }

  const actionTitle =
    run?.title?.trim() ||
    activeBrowserStepLabel(run) ||
    browser.title?.trim() ||
    (takeoverForThread ? "人工接管中" : "浏览器");

  return {
    visible: true,
    takeover: takeoverForThread,
    title: "浏览器",
    actionTitle,
    url: browser.url,
    runId: run?.id ?? browser.activeRunId ?? browser.takeoverRunId ?? null,
  };
}
