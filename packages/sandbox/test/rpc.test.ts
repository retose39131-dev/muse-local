import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile, symlink, writeFile as writeFileOnDisk } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { serve } from "@hono/node-server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  SandboxListDirectoryResult,
  SandboxReadFileResult,
  SandboxRpcResponse,
  SandboxShellExecResult,
  SandboxWriteFileResult,
} from "@muse/shared";
import { createSandboxApp } from "../src/app.js";
import { SandboxWorkspaceError } from "../src/workspace.js";

interface SandboxTestHarness {
  url: string;
  root: string;
  artifactsRoot: string;
  browserProfileRoot: string;
  outside: string;
  close: () => Promise<void>;
}

async function createHarness(
  tempRoot: string,
  limits: {
    maxReadBytes?: number;
    maxWriteBytes?: number;
    maxOutputBytes?: number;
    maxArtifactBytes?: number;
    defaultCommandTimeoutMs?: number;
    maxCommandTimeoutMs?: number;
  } = {},
): Promise<SandboxTestHarness> {
  const root = path.join(tempRoot, "workspace");
  const artifactsRoot = path.join(tempRoot, "artifacts");
  const browserProfileRoot = path.join(tempRoot, "browser-profile");
  const outside = path.join(tempRoot, "outside");
  await mkdir(root, { recursive: true });
  await mkdir(outside, { recursive: true });
  const app = createSandboxApp({
    workspaceRoot: root,
    artifactsRoot,
    browserProfileRoot,
    maxReadBytes: limits.maxReadBytes ?? 1_024,
    maxWriteBytes: limits.maxWriteBytes ?? 4_096,
    maxOutputBytes: limits.maxOutputBytes ?? 512,
    maxArtifactBytes: limits.maxArtifactBytes,
    defaultCommandTimeoutMs: limits.defaultCommandTimeoutMs ?? 2_000,
    maxCommandTimeoutMs: limits.maxCommandTimeoutMs ?? 10_000,
  });
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
  if (!server.listening) await once(server, "listening");
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    root,
    artifactsRoot,
    browserProfileRoot,
    outside,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

async function rpc(
  baseUrl: string,
  payload: unknown,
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

describe("Sandbox workspace RPC", () => {
  let root: string;
  let harness: SandboxTestHarness | null = null;
  let cleanupRoot: (() => Promise<void>) | null = null;

  beforeEach(async () => {
    const { mkdtemp, rm } = await import("node:fs/promises");
    const cache = path.resolve(process.cwd(), "..", "..", ".cache", "test-tmp");
    await mkdir(cache, { recursive: true });
    root = await mkdtemp(path.join(cache, "sandbox-rpc-"));
    cleanupRoot = () => rm(root, { recursive: true, force: true });
  });

  afterEach(async () => {
    await harness?.close();
    harness = null;
    await cleanupRoot?.();
    cleanupRoot = null;
  });

  it("reads, writes and lists files inside the workspace over the unified RPC endpoint", async () => {
    harness = await createHarness(root);

    const write = await rpc(harness.url, {
      method: "fs.write",
      path: "reports/plan.md",
      content: "# Weekly plan\nShip Ticket 04.",
    });
    expect(write.status).toBe(200);
    expect(write.body).toMatchObject({ ok: true });
    const writeResult = (write.body as { ok: true; result: SandboxWriteFileResult }).result;
    expect(writeResult.bytesWritten).toBeGreaterThan(0);

    const read = await rpc(harness.url, {
      method: "fs.read",
      path: "reports/plan.md",
    });
    expect(read.status).toBe(200);
    const readResult = (read.body as { ok: true; result: SandboxReadFileResult }).result;
    expect(readResult).toEqual({
      path: "reports/plan.md",
      content: "# Weekly plan\nShip Ticket 04.",
      size: Buffer.byteLength("# Weekly plan\nShip Ticket 04."),
      truncated: false,
    });

    const list = await rpc(harness.url, { method: "fs.list", path: "reports" });
    expect(list.status).toBe(200);
    const listResult = (list.body as { ok: true; result: SandboxListDirectoryResult }).result;
    expect(listResult.entries).toEqual([
      expect.objectContaining({
        name: "plan.md",
        kind: "file",
        size: readResult.size,
      }),
    ]);

    const rootList = await rpc(harness.url, { method: "fs.list", path: "." });
    expect((rootList.body as { ok: true; result: SandboxListDirectoryResult }).result.entries)
      .toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: "reports", kind: "directory" }),
        ]),
      );
  });

  it("reads binary files byte-accurately and deletes files via RPC", async () => {
    harness = await createHarness(root);
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]);
    await writeFileOnDisk(path.join(harness.root, "image.png"), bytes);

    const readRaw = await rpc(harness.url, {
      method: "fs.readRaw",
      path: "image.png",
    });
    expect(readRaw.status).toBe(200);
    const rawResult = (
      readRaw.body as {
        ok: true;
        result: { path: string; contentBase64: string; size: number; truncated: boolean };
      }
    ).result;
    expect(rawResult.path).toBe("image.png");
    expect(rawResult.size).toBe(bytes.byteLength);
    expect(rawResult.truncated).toBe(false);
    expect(Buffer.from(rawResult.contentBase64, "base64")).toEqual(bytes);

    const deleted = await rpc(harness.url, {
      method: "fs.delete",
      path: "image.png",
    });
    expect(deleted.status).toBe(200);
    expect(deleted.body).toMatchObject({
      ok: true,
      result: { path: "image.png", deleted: true },
    });
    expect(existsSync(path.join(harness.root, "image.png"))).toBe(false);

    const escape = await rpc(harness.url, {
      method: "fs.delete",
      path: "../outside/secret.txt",
    });
    expect(escape.status).toBe(403);
    expect(escape.body).toMatchObject({
      ok: false,
      error: { code: "PATH_ESCAPE" },
    });
  });

  it("moves files and globs workspace entries through RPC", async () => {
    harness = await createHarness(root);
    const { mkdir: mkdirFs, writeFile: writeFs } = await import("node:fs/promises");
    await mkdirFs(path.join(harness.root, "docs"), { recursive: true });
    await writeFs(path.join(harness.root, "docs/a.md"), "# A");
    await writeFs(path.join(harness.root, "docs/b.txt"), "B");

    const moved = await rpc(harness.url, {
      method: "fs.move",
      from: "docs/a.md",
      to: "docs/renamed/a.md",
    });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({
      ok: true,
      result: { from: "docs/a.md", to: "docs/renamed/a.md", moved: true },
    });
    expect(existsSync(path.join(harness.root, "docs/a.md"))).toBe(false);
    expect(existsSync(path.join(harness.root, "docs/renamed/a.md"))).toBe(true);

    const glob = await rpc(harness.url, {
      method: "fs.glob",
      pattern: "**/*.md",
      path: ".",
    });
    expect(glob.status).toBe(200);
    expect(glob.body).toMatchObject({
      ok: true,
      result: { matches: ["docs/renamed/a.md"] },
    });

    const escape = await rpc(harness.url, {
      method: "fs.move",
      from: "docs/b.txt",
      to: "../outside/b.txt",
    });
    expect(escape.status).toBe(403);
  });

  it("truncates large file reads with an explicit flag", async () => {
    harness = await createHarness(root, { maxReadBytes: 10 });
    const write = await rpc(harness.url, {
      method: "fs.write",
      path: "long.txt",
      content: "0123456789abcdef",
    });
    expect(write.status).toBe(200);
    const read = await rpc(harness.url, {
      method: "fs.read",
      path: "long.txt",
    });
    const result = (read.body as { ok: true; result: SandboxReadFileResult }).result;
    expect(result.content).toBe("0123456789");
    expect(result.truncated).toBe(true);
    expect(result.size).toBe(16);
  });

  it.each([
    "../../etc/passwd",
    "../outside/secret.txt",
    "reports/../../../outside/secret.txt",
  ])("rejects workspace traversal path %s", async (escapePath) => {
    harness = await createHarness(root);
    await writeFileOnDisk(path.join(harness.outside, "secret.txt"), "TOP-SECRET");

    const read = await rpc(harness.url, { method: "fs.read", path: escapePath });
    expect(read.status).toBe(403);
    expect(read.body).toMatchObject({
      ok: false,
      error: { code: "PATH_ESCAPE" },
    });

    const write = await rpc(harness.url, {
      method: "fs.write",
      path: escapePath,
      content: "attacker",
    });
    expect(write.status).toBe(403);
    expect(write.body).toMatchObject({
      ok: false,
      error: { code: "PATH_ESCAPE" },
    });
  });

  it("rejects absolute paths and symlink escapes outside the workspace root", async () => {
    harness = await createHarness(root);
    await writeFileOnDisk(path.join(harness.outside, "secret.txt"), "TOP-SECRET");
    await symlink(harness.outside, path.join(harness.root, "escape-link"));

    const absolute = await rpc(harness.url, {
      method: "fs.read",
      path: path.join(harness.outside, "secret.txt"),
    });
    expect(absolute.status).toBe(403);
    expect(absolute.body).toMatchObject({
      ok: false,
      error: { code: "PATH_ESCAPE" },
    });

    const viaSymlink = await rpc(harness.url, {
      method: "fs.read",
      path: "escape-link/secret.txt",
    });
    expect(viaSymlink.status).toBe(403);
    expect(viaSymlink.body).toMatchObject({
      ok: false,
      error: { code: "PATH_ESCAPE" },
    });

    const writeViaSymlink = await rpc(harness.url, {
      method: "fs.write",
      path: "escape-link/new.txt",
      content: "should not land outside",
    });
    expect(writeViaSymlink.status).toBe(403);
    expect(writeViaSymlink.body).toMatchObject({
      ok: false,
      error: { code: "PATH_ESCAPE" },
    });
  });

  it("executes shell commands in the workspace and truncates oversized output", async () => {
    harness = await createHarness(root, { maxOutputBytes: 256 });

    const normal = await rpc(harness.url, {
      method: "shell.exec",
      command: "printf 'hello sandbox' && printf 'warning' >&2",
    });
    expect(normal.status).toBe(200);
    const normalResult = (normal.body as { ok: true; result: SandboxShellExecResult }).result;
    expect(normalResult).toMatchObject({
      exitCode: 0,
      stdout: "hello sandbox",
      stderr: "warning",
      timedOut: false,
      truncated: false,
    });
    expect(normalResult.durationMs).toBeGreaterThanOrEqual(0);

    const large = await rpc(harness.url, {
      method: "shell.exec",
      command: "node -e \"process.stdout.write('x'.repeat(5000))\"",
    });
    expect(large.status).toBe(200);
    const largeResult = (large.body as { ok: true; result: SandboxShellExecResult }).result;
    expect(largeResult.truncated).toBe(true);
    expect(Buffer.byteLength(largeResult.stdout)).toBeLessThanOrEqual(256);
    expect(largeResult.exitCode).toBe(0);
  });

  it("kills a command that exceeds its timeout and reports the timeout", async () => {
    harness = await createHarness(root, {
      defaultCommandTimeoutMs: 5_000,
      maxCommandTimeoutMs: 5_000,
    });

    const startedAt = Date.now();
    const timedOut = await rpc(harness.url, {
      method: "shell.exec",
      command: "sleep 5",
      timeoutMs: 150,
    });
    const elapsed = Date.now() - startedAt;
    expect(timedOut.status).toBe(200);
    const result = (timedOut.body as { ok: true; result: SandboxShellExecResult }).result;
    expect(result.timedOut).toBe(true);
    expect(result.exitCode).toBeNull();
    expect(elapsed).toBeLessThan(2_000);
    expect(result.durationMs).toBeLessThan(2_000);
  });

  it("returns structured errors for missing files and malformed requests", async () => {
    harness = await createHarness(root);
    const missing = await rpc(harness.url, {
      method: "fs.read",
      path: "does-not-exist.txt",
    });
    expect(missing.status).toBe(404);
    expect(missing.body).toMatchObject({
      ok: false,
      error: { code: "NOT_FOUND" },
    });

    const invalid = await fetch(`${harness.url}/rpc`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ method: "fs.read" }),
    });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({
      ok: false,
      error: { code: "INVALID_REQUEST" },
    });
  });
});

