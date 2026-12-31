import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SandboxBrowserStateResult } from "@muse/shared";
import { BrowserSessionService } from "../src/browser/service.js";
import type { ChatOrchestrator } from "../src/chat/orchestrator.js";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import { runs, threads } from "../src/db/schema.js";
import type { MuseAppEnv } from "../src/http/context.js";
import { registerSandboxRoutes } from "../src/http/routes/sandbox-routes.js";
import type { SandboxClientLike } from "../src/sandbox/client.js";
import type { SystemFilesService } from "../src/system-files/service.js";

function fakeSandbox(overrides: Partial<SandboxClientLike> = {}): SandboxClientLike {
  return {
    isConfigured: () => true,
    browserState: async () => rawState({ available: true }),
    ...overrides,
  } as unknown as SandboxClientLike;
}

function rawState(
  overrides: Partial<SandboxBrowserStateResult> = {},
): SandboxBrowserStateResult {
  return {
    available: true,
    activeRunId: null,
    url: "",
    title: "",
    takeoverLocked: false,
    tabs: [],
    ...overrides,
  };
}

describe("BrowserSessionService.getState availability reasons", () => {
  let handle: DatabaseHandle;

  beforeEach(() => {
    handle = openDatabase({ dbPath: ":memory:" });
  });

  afterEach(() => {
    handle.close();
  });

  function service(sandbox: SandboxClientLike): BrowserSessionService {
    return new BrowserSessionService({ db: handle.db, sandbox });
  }

  it("reports ready when the Sandbox browser is available", async () => {
    const state = await service(
      fakeSandbox({
        browserState: async () =>
          rawState({
            activeRunId: "run-1",
            url: "https://example.com/page",
            title: "Example",
            tabs: [{ runId: "run-1", url: "https://example.com/page", title: "Example" }],
          }),
      }),
    ).getState();

    expect(state.available).toBe(true);
    expect(state.availability).toBe("ready");
    expect(state.url).toBe("https://example.com/page");
    expect(state.tabs).toHaveLength(1);
    expect(state.vncPath).toBe("/api/browser/vnc");
  });

  it("reports browser_unsupported when the Sandbox client lacks browserState", async () => {
    const state = await service(
      fakeSandbox({ browserState: undefined }),
    ).getState();

    expect(state.available).toBe(false);
    expect(state.availability).toBe("browser_unsupported");
    expect(state.detail).toMatch(/does not expose browser/i);
    expect(state.vncPath).toBe("/api/browser/vnc");
  });

  it("reports sandbox_not_configured when the Sandbox URL is not configured", async () => {
    const state = await service(
      fakeSandbox({
        isConfigured: () => false,
        browserState: async () => {
          throw new Error("should not be called");
        },
      }),
    ).getState();

    expect(state.available).toBe(false);
    expect(state.availability).toBe("sandbox_not_configured");
    expect(state.detail).toMatch(/not configured/i);
  });

  it("reports sandbox_unreachable when the RPC connection fails", async () => {
    const state = await service(
      fakeSandbox({
        browserState: async () => {
          throw new Error("connect ECONNREFUSED 127.0.0.1:4312");
        },
      }),
    ).getState();

    expect(state.available).toBe(false);
    expect(state.availability).toBe("sandbox_unreachable");
    expect(state.detail).toContain("ECONNREFUSED");
  });

  it("reports browser_error when the Sandbox reports the browser unavailable", async () => {
    const state = await service(
      fakeSandbox({
        browserState: async () => rawState({ available: false }),
      }),
    ).getState();

    expect(state.available).toBe(false);
    expect(state.availability).toBe("browser_error");
    expect(state.detail).toBeTruthy();
    expect(state.tabs).toEqual([]);
  });
});

