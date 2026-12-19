import path from "node:path";
import { existsSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SandboxBrowser } from "../src/browser.js";
import { createTempDir, type TempDir } from "./browser-helpers.js";

// Headed Chromium on a persistent profile exits when its final live page
// closes; subsequent context.newPage() calls then fail with the
// Target.createTarget protocol error observed in container verification.
// Headless Chromium does not reproduce that lifecycle, so this boundary fake
// models the headed contract for fast unit coverage.
const harness = vi.hoisted(() => {
  type Handler = () => void;

  class FakeContext {
    private readonly handlers = new Map<string, Handler[]>();
    private readonly listeners = new Map<string, Handler[]>();
    private readonly pagesList: FakePage[] = [];
    private alive = true;
    closed = false;
    createdPages = 0;

    constructor(initialPageCount: number) {
      for (let index = 0; index < initialPageCount; index += 1) {
        this.pagesList.push(new FakePage(this));
        this.createdPages += 1;
      }
    }

    pages(): FakePage[] {
      return [...this.pagesList];
    }

    async newPage(): Promise<FakePage> {
      if (!this.alive) {
        throw new Error(
          "Protocol error (Target.createTarget): Failed to open a new tab",
        );
      }
      const page = new FakePage(this);
      this.pagesList.push(page);
      this.createdPages += 1;
      return page;
    }

    on(event: string, handler: Handler): void {
      const existing = this.handlers.get(event) ?? [];
      existing.push(handler);
      this.handlers.set(event, existing);
    }

    onPageClose(handler: () => void): void {
      const existing = this.listeners.get("page-close") ?? [];
      existing.push(handler);
      this.listeners.set("page-close", existing);
    }

    pageClosed(): void {
      for (const handler of this.listeners.get("page-close") ?? []) {
        handler();
      }
      if (this.closed) return;
      if (this.pagesList.some((page) => !page.isClosed())) return;
      this.alive = false;
      this.emit("close");
    }

    private emit(event: string): void {
      for (const handler of this.handlers.get(event) ?? []) {
        handler();
      }
    }

    async close(): Promise<void> {
      if (this.closed) return;
      this.closed = true;
      this.alive = false;
      for (const page of this.pagesList) {
        page.markClosed();
      }
      this.emit("close");
    }
  }

  class FakePage {
    private closed = false;
    private readonly handlers = new Map<string, Handler[]>();
    private currentUrl = "about:blank";

    constructor(private readonly context: FakeContext) {}

    isClosed(): boolean {
      return this.closed;
    }

    markClosed(): void {
      this.closed = true;
    }

    setDefaultTimeout(_timeout: number): void {}

    on(event: string, handler: Handler): void {
      const existing = this.handlers.get(event) ?? [];
      existing.push(handler);
      this.handlers.set(event, existing);
    }

    url(): string {
      return this.currentUrl;
    }

    async title(): Promise<string> {
      if (this.currentUrl === "about:blank") return "";
      return `Title ${this.currentUrl}`;
    }

    locator(_selector: string): { innerText: () => Promise<string> } {
      return {
        innerText: async () => {
          if (this.currentUrl === "about:blank") return "";
          return `Body ${this.currentUrl}`;
        },
      };
    }

    async goto(
      url: string,
    ): Promise<{ status: () => number }> {
      if (this.closed) throw new Error("Target page has been closed");
      this.currentUrl = url;
      return { status: () => 200 };
    }

    async close(): Promise<void> {
      if (this.closed) return;
      this.closed = true;
      for (const handler of this.handlers.get("close") ?? []) {
        handler();
      }
      this.context.pageClosed();
    }
  }

  const contexts: FakeContext[] = [];
  const launchOptions: Array<Record<string, unknown>> = [];
  let nextInitialPageCount = 1;

  return {
    FakeContext,
    contexts,
    launchOptions,
    setInitialPageCount(count: number) {
      nextInitialPageCount = count;
    },
    reset() {
      contexts.length = 0;
      launchOptions.length = 0;
      nextInitialPageCount = 1;
    },
    chromium: {
      launchPersistentContext: async (
        _profileDir: string,
        options: Record<string, unknown>,
      ) => {
        const context = new FakeContext(nextInitialPageCount);
        contexts.push(context);
        launchOptions.push(options);
        return context;
      },
    },
  };
});