describe("SandboxWorkspace guard rails", () => {
  it("throws a typed path escape error before touching the filesystem", async () => {
    const { mkdtemp, rm } = await import("node:fs/promises");
    const cache = path.resolve(process.cwd(), "..", "..", ".cache", "test-tmp");
    await mkdir(cache, { recursive: true });
    const dir = await mkdtemp(path.join(cache, "sandbox-workspace-"));
    try {
      const { SandboxWorkspace } = await import("../src/workspace.js");
      const workspace = new SandboxWorkspace({ root: path.join(dir, "root") });
      await expect(workspace.readFile("../escape.txt")).rejects.toBeInstanceOf(
        SandboxWorkspaceError,
      );
      await mkdir(path.join(dir, "root"), { recursive: true });
      await expect(workspace.readFile("../escape.txt")).rejects.toMatchObject({
        code: "PATH_ESCAPE",
        status: 403,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("Sandbox binary write encoding", () => {
  it("writes base64 encoded bytes without UTF-8 corruption", async () => {
    const { mkdtemp, mkdir, rm } = await import("node:fs/promises");
    const cache = path.resolve(process.cwd(), "..", "..", ".cache", "test-tmp");
    await mkdir(cache, { recursive: true });
    const root = await mkdtemp(path.join(cache, "sandbox-binary-"));
    const harness = await createHarness(root);
    try {
      const payload = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);
      const written = await rpc(harness.url, {
        method: "fs.write",
        path: "uploads/image.png",
        content: payload.toString("base64"),
        encoding: "base64",
      });
      expect(written.status).toBe(200);
      const { readFile } = await import("node:fs/promises");
      const onDisk = await readFile(path.join(root, "workspace", "uploads", "image.png"));
      expect(Buffer.compare(onDisk, payload)).toBe(0);
    } finally {
      await harness.close();
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("Sandbox artifact persistence and workspace reset RPC", () => {
  let root: string;
  let cleanupRoot: (() => Promise<void>) | null = null;
  let harness: SandboxTestHarness | null = null;

  beforeEach(async () => {
    const { mkdtemp } = await import("node:fs/promises");
    const cache = path.resolve(process.cwd(), "..", "..", ".cache", "test-tmp");
    await mkdir(cache, { recursive: true });
    root = await mkdtemp(path.join(cache, "sandbox-artifacts-"));
    cleanupRoot = async () => {
      const { rm } = await import("node:fs/promises");
      await rm(root, { recursive: true, force: true });
    };
  });

  afterEach(async () => {
    await harness?.close();
    harness = null;
    await cleanupRoot?.();
    cleanupRoot = null;
  });

  it("publishes, reads and deletes Artifacts outside the workspace and rejects escaping paths", async () => {
    harness = await createHarness(root, { maxArtifactBytes: 64 });
    await writeFileOnDisk(path.join(harness.outside, "secret.txt"), "TOP-SECRET");
    await mkdir(path.join(harness.root, "reports"), { recursive: true });
    await writeFileOnDisk(
      path.join(harness.root, "reports", "summary.md"),
      "# Delivered report\n",
    );

    const escape = await rpc(harness.url, {
      method: "artifact.publish",
      artifactId: "artifact-escape",
      path: "../outside/secret.txt",
    });
    expect(escape.status).toBe(403);
    expect(escape.body).toMatchObject({
      ok: false,
      error: { code: "PATH_ESCAPE" },
    });

    const missing = await rpc(harness.url, {
      method: "artifact.publish",
      artifactId: "artifact-missing",
      path: "reports/missing.md",
    });
    expect(missing.status).toBe(404);
    expect(missing.body).toMatchObject({
      ok: false,
      error: { code: "NOT_FOUND" },
    });

    const invalidId = await rpc(harness.url, {
      method: "artifact.publish",
      artifactId: "../escape",
      path: "reports/summary.md",
    });
    expect(invalidId.status).toBe(400);
    expect(invalidId.body).toMatchObject({
      ok: false,
      error: { code: "INVALID_REQUEST" },
    });

    const published = await rpc(harness.url, {
      method: "artifact.publish",
      artifactId: "artifact-1",
      path: "reports/summary.md",
    });
    expect(published.status).toBe(200);
    expect(published.body).toMatchObject({
      ok: true,
      result: { artifactId: "artifact-1", size: 19 },
    });
    expect(
      await readFile(path.join(harness.artifactsRoot, "artifact-1"), "utf8"),
    ).toBe("# Delivered report\n");

    const read = await rpc(harness.url, {
      method: "artifact.read",
      artifactId: "artifact-1",
    });
    expect(read.status).toBe(200);
    const readResult = (
      read.body as {
        ok: true;
        result: { artifactId: string; contentBase64: string; size: number };
      }
    ).result;
    expect(readResult.artifactId).toBe("artifact-1");
    expect(readResult.size).toBe(19);
    expect(Buffer.from(readResult.contentBase64, "base64").toString("utf8")).toBe(
      "# Delivered report\n",
    );

    const deleted = await rpc(harness.url, {
      method: "artifact.delete",
      artifactId: "artifact-1",
    });
    expect(deleted.status).toBe(200);
    expect(deleted.body).toMatchObject({
      ok: true,
      result: { artifactId: "artifact-1", deleted: true },
    });
    expect(existsSync(path.join(harness.artifactsRoot, "artifact-1"))).toBe(false);

    const deleteAgain = await rpc(harness.url, {
      method: "artifact.delete",
      artifactId: "artifact-1",
    });
    expect(deleteAgain.status).toBe(200);
    expect(deleteAgain.body).toMatchObject({
      ok: true,
      result: { artifactId: "artifact-1", deleted: false },
    });
  });

  it("resets workspace contents and tracked background processes while preserving artifacts and the browser profile by default", async () => {
    harness = await createHarness(root);
    await writeFileOnDisk(path.join(harness.root, "temp.txt"), "temporary");
    await mkdir(path.join(harness.root, "reports"), { recursive: true });
    await writeFileOnDisk(
      path.join(harness.root, "reports", "final.md"),
      "# Final deliverable\n",
    );
    await mkdir(path.join(harness.browserProfileRoot, "Default"), {
      recursive: true,
    });
    await writeFileOnDisk(
      path.join(harness.browserProfileRoot, "Default", "Cookies"),
      "session-cookie",
    );

    const published = await rpc(harness.url, {
      method: "artifact.publish",
      artifactId: "artifact-durable",
      path: "reports/final.md",
    });
    expect(published.status).toBe(200);

    const background = await rpc(harness.url, {
      method: "shell.exec",
      command: "sleep 30 >/dev/null 2>&1 & echo $!",
    });
    expect(background.status).toBe(200);
    const backgroundResult = (
      background.body as { ok: true; result: { stdout: string; exitCode: number } }
    ).result;
    expect(backgroundResult.exitCode).toBe(0);
    const backgroundPid = Number(backgroundResult.stdout.trim());
    expect(Number.isInteger(backgroundPid) && backgroundPid > 0).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 100));

    const reset = await rpc(harness.url, {
      method: "workspace.reset",
    });
    expect(reset.status).toBe(200);
    expect(reset.body).toMatchObject({
      ok: true,
      result: {
        cleared: true,
        browserProfileCleared: false,
        artifactsPreserved: true,
      },
    });
    const { readdir } = await import("node:fs/promises");
    expect(await readdir(harness.root)).toEqual([]);
    expect(
      await readFile(
        path.join(harness.browserProfileRoot, "Default", "Cookies"),
        "utf8",
      ),
    ).toBe("session-cookie");
    expect(
      await readFile(path.join(harness.artifactsRoot, "artifact-durable"), "utf8"),
    ).toBe("# Final deliverable\n");

    const deadline = Date.now() + 2_000;
    let processGone = false;
    while (Date.now() < deadline) {
      try {
        process.kill(backgroundPid, 0);
      } catch {
        processGone = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(processGone).toBe(true);

    await writeFileOnDisk(path.join(harness.root, "later.txt"), "temporary again");
    const resetWithBrowser = await rpc(harness.url, {
      method: "workspace.reset",
      clearBrowserProfile: true,
    });
    expect(resetWithBrowser.status).toBe(200);
    expect(resetWithBrowser.body).toMatchObject({
      ok: true,
      result: {
        cleared: true,
        browserProfileCleared: true,
        artifactsPreserved: true,
      },
    });
    expect(await readdir(harness.root)).toEqual([]);
    expect(await readdir(harness.browserProfileRoot)).toEqual([]);
    expect(
      await readFile(path.join(harness.artifactsRoot, "artifact-durable"), "utf8"),
    ).toBe("# Final deliverable\n");
  });
});
