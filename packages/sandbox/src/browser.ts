import { constants as fsConstants } from "node:fs";
import { access, mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import {
  chromium,
  type BrowserContext,
  type Page,
} from "playwright-core";
import {
  normalizeBrowserRef as normalizeSharedBrowserRef,
  SANDBOX_DEFAULT_BROWSER_IDLE_TIMEOUT_MS,
  SANDBOX_DEFAULT_BROWSER_TIMEOUT_MS,
  type SandboxBrowserClearCookiesResult,
  type SandboxBrowserCloseTabResult,
  type SandboxBrowserScreenshotResult,
  type SandboxBrowserSnapshotResult,
  type SandboxBrowserStateResult,
  type SandboxBrowserTabState,
  type SandboxBrowserTabsResult,
  type SandboxBrowserTakeoverLockResult,
  type SandboxBrowserTakeoverReleaseResult,
  type SandboxBrowserThumbnailResult,
} from "@muse/shared";
import {
  captureAccessibilitySnapshot,
  maskSensitiveValues,
} from "./a11y.js";

export class SandboxBrowserError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "SandboxBrowserError";
    this.code = code;
    this.status = status;
  }
}

export interface SandboxBrowserOptions {
  profileDir: string;
  workspaceRoot: string;
  executablePath?: string;
  headless?: boolean;
  proxyServer?: string | null;
  proxyBypassList?: string;
  ignoreHttpsErrors?: boolean;
  maxTextChars?: number;
  defaultTimeoutMs?: number;
  viewportWidth?: number;
  viewportHeight?: number;
  /** Idle timeout before the Browser Session self-destructs; 0 disables it. */
  idleTimeoutMs?: number;
}

