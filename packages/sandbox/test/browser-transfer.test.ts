import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { serve } from "@hono/node-server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  SandboxBrowserA11yNode,
  SandboxBrowserDownloadResult,
  SandboxBrowserSnapshotResult,
  SandboxBrowserUploadResult,
  SandboxRpcResponse,
} from "@muse/shared";
import { createSandboxRuntime, type SandboxRuntime } from "../src/app.js";
import { createTempDir, type TempDir } from "./browser-helpers.js";

const REPORT_CONTENT = "Quarterly Muse report\nRevenue: +42%\n";
const INLINE_CONTENT = "Inline plain text payload";

interface FixtureServer {
  url: string;
  close: () => Promise<void>;
}

async function startTransferFixtureServer(): Promise<FixtureServer> {
  const server = http.createServer((req, res) => {
    const reqPath = req.url ?? "/";
    if (reqPath === "/download-report") {
      res.writeHead(200, {
        "content-type": "text/plain; charset=utf-8",
        "content-disposition": 'attachment; filename="report.txt"',
      });
      res.end(REPORT_CONTENT);
      return;
    }
    if (reqPath === "/download-large") {
      res.writeHead(200, {
        "content-type": "application/octet-stream",
        "content-disposition": 'attachment; filename="large.bin"',
      });
      res.end(Buffer.alloc(2_048, 0x61));
      return;
    }
    if (reqPath === "/download-inline") {
      res.writeHead(200, {
        "content-type": "text/plain; charset=utf-8",
      });
      res.end(INLINE_CONTENT);
      return;
    }
    if (reqPath === "/transfer-page") {
      const html = [
        "<!doctype html>",
        '<html><head><title>Transfer Fixture</title></head><body>',
        "<h1>File Transfer Fixture</h1>",
        '<a id="download-link" href="/download-report">Download Report</a>',
        '<form id="upload-form">',
        '<label for="upload-input">Upload Report</label>',
        '<input type="file" id="upload-input" multiple />',
        '<button type="button" id="picker-btn" onclick="document.getElementById(\'upload-input\').click()">Choose Document</button>',
        '<div id="upload-status">No files selected</div>',
        "</form>",
        "<script>",
        "const input = document.getElementById('upload-input');",
        "const status = document.getElementById('upload-status');",
        "input.addEventListener('change', () => {",
        "  const names = Array.from(input.files || []).map((f) => f.name);",
        "  status.textContent = names.length ? 'Selected: ' + names.join(', ') : 'No files selected';",
        "});",
        "</script>",
        "</body></html>",
      ].join("");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("Not found");
  });
  server.listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

function findRefByName(
  nodes: readonly SandboxBrowserA11yNode[],
  pattern: RegExp,
): string | null {
  for (const node of nodes) {
    if (node.ref && node.name && pattern.test(node.name)) {
      return node.ref;
    }
    const nested = findRefByName(node.children, pattern);
    if (nested) return nested;
  }
  return null;
}

describe("Sandbox Playwright browser.download & browser.upload", () => {
  let temp: TempDir;
  let site: FixtureServer;
  let runtime: SandboxRuntime | null = null;
  let sandboxServer: {
    close: (cb?: (err?: Error) => void) => void;
    closeAllConnections?: () => void;
  } | null = null;

  async function startSandbox(
    workspaceRoot: string,
    profileDir: string,
    extraBrowserOptions: Record<string, unknown> = {},
  ): Promise<string> {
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

  async function stopSandbox(): Promise<void> {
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
  ): Promise<{ status: number; body: SandboxRpcResponse }> {
    const response = await fetch(`${baseUrl}/rpc`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    return {
      status: response.status,
      body: (await response.json()) as SandboxRpcResponse,
    };
  }

  beforeEach(async () => {
    temp = await createTempDir("sandbox-browser-transfer");
    site = await startTransferFixtureServer();
  });

  afterEach(async () => {
    await stopSandbox();
    await site.close();
    await temp.cleanup();
  });

  it("downloads files via selector, ref, custom savePath, and direct URL while confining to workspace", async () => {
    const workspaceRoot = path.join(temp.dir, "workspace");
    const profileDir = path.join(temp.dir, "browser-profile");
    const outsideDir = path.join(temp.dir, "outside");
    await mkdir(workspaceRoot, { recursive: true });
    await mkdir(outsideDir, { recursive: true });
    await symlink(outsideDir, path.join(workspaceRoot, "escape-link"));

    const baseUrl = await startSandbox(workspaceRoot, profileDir, {
      maxDownloadBytes: 1_024,
    });

    const nav = await rpc(baseUrl, {
      method: "browser.navigate",
      runId: "run-dl",
      url: `${site.url}/transfer-page`,
    });
    expect(nav.status).toBe(200);
    const snap = (nav.body as { ok: true; result: SandboxBrowserSnapshotResult }).result;
    const downloadRef = findRefByName(
      snap.accessibility?.nodes ?? [],
      /Download Report/i,
    );
    expect(downloadRef).toBeTruthy();

    // 1. Default path downloads/report.txt via CSS selector
    const dlDefault = await rpc(baseUrl, {
      method: "browser.download",
      runId: "run-dl",
      selector: "#download-link",
    });
    expect(dlDefault.status).toBe(200);
    expect(dlDefault.body.ok).toBe(true);
    const defaultResult = (
      dlDefault.body as { ok: true; result: SandboxBrowserDownloadResult }
    ).result;
    expect(defaultResult).toMatchObject({
      workspacePath: "downloads/report.txt",
      suggestedFilename: "report.txt",
      url: `${site.url}/download-report`,
      size: Buffer.byteLength(REPORT_CONTENT),
      mimeType: "text/plain",
      pageUrl: `${site.url}/transfer-page`,
      title: "Transfer Fixture",
    });
    expect(
      await readFile(path.join(workspaceRoot, "downloads", "report.txt"), "utf8"),
    ).toBe(REPORT_CONTENT);

    // 2. Custom savePath via A11y ref
    const dlCustom = await rpc(baseUrl, {
      method: "browser.download",
      runId: "run-dl",
      ref: downloadRef!,
      savePath: "reports/q4/custom-report.txt",
    });
    expect(dlCustom.status).toBe(200);
    const customResult = (
      dlCustom.body as { ok: true; result: SandboxBrowserDownloadResult }
    ).result;
    expect(customResult.workspacePath).toBe("reports/q4/custom-report.txt");
    expect(customResult.size).toBe(Buffer.byteLength(REPORT_CONTENT));
    expect(
      await readFile(
        path.join(workspaceRoot, "reports", "q4", "custom-report.txt"),
        "utf8",
      ),
    ).toBe(REPORT_CONTENT);

    // 3. Direct URL download (attachment + inline fallback)
    const dlUrl = await rpc(baseUrl, {
      method: "browser.download",
      runId: "run-dl",
      url: `${site.url}/download-report`,
      savePath: "downloads/direct-url.txt",
    });
    expect(dlUrl.status).toBe(200);
    expect(
      await readFile(path.join(workspaceRoot, "downloads", "direct-url.txt"), "utf8"),
    ).toBe(REPORT_CONTENT);

    const dlInline = await rpc(baseUrl, {
      method: "browser.download",
      runId: "run-dl",
      url: `${site.url}/download-inline`,
      savePath: "downloads/inline.txt",
    });
    expect(dlInline.status).toBe(200);
    expect(
      await readFile(path.join(workspaceRoot, "downloads", "inline.txt"), "utf8"),
    ).toBe(INLINE_CONTENT);

    // 4. Rejects oversized download cleanly
    const dlTooLarge = await rpc(baseUrl, {
      method: "browser.download",
      runId: "run-dl",
      url: `${site.url}/download-large`,
      savePath: "downloads/too-large.bin",
    });
    expect(dlTooLarge.status).toBe(413);
    expect(dlTooLarge.body).toMatchObject({
      ok: false,
      error: { code: "DOWNLOAD_TOO_LARGE" },
    });
    expect(existsSync(path.join(workspaceRoot, "downloads", "too-large.bin"))).toBe(
      false,
    );

    // 5. Rejects path traversal, absolute path, and symlink escapes
    for (const badPath of [
      "../escape.txt",
      path.join(outsideDir, "escape.txt"),
      "escape-link/escape.txt",
    ]) {
      const escaped = await rpc(baseUrl, {
        method: "browser.download",
        runId: "run-dl",
        url: `${site.url}/download-report`,
        savePath: badPath,
      });
      expect(escaped.status).toBe(403);
      expect(escaped.body).toMatchObject({
        ok: false,
        error: { code: "PATH_ESCAPE" },
      });
    }
    expect(existsSync(path.join(outsideDir, "escape.txt"))).toBe(false);
  }, 30_000);

  it("uploads workspace files via selector, ref, and filechooser trigger button, rejecting invalid paths", async () => {
    const workspaceRoot = path.join(temp.dir, "workspace");
    const profileDir = path.join(temp.dir, "browser-profile");
    const outsideDir = path.join(temp.dir, "outside");
    await mkdir(path.join(workspaceRoot, "docs"), { recursive: true });
    await mkdir(outsideDir, { recursive: true });
    await writeFile(path.join(workspaceRoot, "docs", "alpha.txt"), "alpha body");
    await writeFile(path.join(workspaceRoot, "docs", "beta.txt"), "beta body");
    await writeFile(path.join(outsideDir, "secret.txt"), "TOP-SECRET");

    const baseUrl = await startSandbox(workspaceRoot, profileDir);
    const nav = await rpc(baseUrl, {
      method: "browser.navigate",
      runId: "run-up",
      url: `${site.url}/transfer-page`,
    });
    expect(nav.status).toBe(200);
    const snap = (nav.body as { ok: true; result: SandboxBrowserSnapshotResult }).result;
    const inputRef = findRefByName(snap.accessibility?.nodes ?? [], /Upload Report/i);
    const buttonRef = findRefByName(snap.accessibility?.nodes ?? [], /Choose Document/i);
    expect(inputRef).toBeTruthy();
    expect(buttonRef).toBeTruthy();

    // 1. Upload via CSS selector
    const upSelector = await rpc(baseUrl, {
      method: "browser.upload",
      runId: "run-up",
      selector: "#upload-input",
      paths: ["docs/alpha.txt"],
    });
    expect(upSelector.status).toBe(200);
    const selectorResult = (
      upSelector.body as { ok: true; result: SandboxBrowserUploadResult }
    ).result;
    expect(selectorResult.uploadedFiles).toEqual(["docs/alpha.txt"]);
    expect(selectorResult.snapshot.text).toContain("Selected: alpha.txt");

    // 2. Upload multiple files via A11y ref
    const upRef = await rpc(baseUrl, {
      method: "browser.upload",
      runId: "run-up",
      ref: inputRef!,
      paths: ["docs/alpha.txt", "docs/beta.txt"],
    });
    expect(upRef.status).toBe(200);
    const refResult = (
      upRef.body as { ok: true; result: SandboxBrowserUploadResult }
    ).result;
    expect(refResult.uploadedFiles).toEqual(["docs/alpha.txt", "docs/beta.txt"]);
    expect(refResult.snapshot.text).toContain("Selected: alpha.txt, beta.txt");

    // 3. Upload via filechooser fallback button (non-<input> trigger)
    const upButton = await rpc(baseUrl, {
      method: "browser.upload",
      runId: "run-up",
      ref: buttonRef!,
      paths: ["docs/beta.txt"],
    });
    expect(upButton.status).toBe(200);
    const buttonResult = (
      upButton.body as { ok: true; result: SandboxBrowserUploadResult }
    ).result;
    expect(buttonResult.uploadedFiles).toEqual(["docs/beta.txt"]);
    expect(buttonResult.snapshot.text).toContain("Selected: beta.txt");

    // 4. Rejects path traversal & absolute path
    const traversal = await rpc(baseUrl, {
      method: "browser.upload",
      runId: "run-up",
      selector: "#upload-input",
      paths: ["../outside/secret.txt"],
    });
    expect(traversal.status).toBe(403);
    expect(traversal.body).toMatchObject({
      ok: false,
      error: { code: "PATH_ESCAPE" },
    });

    // 5. Rejects missing file and directory with descriptive 400 error
    const missing = await rpc(baseUrl, {
      method: "browser.upload",
      runId: "run-up",
      selector: "#upload-input",
      paths: ["docs/missing.txt"],
    });
    expect(missing.status).toBe(400);
    expect(missing.body).toMatchObject({
      ok: false,
      error: { code: "FILE_NOT_FOUND" },
    });

    const directory = await rpc(baseUrl, {
      method: "browser.upload",
      runId: "run-up",
      selector: "#upload-input",
      paths: ["docs"],
    });
    expect(directory.status).toBe(400);
    expect(directory.body).toMatchObject({
      ok: false,
      error: { code: "NOT_A_FILE" },
    });
  }, 30_000);

  it("blocks both browser.download and browser.upload while Owner Takeover lock is active", async () => {
    const workspaceRoot = path.join(temp.dir, "workspace");
    const profileDir = path.join(temp.dir, "browser-profile");
    await mkdir(path.join(workspaceRoot, "docs"), { recursive: true });
    await writeFile(path.join(workspaceRoot, "docs", "alpha.txt"), "alpha body");

    const baseUrl = await startSandbox(workspaceRoot, profileDir);
    expect(
      (
        await rpc(baseUrl, {
          method: "browser.navigate",
          runId: "run-lock",
          url: `${site.url}/transfer-page`,
        })
      ).status,
    ).toBe(200);

    expect((await rpc(baseUrl, { method: "browser.takeover.lock" })).status).toBe(
      200,
    );

    const lockedDownload = await rpc(baseUrl, {
      method: "browser.download",
      runId: "run-lock",
      selector: "#download-link",
    });
    expect(lockedDownload.status).toBe(423);
    expect(lockedDownload.body).toMatchObject({
      ok: false,
      error: { code: "BROWSER_TAKEOVER_LOCKED" },
    });

    const lockedUpload = await rpc(baseUrl, {
      method: "browser.upload",
      runId: "run-lock",
      selector: "#upload-input",
      paths: ["docs/alpha.txt"],
    });
    expect(lockedUpload.status).toBe(423);
    expect(lockedUpload.body).toMatchObject({
      ok: false,
      error: { code: "BROWSER_TAKEOVER_LOCKED" },
    });

    expect(
      (await rpc(baseUrl, { method: "browser.takeover.release" })).status,
    ).toBe(200);

    const unlockedDownload = await rpc(baseUrl, {
      method: "browser.download",
      runId: "run-lock",
      selector: "#download-link",
    });
    expect(unlockedDownload.status).toBe(200);
  }, 30_000);
});
