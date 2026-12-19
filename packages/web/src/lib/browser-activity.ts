import {
  ACTIVE_RUN_STATUSES,
  type BrowserAvailability,
  type BrowserStateDto,
  type RunDto,
} from "@muse/shared";

export interface BrowserTaskState {
  visible: boolean;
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

  const runForThread =
    run !== null &&
    run.threadId === threadId &&
    ACTIVE_RUN_STATUSES.includes(run.status);
  const hasBrowserStep =
    run !== null &&
    (run.steps ?? []).some(
      (step) =>
        step.kind === "tool" &&
        (step.iconKind === "browser" ||
          (step.toolName ?? "").startsWith("browser_")),
    );

  const browserAvailable = browserIsAvailable(browser);
  if (!browserAvailable) {
    if (!browser) return empty;
    if (runForThread && hasBrowserStep) {
      const url = browser.url ?? "";
      return {
        visible: true,
        takeover: false,
        title: "浏览器",
        actionTitle:
          run?.title?.trim() ||
          activeBrowserStepLabel(run) ||
          "浏览器不可用",
        url,
        runId: run?.id ?? null,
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
  const browserBelongsToThread =
    browser != null &&
    (browser.activeThreadId === threadId ||
      browser.takeoverThreadId === threadId ||
      tabs.some((tab) => tab.threadId === threadId));

  if (!takeoverForThread && !(runForThread && browserBelongsToThread)) {
    return empty;
  }

  const hasSession =
    browserBelongsToThread &&
    (tabs.length > 0 ||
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
  const url =
    browser.url ||
    tabs.find((tab) => tab.threadId === threadId)?.url ||
    "";

  return {
    visible: true,
    takeover: takeoverForThread,
    title: "浏览器",
    actionTitle,
    url,
    runId: run?.id ?? browser.activeRunId ?? browser.takeoverRunId ?? null,
    unavailable: false,
    availability: "ready",
    detail,
    host: browserHost(url),
  };
}
