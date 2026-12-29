import { existsSync, readdirSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "playwright-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  backBrowser,
  captureBrowserSnapshot as reexportedCaptureBrowserSnapshot,
  clickBrowser,
  fillBrowser,
  keyboardBrowser,
  navigateBrowser as reexportedNavigateBrowser,
  readBrowser as reexportedReadBrowser,
  screenshotBrowser as reexportedScreenshotBrowser,
  scrollBrowser,
  snapshotBrowser as reexportedSnapshotBrowser,
  tabsBrowser,
  thumbnailBrowser as reexportedThumbnailBrowser,
  waitBrowser,
  type BrowserActionsHost,
} from "../src/browser-actions.js";
import {
  captureBrowserSnapshot,
  navigateBrowser,
  readBrowser,
  screenshotBrowser,
  snapshotBrowser,
  thumbnailBrowser,
} from "../src/browser-capture-actions.js";
import { createTempDir, type TempDir } from "./browser-helpers.js";

function createFakePage(overrides: {
  url?: string;
  title?: string;
  bodyText?: string;
  closed?: boolean;
  rawNodes?: unknown[];
  sensitive?: Array<{ identifiers: string[]; value: string }>;
  screenshotTargetWriter?: (filePath: string) => Promise<void>;
} = {}) {
  const closed = overrides.closed ?? false;
  const pageUrl = overrides.url ?? "https://example.com/page";
  const goto = vi.fn(async (_url: string, _opts?: unknown) => ({
    status: () => 200,
  }));
  const click = vi.fn(async () => undefined);
  const fill = vi.fn(async () => undefined);
  const press = vi.fn(async () => undefined);
  const focus = vi.fn(async () => undefined);
  const scrollIntoViewIfNeeded = vi.fn(async () => undefined);
  const locator = vi.fn((selector: string) => {
    const chain = {
      first: () => chain,
      innerText: async () => overrides.bodyText ?? "Visible text",
      click,
      fill,
      press,
      focus,
      scrollIntoViewIfNeeded,
    };
    return chain;
  });
  const waitForLoadState = vi.fn(async () => undefined);
  const waitForSelector = vi.fn(async () => undefined);
  const waitForTimeout = vi.fn(async () => undefined);
  const goBack = vi.fn(async () => null);
  const mouse = {
    move: vi.fn(async () => undefined),
    wheel: vi.fn(async () => undefined),
  };
  const keyboard = {
    type: vi.fn(async () => undefined),
    press: vi.fn(async () => undefined),
  };
  const screenshot = vi.fn(async (options?: { path?: string; type?: string }) => {
    if (options?.path) {
      if (overrides.screenshotTargetWriter) {
        await overrides.screenshotTargetWriter(options.path);
      } else {
        await writeFile(options.path, Buffer.from("png-data"));
      }
      return Buffer.from("png-data");
    }
    return Buffer.from("jpeg-thumb");
  });

  const page = {
    url: () => pageUrl,
    title: async () => overrides.title ?? "Example Page",
    isClosed: () => closed,
    ariaSnapshotJSON: async () =>
      overrides.rawNodes ?? [
        { role: "textbox", name: "Password", text: "top-secret-pw", children: [] },
        { role: "button", name: "Submit", ref: "e5", children: [] },
      ],
    evaluate: async () =>
      overrides.sensitive ?? [
        { identifiers: ["Password"], value: "top-secret-pw" },
      ],
    locator,
    goto,
    click,
    waitForLoadState,
    waitForSelector,
    waitForTimeout,
    goBack,
    mouse,
    keyboard,
    screenshot,
  } as unknown as Page;

  return {
    page,
    spies: {
      goto,
      locator,
      click,
      fill,
      press,
      focus,
      scrollIntoViewIfNeeded,
      waitForLoadState,
      waitForSelector,
      waitForTimeout,
      goBack,
      mouse,
      keyboard,
      screenshot,
    },
  };
}

function createFakeHost(
  workspaceRoot: string,
  pages: Map<string, Page>,
  options: { maxTextChars?: number; defaultTimeoutMs?: number } = {},
) {
  let activeRunId: string | null = pages.keys().next().value ?? null;
  const titles = new Map<string, string>();
  const ensurePage = vi.fn(async (runId: string) => {
    const existing = pages.get(runId);
    if (!existing) throw new Error(`No fake page for ${runId}`);
    activeRunId = runId;
    return existing;
  });
  const rememberTitle = vi.fn((runId: string, title: string) => {
    titles.set(runId, title);
  });
  const closePage = vi.fn(async (runId: string) => {
    const existed = pages.delete(runId);
    if (activeRunId === runId) {
      activeRunId = pages.keys().next().value ?? null;
    }
    return existed;
  });

  const host: BrowserActionsHost = {
    workspaceRoot,
    maxTextChars: options.maxTextChars ?? 20_000,
    defaultTimeoutMs: options.defaultTimeoutMs ?? 10_000,
    ensurePage,
    rememberTitle,
    findPage: (runId) => {
      const id = runId && pages.has(runId) ? runId : activeRunId;
      if (!id) return null;
      const page = pages.get(id);
      if (!page || page.isClosed()) return null;
      return { page, runId: id };
    },
    getPage: (runId) => pages.get(runId) ?? null,
    setActiveRun: (runId) => {
      activeRunId = runId;
    },
    getActiveRunId: () => activeRunId,
    activePage: () => {
      if (!activeRunId) return null;
      const page = pages.get(activeRunId);
      return page && !page.isClosed() ? page : null;
    },
    closePage,
    tabStates: () =>
      [...pages.entries()].map(([runId, page]) => ({
        runId,
        url: page.url(),
        title: titles.get(runId) ?? "",
      })),
  };

  return { host, ensurePage, rememberTitle, closePage, titles };
}

