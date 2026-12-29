import { mkdir } from "node:fs/promises";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SandboxWorkspace } from "@muse/sandbox";
import type { ArtifactListResponse } from "@muse/shared";
import { ToolExecutionError } from "../src/agent/tools.js";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { AppError } from "../src/errors.js";
import { createFeedAgentTools } from "../src/feed/tools.js";
import {
  ACTIVE_CONTENT_MIME_TYPES,
  buildSafeDownloadHeaders,
  isActiveContentDownload,
} from "../src/http/content-headers.js";
import type { MuseAppEnv } from "../src/http/context.js";
import {
  createNoStoreMiddleware,
  registerNoStorePaths,
} from "../src/http/no-store.js";
import type {
  SandboxClientLike,
  SandboxHealthOutcome,
} from "../src/sandbox/client.js";
import {
  createTempDir,
  readJson,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type RunningServer,
  type TempDir,
} from "./helpers.js";

class LocalTempSandboxClient implements SandboxClientLike {
  constructor(private readonly workspace: SandboxWorkspace) {}
  isConfigured(): boolean {
    return true;
  }
  async health(): Promise<SandboxHealthOutcome> {
    return {
      ok: true,
      health: { status: "ok", service: "muse-sandbox", version: "test" },
      latencyMs: 0,
    };
  }
  readFile(filePath: string, options?: { signal?: AbortSignal }) {
    return this.workspace.readFile(filePath, { signal: options?.signal });
  }
  readFileRaw(filePath: string, options?: { signal?: AbortSignal }) {
    return this.workspace.readFileRaw(filePath, { signal: options?.signal });
  }
  writeFile(
    filePath: string,
    content: string,
    options?: { signal?: AbortSignal },
  ) {
    return this.workspace.writeFile(filePath, content, {
      signal: options?.signal,
    });
  }
  writeFileBytes(
    filePath: string,
    bytes: Uint8Array,
    options?: { signal?: AbortSignal },
  ) {
    return this.workspace.writeFile(
      filePath,
      Buffer.from(bytes).toString("base64"),
      { encoding: "base64", signal: options?.signal },
    );
  }
  deleteFile(filePath: string, options?: { signal?: AbortSignal }) {
    return this.workspace.deleteFile(filePath, { signal: options?.signal });
  }
  listDirectory(dirPath = ".", options?: { signal?: AbortSignal }) {
    return this.workspace.listDirectory(dirPath, { signal: options?.signal });
  }
  runShell(
    command: string,
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ) {
    return this.workspace.runShell(command, options);
  }
  publishArtifact(
    artifactId: string,
    sourcePath: string,
    options?: { signal?: AbortSignal },
  ) {
    return this.workspace.publishArtifact(artifactId, sourcePath, {
      signal: options?.signal,
    });
  }
  readArtifact(artifactId: string, options?: { signal?: AbortSignal }) {
    return this.workspace.readArtifact(artifactId, { signal: options?.signal });
  }
  deleteArtifact(artifactId: string, options?: { signal?: AbortSignal }) {
    return this.workspace.deleteArtifact(artifactId, {
      signal: options?.signal,
    });
  }
  resetWorkspace(options?: {
    clearBrowserProfile?: boolean;
    signal?: AbortSignal;
  }) {
    return this.workspace.resetWorkspace(options);
  }
}

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  sandbox: LocalTempSandboxClient;
}

async function createHarness(temp: TempDir): Promise<Harness> {
  const workspaceRoot = path.join(temp.dir, "workspace");
  const artifactsRoot = path.join(temp.dir, "artifacts");
  const browserProfileRoot = path.join(temp.dir, "browser-profile");
  await mkdir(workspaceRoot, { recursive: true });
  await mkdir(artifactsRoot, { recursive: true });
  await mkdir(browserProfileRoot, { recursive: true });
  const sandbox = new LocalTempSandboxClient(
    new SandboxWorkspace({
      root: workspaceRoot,
      artifactsRoot,
      browserProfileRoot,
    }),
  );
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    sandboxClient: sandbox,
    approvalSweepIntervalMs: 0,
    routineSweepIntervalMs: 0,
    heartbeatSweepIntervalMs: 0,
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  return { cp, server, cookie: sessionCookieFrom(setup), sandbox };
}