describe("BrowserSessionService thread isolation & chronological ordering", () => {
  let handle: DatabaseHandle;

  beforeEach(() => {
    handle = openDatabase({ dbPath: ":memory:" });
    handle.db
      .insert(threads)
      .values([
        { id: "thread-a", kind: "main", title: "Thread A", createdAt: 100, updatedAt: 100 },
        { id: "thread-b", kind: "side", title: "Thread B", createdAt: 200, updatedAt: 200 },
      ])
      .run();
  });

  afterEach(() => {
    handle.close();
  });

  function insertRun(id: string, threadId: string, createdAt: number): void {
    handle.db
      .insert(runs)
      .values({ id, threadId, status: "completed", createdAt })
      .run();
  }

  it("orders tabs chronologically (createdAt ASC, runId ASC) so newest tab is always last and matches scoped activeRunId", async () => {
    insertRun("run-z", "thread-a", 1_000);
    insertRun("run-a", "thread-a", 2_000);
    insertRun("run-b", "thread-b", 3_000);

    const svc = new BrowserSessionService({
      db: handle.db,
      sandbox: fakeSandbox({
        browserState: async () =>
          rawState({
            available: true,
            activeRunId: "run-b",
            url: "https://thread-b.example",
            title: "Thread B",
            tabs: [
              { runId: "run-a", url: "https://newer-a.example", title: "Newer A" },
              { runId: "run-b", url: "https://thread-b.example", title: "Thread B" },
              { runId: "run-z", url: "https://older-a.example", title: "Older A" },
            ],
          }),
      }),
    });

    const globalState = await svc.getState();
    expect(globalState.tabs.map((tab) => tab.runId)).toEqual(["run-z", "run-a", "run-b"]);

    const scopedA = await svc.getState("thread-a");
    expect(scopedA.tabs.map((tab) => tab.runId)).toEqual(["run-z", "run-a"]);
    expect(scopedA.activeRunId).toBe("run-a");
    expect(scopedA.activeThreadId).toBe("thread-a");
    expect(scopedA.url).toBe("https://newer-a.example");
    expect(scopedA.title).toBe("Newer A");

    // Equal timestamps break ties deterministically by runId ASC (so tabs.at(-1) matches activeRunId)
    insertRun("run-tie-b", "thread-b", 5_000);
    insertRun("run-tie-a", "thread-b", 5_000);
    const tieSvc = new BrowserSessionService({
      db: handle.db,
      sandbox: fakeSandbox({
        browserState: async () =>
          rawState({
            available: true,
            activeRunId: "run-a",
            url: "https://newer-a.example",
            title: "Newer A",
            tabs: [
              { runId: "run-tie-b", url: "https://tie-b.example", title: "Tie B" },
              { runId: "run-tie-a", url: "https://tie-a.example", title: "Tie A" },
            ],
          }),
      }),
    });
    const scopedTie = await tieSvc.getState("thread-b");
    expect(scopedTie.tabs.map((tab) => tab.runId)).toEqual(["run-tie-a", "run-tie-b"]);
    expect(scopedTie.activeRunId).toBe("run-tie-b");
  });

  it("scopes DTO strictly when threadId is provided even when raw.available is false", async () => {
    insertRun("run-a", "thread-a", 1_000);

    const svc = new BrowserSessionService({
      db: handle.db,
      sandbox: fakeSandbox({
        browserState: async () =>
          rawState({
            available: false,
            activeRunId: "run-a",
            url: "https://secret-a.example",
            title: "Secret A",
            takeoverLocked: true,
            tabs: [{ runId: "run-a", url: "https://secret-a.example", title: "Secret A" }],
          }),
      }),
    });

    const scopedB = await svc.getState("thread-b");
    expect(scopedB.available).toBe(false);
    expect(scopedB.availability).toBe("browser_error");
    expect(scopedB.detail).toBeTruthy();
    expect(scopedB.activeRunId).toBeNull();
    expect(scopedB.activeThreadId).toBeNull();
    expect(scopedB.url).toBe("");
    expect(scopedB.title).toBe("");
    expect(scopedB.takeoverLocked).toBe(false);
    expect(scopedB.takeoverThreadId).toBeNull();
    expect(scopedB.takeoverRunId).toBeNull();
    expect(scopedB.tabs).toEqual([]);
  });

  it("guards takeoverRunId fallback against cross-thread activeRunId and prevents orphaned takeover leaks into tabless threads", async () => {
    insertRun("run-a", "thread-a", 1_000);
    insertRun("run-b", "thread-b", 2_000);

    // 1. noteTakeover("thread-a", null) with activeRunId belonging to thread-b must NOT assign takeoverRunId = "run-b"
    const crossThreadSvc = new BrowserSessionService({
      db: handle.db,
      sandbox: fakeSandbox({
        browserState: async () =>
          rawState({
            available: true,
            activeRunId: "run-b",
            url: "https://thread-b.example",
            title: "Thread B",
            takeoverLocked: true,
            tabs: [
              { runId: "run-a", url: "https://thread-a.example", title: "Thread A" },
              { runId: "run-b", url: "https://thread-b.example", title: "Thread B" },
            ],
          }),
      }),
    });
    crossThreadSvc.noteTakeover("thread-a", null);

    const globalState = await crossThreadSvc.getState();
    expect(globalState.takeoverLocked).toBe(true);
    expect(globalState.takeoverThreadId).toBe("thread-a");
    expect(globalState.takeoverRunId).toBeNull();

    // When activeRunId DOES belong to thread-a, fallback to raw.activeRunId is allowed
    const sameThreadSvc = new BrowserSessionService({
      db: handle.db,
      sandbox: fakeSandbox({
        browserState: async () =>
          rawState({
            available: true,
            activeRunId: "run-a",
            url: "https://thread-a.example",
            title: "Thread A",
            takeoverLocked: true,
            tabs: [{ runId: "run-a", url: "https://thread-a.example", title: "Thread A" }],
          }),
      }),
    });
    sameThreadSvc.noteTakeover("thread-a", null);
    const sameGlobal = await sameThreadSvc.getState();
    expect(sameGlobal.takeoverThreadId).toBe("thread-a");
    expect(sameGlobal.takeoverRunId).toBe("run-a");

    // 2. Orphaned takeover (takeoverThreadId === null) only applies to threads that actually own tabs
    const orphanedSvc = new BrowserSessionService({
      db: handle.db,
      sandbox: fakeSandbox({
        browserState: async () =>
          rawState({
            available: true,
            activeRunId: null,
            url: "https://thread-a.example",
            title: "Thread A",
            takeoverLocked: true,
            tabs: [{ runId: "run-a", url: "https://thread-a.example", title: "Thread A" }],
          }),
      }),
    });

    const scopedTabless = await orphanedSvc.getState("thread-b");
    expect(scopedTabless.takeoverLocked).toBe(false);
    expect(scopedTabless.takeoverThreadId).toBeNull();
    expect(scopedTabless.takeoverRunId).toBeNull();

    const scopedWithTab = await orphanedSvc.getState("thread-a");
    expect(scopedWithTab.takeoverLocked).toBe(true);
  });
});

