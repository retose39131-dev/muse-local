import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { serve } from "@hono/node-server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createSandboxRuntime,
  type SandboxRuntime,
} from "../src/app.js";
import {
  createTempDir,
  type TempDir,
} from "./browser-helpers.js";

interface TargetSite {
  port: number;
  url: string;
  requests: string[];
  close: () => Promise<void>;
}

async function startTargetSite(): Promise<TargetSite> {
  const requests: string[] = [];
  const server = http.createServer((req, res) => {
    const url = req.url ?? "/";
    requests.push(url);
    if (url === "/set-cookie") {
      const html =
        "<!doctype html><html><head><title>Cookie Set</title></head><body>cookie stored</body></html>";
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "set-cookie": "muse_profile=persisted; Path=/; Max-Age=3600",
      });
      res.end(html);
      return;
    }
    if (url === "/check-cookie") {
      const seen = (req.headers.cookie ?? "").includes("muse_profile=persisted");
      const html = `<!doctype html><html><head><title>${seen ? "Cookie Seen" : "No Cookie"}</title></head><body>${seen ? "persisted session" : "missing"}</body></html>`;
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    if (url === "/form") {
      const html = [
        "<!doctype html><html><head><title>Form Page</title></head><body>",
        "<h1 id=\"heading\">Hello Form</h1>",
        "<input id=\"name\" />",
        "<button id=\"go\" onclick=\"document.getElementById('heading').textContent='Hello ' + document.getElementById('name').value\">Go</button>",
        "</body></html>",
      ].join("");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    const title = url === "/beta" ? "Beta Tab" : "Alpha Tab";
    const body = url === "/beta" ? "beta content" : "alpha content";
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(
      `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`,
    );
  });
  server.listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const port = (server.address() as AddressInfo).port;
  return {
    port,
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

interface RpcResult {
  status: number;
  body: { ok: boolean; result?: any; error?: { code: string; message: string } };
}

describe("Sandbox Playwright headed Chromium control", () => {
  let temp: TempDir;
  let runtime: SandboxRuntime | null = null;
  let sandboxServer: { close: (cb?: (err?: Error) => void) => void; closeAllConnections?: () => void } | null = null;
  let site: TargetSite;

  async function startSandbox(
    profileDir: string,
    workspaceRoot: string,
    extraBrowserOptions: Record<string, unknown> = {},
  ) {
    runtime = createSandboxRuntime({
      workspaceRoot,
      browserProfileDir: profileDir,
      browserOptions: {
        headless: true,
        ignoreHttpsErrors: true,
        defaultTimeoutMs: 10_000,
        ...extraBrowserOptions,
      },
    });
    const server = serve({
      fetch: runtime.app.fetch,
      hostname: "127.0.0.1",
      port: 0,
    });
    if (!server.listening) await once(server, "listening");
    sandboxServer = server;
    const port = (server.address() as AddressInfo).port;
    return `http://127.0.0.1:${port}`;
  }

  async function stopSandbox() {
    if (sandboxServer) {
      await new Promise<void>((resolve) => {
        sandboxServer!.closeAllConnections?.();
        sandboxServer!.close(() => resolve());
      });
      sandboxServer = null;
    }
    if (runtime) {
      await runtime.close();
      runtime = null;
    }
  }

  async function rpc(
    baseUrl: string,
    payload: Record<string, unknown>,
  ): Promise<RpcResult> {
    const response = await fetch(`${baseUrl}/rpc`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    return { status: response.status, body: await response.json() };
  }

  beforeEach(async () => {
    temp = await createTempDir("sandbox-browser");
    site = await startTargetSite();
  });

  afterEach(async () => {
    await stopSandbox();
    await site.close();
    await temp.cleanup();
  });

  it("navigates, reads, fills, clicks, screenshots and persists cookies across restarts", async () => {
    const workspaceRoot = path.join(temp.dir, "workspace");
    const profileDir = path.join(temp.dir, "browser-profile");
    await mkdir(workspaceRoot, { recursive: true });
    const baseUrl = await startSandbox(profileDir, workspaceRoot);

    const nav = await rpc(baseUrl, {
      method: "browser.navigate",
      runId: "run-form",
      url: `${site.url}/form`,
    });
    expect(nav.status).toBe(200);
    expect(nav.body.ok).toBe(true);
    expect(nav.body.result).toMatchObject({
      url: `${site.url}/form`,
      title: "Form Page",
      status: 200,
    });
    expect(nav.body.result.text).toContain("Hello Form");

    const fill = await rpc(baseUrl, {
      method: "browser.fill",
      runId: "run-form",
      selector: "#name",
      value: "Muse",
    });
    expect(fill.body.ok).toBe(true);
    const click = await rpc(baseUrl, {
      method: "browser.click",
      runId: "run-form",
      selector: "#go",
    });
    expect(click.status).toBe(200);
    expect(click.body.result.text).toContain("Hello Muse");

    const shot = await rpc(baseUrl, {
      method: "browser.screenshot",
      runId: "run-form",
      path: "screenshots/form.png",
    });
    expect(shot.status).toBe(200);
    expect(shot.body.ok).toBe(true);
    expect(shot.body.result).toMatchObject({
      path: "screenshots/form.png",
      mimeType: "image/png",
      url: `${site.url}/form`,
    });
    const shotInfo = await stat(path.join(workspaceRoot, "screenshots/form.png"));
    expect(shotInfo.size).toBe(shot.body.result.bytes);
    expect(shotInfo.size).toBeGreaterThan(100);

    const escape = await rpc(baseUrl, {
      method: "browser.screenshot",
      runId: "run-form",
      path: "../escape.png",
    });
    expect(escape.status).toBe(403);
    expect(escape.body.error?.code).toBe("PATH_ESCAPE");

    const cookie = await rpc(baseUrl, {
      method: "browser.navigate",
      runId: "run-cookie",
      url: `${site.url}/set-cookie`,
    });
    expect(cookie.body.result.title).toBe("Cookie Set");

    await stopSandbox();
    const restartedBaseUrl = await startSandbox(profileDir, workspaceRoot);
    const check = await rpc(restartedBaseUrl, {
      method: "browser.navigate",
      runId: "run-cookie",
      url: `${site.url}/check-cookie`,
    });
    expect(check.status).toBe(200);
    expect(check.body.result.title).toBe("Cookie Seen");
    expect(check.body.result.text).toContain("persisted session");
  });

  it("isolates tabs per Run, serializes profile access and enforces Takeover mutex", async () => {
    const workspaceRoot = path.join(temp.dir, "workspace");
    const profileDir = path.join(temp.dir, "browser-profile");
    await mkdir(workspaceRoot, { recursive: true });
    const baseUrl = await startSandbox(profileDir, workspaceRoot);

    const [alpha, beta] = await Promise.all([
      rpc(baseUrl, {
        method: "browser.navigate",
        runId: "run-alpha",
        url: `${site.url}/alpha`,
      }),
      rpc(baseUrl, {
        method: "browser.navigate",
        runId: "run-beta",
        url: `${site.url}/beta`,
      }),
    ]);
    expect(alpha.body.result.title).toBe("Alpha Tab");
    expect(beta.body.result.title).toBe("Beta Tab");

    const alphaRead = await rpc(baseUrl, {
      method: "browser.read",
      runId: "run-alpha",
    });
    const betaRead = await rpc(baseUrl, {
      method: "browser.read",
      runId: "run-beta",
    });
    expect(alphaRead.body.result.url).toBe(`${site.url}/alpha`);
    expect(betaRead.body.result.url).toBe(`${site.url}/beta`);

    const state = await rpc(baseUrl, { method: "browser.state" });
    expect(state.body.result.available).toBe(true);
    expect(state.body.result.tabs.map((tab: any) => tab.runId).sort()).toEqual([
      "run-alpha",
      "run-beta",
    ]);

    const lock = await rpc(baseUrl, { method: "browser.takeover.lock" });
    expect(lock.status).toBe(200);
    expect(lock.body.result.locked).toBe(true);
    expect(lock.body.result.state.takeoverLocked).toBe(true);

    const blocked = await rpc(baseUrl, {
      method: "browser.read",
      runId: "run-alpha",
    });
    expect(blocked.status).toBe(423);
    expect(blocked.body.ok).toBe(false);
    expect(blocked.body.error?.code).toBe("BROWSER_TAKEOVER_LOCKED");

    const blockedNav = await rpc(baseUrl, {
      method: "browser.navigate",
      runId: "run-alpha",
      url: `${site.url}/beta`,
    });
    expect(blockedNav.status).toBe(423);

    const release = await rpc(baseUrl, { method: "browser.takeover.release" });
    expect(release.status).toBe(200);
    expect(release.body.result.locked).toBe(false);
    expect(release.body.result.page.url).toMatch(
      new RegExp(`^${site.url}/(alpha|beta)$`),
    );
    expect(release.body.result.page.title).toMatch(/Tab$/);

    const afterRelease = await rpc(baseUrl, {
      method: "browser.read",
      runId: "run-alpha",
    });
    expect(afterRelease.status).toBe(200);
    expect(afterRelease.body.ok).toBe(true);
  }, 30_000);

  it("supports scroll, back, tabs, wait, keyboard, real thumbnails and standalone cookie clearing", async () => {
    const workspaceRoot = path.join(temp.dir, "workspace");
    const profileDir = path.join(temp.dir, "browser-profile");
    await mkdir(workspaceRoot, { recursive: true });
    const baseUrl = await startSandbox(profileDir, workspaceRoot);

    const form = await rpc(baseUrl, {
      method: "browser.navigate",
      runId: "run-keys",
      url: `${site.url}/form`,
    });
    expect(form.status).toBe(200);
    const keyboard = await rpc(baseUrl, {
      method: "browser.keyboard",
      runId: "run-keys",
      selector: "#name",
      text: "Keyboard",
    });
    expect(keyboard.status).toBe(200);
    const keyboardClick = await rpc(baseUrl, {
      method: "browser.click",
      runId: "run-keys",
      selector: "#go",
    });
    expect(keyboardClick.body.result.text).toContain("Hello Keyboard");

    const scrolled = await rpc(baseUrl, {
      method: "browser.scroll",
      runId: "run-keys",
      deltaY: 120,
    });
    expect(scrolled.status).toBe(200);
    const waited = await rpc(baseUrl, {
      method: "browser.wait",
      runId: "run-keys",
      selector: "#heading",
    });
    expect(waited.body.result.text).toContain("Hello Keyboard");

    const beta = await rpc(baseUrl, {
      method: "browser.navigate",
      runId: "run-tab",
      url: `${site.url}/beta`,
    });
    expect(beta.body.result.title).toBe("Beta Tab");
    const tabs = await rpc(baseUrl, {
      method: "browser.tabs",
      runId: "run-keys",
      action: "list",
    });
    expect(tabs.status).toBe(200);
    expect(tabs.body.result.tabs.map((tab: any) => tab.runId).sort()).toEqual([
      "run-keys",
      "run-tab",
    ]);
    const switched = await rpc(baseUrl, {
      method: "browser.tabs",
      runId: "run-keys",
      action: "switch",
      targetRunId: "run-tab",
    });
    expect(switched.body.result.activeRunId).toBe("run-tab");
    expect(switched.body.result.snapshot.title).toBe("Beta Tab");

    const back = await rpc(baseUrl, {
      method: "browser.back",
      runId: "run-tab",
    });
    expect(back.status).toBe(200);

    const thumbnail = await rpc(baseUrl, {
      method: "browser.thumbnail",
      runId: "run-tab",
    });
    expect(thumbnail.status).toBe(200);
    expect(thumbnail.body.result.mimeType).toBe("image/jpeg");
    expect(
      Buffer.from(thumbnail.body.result.base64, "base64").byteLength,
    ).toBeGreaterThan(100);

    const closed = await rpc(baseUrl, {
      method: "browser.tabs",
      runId: "run-tab",
      action: "close",
      targetRunId: "run-tab",
    });
    expect(closed.body.result.tabs.map((tab: any) => tab.runId)).toEqual([
      "run-keys",
    ]);

    await rpc(baseUrl, {
      method: "browser.navigate",
      runId: "run-cookie-clear",
      url: `${site.url}/set-cookie`,
    });
    const cleared = await rpc(baseUrl, { method: "browser.clearCookies" });
    expect(cleared.status).toBe(200);
    expect(cleared.body.result).toEqual({ cleared: true, closed: true });
    const fresh = await rpc(baseUrl, {
      method: "browser.navigate",
      runId: "run-cookie-clear",
      url: `${site.url}/check-cookie`,
    });
    expect(fresh.body.result.title).toBe("No Cookie");
    // Workspace files are untouched by clearing browser cookies.
    expect(
      existsSync(path.join(workspaceRoot, "screenshots")),
    ).toBe(false);
  }, 30_000);
  it("auto-destroys an idle browser session, pauses during Takeover and allows re-navigation", async () => {
    const workspaceRoot = path.join(temp.dir, "workspace");
    const profileDir = path.join(temp.dir, "browser-profile");
    await mkdir(workspaceRoot, { recursive: true });
    const baseUrl = await startSandbox(profileDir, workspaceRoot, {
      idleTimeoutMs: 250,
    });

    const navigated = await rpc(baseUrl, {
      method: "browser.navigate",
      runId: "run-idle",
      url: `${site.url}/alpha`,
    });
    expect(navigated.status).toBe(200);

    const locked = await rpc(baseUrl, { method: "browser.takeover.lock" });
    expect(locked.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 400));
    const duringTakeover = await rpc(baseUrl, { method: "browser.state" });
    expect(duringTakeover.body.result.available).toBe(true);
    expect(duringTakeover.body.result.takeoverLocked).toBe(true);

    const released = await rpc(baseUrl, { method: "browser.takeover.release" });
    expect(released.status).toBe(200);

    let destroyed = false;
    const deadline = Date.now() + 2_000;
    while (Date.now() < deadline) {
      const state = await rpc(baseUrl, { method: "browser.state" });
      if (state.body.result.available === false) {
        destroyed = true;
        expect(state.body.result.tabs).toEqual([]);
        expect(state.body.result.takeoverLocked).toBe(false);
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    expect(destroyed).toBe(true);

    const again = await rpc(baseUrl, {
      method: "browser.navigate",
      runId: "run-idle",
      url: `${site.url}/beta`,
    });
    expect(again.status).toBe(200);
    expect(again.body.result.title).toBe("Beta Tab");
    const revived = await rpc(baseUrl, { method: "browser.state" });
    expect(revived.body.result.available).toBe(true);
    expect(revived.body.result.tabs.map((tab: any) => tab.runId)).toEqual([
      "run-idle",
    ]);
  }, 30_000);

  it("resets the idle timer on browser operations but not on state or thumbnail reads", async () => {
    const workspaceRoot = path.join(temp.dir, "workspace");
    const profileDir = path.join(temp.dir, "browser-profile");
    await mkdir(workspaceRoot, { recursive: true });
    const baseUrl = await startSandbox(profileDir, workspaceRoot, {
      idleTimeoutMs: 400,
    });

    const start = Date.now();
    await rpc(baseUrl, {
      method: "browser.navigate",
      runId: "run-activity",
      url: `${site.url}/alpha`,
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    // A real browser operation resets the idle timer.
    const read = await rpc(baseUrl, {
      method: "browser.read",
      runId: "run-activity",
    });
    expect(read.status).toBe(200);
    const resetAt = Date.now();
    await new Promise((resolve) =>
      setTimeout(resolve, Math.max(0, start + 500 - Date.now())),
    );
    // Past the original deadline but still inside the reset window.
    const stillAlive = await rpc(baseUrl, { method: "browser.state" });
    expect(Date.now() - resetAt).toBeLessThan(400);
    expect(stillAlive.body.result.available).toBe(true);

    // State and thumbnail reads must not extend the session lifetime.
    const thumbnail = await rpc(baseUrl, {
      method: "browser.thumbnail",
      runId: "run-activity",
    });
    expect(thumbnail.status).toBe(200);
    const stateRead = await rpc(baseUrl, { method: "browser.state" });
    expect(stateRead.body.result.available).toBe(true);

    await new Promise((resolve) =>
      setTimeout(resolve, Math.max(0, resetAt + 550 - Date.now())),
    );
    const destroyedState = await rpc(baseUrl, { method: "browser.state" });
    expect(destroyedState.body.result.available).toBe(false);
    expect(destroyedState.body.result.tabs).toEqual([]);
  }, 30_000);

  it("disables idle destruction when the idle timeout is zero", async () => {
    const workspaceRoot = path.join(temp.dir, "workspace");
    const profileDir = path.join(temp.dir, "browser-profile");
    await mkdir(workspaceRoot, { recursive: true });
    const baseUrl = await startSandbox(profileDir, workspaceRoot, {
      idleTimeoutMs: 0,
    });
    await rpc(baseUrl, {
      method: "browser.navigate",
      runId: "run-forever",
      url: `${site.url}/alpha`,
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const state = await rpc(baseUrl, { method: "browser.state" });
    expect(state.body.result.available).toBe(true);
  }, 30_000);

  it("isolates browser.thumbnail strictly per explicit runId without falling back to another tab", async () => {
    const workspaceRoot = path.join(temp.dir, "workspace");
    const profileDir = path.join(temp.dir, "browser-profile");
    await mkdir(workspaceRoot, { recursive: true });
    const baseUrl = await startSandbox(profileDir, workspaceRoot);

    const alpha = await rpc(baseUrl, {
      method: "browser.navigate",
      runId: "run-alpha",
      url: `${site.url}/alpha`,
    });
    expect(alpha.status).toBe(200);
    const beta = await rpc(baseUrl, {
      method: "browser.navigate",
      runId: "run-beta",
      url: `${site.url}/beta`,
    });
    expect(beta.status).toBe(200);

    // Explicit runId captures its own tab even when another tab is active.
    const alphaThumb = await rpc(baseUrl, {
      method: "browser.thumbnail",
      runId: "run-alpha",
    });
    expect(alphaThumb.status).toBe(200);
    expect(alphaThumb.body.result).toMatchObject({
      runId: "run-alpha",
      url: `${site.url}/alpha`,
      title: "Alpha Tab",
      mimeType: "image/jpeg",
    });

    // Unknown explicit runId must fail rather than leaking run-beta's screenshot.
    const missingThumb = await rpc(baseUrl, {
      method: "browser.thumbnail",
      runId: "run-nonexistent",
    });
    expect(missingThumb.status).toBe(409);
    expect(missingThumb.body.ok).toBe(false);
    expect(missingThumb.body.error?.code).toBe("BROWSER_NOT_RUNNING");

    // Closed explicit runId must fail rather than falling back to activePage().
    const closed = await rpc(baseUrl, {
      method: "browser.tabs",
      runId: "run-alpha",
      action: "close",
      targetRunId: "run-alpha",
    });
    expect(closed.status).toBe(200);
    const closedThumb = await rpc(baseUrl, {
      method: "browser.thumbnail",
      runId: "run-alpha",
    });
    expect(closedThumb.status).toBe(409);
    expect(closedThumb.body.ok).toBe(false);
    expect(closedThumb.body.error?.code).toBe("BROWSER_NOT_RUNNING");

    // Omitting runId (or passing empty string) still falls back to the active page.
    const activeThumb = await rpc(baseUrl, {
      method: "browser.thumbnail",
    });
    expect(activeThumb.status).toBe(200);
    expect(activeThumb.body.result).toMatchObject({
      runId: "run-beta",
      url: `${site.url}/beta`,
      title: "Beta Tab",
    });
  }, 30_000);
});