function expectSafeSandboxHeaders(
  headers: Headers,
  expectedDisposition: "attachment" | "inline",
  label: string,
): void {
  expect(headers.get("x-content-type-options"), label).toBe("nosniff");
  expect(headers.get("content-security-policy"), label).toBe(
    "sandbox; default-src 'none'",
  );
  expect(headers.get("cache-control"), label).toBe("no-store");
  expect(headers.get("content-disposition") ?? "", label).toMatch(
    new RegExp(`^${expectedDisposition};`),
  );
}

describe("Slice 1: Shared safe download headers for Artifacts and Sandbox raw files", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v20-headers");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("classifies active MIME types (case-insensitive, ignoring params) and active extensions", () => {
    expect([...ACTIVE_CONTENT_MIME_TYPES].sort()).toEqual([
      "application/xhtml+xml",
      "application/xml",
      "image/svg+xml",
      "text/html",
      "text/xml",
    ]);

    expect(isActiveContentDownload("page.txt", "TEXT/HTML; charset=utf-8")).toBe(
      true,
    );
    expect(
      isActiveContentDownload("icon.bin", "Image/SVG+XML; charset=utf-8"),
    ).toBe(true);
    expect(
      isActiveContentDownload("doc.dat", "application/xhtml+xml"),
    ).toBe(true);
    expect(isActiveContentDownload("feed.dat", "application/xml")).toBe(true);
    expect(isActiveContentDownload("feed.dat", "text/xml")).toBe(true);

    for (const activeFile of [
      "evil.html",
      "EVIL.HTML",
      "legacy.htm",
      "page.xhtml",
      "dir/vector.SVG",
      "data.xml",
    ]) {
      expect(
        isActiveContentDownload(activeFile, "text/plain"),
        activeFile,
      ).toBe(true);
    }

    expect(isActiveContentDownload("photo.png", "image/png")).toBe(false);
    expect(isActiveContentDownload("report.pdf", "application/pdf")).toBe(false);
    expect(isActiveContentDownload("notes.txt", "text/plain")).toBe(false);
  });

  it("builds safe download headers with utf-8 charset defaults and forced attachment for active content", () => {
    const htmlHeaders = buildSafeDownloadHeaders({
      fileName: "dir/报告.html",
      mimeType: "text/html",
      byteLength: 42,
      download: false,
    });
    expect(htmlHeaders).toEqual({
      "content-type": "text/html; charset=utf-8",
      "content-length": "42",
      "content-disposition": `attachment; filename="_.html"; filename*=UTF-8''${encodeURIComponent("报告.html")}`,
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox; default-src 'none'",
      "cache-control": "no-store",
    });

    const alreadyCharset = buildSafeDownloadHeaders({
      fileName: "data.json",
      mimeType: "application/json; charset=utf-8",
      byteLength: 10,
      download: false,
    });
    expect(alreadyCharset["content-type"]).toBe(
      "application/json; charset=utf-8",
    );
    expect(alreadyCharset["content-disposition"]).toMatch(/^inline;/);

    const ndjsonHeaders = buildSafeDownloadHeaders({
      fileName: "events.ndjson",
      mimeType: "application/x-ndjson",
      byteLength: 5,
    });
    expect(ndjsonHeaders["content-type"]).toBe(
      "application/x-ndjson; charset=utf-8",
    );

    const xmlHeaders = buildSafeDownloadHeaders({
      fileName: "payload.xml",
      mimeType: "application/xml",
      byteLength: 12,
      download: false,
    });
    expect(xmlHeaders["content-type"]).toBe("application/xml; charset=utf-8");
    expect(xmlHeaders["content-disposition"]).toMatch(/^attachment;/);

    const xhtmlHeaders = buildSafeDownloadHeaders({
      fileName: "page.xhtml",
      mimeType: "application/xhtml+xml",
      byteLength: 15,
      download: false,
    });
    expect(xhtmlHeaders["content-type"]).toBe(
      "application/xhtml+xml; charset=utf-8",
    );
    expect(xhtmlHeaders["content-disposition"]).toMatch(/^attachment;/);

    const pngInline = buildSafeDownloadHeaders({
      fileName: "photo.png",
      mimeType: "image/png",
      byteLength: 8,
      download: false,
    });
    expect(pngInline["content-type"]).toBe("image/png");
    expect(pngInline["content-disposition"]).toMatch(/^inline;/);

    const pngDownload = buildSafeDownloadHeaders({
      fileName: "photo.png",
      mimeType: "image/png",
      byteLength: 8,
      download: true,
    });
    expect(pngDownload["content-disposition"]).toMatch(/^attachment;/);
  });

  it("enforces sandbox CSP, nosniff, no-store, and forced attachment on /api/artifacts/:id/content", async () => {
    harness = await createHarness(temp);
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01,
    ]);
    const fixtures = [
      {
        path: "deliverables/space.html",
        title: "HTML Space",
        bytes: Buffer.from("<script>alert(1)</script>", "utf8"),
        expectedDisposition: "attachment" as const,
        expectUtf8: true,
      },
      {
        path: "deliverables/icon.svg",
        title: "SVG Vector",
        bytes: Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>',
          "utf8",
        ),
        expectedDisposition: "attachment" as const,
        expectUtf8: true,
      },
      {
        path: "deliverables/data.xml",
        title: "XML Feed",
        bytes: Buffer.from("<root><x>1</x></root>", "utf8"),
        expectedDisposition: "attachment" as const,
        expectUtf8: true,
      },
      {
        path: "deliverables/pixel.png",
        title: "PNG Image",
        bytes: pngBytes,
        expectedDisposition: "inline" as const,
        expectUtf8: false,
      },
      {
        path: "deliverables/report.pdf",
        title: "PDF Report",
        bytes: Buffer.from("%PDF-1.4\n% test\n", "utf8"),
        expectedDisposition: "inline" as const,
        expectUtf8: false,
      },
    ];

    for (const fixture of fixtures) {
      await harness.sandbox.writeFileBytes(fixture.path, fixture.bytes);
      await harness.cp.artifacts.publish({
        path: fixture.path,
        title: fixture.title,
        threadId: "main",
        runId: "run-v20-headers",
      });
    }

    const listRes = await fetch(`${harness.server.url}/api/artifacts`, {
      headers: { cookie: harness.cookie },
    });
    const list = await readJson<ArtifactListResponse>(listRes);
    const byTitle = new Map(list.artifacts.map((a) => [a.title, a]));

    for (const fixture of fixtures) {
      const artifact = byTitle.get(fixture.title)!;
      const res = await fetch(
        `${harness.server.url}/api/artifacts/${artifact.id}/content`,
        { headers: { cookie: harness.cookie } },
      );
      expect(res.status, fixture.title).toBe(200);
      expectSafeSandboxHeaders(
        res.headers,
        fixture.expectedDisposition,
        `Artifact ${fixture.title}`,
      );
      if (fixture.expectUtf8) {
        expect(res.headers.get("content-type"), fixture.title).toContain(
          "charset=utf-8",
        );
      }

      const dlRes = await fetch(
        `${harness.server.url}/api/artifacts/${artifact.id}/content?download=1`,
        { headers: { cookie: harness.cookie } },
      );
      expect(dlRes.status, `${fixture.title} download`).toBe(200);
      expectSafeSandboxHeaders(
        dlRes.headers,
        "attachment",
        `Artifact ${fixture.title} download`,
      );
    }
  });

  it("enforces sandbox CSP, nosniff, no-store, and forced attachment on /api/sandbox/files/raw including .xml and .xhtml", async () => {
    harness = await createHarness(temp);
    const files = [
      {
        path: "xss.html",
        bytes: Buffer.from("<h1>x</h1>", "utf8"),
        expectedDisposition: "attachment" as const,
      },
      {
        path: "xss.htm",
        bytes: Buffer.from("<h1>x</h1>", "utf8"),
        expectedDisposition: "attachment" as const,
      },
      {
        path: "xss.xhtml",
        bytes: Buffer.from(
          '<html xmlns="http://www.w3.org/1999/xhtml"><body>x</body></html>',
          "utf8",
        ),
        expectedDisposition: "attachment" as const,
      },
      {
        path: "xss.svg",
        bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', "utf8"),
        expectedDisposition: "attachment" as const,
      },
      {
        path: "data.xml",
        bytes: Buffer.from("<root>ok</root>", "utf8"),
        expectedDisposition: "attachment" as const,
      },
      {
        path: "photo.png",
        bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        expectedDisposition: "inline" as const,
      },
      {
        path: "report.pdf",
        bytes: Buffer.from("%PDF-1.4\n", "utf8"),
        expectedDisposition: "inline" as const,
      },
      {
        path: "notes.txt",
        bytes: Buffer.from("hello world", "utf8"),
        expectedDisposition: "inline" as const,
      },
    ];

    for (const file of files) {
      await harness.sandbox.writeFileBytes(file.path, file.bytes);
    }

    for (const file of files) {
      const res = await fetch(
        `${harness.server.url}/api/sandbox/files/raw?path=${encodeURIComponent(file.path)}`,
        { headers: { cookie: harness.cookie } },
      );
      expect(res.status, file.path).toBe(200);
      expectSafeSandboxHeaders(
        res.headers,
        file.expectedDisposition,
        `Sandbox raw ${file.path}`,
      );
    }
  });
});

