import path from "node:path";
import type { BrowserContext, Page } from "playwright-core";
import {
  SANDBOX_DEFAULT_BROWSER_IDLE_TIMEOUT_MS,
  SANDBOX_DEFAULT_BROWSER_TIMEOUT_MS,
  type SandboxBrowserClearCookiesResult,
  type SandboxBrowserCloseTabResult,
  type SandboxBrowserDownloadResult,
  type SandboxBrowserScreenshotResult,
  type SandboxBrowserSnapshotResult,
  type SandboxBrowserStateResult,
  type SandboxBrowserTabState,
  type SandboxBrowserTabsResult,
  type SandboxBrowserTakeoverLockResult,
  type SandboxBrowserTakeoverReleaseResult,
  type SandboxBrowserThumbnailResult,
  type SandboxBrowserUploadResult,
} from "@muse/shared";
import {
  backBrowser, captureBrowserSnapshot, clickBrowser, fillBrowser,
  keyboardBrowser, navigateBrowser, readBrowser, screenshotBrowser,
  scrollBrowser, snapshotBrowser, tabsBrowser, thumbnailBrowser, waitBrowser,
  type BackBrowserInput, type BrowserActionsHost, type ClickBrowserInput,
  type FillBrowserInput, type KeyboardBrowserInput, type NavigateBrowserInput,
  type ScreenshotBrowserInput, type ScrollBrowserInput, type TabsBrowserInput,
  type WaitBrowserInput,
} from "./browser-actions.js";
import {
  downloadFile, uploadFiles,
  type DownloadBrowserInput, type UploadBrowserInput,
} from "./browser-transfer-actions.js";
import { SandboxBrowserError, type SandboxBrowserOptions } from "./browser-config.js";
import { clearBrowserProfileDirectory, launchSandboxBrowserContext } from "./browser-context.js";

export {
  clampTimeout,
  defaultBrowserOptions,
  findChromiumExecutable,
  normalizeBrowserRef,
  proxyFromEnvironment,
  sanitizeScreenshotPath,
  SandboxBrowserError,
} from "./browser-config.js";
export type { SandboxBrowserOptions } from "./browser-config.js";

export class SandboxBrowser {
  private readonly options: SandboxBrowserOptions;
  private readonly executablePath: string | null;
  private readonly actionsHost: BrowserActionsHost;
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
    this.actionsHost = {
      workspaceRoot: path.resolve(options.workspaceRoot),
      maxTextChars: options.maxTextChars ?? 20_000,
      ...(options.maxDownloadBytes !== undefined
        ? { maxDownloadBytes: options.maxDownloadBytes }
        : {}),
      defaultTimeoutMs:
        options.defaultTimeoutMs ?? SANDBOX_DEFAULT_BROWSER_TIMEOUT_MS,
      ensurePage: (runId) => this.ensurePage(runId),
      rememberTitle: (runId, title) => {
        this.lastTitles.set(runId, title);
      },
      findPage: (runId) => {
        const key = typeof runId === "string" ? runId.trim() : "";
        const page = key ? this.pages.get(key) : this.activePage();
        if (!page || page.isClosed()) return null;
        return { page, runId: key || this.lastActiveRunId || "active" };
      },
      getPage: (runId) => this.pages.get(runId) ?? null,
      setActiveRun: (runId) => {
        this.lastActiveRunId = runId;
      },
      getActiveRunId: () => this.lastActiveRunId,
      activePage: () => this.activePage(),
      closePage: (runId) => this.closePageForRun(runId),
      tabStates: () => this.buildTabStates(),
    };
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

  private async runAgentActivity<T>(operation: () => Promise<T>): Promise<T> {
    this.assertAgentAccess();
    return this.runActivity(async () => {
      this.assertAgentAccess();
      return operation();
    });
  }

