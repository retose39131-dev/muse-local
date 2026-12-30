import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import type { Page } from "playwright-core";
import type {
  SandboxBrowserScreenshotResult,
  SandboxBrowserSnapshotResult,
  SandboxBrowserTabState,
  SandboxBrowserThumbnailResult,
} from "@muse/shared";
import {
  captureAccessibilitySnapshot,
  maskSensitiveValues,
} from "./a11y.js";
import {
  clampTimeout,
  sanitizeScreenshotPath,
  SandboxBrowserError,
} from "./browser-config.js";

export interface BrowserActionsHost {
  readonly workspaceRoot: string;
  readonly maxTextChars: number;
  readonly maxDownloadBytes?: number;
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

export interface ScreenshotBrowserInput {
  runId: string;
  path?: string;
}

export function timeoutFor(
  host: BrowserActionsHost,
  requested?: number,
): number {
  return clampTimeout(requested, host.defaultTimeoutMs);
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
  return captureBrowserSnapshot(
    host,
    input.runId,
    page,
    response?.status() ?? null,
  );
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
