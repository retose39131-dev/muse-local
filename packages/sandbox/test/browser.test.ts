import { once } from "node:events";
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

  async function startSandbox(profileDir: string, workspaceRoot: string) {
    runtime = createSandboxRuntime({
      workspaceRoot,
      browserProfileDir: profileDir,
      browserOptions: {
        headless: true,
        ignoreHttpsErrors: true,
        defaultTimeoutMs: 10_000,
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
});