describe("GET /api/browser/thumbnail explicit runId validation", () => {
  it("rejects empty or whitespace-only explicit runId with 400 VALIDATION_ERROR instead of falling back to global active page", async () => {
    const thumbnail = vi.fn(async (runId?: string) => ({
      mimeType: "image/png",
      base64: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64"),
      url: runId ? `https://example.com/${runId}` : "https://example.com/active",
    }));
    const app = new Hono<MuseAppEnv>();
    registerSandboxRoutes(app, {
      sandboxClient: {
        isConfigured: () => true,
        browserThumbnail: vi.fn(),
      } as unknown as SandboxClientLike,
      systemFiles: {} as unknown as SystemFilesService,
      browserSession: { thumbnail } as unknown as BrowserSessionService,
      chat: {} as unknown as ChatOrchestrator,
    });

    const blankRes = await app.request("/api/browser/thumbnail?runId=%20");
    expect(blankRes.status).toBe(400);
    expect(await blankRes.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
    expect(thumbnail).not.toHaveBeenCalled();

    const emptyRes = await app.request("/api/browser/thumbnail?runId=");
    expect(emptyRes.status).toBe(400);
    expect(await emptyRes.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
    expect(thumbnail).not.toHaveBeenCalled();

    const trimmedRes = await app.request("/api/browser/thumbnail?runId=%20run-1%20");
    expect(trimmedRes.status).toBe(200);
    expect(thumbnail).toHaveBeenCalledWith("run-1");

    const omittedRes = await app.request("/api/browser/thumbnail");
    expect(omittedRes.status).toBe(200);
    expect(thumbnail).toHaveBeenLastCalledWith(undefined);
  });
});