  private async ensureContext(): Promise<BrowserContext> {
    if (this.context) return this.context;
    if (this.starting) {
      await this.starting;
      if (this.context) return this.context;
    }
    this.starting = (async () => {
      const { context, seedPage } = await launchSandboxBrowserContext(
        this.options,
        this.executablePath,
      );
      this.context = context;
      this.seedPage = seedPage;
      context.on("close", () => {
        if (this.context === context) {
          this.resetSessionState();
          this.takeoverLocked = false;
          this.clearIdleTimer();
        }
      });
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

  async snapshot(
    input: string | { runId: string },
  ): Promise<SandboxBrowserSnapshotResult> {
    const runId = typeof input === "string" ? input : input.runId;
    return this.runAgentActivity(() => snapshotBrowser(this.actionsHost, runId));
  }

  async navigate(input: NavigateBrowserInput): Promise<SandboxBrowserSnapshotResult> {
    return this.runAgentActivity(() => navigateBrowser(this.actionsHost, input));
  }

  async read(runId: string): Promise<SandboxBrowserSnapshotResult> {
    return this.runAgentActivity(() => readBrowser(this.actionsHost, runId));
  }

  async click(input: ClickBrowserInput): Promise<SandboxBrowserSnapshotResult> {
    return this.runAgentActivity(() => clickBrowser(this.actionsHost, input));
  }

  async fill(input: FillBrowserInput): Promise<SandboxBrowserSnapshotResult> {
    return this.runAgentActivity(() => fillBrowser(this.actionsHost, input));
  }

  async screenshot(input: ScreenshotBrowserInput): Promise<SandboxBrowserScreenshotResult> {
    return this.runAgentActivity(() => screenshotBrowser(this.actionsHost, input));
  }

  async scroll(input: ScrollBrowserInput): Promise<SandboxBrowserSnapshotResult> {
    return this.runAgentActivity(() => scrollBrowser(this.actionsHost, input));
  }

  async back(input: BackBrowserInput): Promise<SandboxBrowserSnapshotResult> {
    return this.runAgentActivity(() => backBrowser(this.actionsHost, input));
  }

  async tabs(input: TabsBrowserInput): Promise<SandboxBrowserTabsResult> {
    return this.runAgentActivity(() => tabsBrowser(this.actionsHost, input));
  }

  async wait(input: WaitBrowserInput): Promise<SandboxBrowserSnapshotResult> {
    return this.runAgentActivity(() => waitBrowser(this.actionsHost, input));
  }

  async keyboard(input: KeyboardBrowserInput): Promise<SandboxBrowserSnapshotResult> {
    return this.runAgentActivity(() => keyboardBrowser(this.actionsHost, input));
  }

  async download(input: DownloadBrowserInput): Promise<SandboxBrowserDownloadResult> {
    return this.runAgentActivity(() => downloadFile(this.actionsHost, input));
  }

  async upload(input: UploadBrowserInput): Promise<SandboxBrowserUploadResult> {
    return this.runAgentActivity(() => uploadFiles(this.actionsHost, input));
  }

  async thumbnail(input: { runId?: string } = {}): Promise<SandboxBrowserThumbnailResult> {
    return this.withLock(async () => thumbnailBrowser(this.actionsHost, input));
  }

  async clearCookies(): Promise<SandboxBrowserClearCookiesResult> {
    this.clearIdleTimer();
    return this.runActivity(async () => {
      const context = this.context;
      this.resetSessionState();
      if (context) {
        await context.close().catch(() => undefined);
      }
      await clearBrowserProfileDirectory(this.options.profileDir);
      return { cleared: true, closed: context !== null };
    });
  }

  private async closePageForRun(runId: string): Promise<boolean> {
    const page = this.pages.get(runId);
    if (!page) return false;
    this.pages.delete(runId);
    this.lastTitles.delete(runId);
    if (this.lastActiveRunId === runId) {
      this.lastActiveRunId = this.pages.keys().next().value ?? null;
    }
    if (!page.isClosed()) await page.close().catch(() => undefined);
    return true;
  }

  async closeTab(runId: string): Promise<SandboxBrowserCloseTabResult> {
    return this.runActivity(async () => ({
      runId,
      closed: await this.closePageForRun(runId),
    }));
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

  private buildTabStates(): SandboxBrowserTabState[] {
    const tabs: SandboxBrowserTabState[] = [];
    for (const [runId, page] of this.pages) {
      if (page.isClosed()) continue;
      tabs.push({
        runId,
        url: page.url(),
        title: this.lastTitles.get(runId) ?? "",
      });
    }
    return tabs;
  }

  private buildState(): SandboxBrowserStateResult {
    const tabs = this.buildTabStates();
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
      const snapshot = page
        ? await captureBrowserSnapshot(this.actionsHost, runId, page)
        : null;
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
