import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { SandboxRpcResponse } from "@muse/shared";
import * as sandboxApp from "../src/app.js";
import { SandboxBrowserError, type SandboxBrowser } from "../src/browser.js";
import {
  dispatchSandboxRpc,
  mapSandboxRpcError,
  registerSandboxRpcRoute,
} from "../src/rpc-router.js";
import {
  SandboxWorkspaceError,
  type SandboxWorkspace,
} from "../src/workspace.js";

function createRpcStubs() {
  const workspace = {
    readFile: vi.fn(async (filePath: string) => ({ path: filePath, content: "ok", size: 2, truncated: false })),
    readFileRaw: vi.fn(async (filePath: string) => ({ path: filePath, contentBase64: "b2s=", size: 2, truncated: false })),
    writeFile: vi.fn(async (filePath: string, content: string) => ({ path: filePath, bytesWritten: content.length })),
    deleteFile: vi.fn(async (filePath: string) => ({ path: filePath, deleted: true })),
    moveFile: vi.fn(async (from: string, to: string) => ({ from, to })),
    glob: vi.fn(async (pattern: string) => ({ pattern, matches: ["a.md"] })),
    listDirectory: vi.fn(async (filePath: string) => ({ path: filePath, entries: [] })),
    runShell: vi.fn(async () => ({ exitCode: 0, stdout: "hi", stderr: "", truncated: false, timedOut: false, durationMs: 1 })),
    publishArtifact: vi.fn(async (artifactId: string, filePath: string) => ({ artifactId, path: filePath, size: 2, sha256: "abc" })),
    readArtifact: vi.fn(async (artifactId: string) => ({ artifactId, contentBase64: "b2s=", size: 2 })),
    deleteArtifact: vi.fn(async (artifactId: string) => ({ artifactId, deleted: true })),
    resetWorkspace: vi.fn(async () => ({ clearedFiles: 1, clearedArtifacts: 0, clearedBrowserProfile: false })),
  };

  const browser = {
    navigate: vi.fn(async () => ({ ok: true, method: "navigate" })),
    read: vi.fn(async () => ({ ok: true, method: "read" })),
    snapshot: vi.fn(async () => ({ ok: true, method: "snapshot" })),
    click: vi.fn(async () => ({ ok: true, method: "click" })),
    fill: vi.fn(async () => ({ ok: true, method: "fill" })),
    scroll: vi.fn(async () => ({ ok: true, method: "scroll" })),
    back: vi.fn(async () => ({ ok: true, method: "back" })),
    tabs: vi.fn(async () => ({ ok: true, method: "tabs" })),
    wait: vi.fn(async () => ({ ok: true, method: "wait" })),
    keyboard: vi.fn(async () => ({ ok: true, method: "keyboard" })),
    thumbnail: vi.fn(async () => ({ ok: true, method: "thumbnail" })),
    clearCookies: vi.fn(async () => ({ cleared: true })),
    screenshot: vi.fn(async () => ({ ok: true, method: "screenshot" })),
    state: vi.fn(async () => ({ available: true, takeoverActive: false, tabs: [] })),
    closeTab: vi.fn(async () => ({ closed: true })),
    closeContext: vi.fn(async () => undefined),
    lockTakeover: vi.fn(async () => ({ locked: true })),
    releaseTakeover: vi.fn(async () => ({ locked: false })),
  };

  return {
    workspace: workspace as unknown as SandboxWorkspace,
    browser: browser as unknown as SandboxBrowser,
    spies: { workspace, browser },
  };
}