describe("Ticket 04 v17 browser-capture-actions and browser-actions decomposition", () => {
  let temp: TempDir;

  beforeEach(async () => {
    temp = await createTempDir("ticket04-v17-browser-actions");
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  it("re-exports capture functions from browser-actions with identical references", () => {
    expect(reexportedCaptureBrowserSnapshot).toBe(captureBrowserSnapshot);
    expect(reexportedSnapshotBrowser).toBe(snapshotBrowser);
    expect(reexportedReadBrowser).toBe(readBrowser);
    expect(reexportedNavigateBrowser).toBe(navigateBrowser);
    expect(reexportedScreenshotBrowser).toBe(screenshotBrowser);
    expect(reexportedThumbnailBrowser).toBe(thumbnailBrowser);
  });

  it("captures snapshots with masking and truncation, navigates, screenshots, and thumbnails", async () => {
    const fake = createFakePage({
      url: "https://example.com/login",
      title: "Login",
      bodyText: "Secret top-secret-pw and more readable text beyond limit",
    });
    const pages = new Map<string, Page>([["run-1", fake.page]]);
    const { host, rememberTitle } = createFakeHost(temp.dir, pages, {
      maxTextChars: 24,
      defaultTimeoutMs: 5_000,
    });

    const snap = await snapshotBrowser(host, "run-1");
    expect(rememberTitle).toHaveBeenCalledWith("run-1", "Login");
    expect(snap.text).not.toContain("top-secret-pw");
    expect(snap.text.endsWith("\n…[page text truncated]")).toBe(true);
    expect(snap.accessibility.nodes[0]?.value).toBe("[redacted]");

    const read = await readBrowser(host, "run-1");
    expect(read.url).toBe("https://example.com/login");

    const nav = await navigateBrowser(host, {
      runId: "run-1",
      url: "https://example.com/next",
      waitUntil: "load",
      timeoutMs: 100,
    });
    expect(fake.spies.goto).toHaveBeenCalledWith("https://example.com/next", {
      waitUntil: "load",
      timeout: 1_000,
    });
    expect(nav.status).toBe(200);

    const shot = await screenshotBrowser(host, {
      runId: "run-1",
      path: "shots/login",
    });
    expect(shot).toEqual({
      path: "shots/login.png",
      mimeType: "image/png",
      bytes: Buffer.byteLength("png-data"),
      url: "https://example.com/login",
      title: "Login",
    });
    await expect(
      screenshotBrowser(host, { runId: "run-1", path: "../escape.png" }),
    ).rejects.toMatchObject({ code: "PATH_ESCAPE", status: 403 });

    const thumb = await thumbnailBrowser(host, { runId: "run-1" });
    expect(thumb).toEqual({
      runId: "run-1",
      url: "https://example.com/login",
      title: "Login",
      mimeType: "image/jpeg",
      base64: Buffer.from("jpeg-thumb").toString("base64"),
    });

    const emptyHost = createFakeHost(temp.dir, new Map()).host;
    await expect(thumbnailBrowser(emptyHost)).rejects.toMatchObject({
      code: "BROWSER_NOT_RUNNING",
      status: 409,
    });
  });

  it("handles click, fill, scroll, back, wait, keyboard, and tabs actions", async () => {
    const fake1 = createFakePage({
      url: "https://example.com/tab1",
      title: "Tab 1",
      bodyText: "Tab 1 body",
    });
    const fake2 = createFakePage({
      url: "https://example.com/tab2",
      title: "Tab 2",
      bodyText: "Tab 2 body",
    });
    const pages = new Map<string, Page>([
      ["run-1", fake1.page],
      ["run-2", fake2.page],
    ]);
    const { host, closePage } = createFakeHost(temp.dir, pages, {
      defaultTimeoutMs: 5_000,
    });

    await expect(clickBrowser(host, { runId: "run-1" })).rejects.toMatchObject({
      code: "INVALID_TARGET",
      status: 400,
    });
    await clickBrowser(host, { runId: "run-1", ref: "[ref=E12]" });
    expect(fake1.spies.locator).toHaveBeenCalledWith("aria-ref=e12");
    expect(fake1.spies.click).toHaveBeenCalled();

    await fillBrowser(host, {
      runId: "run-1",
      selector: "#search",
      value: "muse",
      submit: true,
    });
    expect(fake1.spies.locator).toHaveBeenCalledWith("#search");
    expect(fake1.spies.fill).toHaveBeenCalledWith("muse", { timeout: 5_000 });
    expect(fake1.spies.press).toHaveBeenCalledWith("Enter", { timeout: 5_000 });

    await scrollBrowser(host, { runId: "run-1", selector: "#footer" });
    expect(fake1.spies.scrollIntoViewIfNeeded).toHaveBeenCalled();
    await scrollBrowser(host, { runId: "run-1", deltaX: 10, deltaY: 200 });
    expect(fake1.spies.mouse.move).toHaveBeenCalledWith(400, 400);
    expect(fake1.spies.mouse.wheel).toHaveBeenCalledWith(10, 200);

    await backBrowser(host, { runId: "run-1", timeoutMs: 2_000 });
    expect(fake1.spies.goBack).toHaveBeenCalledWith({
      waitUntil: "domcontentloaded",
      timeout: 2_000,
    });

    await waitBrowser(host, { runId: "run-1", selector: ".ready" });
    expect(fake1.spies.waitForSelector).toHaveBeenCalledWith(".ready", {
      timeout: 5_000,
    });
    await waitBrowser(host, { runId: "run-1", ms: 20_000, timeoutMs: 2_000 });
    expect(fake1.spies.waitForTimeout).toHaveBeenCalledWith(2_000);

    await keyboardBrowser(host, {
      runId: "run-1",
      selector: "#box",
      text: "hello",
      key: "Escape",
    });
    expect(fake1.spies.focus).toHaveBeenCalled();
    expect(fake1.spies.keyboard.type).toHaveBeenCalledWith("hello", { delay: 0 });
    expect(fake1.spies.keyboard.press).toHaveBeenCalledWith("Escape");

    const listed = await tabsBrowser(host, { runId: "run-1", action: "list" });
    expect(listed.tabs).toHaveLength(2);
    expect(listed.snapshot?.url).toBe("https://example.com/tab1");

    await expect(
      tabsBrowser(host, {
        runId: "run-1",
        action: "switch",
        targetRunId: "missing",
      }),
    ).rejects.toMatchObject({ code: "BROWSER_TAB_NOT_FOUND", status: 404 });

    const switched = await tabsBrowser(host, {
      runId: "run-1",
      action: "switch",
      targetRunId: "run-2",
    });
    expect(switched.activeRunId).toBe("run-2");
    expect(switched.snapshot?.url).toBe("https://example.com/tab2");

    const closed = await tabsBrowser(host, {
      runId: "run-1",
      action: "close",
      targetRunId: "run-2",
    });
    expect(closePage).toHaveBeenCalledWith("run-2");
    expect(closed.activeRunId).toBe("run-1");
    expect(closed.snapshot?.url).toBe("https://example.com/tab1");

    const closedLast = await tabsBrowser(host, {
      runId: "run-1",
      action: "close",
      targetRunId: "run-1",
    });
    expect(closedLast.activeRunId).toBeNull();
    expect(closedLast.snapshot).toBeNull();
  });
});

describe("Ticket 04 v17 sandbox import graph", () => {
  it("keeps browser-capture-actions wired without circular ESM imports", () => {
    const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
    const srcRoot = fileURLToPath(new URL("../src", import.meta.url));
    expect(existsSync(path.join(srcRoot, "browser-capture-actions.ts"))).toBe(
      true,
    );
    expect(
      readFileSync(path.join(srcRoot, "browser-actions.ts"), "utf8"),
    ).toMatch(/from\s+["']\.\/browser-capture-actions\.js["']/);

    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "node_modules" || entry.name === "dist") continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (
          entry.isFile() &&
          entry.name.endsWith(".ts") &&
          !entry.name.endsWith(".test.ts")
        ) {
          files.push(full);
        }
      }
    };
    walk(srcRoot);
    const fileSet = new Set(files);
    const importRe =
      /(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\s+from\s+)?["']([^"']+)["']/g;
    const graph = new Map<string, string[]>();
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const deps: string[] = [];
      for (const match of source.matchAll(importRe)) {
        const spec = match[1]!;
        if (!spec.startsWith(".")) continue;
        const resolved = path.resolve(
          path.dirname(file),
          spec.replace(/\.js$/, ".ts"),
        );
        if (fileSet.has(resolved)) deps.push(resolved);
      }
      graph.set(file, deps);
    }

    const visiting = new Set<string>();
    const visited = new Set<string>();
    const stack: string[] = [];
    const cycles: string[][] = [];
    const visit = (file: string): void => {
      if (visiting.has(file)) {
        const idx = stack.indexOf(file);
        cycles.push(
          [...stack.slice(idx), file].map((item) =>
            path.relative(repoRoot, item),
          ),
        );
        return;
      }
      if (visited.has(file)) return;
      visiting.add(file);
      stack.push(file);
      for (const dep of graph.get(file) ?? []) visit(dep);
      stack.pop();
      visiting.delete(file);
      visited.add(file);
    };
    for (const file of files) visit(file);

    expect(cycles).toEqual([]);
  });
});
