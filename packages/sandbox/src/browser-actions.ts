import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import type { Page } from "playwright-core";
import type {
  SandboxBrowserScreenshotResult,
  SandboxBrowserSnapshotResult,
  SandboxBrowserTabState,
  SandboxBrowserTabsResult,
  SandboxBrowserThumbnailResult,
} from "@muse/shared";
import {
  captureAccessibilitySnapshot,
  maskSensitiveValues,
} from "./a11y.js";
import {
  clampTimeout,
  normalizeBrowserRef,
  sanitizeScreenshotPath,
  SandboxBrowserError,
} from "./browser-config.js";

export interface BrowserActionsHost {
  readonly workspaceRoot: string;
  readonly maxTextChars: number;
  readonly defaultTimeoutMs: number;
  ensurePage(runId: string): Promise<Page>;
  rememberTitle(runId: string, title: string): void;
  findPage(runId?: string): { page: Page; runId: string } | null;
  getPage(runId: string): Page | null;
  setActiveRun(runId: string): void;
  getActiveRunId(): string | null;
  activePage(): Page | null;
  closePage(runId: string): Promise<boolean>;
  tabStates(): SandboxBrowserTabState[];
}

export interface NavigateBrowserInput {
  runId: string;
  url: string;
  waitUntil?: "load" | "domcontentloaded" | "networkidle";
  timeoutMs?: number;
}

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

export interface ScreenshotBrowserInput {
  runId: string;
  path?: string;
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

function timeoutFor(host: BrowserActionsHost, requested?: number): number {
  return clampTimeout(requested, host.defaultTimeoutMs);
}

function resolveTarget(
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

export async function captureBrowserSnapshot(
  host: BrowserActionsHost,
  runId: string,
  page: Page,
  status: number | null = null,
): Promise<SandboxBrowserSnapshotResult> {
  let title = "";
  try {
    title = await page.title();
  } catch {
    title = "";
  }
  const maxChars = host.maxTextChars;
  const { snapshot: accessibility, sensitiveValues } =
    await captureAccessibilitySnapshot(page, { maxChars });
  let text = "";
  try {
    text = (await page.locator("body").innerText({ timeout: 2_000 })).trim();
  } catch {
    text = "";
  }
  text = maskSensitiveValues(text, sensitiveValues);
  host.rememberTitle(runId, title);
  if (text.length > maxChars) {
    text = `${text.slice(0, maxChars)}\n…[page text truncated]`;
  }
  return {
    runId,
    url: page.url(),
    title,
    text,
    status,
    accessibility,
  };
}

export async function snapshotBrowser(
  host: BrowserActionsHost,
  runId: string,
): Promise<SandboxBrowserSnapshotResult> {
  const page = await host.ensurePage(runId);
  return captureBrowserSnapshot(host, runId, page);
}

export function readBrowser(
  host: BrowserActionsHost,
  runId: string,
): Promise<SandboxBrowserSnapshotResult> {
  return snapshotBrowser(host, runId);
}

export async function navigateBrowser(
  host: BrowserActionsHost,
  input: NavigateBrowserInput,
): Promise<SandboxBrowserSnapshotResult> {
  const page = await host.ensurePage(input.runId);
  const response = await page.goto(input.url, {
    waitUntil: input.waitUntil ?? "domcontentloaded",
    timeout: timeoutFor(host, input.timeoutMs),
  });
  return captureBrowserSnapshot(host, input.runId, page, response?.status() ?? null);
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

export async function screenshotBrowser(
  host: BrowserActionsHost,
  input: ScreenshotBrowserInput,
): Promise<SandboxBrowserScreenshotResult> {
  const page = await host.ensurePage(input.runId);
  const relative = sanitizeScreenshotPath(input.path, input.runId);
  const workspaceRoot = path.resolve(host.workspaceRoot);
  const absolute = path.resolve(workspaceRoot, relative);
  if (
    absolute !== workspaceRoot &&
    !absolute.startsWith(`${workspaceRoot}${path.sep}`)
  ) {
    throw new SandboxBrowserError(
      "PATH_ESCAPE",
      "Screenshot path escapes the Sandbox workspace",
      403,
    );
  }
  await mkdir(path.dirname(absolute), { recursive: true });
  await page.screenshot({ path: absolute, fullPage: false });
  const info = await stat(absolute);
  const snapshot = await captureBrowserSnapshot(host, input.runId, page);
  return {
    path: relative,
    mimeType: "image/png",
    bytes: info.size,
    url: snapshot.url,
    title: snapshot.title,
  };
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

export async function thumbnailBrowser(
  host: BrowserActionsHost,
  input: { runId?: string } = {},
): Promise<SandboxBrowserThumbnailResult> {
  const target = host.findPage(input.runId);
  if (!target) {
    throw new SandboxBrowserError(
      "BROWSER_NOT_RUNNING",
      "No active Sandbox browser page to capture a thumbnail from",
      409,
    );
  }
  const title = await target.page.title().catch(() => "");
  const buffer = await target.page.screenshot({
    type: "jpeg",
    quality: 45,
    fullPage: false,
  });
  return {
    runId: target.runId,
    url: target.page.url(),
    title,
    mimeType: "image/jpeg",
    base64: buffer.toString("base64"),
  };
}