describe("Slice 2: Feed backend URL scheme defense-in-depth", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v20-feed-url");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("rejects unsafe URLs across POST /api/feed, FeedService.create(), and publish_feed_post while normalizing blanks to null", async () => {
    harness = await createHarness(temp);
    const unsafeUrls = [
      "javascript:alert(1)",
      "  JaVaScRiPt:alert(1)  ",
      "data:text/html,<svg onload=alert(1)>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "not-a-url",
    ];

    for (const url of unsafeUrls) {
      const res = await fetch(`${harness.server.url}/api/feed`, {
        method: "POST",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "Bad link", url }),
      });
      expect(res.status, `POST /api/feed ${url}`).toBe(400);
      const body = await readJson<{ error: { code: string } }>(res);
      expect(body.error.code, `POST /api/feed ${url}`).toBe("VALIDATION_ERROR");

      let serviceError: unknown;
      try {
        harness.cp.feed.create({ title: "Direct bad link", url });
      } catch (error) {
        serviceError = error;
      }
      expect(serviceError, `FeedService.create ${url}`).toBeInstanceOf(AppError);
      expect((serviceError as AppError).status, url).toBe(400);
      expect((serviceError as AppError).code, url).toBe("VALIDATION_ERROR");
    }

    const publishTool = createFeedAgentTools(harness.cp.feed).find(
      (tool) => tool.name === "publish_feed_post",
    )!;
    await expect(
      publishTool.execute(
        { title: "Tool bad link", url: "javascript:alert(1)" },
        { threadId: "main", runId: "run-bad", signal: new AbortController().signal },
      ),
    ).rejects.toBeInstanceOf(ToolExecutionError);

    expect(harness.cp.feed.list()).toEqual([]);

    for (const blankUrl of [null, "", "   "]) {
      const res = await fetch(`${harness.server.url}/api/feed`, {
        method: "POST",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "Blank URL", url: blankUrl }),
      });
      expect(res.status).toBe(201);
      const body = await readJson<{ post: { url: string | null } }>(res);
      expect(body.post.url).toBeNull();
    }

    const directBlank = harness.cp.feed.create({
      title: "Direct blank",
      url: "   ",
    });
    expect(directBlank.url).toBeNull();

    const directUndefined = harness.cp.feed.create({
      title: "Direct undefined",
    });
    expect(directUndefined.url).toBeNull();

    for (const validUrl of ["http://localhost:8080/a", "https://example.com/b"]) {
      const res = await fetch(`${harness.server.url}/api/feed`, {
        method: "POST",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "Valid URL", url: validUrl }),
      });
      expect(res.status, validUrl).toBe(201);
      const body = await readJson<{ post: { url: string | null } }>(res);
      expect(body.post.url).toBe(validUrl);
    }

    const directValid = harness.cp.feed.create({
      title: "Direct valid",
      url: "https://example.com/a",
    });
    expect(directValid.url).toBe("https://example.com/a");
  });
});

