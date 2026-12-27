import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SandboxBrowserError } from "../src/browser-config.js";
import {
  clampTimeout,
  normalizeBrowserRef,
  proxyFromEnvironment,
  sanitizeScreenshotPath,
} from "../src/browser-config.js";
import { createTempDir, type TempDir } from "./browser-helpers.js";
import { WorkspaceArtifactStore, normalizeArtifactId } from "../src/workspace-artifacts.js";
import {
  globToRegExp,
  normalizeRelativePath,
  resolveSafeWorkspacePath,
  SandboxWorkspaceError,
} from "../src/workspace-paths.js";
import {
  buildShellEnvironment,
  embedProxyCredentials,
  executeWorkspaceShell,
  scrubProxySecret,
} from "../src/workspace-shell.js";

const PROXY_KEYS = [
  "HTTP_PROXY",
  "http_proxy",
  "HTTPS_PROXY",
  "https_proxy",
] as const;

describe("Ticket 03 v8 Sandbox workspace path module", () => {
  let temp: TempDir;

  beforeEach(async () => {
    temp = await createTempDir("ticket03-v8-workspace-paths");
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  it("rejects empty, null-byte and absolute workspace paths with typed errors", () => {
    expect(() => normalizeRelativePath("  ")).toThrowError(SandboxWorkspaceError);
    expect(() => normalizeRelativePath("  ")).toThrowError(/must not be empty/);
    expect(() => normalizeRelativePath("a\0b")).toThrowError(/null byte/);
    expect(() => normalizeRelativePath("/etc/passwd")).toThrowError(
      expect.objectContaining({ code: "PATH_ESCAPE", status: 403 }),
    );
    expect(normalizeRelativePath(" nested/file.txt ")).toBe("nested/file.txt");
  });

  it("resolves safe relative paths and rejects traversal and escaping symlinks", async () => {
    const root = path.join(temp.dir, "workspace");
    const nested = await resolveSafeWorkspacePath(root, "dir/file.txt");
    expect(nested.relative).toBe("dir/file.txt");
    expect(nested.absolute).toBe(path.join(root, "dir", "file.txt"));

    await expect(
      resolveSafeWorkspacePath(root, "../escape.txt"),
    ).rejects.toMatchObject({ code: "PATH_ESCAPE", status: 403 });

    await mkdir(path.join(temp.dir, "outside"), { recursive: true });
    await writeFile(path.join(temp.dir, "outside", "secret.txt"), "secret");
    await symlink(
      path.join(temp.dir, "outside"),
      path.join(root, "linked-outside"),
      "dir",
    );
    await expect(
      resolveSafeWorkspacePath(root, "linked-outside/secret.txt"),
    ).rejects.toMatchObject({ code: "PATH_ESCAPE", status: 403 });
  });

  it("compiles workspace glob patterns with recursive, segment and escaping semantics", () => {
    expect(globToRegExp("**/*.md").test("docs/readme.md")).toBe(true);
    expect(globToRegExp("**/*.md").test("readme.md")).toBe(true);
    expect(globToRegExp("src/*.ts").test("src/index.ts")).toBe(true);
    expect(globToRegExp("src/*.ts").test("src/nested/index.ts")).toBe(false);
    expect(globToRegExp("file?.txt").test("file1.txt")).toBe(true);
    expect(globToRegExp("a+b.txt").test("a+b.txt")).toBe(true);
    expect(globToRegExp("a+b.txt").test("ab.txt")).toBe(false);
  });
});

describe("Ticket 03 v8 Sandbox workspace shell module", () => {
  let temp: TempDir;
  let savedEnv: Record<string, string | undefined>;

  beforeEach(async () => {
    temp = await createTempDir("ticket03-v8-workspace-shell");
    savedEnv = {};
    for (const key of PROXY_KEYS) savedEnv[key] = process.env[key];
  });

  afterEach(async () => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await temp.cleanup();
  });

  it("embeds encoded proxy credentials into existing proxy URLs only", () => {
    expect(
      embedProxyCredentials("http://127.0.0.1:4100/base", {
        username: "muse",
        password: "p@ss:word",
      }),
    ).toBe("http://muse:p%40ss%3Aword@127.0.0.1:4100/base");
    expect(
      embedProxyCredentials("http://old:secret@127.0.0.1:4100", {
        username: "u",
        password: "p",
      }),
    ).toBe("http://u:p@127.0.0.1:4100");
    expect(embedProxyCredentials("not a url", { username: "u", password: "p" })).toBe(
      "not a url",
    );
  });

  it("scrubs both raw and percent-encoded proxy secrets", () => {
    const proxyAuth = { username: "muse", password: "p@ss word" };
    expect(scrubProxySecret("leak p@ss word here", proxyAuth)).toBe(
      "leak [redacted] here",
    );
    expect(scrubProxySecret("encoded p%40ss%20word here", proxyAuth)).toBe(
      "encoded [redacted] here",
    );
    expect(scrubProxySecret("nothing to hide")).toBe("nothing to hide");
  });

  it("builds shell environments with MUSE_WORKSPACE_ROOT and proxy credentials only when configured", () => {
    process.env.HTTP_PROXY = "http://127.0.0.1:4100";
    process.env.HTTPS_PROXY = "https://proxy.internal:8443";
    delete process.env.http_proxy;
    delete process.env.https_proxy;

    const env = buildShellEnvironment(path.join(temp.dir, "root"), {
      username: "muse",
      password: "token-123",
    });
    expect(env.MUSE_WORKSPACE_ROOT).toBe(path.join(temp.dir, "root"));
    expect(env.HTTP_PROXY).toBe("http://muse:token-123@127.0.0.1:4100");
    expect(env.HTTPS_PROXY).toBe("https://muse:token-123@proxy.internal:8443");
    expect(env.http_proxy).toBeUndefined();
    expect(env.https_proxy).toBeUndefined();

    const plain = buildShellEnvironment(path.join(temp.dir, "root"));
    expect(plain.HTTP_PROXY).toBe("http://127.0.0.1:4100");
  });

  it("executes a shell command with bounded output and scrubs proxy secrets from stdout", async () => {
    process.env.HTTP_PROXY = "http://127.0.0.1:4100";
    const root = path.join(temp.dir, "root");
    const result = await executeWorkspaceShell({
      root,
      command: `node -e 'console.log(process.env.HTTP_PROXY); console.log("p".repeat(200))'`,
      timeoutMs: 5_000,
      maxOutputBytes: 120,
      proxyAuth: { username: "muse", password: "super-secret-token" },
      processGroups: new Set<number>(),
    });
    expect(result.exitCode).toBe(0);
    expect(result.timedOut).toBe(false);
    expect(result.truncated).toBe(true);
    expect(result.stdout).not.toContain("super-secret-token");
    expect(result.stdout).toContain("[redacted]");
  });
});

describe("Ticket 03 v8 Sandbox workspace artifact module", () => {
  let temp: TempDir;

  beforeEach(async () => {
    temp = await createTempDir("ticket03-v8-workspace-artifacts");
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  it("validates artifact ids and rejects traversal", () => {
    expect(normalizeArtifactId("  report-1.final_2  ")).toBe("report-1.final_2");
    for (const invalid of ["", "../escape", "a/b", "-leading", ".hidden"]) {
      expect(() => normalizeArtifactId(invalid)).toThrowError(
        expect.objectContaining({ code: "INVALID_ARTIFACT_ID", status: 400 }),
      );
    }
  });

  it("publishes, reads and deletes artifacts inside the persistent artifacts root", async () => {
    const sourceDir = path.join(temp.dir, "workspace");
    const artifactsRoot = path.join(temp.dir, "artifacts");
    await mkdir(sourceDir, { recursive: true });
    const sourcePath = path.join(sourceDir, "result.txt");
    await writeFile(sourcePath, "artifact body", "utf8");

    const store = new WorkspaceArtifactStore({
      artifactsRoot,
      maxArtifactBytes: 1024,
    });
    const published = await store.publish("report-1", {
      absolute: sourcePath,
      relative: "result.txt",
    });
    expect(published).toEqual({ artifactId: "report-1", size: 13 });

    const read = await store.read("report-1");
    expect(Buffer.from(read.contentBase64, "base64").toString("utf8")).toBe(
      "artifact body",
    );

    expect(await store.delete("report-1")).toEqual({
      artifactId: "report-1",
      deleted: true,
    });
    await expect(store.read("report-1")).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
    });
  });
});

describe("Ticket 03 v8 Sandbox browser config module", () => {
  it("sanitizes screenshot paths and blocks escapes", () => {
    expect(sanitizeScreenshotPath(" screenshots/form ", "run-1")).toBe(
      "screenshots/form.png",
    );
    expect(sanitizeScreenshotPath("already.png", "run-1")).toBe("already.png");
    expect(sanitizeScreenshotPath("", "run/a b@c")).toMatch(
      /^screenshots\/browser-run_a_b_c-\d+\.png$/,
    );
    expect(() => sanitizeScreenshotPath("..\\escape.png", "run-1")).toThrowError(
      expect.objectContaining({ code: "PATH_ESCAPE", status: 403 }),
    );
    expect(() => sanitizeScreenshotPath("/tmp/absolute.png", "run-1")).toThrowError(
      expect.objectContaining({ code: "PATH_ESCAPE", status: 403 }),
    );
    expect(() => sanitizeScreenshotPath("nested/../../escape.png", "run-1")).toThrowError(
      expect.objectContaining({ code: "PATH_ESCAPE", status: 403 }),
    );
  });

  it("normalizes browser element refs and wraps invalid refs", () => {
    expect(normalizeBrowserRef(" [ref=E12] ")).toBe("e12");
    expect(normalizeBrowserRef("e7")).toBe("e7");
    expect(() => normalizeBrowserRef("button-1")).toThrowError(SandboxBrowserError);
    expect(() => normalizeBrowserRef("button-1")).toThrowError(
      expect.objectContaining({ code: "BROWSER_REF_INVALID", status: 400 }),
    );
  });

  it("clamps browser timeouts and reads proxy environment fallbacks", () => {
    expect(clampTimeout(undefined, 5_000)).toBe(5_000);
    expect(clampTimeout(50, 5_000)).toBe(1_000);
    expect(clampTimeout(120_000, 5_000)).toBe(60_000);

    const saved = process.env.HTTPS_PROXY;
    process.env.HTTPS_PROXY = " http://127.0.0.1:4100 ";
    try {
      expect(proxyFromEnvironment()).toBe("http://127.0.0.1:4100");
    } finally {
      if (saved === undefined) delete process.env.HTTPS_PROXY;
      else process.env.HTTPS_PROXY = saved;
    }
  });
});