vi.mock("playwright-core", () => ({
  chromium: harness.chromium,
}));

describe("SandboxBrowser headed persistent-context seed page", () => {
  let temp: TempDir;
  let browser: SandboxBrowser | null = null;

  beforeEach(async () => {
    harness.reset();
    temp = await createTempDir("sandbox-browser-seed");
  });

  afterEach(async () => {
    if (browser) {
      await browser.close();
      browser = null;
    }
    await temp.cleanup();
  });

  function createBrowser(): SandboxBrowser {
    browser = new SandboxBrowser({
      profileDir: path.join(temp.dir, "browser-profile"),
      workspaceRoot: path.join(temp.dir, "workspace"),
      executablePath: process.execPath,
      headless: false,
      defaultTimeoutMs: 5_000,
    });
    return browser;
  }

  it("adopts the initial headed page as the first run tab without closing it", async () => {
    const subject = createBrowser();
    const snapshot = await subject.navigate({
      runId: "run-first",
      url: "http://example.test/alpha",
    });

    expect(snapshot).toMatchObject({
      runId: "run-first",
      url: "http://example.test/alpha",
      title: "Title http://example.test/alpha",
      status: 200,
    });

    expect(harness.contexts).toHaveLength(1);
    const context = harness.contexts[0]!;
    expect(context.createdPages).toBe(1);
    const [seed] = context.pages();
    expect(seed?.isClosed()).toBe(false);
    expect(context.closed).toBe(false);

    const state = await subject.state();
    expect(state.available).toBe(true);
    expect(state.activeRunId).toBe("run-first");
    expect(state.tabs).toEqual([
      {
        runId: "run-first",
        url: "http://example.test/alpha",
        title: "Title http://example.test/alpha",
      },
    ]);
  });

  it("keeps one seed page alive when the persistent profile opens extra initial pages", async () => {
    harness.setInitialPageCount(3);
    const subject = createBrowser();
    const snapshot = await subject.navigate({
      runId: "run-first",
      url: "http://example.test/beta",
    });

    expect(snapshot.url).toBe("http://example.test/beta");
    const context = harness.contexts[0]!;
    expect(context.closed).toBe(false);
    expect(context.createdPages).toBe(3);
    const [seed, ...extras] = context.pages();
    expect(seed?.isClosed()).toBe(false);
    expect(extras.every((page) => page.isClosed())).toBe(true);
    expect(context.pages().filter((page) => !page.isClosed())).toHaveLength(1);

    const state = await subject.state();
    expect(state.tabs.map((tab) => tab.runId)).toEqual(["run-first"]);
  });

  it("resets session state when the browser context closes externally", async () => {
    const subject = createBrowser();
    await subject.navigate({
      runId: "run-one",
      url: "http://example.test/one",
    });
    await harness.contexts[0]!.close();
    expect((await subject.state()).available).toBe(false);

    await subject.navigate({
      runId: "run-two",
      url: "http://example.test/two",
    });
    expect(harness.contexts).toHaveLength(2);
    expect(harness.contexts[1]?.createdPages).toBe(1);
    expect(harness.contexts[1]?.pages()[0]?.isClosed()).toBe(false);
    const state = await subject.state();
    expect(state.tabs.map((tab) => tab.runId)).toEqual(["run-two"]);
  });

  it("resets the seed and profile when clearing cookies", async () => {
    const subject = createBrowser();
    await subject.navigate({
      runId: "run-one",
      url: "http://example.test/one",
    });

    const cleared = await subject.clearCookies();
    expect(cleared).toEqual({ cleared: true, closed: true });
    expect(harness.contexts[0]?.closed).toBe(true);
    expect(existsSync(path.join(temp.dir, "browser-profile"))).toBe(true);
    expect((await subject.state()).available).toBe(false);

    await subject.navigate({
      runId: "run-two",
      url: "http://example.test/two",
    });
    expect(harness.contexts).toHaveLength(2);
    expect(harness.contexts[1]?.pages()[0]?.isClosed()).toBe(false);
    const state = await subject.state();
    expect(state.tabs.map((tab) => tab.runId)).toEqual(["run-two"]);
  });
});
