import type { Page } from "playwright-core";
import type {
  SandboxBrowserSnapshotResult,
  SandboxBrowserTabsResult,
} from "@muse/shared";
import {
  normalizeBrowserRef,
  SandboxBrowserError,
} from "./browser-config.js";
import {
  captureBrowserSnapshot,
  timeoutFor,
  type BrowserActionsHost,
} from "./browser-capture-actions.js";

export {
  captureBrowserSnapshot,
  navigateBrowser,
  readBrowser,
  screenshotBrowser,
  snapshotBrowser,
  thumbnailBrowser,
  type BrowserActionsHost,
  type NavigateBrowserInput,
  type ScreenshotBrowserInput,
} from "./browser-capture-actions.js";

export interface ClickBrowserInput {
  runId: string;
  selector?: string;
  ref?: string;
  timeoutMs?: number;
}

export interface FillBrowserInput {
  runId: string;
  selector?: string;
  ref?: string;
  value: string;
  submit?: boolean;
  timeoutMs?: number;
}

export interface ScrollBrowserInput {
  runId: string;
  deltaX?: number;
  deltaY?: number;
  selector?: string;
  timeoutMs?: number;
}

export interface BackBrowserInput {
  runId: string;
  timeoutMs?: number;
}

export interface WaitBrowserInput {
  runId: string;
  ms?: number;
  selector?: string;
  timeoutMs?: number;
}

export interface KeyboardBrowserInput {
  runId: string;
  key?: string;
  text?: string;
  selector?: string;
  timeoutMs?: number;
}

export interface TabsBrowserInput {
  runId: string;
  action: "list" | "switch" | "close";
  targetRunId?: string;
}

export function resolveTarget(
  page: Page,
  input: { selector?: string; ref?: string },
) {
  if (typeof input.ref === "string" && input.ref.trim().length > 0) {
    return page.locator(`aria-ref=${normalizeBrowserRef(input.ref)}`);
  }
  if (typeof input.selector === "string" && input.selector.trim().length > 0) {
    return page.locator(input.selector).first();
  }
  throw new SandboxBrowserError(
    "INVALID_TARGET",
    "Either selector or ref is required",
    400,
  );
}

export async function clickBrowser(
  host: BrowserActionsHost,
  input: ClickBrowserInput,
): Promise<SandboxBrowserSnapshotResult> {
  const page = await host.ensurePage(input.runId);
  const timeout = timeoutFor(host, input.timeoutMs);
  const target = resolveTarget(page, input);
  await target.click({ timeout });
  await page
    .waitForLoadState("domcontentloaded", {
      timeout: Math.min(timeout, 5_000),
    })
    .catch(() => undefined);
  return captureBrowserSnapshot(host, input.runId, page);
}

export async function fillBrowser(
  host: BrowserActionsHost,
  input: FillBrowserInput,
): Promise<SandboxBrowserSnapshotResult> {
  const page = await host.ensurePage(input.runId);
  const timeout = timeoutFor(host, input.timeoutMs);
  const target = resolveTarget(page, input);
  await target.fill(input.value, { timeout });
  if (input.submit) {
    await target.press("Enter", { timeout });
    await page
      .waitForLoadState("domcontentloaded", {
        timeout: Math.min(timeout, 5_000),
      })
      .catch(() => undefined);
  }
  return captureBrowserSnapshot(host, input.runId, page);
}

export async function scrollBrowser(
  host: BrowserActionsHost,
  input: ScrollBrowserInput,
): Promise<SandboxBrowserSnapshotResult> {
  const page = await host.ensurePage(input.runId);
  const timeout = timeoutFor(host, input.timeoutMs);
  if (input.selector) {
    await page.locator(input.selector).first().scrollIntoViewIfNeeded({ timeout });
  } else {
    await page.mouse.move(400, 400);
    await page.mouse.wheel(input.deltaX ?? 0, input.deltaY ?? 600);
  }
  return captureBrowserSnapshot(host, input.runId, page);
}

export async function backBrowser(
  host: BrowserActionsHost,
  input: BackBrowserInput,
): Promise<SandboxBrowserSnapshotResult> {
  const page = await host.ensurePage(input.runId);
  await page.goBack({
    waitUntil: "domcontentloaded",
    timeout: timeoutFor(host, input.timeoutMs),
  });
  return captureBrowserSnapshot(host, input.runId, page);
}

export async function waitBrowser(
  host: BrowserActionsHost,
  input: WaitBrowserInput,
): Promise<SandboxBrowserSnapshotResult> {
  const page = await host.ensurePage(input.runId);
  const timeout = timeoutFor(host, input.timeoutMs);
  if (input.selector) {
    await page.waitForSelector(input.selector, { timeout });
  } else if (input.ms && input.ms > 0) {
    await page.waitForTimeout(Math.min(input.ms, timeout));
  }
  return captureBrowserSnapshot(host, input.runId, page);
}

export async function keyboardBrowser(
  host: BrowserActionsHost,
  input: KeyboardBrowserInput,
): Promise<SandboxBrowserSnapshotResult> {
  const page = await host.ensurePage(input.runId);
  const timeout = timeoutFor(host, input.timeoutMs);
  if (input.selector) {
    await page.locator(input.selector).first().focus({ timeout }).catch(() => undefined);
    await page.click(input.selector, { timeout }).catch(() => undefined);
  }
  if (input.text) {
    await page.keyboard.type(input.text, { delay: 0 });
  }
  if (input.key) {
    await page.keyboard.press(input.key);
  }
  await page
    .waitForLoadState("domcontentloaded", {
      timeout: Math.min(timeout, 5_000),
    })
    .catch(() => undefined);
  return captureBrowserSnapshot(host, input.runId, page);
}


export async function tabsBrowser(
  host: BrowserActionsHost,
  input: TabsBrowserInput,
): Promise<SandboxBrowserTabsResult> {
  const target = input.targetRunId ?? input.runId;
  if (input.action === "switch") {
    const page = host.getPage(target);
    if (!page || page.isClosed()) {
      throw new SandboxBrowserError(
        "BROWSER_TAB_NOT_FOUND",
        `No open browser tab for Run ${target}`,
        404,
      );
    }
    host.setActiveRun(target);
    return {
      action: input.action,
      activeRunId: target,
      tabs: host.tabStates(),
      snapshot: await captureBrowserSnapshot(host, target, page),
    };
  }
  if (input.action === "close") {
    await host.closePage(target);
    const active = host.activePage();
    const activeRunId = host.getActiveRunId();
    return {
      action: input.action,
      activeRunId,
      tabs: host.tabStates(),
      snapshot:
        active && activeRunId
          ? await captureBrowserSnapshot(host, activeRunId, active)
          : null,
    };
  }
  const page = host.getPage(input.runId);
  return {
    action: "list",
    activeRunId: host.getActiveRunId(),
    tabs: host.tabStates(),
    snapshot:
      page && !page.isClosed()
        ? await captureBrowserSnapshot(host, input.runId, page)
        : null,
  };
}