describe("Slice 3: Unified post-next() Cache-Control: no-store middleware", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v20-no-store");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  function expectNoStore(res: Response, label: string): void {
    expect(
      res.headers.get("cache-control") ?? "",
      `${label} (status ${res.status}) must set Cache-Control: no-store`,
    ).toContain("no-store");
  }

  it("enforces Cache-Control: no-store on 200, 204, 302, 400, and thrown errors via createNoStoreMiddleware and registerNoStorePaths", async () => {
    const app = new Hono<MuseAppEnv>();
    app.onError((err, c) =>
      c.json(
        { error: { code: "ERROR", message: err.message } },
        err.message === "not-found" ? 404 : 500,
      ),
    );
    app.use("/direct/*", createNoStoreMiddleware());
    app.get("/direct/ok", (c) => {
      c.header("Cache-Control", "public, max-age=3600");
      return c.json({ ok: true }, 200);
    });
    app.get("/direct/empty", (c) => c.body(null, 204));
    app.get("/direct/redirect", (c) =>
      c.redirect("https://example.com/done", 302),
    );
    app.get("/direct/bad", (c) => c.json({ error: "bad" }, 400));
    app.get("/direct/not-found", () => {
      throw new Error("not-found");
    });
    app.get("/direct/crash", () => {
      throw new Error("boom");
    });

    registerNoStorePaths(app, ["/grouped", "/grouped/*"]);
    app.get("/grouped", (c) => c.json({ grouped: true }, 200));
    app.get("/grouped/err", () => {
      throw new Error("not-found");
    });

    for (const [route, expectedStatus] of [
      ["/direct/ok", 200],
      ["/direct/empty", 204],
      ["/direct/redirect", 302],
      ["/direct/bad", 400],
      ["/direct/not-found", 404],
      ["/direct/crash", 500],
      ["/grouped", 200],
      ["/grouped/err", 404],
    ] as const) {
      const res = await app.request(route);
      expect(res.status, route).toBe(expectedStatus);
      expectNoStore(res, route);
    }
  });

  it("enforces Cache-Control: no-store across auth, models, search, mcp, google, and webhook routes on success and error responses", async () => {
    harness = await createHarness(temp);
    const base = harness.server.url;
    const authJsonHeaders = {
      cookie: harness.cookie,
      "content-type": "application/json",
    };
    const authHeaders = { cookie: harness.cookie };

    const checks: Array<{
      label: string;
      path: string;
      init?: RequestInit;
      statuses: number[];
    }> = [
      // 1. /api/auth/*
      { label: "GET /api/auth/status", path: "/api/auth/status", statuses: [200] },
      {
        label: "POST /api/auth/login (401)",
        path: "/api/auth/login",
        init: {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ password: "wrong-password" }),
        },
        statuses: [401],
      },
      { label: "GET /api/auth/me (401)", path: "/api/auth/me", statuses: [401] },
      {
        label: "GET /api/auth/me (200)",
        path: "/api/auth/me",
        init: { headers: authHeaders },
        statuses: [200],
      },
      {
        label: "GET /api/auth/sessions (200)",
        path: "/api/auth/sessions",
        init: { headers: authHeaders },
        statuses: [200],
      },
      {
        label: "DELETE /api/auth/sessions/missing (404)",
        path: "/api/auth/sessions/missing",
        init: { method: "DELETE", headers: authHeaders },
        statuses: [404],
      },
      {
        label: "PATCH /api/auth/passkeys/missing (404)",
        path: "/api/auth/passkeys/missing",
        init: {
          method: "PATCH",
          headers: authJsonHeaders,
          body: JSON.stringify({ name: "Laptop" }),
        },
        statuses: [404],
      },
      {
        label: "DELETE /api/auth/passkeys/missing (404)",
        path: "/api/auth/passkeys/missing",
        init: { method: "DELETE", headers: authHeaders },
        statuses: [404],
      },

      // 2. /api/settings/models & /api/settings/models/*
      {
        label: "GET /api/settings/models (200)",
        path: "/api/settings/models",
        init: { headers: authHeaders },
        statuses: [200],
      },
      {
        label: "POST /api/settings/models/providers (400)",
        path: "/api/settings/models/providers",
        init: {
          method: "POST",
          headers: authJsonHeaders,
          body: JSON.stringify({}),
        },
        statuses: [400],
      },
      {
        label: "POST /api/settings/models/providers (201)",
        path: "/api/settings/models/providers",
        init: {
          method: "POST",
          headers: authJsonHeaders,
          body: JSON.stringify({
            name: "NoStore Test Provider",
            protocol: "openai-compatible",
            baseUrl: "https://models.example.com/v1",
            apiKey: "sk-test-nostore",
            models: ["gpt-test"],
          }),
        },
        statuses: [201],
      },
      {
        label: "PUT /api/settings/models/providers/nonexistent",
        path: "/api/settings/models/providers/nonexistent",
        init: {
          method: "PUT",
          headers: authJsonHeaders,
          body: JSON.stringify({ apiKey: "sk-nope" }),
        },
        statuses: [400, 404],
      },
      {
        label: "DELETE /api/settings/models/providers/nonexistent",
        path: "/api/settings/models/providers/nonexistent",
        init: { method: "DELETE", headers: authHeaders },
        statuses: [400, 404],
      },

      // 3. /api/settings/search & /api/settings/search/*
      {
        label: "GET /api/settings/search (200)",
        path: "/api/settings/search",
        init: { headers: authHeaders },
        statuses: [200],
      },
      {
        label: "PUT /api/settings/search (400)",
        path: "/api/settings/search",
        init: {
          method: "PUT",
          headers: authJsonHeaders,
          body: JSON.stringify({}),
        },
        statuses: [400],
      },
      {
        label: "PUT /api/settings/search (200)",
        path: "/api/settings/search",
        init: {
          method: "PUT",
          headers: authJsonHeaders,
          body: JSON.stringify({ provider: "duckduckgo" }),
        },
        statuses: [200],
      },
      {
        label: "POST /api/settings/search/test (400)",
        path: "/api/settings/search/test",
        init: {
          method: "POST",
          headers: authJsonHeaders,
          body: JSON.stringify({ provider: "invalid-provider" }),
        },
        statuses: [400],
      },

      // 4. /api/connectors/mcp & /api/connectors/mcp/*
      {
        label: "GET /api/connectors/mcp (200)",
        path: "/api/connectors/mcp",
        init: { headers: authHeaders },
        statuses: [200],
      },
      {
        label: "POST /api/connectors/mcp (400)",
        path: "/api/connectors/mcp",
        init: {
          method: "POST",
          headers: authJsonHeaders,
          body: JSON.stringify({ name: "" }),
        },
        statuses: [400],
      },
      {
        label: "DELETE /api/connectors/mcp/missing-server (404)",
        path: "/api/connectors/mcp/missing-server",
        init: { method: "DELETE", headers: authHeaders },
        statuses: [404],
      },

      // 5. /api/connectors/google & /api/connectors/google/*
      {
        label: "GET /api/connectors/google (200)",
        path: "/api/connectors/google",
        init: { headers: authHeaders },
        statuses: [200],
      },
      {
        label: "PUT /api/connectors/google/credentials (400)",
        path: "/api/connectors/google/credentials",
        init: {
          method: "PUT",
          headers: authJsonHeaders,
          body: JSON.stringify({}),
        },
        statuses: [400],
      },
      {
        label: "GET /api/connectors/google/authorize (400)",
        path: "/api/connectors/google/authorize",
        init: { headers: authHeaders, redirect: "manual" },
        statuses: [400],
      },
      {
        label: "GET /api/connectors/google/callback (302)",
        path: "/api/connectors/google/callback?error=access_denied",
        init: { headers: authHeaders, redirect: "manual" },
        statuses: [302],
      },
      {
        label: "DELETE /api/connectors/google (200)",
        path: "/api/connectors/google",
        init: { method: "DELETE", headers: authHeaders },
        statuses: [200],
      },
      {
        label: "PUT /api/connectors/google/permissions (400)",
        path: "/api/connectors/google/permissions",
        init: {
          method: "PUT",
          headers: authJsonHeaders,
          body: JSON.stringify({}),
        },
        statuses: [400],
      },
      {
        label: "PUT /api/connectors/google/permissions (200)",
        path: "/api/connectors/google/permissions",
        init: {
          method: "PUT",
          headers: authJsonHeaders,
          body: JSON.stringify({
            gmail: { read: "allow" },
          }),
        },
        statuses: [200],
      },

      // 6. /api/notifications/webhooks* & /api/webhooks*
      {
        label: "GET /api/notifications/webhooks (200)",
        path: "/api/notifications/webhooks",
        init: { headers: authHeaders },
        statuses: [200],
      },
      {
        label: "POST /api/notifications/webhooks (400)",
        path: "/api/notifications/webhooks",
        init: {
          method: "POST",
          headers: authJsonHeaders,
          body: JSON.stringify({}),
        },
        statuses: [400],
      },
      {
        label: "POST /api/notifications/webhooks (201)",
        path: "/api/notifications/webhooks",
        init: {
          method: "POST",
          headers: authJsonHeaders,
          body: JSON.stringify({
            name: "NoStore Webhook",
            url: "https://hooks.example.com/notify",
            enabled: false,
          }),
        },
        statuses: [201],
      },
      {
        label: "PUT /api/notifications/webhooks/missing-id (404)",
        path: "/api/notifications/webhooks/missing-id",
        init: {
          method: "PUT",
          headers: authJsonHeaders,
          body: JSON.stringify({ name: "Updated" }),
        },
        statuses: [404],
      },
      {
        label: "DELETE /api/notifications/webhooks/missing-id (404)",
        path: "/api/notifications/webhooks/missing-id",
        init: { method: "DELETE", headers: authHeaders },
        statuses: [404],
      },
      {
        label: "GET /api/webhooks (200)",
        path: "/api/webhooks",
        init: { headers: authHeaders },
        statuses: [200],
      },
      {
        label: "POST /api/webhooks (400)",
        path: "/api/webhooks",
        init: {
          method: "POST",
          headers: authJsonHeaders,
          body: JSON.stringify({}),
        },
        statuses: [400],
      },
      {
        label: "DELETE /api/webhooks/missing-id (404)",
        path: "/api/webhooks/missing-id",
        init: { method: "DELETE", headers: authHeaders },
        statuses: [404],
      },
      {
        label: "GET /api/connectors (200)",
        path: "/api/connectors",
        init: { headers: authHeaders },
        statuses: [200],
      },
      {
        label: "GET /api/connectors/gmail/inbox (200)",
        path: "/api/connectors/gmail/inbox",
        init: { headers: authHeaders },
        statuses: [200],
      },
      {
        label: "GET /api/connectors/calendar/events (200)",
        path: "/api/connectors/calendar/events",
        init: { headers: authHeaders },
        statuses: [200],
      },
      {
        label: "GET /api/notifications/subscriptions (200)",
        path: "/api/notifications/subscriptions",
        init: { headers: authHeaders },
        statuses: [200],
      },
      {
        label: "GET /api/notifications/logs (200)",
        path: "/api/notifications/logs",
        init: { headers: authHeaders },
        statuses: [200],
      },
    ];

    for (const check of checks) {
      const res = await fetch(`${base}${check.path}`, check.init);
      expect(check.statuses, check.label).toContain(res.status);
      expectNoStore(res, check.label);
    }
  });

  it("enforces RFC 5987 escaping, +xml MIME attachment, trailing-slash basename, and CR/LF stripping in content-headers", async () => {
    const { buildSafeDownloadHeaders, isActiveContentDownload } = await import(
      "../src/http/content-headers.js"
    );
    expect(isActiveContentDownload("evil.html/", "application/octet-stream")).toBe(true);
    expect(isActiveContentDownload("feed.rss", "application/rss+xml")).toBe(true);
    expect(isActiveContentDownload("math.mml", "application/mathml+xml; charset=utf-8")).toBe(true);
    expect(isActiveContentDownload("transform.xslt", "application/octet-stream")).toBe(true);

    const headers = buildSafeDownloadHeaders({
      fileName: "dir/report (1) 'draft'*.pdf",
      mimeType: "application/pdf\r\nX-Injected: 1",
      byteLength: 42,
    });
    expect(headers["content-type"]).toBe("application/pdfX-Injected: 1");
    expect(headers["content-type"]).not.toMatch(/[\r\n]/);
    expect(headers["content-disposition"]).toContain(
      "filename*=UTF-8''report%20%281%29%20%27draft%27%2A.pdf",
    );

    const dotdotHeaders = buildSafeDownloadHeaders({
      fileName: "..",
      mimeType: "text/plain",
      byteLength: 5,
    });
    expect(dotdotHeaders["content-disposition"]).toContain('filename="file"');
  });

  it("redacts legacy unsafe persisted Feed URLs in FeedService.list()/get() output", async () => {
    const { openDatabase } = await import("../src/db/client.js");
    const { feedPosts } = await import("../src/db/schema.js");
    const { FeedService } = await import("../src/feed/service.js");
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const feed = new FeedService({ db: handle.db });
      handle.db
        .insert(feedPosts)
        .values({
          id: "feed_legacy_xss",
          title: "Legacy Post",
          content: "Legacy body",
          summary: null,
          url: "javascript:alert(1)",
          source: "legacy",
          category: null,
          tags: "[]",
          threadId: null,
          runId: null,
          liked: false,
          createdAt: Date.now(),
        })
        .run();
      expect(feed.get("feed_legacy_xss").url).toBeNull();
      expect(feed.list(10).find((item) => item.id === "feed_legacy_xss")?.url).toBeNull();
    } finally {
      handle.close();
    }
  });
});