const CHROMIUM_CANDIDATES = [
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

async function fileExists(target: string): Promise<boolean> {
  try {
    await access(target, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function findChromiumExecutable(explicit?: string): Promise<string> {
  if (explicit && explicit.trim()) {
    const resolved = explicit.trim();
    if (await fileExists(resolved)) return resolved;
    throw new SandboxBrowserError(
      "BROWSER_EXECUTABLE_NOT_FOUND",
      `Configured Chromium executable is not available: ${resolved}`,
      500,
    );
  }
  for (const candidate of CHROMIUM_CANDIDATES) {
    if (await fileExists(candidate)) return candidate;
  }
  throw new SandboxBrowserError(
    "BROWSER_EXECUTABLE_NOT_FOUND",
    "No Chromium executable was found in the Sandbox. Install Chromium or set MUSE_CHROMIUM_BIN.",
    500,
  );
}

function envFlag(raw: string | undefined): boolean | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  return raw.trim() === "1" || raw.trim().toLowerCase() === "true";
}

function parsePositiveInt(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

function parseNonNegativeInt(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : undefined;
}

function proxyFromEnvironment(): string | null {
  const raw =
    process.env.HTTPS_PROXY ??
    process.env.https_proxy ??
    process.env.HTTP_PROXY ??
    process.env.http_proxy;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

export function defaultBrowserOptions(
  workspaceRoot: string,
  profileDir?: string,
): SandboxBrowserOptions {
  const resolvedWorkspace = path.resolve(workspaceRoot);
  const defaultProfile =
    profileDir ??
    process.env.MUSE_SANDBOX_BROWSER_PROFILE?.trim() ??
    path.join(path.dirname(resolvedWorkspace), "browser-profile");
  const headlessFlag = envFlag(process.env.MUSE_SANDBOX_BROWSER_HEADLESS);
  const ignoreHttpsFlag = envFlag(process.env.MUSE_BROWSER_IGNORE_HTTPS_ERRORS);
  return {
    profileDir: path.resolve(defaultProfile),
    workspaceRoot: resolvedWorkspace,
    executablePath: process.env.MUSE_CHROMIUM_BIN?.trim() || undefined,
    headless: headlessFlag ?? !process.env.DISPLAY,
    proxyServer: process.env.MUSE_BROWSER_PROXY?.trim() || proxyFromEnvironment(),
    proxyBypassList:
      process.env.MUSE_BROWSER_PROXY_BYPASS?.trim() || "<-loopback>",
    ignoreHttpsErrors: ignoreHttpsFlag ?? false,
    maxTextChars: parsePositiveInt(process.env.MUSE_BROWSER_MAX_TEXT_CHARS),
    defaultTimeoutMs: parsePositiveInt(
      process.env.MUSE_BROWSER_DEFAULT_TIMEOUT_MS,
    ),
    viewportWidth: parsePositiveInt(process.env.MUSE_BROWSER_VIEWPORT_WIDTH),
    viewportHeight: parsePositiveInt(process.env.MUSE_BROWSER_VIEWPORT_HEIGHT),
    idleTimeoutMs: parseNonNegativeInt(
      process.env.MUSE_SANDBOX_BROWSER_IDLE_TIMEOUT_MS,
    ),
  };
}

function clampTimeout(requested: number | undefined, fallback: number): number {
  const value = requested ?? fallback;
  return Math.min(60_000, Math.max(1_000, Math.floor(value)));
}

export function normalizeBrowserRef(raw: string): string {
  try {
    return normalizeSharedBrowserRef(raw);
  } catch {
    throw new SandboxBrowserError(
      "BROWSER_REF_INVALID",
      `Invalid browser element ref: ${raw}`,
      400,
    );
  }
}

function sanitizeScreenshotPath(input: string | undefined, runId: string): string {
  const fallback = `screenshots/browser-${runId.replace(/[^a-zA-Z0-9._-]+/g, "_")}-${Date.now()}.png`;
  if (!input || !input.trim()) return fallback;
  const raw = input.trim().replace(/\\/g, "/");
  if (path.isAbsolute(raw) || raw.split("/").includes("..")) {
    throw new SandboxBrowserError(
      "PATH_ESCAPE",
      "Screenshot path must be relative to the Sandbox workspace",
      403,
    );
  }
  const normalized = path.posix.normalize(raw);
  if (normalized === "." || normalized.startsWith("../")) {
    throw new SandboxBrowserError(
      "PATH_ESCAPE",
      "Screenshot path escapes the Sandbox workspace",
      403,
    );
  }
  return normalized.endsWith(".png") ? normalized : `${normalized}.png`;
}

export class SandboxBrowser {
  private readonly options: SandboxBrowserOptions;
  private readonly executablePath: string | null;
  private context: BrowserContext | null = null;
  private seedPage: Page | null = null;
  private readonly pages = new Map<string, Page>();
  private readonly lastTitles = new Map<string, string>();
  private lastActiveRunId: string | null = null;
  private takeoverLocked = false;
  private queue: Promise<void> = Promise.resolve();
  private starting: Promise<void> | null = null;
  private closing = false;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private idleGeneration = 0;

  constructor(options: SandboxBrowserOptions) {
    this.options = options;
    this.executablePath = options.executablePath ?? null;
  }

  private timeoutMs(requested?: number): number {
    return clampTimeout(
      requested,
      this.options.defaultTimeoutMs ?? SANDBOX_DEFAULT_BROWSER_TIMEOUT_MS,
    );
  }

  private async withLock<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.queue;
    let release!: () => void;
    this.queue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }

  private idleTimeoutValue(): number {
    return this.options.idleTimeoutMs ?? SANDBOX_DEFAULT_BROWSER_IDLE_TIMEOUT_MS;
  }

  private clearIdleTimer(): void {
    this.idleGeneration += 1;
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private scheduleIdleTimer(): void {
    this.clearIdleTimer();
    const timeoutMs = this.idleTimeoutValue();
    if (timeoutMs <= 0) return;
    if (!this.context || this.takeoverLocked || this.closing) return;
    const generation = this.idleGeneration;
    const timer = setTimeout(() => {
      if (generation !== this.idleGeneration) return;
      this.idleTimer = null;
      void this.destroyIdleSession(generation);
    }, timeoutMs);
    (timer as { unref?: () => void }).unref?.();
    this.idleTimer = timer;
  }

  /**
   * Runs a real browser operation while keeping the idle timer paused until
   * the operation settles. Read-only state and thumbnail probes deliberately
   * bypass this so UI polling never keeps a session alive.
   */
  private async runActivity<T>(operation: () => Promise<T>): Promise<T> {
    this.clearIdleTimer();
    try {
      return await this.withLock(operation);
    } finally {
      this.scheduleIdleTimer();
    }
  }

  private async destroyIdleSession(generation: number): Promise<void> {
    await this.withLock(async () => {
      if (generation !== this.idleGeneration) return;
      if (this.takeoverLocked) return;
      this.clearIdleTimer();
      await this.closeContext();
    });
  }

  private resetSessionState(): void {
    this.context = null;
    this.seedPage = null;
    this.pages.clear();
    this.lastTitles.clear();
    this.lastActiveRunId = null;
  }

  private assertAgentAccess(): void {
    if (this.takeoverLocked) {
      throw new SandboxBrowserError(
        "BROWSER_TAKEOVER_LOCKED",
        "The browser is locked by Owner Takeover; agent browser actions are paused",
        423,
      );
    }
  }

  private async ensureContext(): Promise<BrowserContext> {
    if (this.context) return this.context;
    if (this.starting) {
      await this.starting;
      if (this.context) return this.context;
    }
    const executablePath = await findChromiumExecutable(
      this.executablePath ?? undefined,
    );
    await mkdir(this.options.profileDir, { recursive: true });
    const args = [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      "--disable-translate",
      "--metrics-recording-only",
      "--mute-audio",
      `--window-size=${this.options.viewportWidth ?? 1440},${this.options.viewportHeight ?? 900}`,
    ];
    if (this.options.proxyServer) {
      args.push(`--proxy-server=${this.options.proxyServer}`);
      if (this.options.proxyBypassList) {
        args.push(`--proxy-bypass-list=${this.options.proxyBypassList}`);
      }
    }
    this.starting = (async () => {
      const context = await chromium.launchPersistentContext(this.options.profileDir, {
        executablePath,
        headless: this.options.headless ?? false,
        args,
        viewport: {
          width: this.options.viewportWidth ?? 1440,
          height: this.options.viewportHeight ?? 900,
        },
        ignoreHTTPSErrors: this.options.ignoreHttpsErrors ?? false,
        acceptDownloads: true,
      });
      this.context = context;
      context.on("close", () => {
        if (this.context === context) {
          this.resetSessionState();
          this.takeoverLocked = false;
          this.clearIdleTimer();
        }
      });
      const initialPages = context.pages();
      const seed = initialPages.find((page) => !page.isClosed()) ?? null;
      // Keep the first page open as a seed: headed Chromium exits when its
      // final page closes, which would break later newPage() calls.
      this.seedPage = seed;
      if (seed) {
        for (const page of initialPages) {
          if (page === seed || page.isClosed()) continue;
          // Close extra startup pages only while the seed page remains alive.
          if (seed.isClosed()) break;
          await page.close().catch(() => undefined);
        }
      }
    })();
    try {
      await this.starting;
    } finally {
      this.starting = null;
    }
    if (!this.context) {
      throw new SandboxBrowserError(
        "BROWSER_LAUNCH_FAILED",
        "Chromium did not start inside the Sandbox",
        500,
      );
    }
    return this.context;
  }

  private async ensurePage(runId: string): Promise<Page> {
    const context = await this.ensureContext();
    const existing = this.pages.get(runId);
    if (existing && !existing.isClosed()) {
      this.lastActiveRunId = runId;
      return existing;
    }
    const seed = this.seedPage;
    this.seedPage = null;
    const page = seed && !seed.isClosed() ? seed : await context.newPage();
    page.setDefaultTimeout(
      this.options.defaultTimeoutMs ?? SANDBOX_DEFAULT_BROWSER_TIMEOUT_MS,
    );
    page.on("close", () => {
      if (this.pages.get(runId) === page) {
        this.pages.delete(runId);
        this.lastTitles.delete(runId);
        if (this.lastActiveRunId === runId) {
          this.lastActiveRunId = this.pages.keys().next().value ?? null;
        }
      }
    });
    this.pages.set(runId, page);
    this.lastActiveRunId = runId;
    return page;
  }

  private async captureSnapshot(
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
    const maxChars = this.options.maxTextChars ?? 20_000;
    const { snapshot: accessibility, sensitiveValues } =
      await captureAccessibilitySnapshot(page, { maxChars });
    let text = "";
    try {
      text = (await page.locator("body").innerText({ timeout: 2_000 })).trim();
    } catch {
      text = "";
    }
    text = maskSensitiveValues(text, sensitiveValues);
    this.lastTitles.set(runId, title);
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

  private resolveTarget(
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

  async snapshot(
    input: string | { runId: string },
  ): Promise<SandboxBrowserSnapshotResult> {
    const runId = typeof input === "string" ? input : input.runId;
    this.assertAgentAccess();
    return this.runActivity(async () => {
      this.assertAgentAccess();
      const page = await this.ensurePage(runId);
      return this.captureSnapshot(runId, page);
    });
  }

  async navigate(input: {
    runId: string;
    url: string;
    waitUntil?: "load" | "domcontentloaded" | "networkidle";
    timeoutMs?: number;
  }): Promise<SandboxBrowserSnapshotResult> {
    this.assertAgentAccess();
    return this.runActivity(async () => {
      this.assertAgentAccess();
      const page = await this.ensurePage(input.runId);
      const response = await page.goto(input.url, {
        waitUntil: input.waitUntil ?? "domcontentloaded",
        timeout: this.timeoutMs(input.timeoutMs),
      });
      return this.captureSnapshot(input.runId, page, response?.status() ?? null);
    });
  }

  async read(runId: string): Promise<SandboxBrowserSnapshotResult> {
    return this.snapshot(runId);
  }

  async click(input: {
    runId: string;
    selector?: string;
    ref?: string;
    timeoutMs?: number;
  }): Promise<SandboxBrowserSnapshotResult> {
    this.assertAgentAccess();
    return this.runActivity(async () => {
      this.assertAgentAccess();
      const page = await this.ensurePage(input.runId);
      const timeout = this.timeoutMs(input.timeoutMs);
      const target = this.resolveTarget(page, input);
      await target.click({ timeout });
      await page
        .waitForLoadState("domcontentloaded", {
          timeout: Math.min(timeout, 5_000),
        })
        .catch(() => undefined);
      return this.captureSnapshot(input.runId, page);
    });
  }

  async fill(input: {
    runId: string;
    selector?: string;
    ref?: string;
    value: string;
    submit?: boolean;
    timeoutMs?: number;
  }): Promise<SandboxBrowserSnapshotResult> {
    this.assertAgentAccess();
    return this.runActivity(async () => {
      this.assertAgentAccess();
      const page = await this.ensurePage(input.runId);
      const timeout = this.timeoutMs(input.timeoutMs);
      const target = this.resolveTarget(page, input);
      await target.fill(input.value, { timeout });
      if (input.submit) {
        await target.press("Enter", { timeout });
        await page
          .waitForLoadState("domcontentloaded", {
            timeout: Math.min(timeout, 5_000),
          })
          .catch(() => undefined);
      }
      return this.captureSnapshot(input.runId, page);
    });
  }

  async screenshot(input: {
    runId: string;
    path?: string;
  }): Promise<SandboxBrowserScreenshotResult> {
    this.assertAgentAccess();
    return this.runActivity(async () => {
      this.assertAgentAccess();
      const page = await this.ensurePage(input.runId);
      const relative = sanitizeScreenshotPath(input.path, input.runId);
      const workspaceRoot = path.resolve(this.options.workspaceRoot);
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
      const snapshot = await this.captureSnapshot(input.runId, page);
      return {
        path: relative,
        mimeType: "image/png",
        bytes: info.size,
        url: snapshot.url,
        title: snapshot.title,
      };
    });
  }

  async scroll(input: {
    runId: string;
    deltaX?: number;
    deltaY?: number;
    selector?: string;
    timeoutMs?: number;
  }): Promise<SandboxBrowserSnapshotResult> {
    this.assertAgentAccess();
    return this.runActivity(async () => {
      this.assertAgentAccess();
      const page = await this.ensurePage(input.runId);
      const timeout = this.timeoutMs(input.timeoutMs);
      if (input.selector) {
        await page.locator(input.selector).first().scrollIntoViewIfNeeded({ timeout });
      } else {
        await page.mouse.move(400, 400);
        await page.mouse.wheel(input.deltaX ?? 0, input.deltaY ?? 600);
      }
      return this.captureSnapshot(input.runId, page);
    });
  }

  async back(input: {
    runId: string;
    timeoutMs?: number;
  }): Promise<SandboxBrowserSnapshotResult> {
    this.assertAgentAccess();
    return this.runActivity(async () => {
      this.assertAgentAccess();
      const page = await this.ensurePage(input.runId);
      await page.goBack({
        waitUntil: "domcontentloaded",
        timeout: this.timeoutMs(input.timeoutMs),
      });
      return this.captureSnapshot(input.runId, page);
    });
  }

  async tabs(input: {
    runId: string;
    action: "list" | "switch" | "close";
    targetRunId?: string;
  }): Promise<SandboxBrowserTabsResult> {
    this.assertAgentAccess();
    return this.runActivity(async () => {
      this.assertAgentAccess();
      const target = input.targetRunId ?? input.runId;
      if (input.action === "switch") {
        const page = this.pages.get(target);
        if (!page || page.isClosed()) {
          throw new SandboxBrowserError(
            "BROWSER_TAB_NOT_FOUND",
            `No open browser tab for Run ${target}`,
            404,
          );
        }
        this.lastActiveRunId = target;
        return {
          action: input.action,
          activeRunId: target,
          tabs: this.buildState().tabs,
          snapshot: await this.captureSnapshot(target, page),
        };
      }
      if (input.action === "close") {
        const page = this.pages.get(target);
        if (page) {
          this.pages.delete(target);
          this.lastTitles.delete(target);
          if (this.lastActiveRunId === target) {
            this.lastActiveRunId = this.pages.keys().next().value ?? null;
          }
          if (!page.isClosed()) await page.close().catch(() => undefined);
        }
        const active = this.activePage();
        return {
          action: input.action,
          activeRunId: this.lastActiveRunId,
          tabs: this.buildState().tabs,
          snapshot:
            active && this.lastActiveRunId
              ? await this.captureSnapshot(this.lastActiveRunId, active)
              : null,
        };
      }
      const page = this.pages.get(input.runId);
      const snapshot =
        page && !page.isClosed()
          ? await this.captureSnapshot(input.runId, page)
          : null;
      return {
        action: "list",
        activeRunId: this.lastActiveRunId,
        tabs: this.buildState().tabs,
        snapshot,
      };
    });
  }

  async wait(input: {
    runId: string;
    ms?: number;
    selector?: string;
    timeoutMs?: number;
  }): Promise<SandboxBrowserSnapshotResult> {
    this.assertAgentAccess();
    return this.runActivity(async () => {
      this.assertAgentAccess();
      const page = await this.ensurePage(input.runId);
      const timeout = this.timeoutMs(input.timeoutMs);
      if (input.selector) {
        await page.waitForSelector(input.selector, { timeout });
      } else if (input.ms && input.ms > 0) {
        await page.waitForTimeout(Math.min(input.ms, timeout));
      }
      return this.captureSnapshot(input.runId, page);
    });
  }

  async keyboard(input: {
    runId: string;
    key?: string;
    text?: string;
    selector?: string;
    timeoutMs?: number;
  }): Promise<SandboxBrowserSnapshotResult> {
    this.assertAgentAccess();
    return this.runActivity(async () => {
      this.assertAgentAccess();
      const page = await this.ensurePage(input.runId);
      const timeout = this.timeoutMs(input.timeoutMs);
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
      return this.captureSnapshot(input.runId, page);
    });
  }

  async thumbnail(input: { runId?: string } = {}): Promise<SandboxBrowserThumbnailResult> {
    return this.withLock(async () => {
      const page =
        (input.runId ? this.pages.get(input.runId) : null) ?? this.activePage();
      if (!page || page.isClosed()) {
        throw new SandboxBrowserError(
          "BROWSER_NOT_RUNNING",
          "No active Sandbox browser page to capture a thumbnail from",
          409,
        );
      }
      const runId = this.lastActiveRunId ?? input.runId ?? "active";
      const title = await page.title().catch(() => "");
      const buffer = await page.screenshot({
        type: "jpeg",
        quality: 45,
        fullPage: false,
      });
      return {
        runId,
        url: page.url(),
        title,
        mimeType: "image/jpeg",
        base64: buffer.toString("base64"),
      };
    });
  }

  async clearCookies(): Promise<SandboxBrowserClearCookiesResult> {
    this.clearIdleTimer();
    return this.runActivity(async () => {
      const context = this.context;
      this.resetSessionState();
      if (context) {
        await context.close().catch(() => undefined);
      }
      await mkdir(this.options.profileDir, { recursive: true });
      const entries = await readdir(this.options.profileDir);
      for (const entry of entries) {
        await rm(path.join(this.options.profileDir, entry), {
          recursive: true,
          force: true,
        });
      }
      return { cleared: true, closed: context !== null };
    });
  }

  async closeTab(runId: string): Promise<SandboxBrowserCloseTabResult> {
    return this.runActivity(async () => {
      const page = this.pages.get(runId);
      if (!page) return { runId, closed: false };
      this.pages.delete(runId);
      this.lastTitles.delete(runId);
      if (this.lastActiveRunId === runId) {
        this.lastActiveRunId = this.pages.keys().next().value ?? null;
      }
      if (!page.isClosed()) {
        await page.close().catch(() => undefined);
      }
      return { runId, closed: true };
    });
  }

  private activePage(): Page | null {
    if (this.lastActiveRunId) {
      const page = this.pages.get(this.lastActiveRunId);
      if (page && !page.isClosed()) return page;
    }
    for (const page of this.pages.values()) {
      if (!page.isClosed()) return page;
    }
    return null;
  }

  private buildState(): SandboxBrowserStateResult {
    const tabs: SandboxBrowserTabState[] = [];
    for (const [runId, page] of this.pages) {
      if (page.isClosed()) continue;
      tabs.push({
        runId,
        url: page.url(),
        title: this.lastTitles.get(runId) ?? "",
      });
    }
    const active = this.activePage();
    const activeUrl = active ? active.url() : "";
    const activeTitle = active ? (this.lastTitles.get(this.lastActiveRunId ?? "") ?? "") : "";
    return {
      available: this.context !== null,
      activeRunId: this.lastActiveRunId,
      url: activeUrl,
      title: activeTitle,
      takeoverLocked: this.takeoverLocked,
      tabs,
    };
  }

  async state(): Promise<SandboxBrowserStateResult> {
    // Read-only state snapshot must stay responsive while a long browser
    // operation is in flight (for example when Owner clicks Takeover).
    return this.buildState();
  }

  async lockTakeover(): Promise<SandboxBrowserTakeoverLockResult> {
    // Flip the flag synchronously so queued and in-flight agent browser calls
    // are blocked immediately without waiting behind an ongoing operation.
    const wasLocked = this.takeoverLocked;
    this.takeoverLocked = true;
    if (!this.context) {
      this.takeoverLocked = wasLocked;
      throw new SandboxBrowserError(
        "BROWSER_NOT_RUNNING",
        "No Sandbox browser session is running to take over",
        409,
      );
    }
    this.clearIdleTimer();
    return { locked: true, state: this.buildState() };
  }

  async releaseTakeover(): Promise<SandboxBrowserTakeoverReleaseResult> {
    return this.runActivity(async () => {
      if (!this.context) {
        this.takeoverLocked = false;
        return {
          locked: false,
          page: null,
          state: this.buildState(),
        };
      }
      const page = this.activePage();
      const runId = this.lastActiveRunId ?? "takeover";
      const snapshot = page ? await this.captureSnapshot(runId, page) : null;
      this.takeoverLocked = false;
      return {
        locked: false,
        page: snapshot,
        state: this.buildState(),
      };
    });
  }

  isTakeoverLocked(): boolean {
    return this.takeoverLocked;
  }

  /**
   * Closes the current browser context (and its persistent profile handles)
   * without preventing a later context from starting, e.g. during a workspace
   * reset that clears the browser profile directory.
   */
  async closeContext(): Promise<void> {
    this.clearIdleTimer();
    const context = this.context;
    this.resetSessionState();
    this.takeoverLocked = false;
    if (context) {
      await context.close().catch(() => undefined);
    }
  }

  async close(): Promise<void> {
    if (this.closing) return;
    this.closing = true;
    await this.closeContext();
  }
}