describe("Ticket 03 v15 Sandbox rpc-router deep module", () => {
  it("rejects malformed JSON and invalid RPC payloads with 400 INVALID_REQUEST", async () => {
    const app = new Hono();
    const { workspace, browser } = createRpcStubs();
    registerSandboxRpcRoute(app, { workspace, browser });

    const badJson = await app.request("/rpc", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not-json",
    });
    expect(badJson.status).toBe(400);
    expect(await badJson.json()).toMatchObject({
      ok: false,
      error: { code: "INVALID_REQUEST" },
    });

    const badSchema = await app.request("/rpc", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ method: "unknown.method" }),
    });
    expect(badSchema.status).toBe(400);
    expect(await badSchema.json()).toMatchObject({
      ok: false,
      error: { code: "INVALID_REQUEST" },
    });
  });

  it("dispatches fs, shell, browser, and artifact RPC methods cleanly", async () => {
    const { workspace, browser, spies } = createRpcStubs();
    const deps = { workspace, browser };

    await dispatchSandboxRpc({ method: "fs.read", path: "a.md" }, deps);
    await dispatchSandboxRpc({ method: "fs.readRaw", path: "a.bin" }, deps);
    await dispatchSandboxRpc(
      { method: "fs.write", path: "a.md", content: "hi", encoding: "utf8" },
      deps,
    );
    await dispatchSandboxRpc({ method: "fs.delete", path: "a.md" }, deps);
    await dispatchSandboxRpc({ method: "fs.move", from: "a", to: "b" }, deps);
    await dispatchSandboxRpc({ method: "fs.glob", pattern: "*.md", path: "." }, deps);
    await dispatchSandboxRpc({ method: "fs.list", path: "." }, deps);
    await dispatchSandboxRpc(
      {
        method: "shell.exec",
        command: "echo hi",
        timeoutMs: 1000,
        proxyAuth: { token: "t1" },
      },
      deps,
    );
    await dispatchSandboxRpc(
      { method: "browser.navigate", runId: "r1", url: "https://example.com", waitUntil: "load", timeoutMs: 2000 },
      deps,
    );
    await dispatchSandboxRpc({ method: "browser.read", runId: "r1" }, deps);
    await dispatchSandboxRpc({ method: "browser.snapshot", runId: "r1" }, deps);
    await dispatchSandboxRpc({ method: "browser.click", runId: "r1", ref: "e1" }, deps);
    await dispatchSandboxRpc({ method: "browser.fill", runId: "r1", selector: "#q", value: "v", submit: true }, deps);
    await dispatchSandboxRpc({ method: "browser.scroll", runId: "r1", deltaY: 120 }, deps);
    await dispatchSandboxRpc({ method: "browser.back", runId: "r1" }, deps);
    await dispatchSandboxRpc({ method: "browser.tabs", runId: "r1", action: "list" }, deps);
    await dispatchSandboxRpc({ method: "browser.wait", runId: "r1", ms: 50 }, deps);
    await dispatchSandboxRpc({ method: "browser.keyboard", runId: "r1", key: "Enter" }, deps);
    await dispatchSandboxRpc({ method: "browser.thumbnail", runId: "r1" }, deps);
    await dispatchSandboxRpc({ method: "browser.clearCookies" }, deps);
    await dispatchSandboxRpc({ method: "browser.screenshot", runId: "r1", path: "shot.png" }, deps);
    await dispatchSandboxRpc({ method: "browser.state" }, deps);
    await dispatchSandboxRpc({ method: "browser.closeTab", runId: "r1" }, deps);
    await dispatchSandboxRpc({ method: "browser.takeover.lock" }, deps);
    await dispatchSandboxRpc({ method: "browser.takeover.release" }, deps);
    await dispatchSandboxRpc({ method: "artifact.publish", artifactId: "art-1", path: "out.txt" }, deps);
    await dispatchSandboxRpc({ method: "artifact.read", artifactId: "art-1" }, deps);
    await dispatchSandboxRpc({ method: "artifact.delete", artifactId: "art-1" }, deps);

    expect(spies.workspace.readFile).toHaveBeenCalledWith("a.md");
    expect(spies.workspace.writeFile).toHaveBeenCalledWith("a.md", "hi", { encoding: "utf8" });
    expect(spies.workspace.runShell).toHaveBeenCalledWith("echo hi", {
      timeoutMs: 1000,
      proxyAuth: { token: "t1" },
    });
    expect(spies.browser.navigate).toHaveBeenCalledWith({
      runId: "r1",
      url: "https://example.com",
      waitUntil: "load",
      timeoutMs: 2000,
    });
    expect(spies.browser.fill).toHaveBeenCalledWith({
      runId: "r1",
      selector: "#q",
      value: "v",
      submit: true,
    });
    expect(spies.workspace.publishArtifact).toHaveBeenCalledWith("art-1", "out.txt");
    expect(spies.browser.lockTakeover).toHaveBeenCalled();
    expect(spies.browser.releaseTakeover).toHaveBeenCalled();
  });

  it("closes browser context before workspace.reset only when clearBrowserProfile is true and browser is available", async () => {
    const order: string[] = [];
    const { workspace, browser, spies } = createRpcStubs();
    spies.browser.closeContext.mockImplementationOnce(async () => {
      order.push("closeContext");
    });
    spies.workspace.resetWorkspace.mockImplementationOnce(async () => {
      order.push("resetWorkspace");
      return { clearedFiles: 0, clearedArtifacts: 0, clearedBrowserProfile: true };
    });

    await dispatchSandboxRpc(
      { method: "workspace.reset", clearBrowserProfile: true },
      { workspace, browser },
    );
    expect(order).toEqual(["closeContext", "resetWorkspace"]);

    spies.browser.closeContext.mockClear();
    spies.browser.state.mockResolvedValueOnce({
      available: false,
      takeoverActive: false,
      tabs: [],
    });
    await dispatchSandboxRpc(
      { method: "workspace.reset", clearBrowserProfile: true },
      { workspace, browser },
    );
    expect(spies.browser.closeContext).not.toHaveBeenCalled();

    await dispatchSandboxRpc(
      { method: "workspace.reset", clearBrowserProfile: false },
      { workspace, browser },
    );
    expect(spies.browser.closeContext).not.toHaveBeenCalled();
  });

  it("maps workspace, browser, and unexpected errors to typed RPC error responses", async () => {
    expect(
      mapSandboxRpcError(new SandboxWorkspaceError("PATH_ESCAPE", "Blocked", 403)),
    ).toEqual({
      status: 403,
      body: { ok: false, error: { code: "PATH_ESCAPE", message: "Blocked" } },
    });

    expect(
      mapSandboxRpcError(new SandboxBrowserError("TAKEOVER_ACTIVE", "Locked", 409)),
    ).toEqual({
      status: 409,
      body: { ok: false, error: { code: "TAKEOVER_ACTIVE", message: "Locked" } },
    });

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(mapSandboxRpcError(new Error("boom"))).toEqual({
        status: 500,
        body: { ok: false, error: { code: "INTERNAL_ERROR", message: "Sandbox RPC failed" } },
      });
      expect(errSpy).toHaveBeenCalledTimes(1);
    } finally {
      errSpy.mockRestore();
    }

    const app = new Hono();
    const { workspace, browser, spies } = createRpcStubs();
    spies.workspace.readFile.mockRejectedValueOnce(
      new SandboxWorkspaceError("PATH_ESCAPE", "Blocked", 403),
    );
    registerSandboxRpcRoute(app, { workspace, browser });
    const res = await app.request("/rpc", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ method: "fs.read", path: "../secret" }),
    });
    expect(res.status).toBe(403);
    expect((await res.json()) as SandboxRpcResponse).toEqual({
      ok: false,
      error: { code: "PATH_ESCAPE", message: "Blocked" },
    });
  });

  it("preserves Sandbox app facade exports, health, and 404 routes", async () => {
    expect(typeof sandboxApp.SANDBOX_VERSION).toBe("string");
    expect(typeof sandboxApp.createSandboxRuntime).toBe("function");
    expect(typeof sandboxApp.createSandboxApp).toBe("function");
    expect(typeof sandboxApp.SandboxBrowser).toBe("function");
    expect(typeof sandboxApp.SandboxWorkspace).toBe("function");

    const app = sandboxApp.createSandboxApp();
    const health = await app.request("/health");
    expect(health.status).toBe(200);
    const missing = await app.request("/nope");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({
      error: { code: "NOT_FOUND" },
    });
  });

  it("keeps extracted sandbox modules wired without circular ESM imports", () => {
    const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
    const srcRoot = fileURLToPath(new URL("../src", import.meta.url));
    expect(existsSync(path.join(srcRoot, "rpc-router.ts"))).toBe(true);
    const appSource = readFileSync(path.join(srcRoot, "app.ts"), "utf8");
    expect(appSource).toMatch(/from\s+["']\.\/rpc-router\.js["']/);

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
      const dependencies: string[] = [];
      for (const match of source.matchAll(importRe)) {
        const specifier = match[1]!;
        if (!specifier.startsWith(".")) continue;
        const resolved = path.resolve(
          path.dirname(file),
          specifier.replace(/\.js$/, ".ts"),
        );
        if (fileSet.has(resolved)) dependencies.push(resolved);
      }
      graph.set(file, dependencies);
    }

    const visiting = new Set<string>();
    const visited = new Set<string>();
    const cycles: string[][] = [];
    const stack: string[] = [];
    const visit = (file: string): void => {
      if (visiting.has(file)) {
        const index = stack.indexOf(file);
        cycles.push(
          [...stack.slice(index), file].map((item) =>
            path.relative(repoRoot, item),
          ),
        );
        return;
      }
      if (visited.has(file)) return;
      visiting.add(file);
      stack.push(file);
      for (const dependency of graph.get(file) ?? []) visit(dependency);
      stack.pop();
      visiting.delete(file);
      visited.add(file);
    };
    for (const file of files) visit(file);

    expect(cycles).toEqual([]);
  });
});
