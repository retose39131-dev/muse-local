import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SandboxBrowserStateResult } from "@muse/shared";
import { BrowserSessionService } from "../src/browser/service.js";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import type { SandboxClientLike } from "../src/sandbox/client.js";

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
