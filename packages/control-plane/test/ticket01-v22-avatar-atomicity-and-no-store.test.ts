import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { Hono } from "hono";
import { SandboxWorkspace } from "@muse/sandbox";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyTransactionalAvatarUpdate,
  type AssistantProfileRow,
} from "../src/assistant/assistant-avatar.js";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { AssistantService } from "../src/assistant/service.js";
import { openDatabase } from "../src/db/client.js";
import type { MuseAppEnv } from "../src/http/context.js";
import { registerSandboxRoutes } from "../src/http/routes/sandbox-routes.js";
import {
  SandboxRpcError,
  type SandboxClientLike,
  type SandboxHealthOutcome,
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

const PNG_A = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03, 0x04,
]);
const JPEG_B = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

const PNG_A_DATA_URL = `data:image/png;base64,${PNG_A.toString("base64")}`;
const JPEG_B_DATA_URL = `data:image/jpeg;base64,${JPEG_B.toString("base64")}`;

const FAIL_UPDATE_TRIGGER_SQL = `
  CREATE TRIGGER fail_assistant_profile_update
  BEFORE UPDATE ON assistant_profile
  BEGIN
    SELECT RAISE(ABORT, 'simulated sqlite write failure');
  END;
`;

describe("Slice 1: Transactional Assistant avatar updates", () => {
  let temp: TempDir;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v22-avatar");
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  it("rolls back newly written custom avatar and preserves previous avatar when DB update throws", () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    const service = new AssistantService({
      db: handle.db,
      dataDir: temp.dir,
      clock: () => new Date("2026-12-30T00:00:00.000Z"),
      startWarming: false,
    });
    const avatarDir = path.join(temp.dir, "assistant");

    try {
      service.updateProfile({ avatarDataUrl: PNG_A_DATA_URL });
      const initialFiles = readdirSync(avatarDir);
      expect(initialFiles).toHaveLength(1);
      const fileA = initialFiles[0]!;
      expect(service.getAvatar()).toEqual({
        bytes: PNG_A,
        mimeType: "image/png",
      });

      handle.sqlite.exec(FAIL_UPDATE_TRIGGER_SQL);

      expect(() =>
        service.updateProfile({ avatarDataUrl: JPEG_B_DATA_URL }),
      ).toThrowError(/simulated sqlite write failure/);

      expect(readdirSync(avatarDir)).toEqual([fileA]);
      expect(service.getAvatar()).toEqual({
        bytes: PNG_A,
        mimeType: "image/png",
      });
    } finally {
      handle.close();
    }
  });

  it("keeps existing custom avatar intact when switching to preset fails during DB commit", () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    const service = new AssistantService({
      db: handle.db,
      dataDir: temp.dir,
      clock: () => new Date("2026-12-30T00:00:00.000Z"),
      startWarming: false,
    });
    const avatarDir = path.join(temp.dir, "assistant");

    try {
      service.updateProfile({ avatarDataUrl: PNG_A_DATA_URL });
      const fileA = readdirSync(avatarDir)[0]!;

      handle.sqlite.exec(FAIL_UPDATE_TRIGGER_SQL);

      expect(() =>
        service.updateProfile({ avatarPreset: "aurora" }),
      ).toThrowError(/simulated sqlite write failure/);

      expect(readdirSync(avatarDir)).toEqual([fileA]);
      expect(service.getAvatar()).toEqual({
        bytes: PNG_A,
        mimeType: "image/png",
      });
    } finally {
      handle.close();
    }
  });

  it("leaves existing custom avatar untouched on invalid inputs and deletes obsolete file only after successful commit", () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    let now = new Date("2026-12-30T00:00:00.000Z");
    const service = new AssistantService({
      db: handle.db,
      dataDir: temp.dir,
      clock: () => now,
      startWarming: false,
    });
    const avatarDir = path.join(temp.dir, "assistant");

    try {
      service.updateProfile({ avatarDataUrl: PNG_A_DATA_URL });
      const fileA = readdirSync(avatarDir)[0]!;

      expect(() =>
        service.updateProfile({ avatarDataUrl: "data:image/svg+xml;base64,PHN2Zz4=" }),
      ).toThrowError(/Avatar|base64/i);
      expect(() =>
        service.updateProfile({ avatarPreset: "invalid-preset" as never }),
      ).toThrowError(/Unsupported avatar preset/i);
      expect(() =>
        service.updateProfile({ name: "   ", avatarDataUrl: JPEG_B_DATA_URL }),
      ).toThrowError(/Assistant name is required/i);

      expect(readdirSync(avatarDir)).toEqual([fileA]);
      expect(service.getAvatar()).toEqual({
        bytes: PNG_A,
        mimeType: "image/png",
      });

      now = new Date("2026-12-30T00:01:00.000Z");
      service.updateProfile({ avatarDataUrl: JPEG_B_DATA_URL });
      const filesAfterReplace = readdirSync(avatarDir);
      expect(filesAfterReplace).toHaveLength(1);
      const fileB = filesAfterReplace[0]!;
      expect(fileB).not.toBe(fileA);
      expect(existsSync(path.join(avatarDir, fileA))).toBe(false);
      expect(service.getAvatar()).toEqual({
        bytes: JPEG_B,
        mimeType: "image/jpeg",
      });

      now = new Date("2026-12-30T00:02:00.000Z");
      service.updateProfile({ avatarPreset: "aurora" });
      expect(readdirSync(avatarDir)).toEqual([]);
      expect(service.getAvatar()).toBeNull();
    } finally {
      handle.close();
    }
  });

  it("writes replacement avatar before commit and deletes obsolete file strictly after commit succeeds", () => {
    const avatarDir = path.join(temp.dir, "assistant");
    const oldFile = "avatar-old.png";
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const service = new AssistantService({
        db: handle.db,
        dataDir: temp.dir,
        clock: () => new Date("2026-12-30T00:00:00.000Z"),
        startWarming: false,
      });
      service.updateProfile({ avatarDataUrl: PNG_A_DATA_URL });
      const initialFile = readdirSync(avatarDir)[0]!;
      writeFileSync(path.join(avatarDir, oldFile), PNG_A);

      const currentRow: AssistantProfileRow = {
        id: 1,
        name: "Muse",
        locale: "zh-CN",
        avatarKind: "custom",
        avatarPreset: "aurora",
        avatarFile: oldFile,
        avatarMimeType: "image/png",
        soulMarkdown: "",
        updatedAt: Date.now(),
      };

      let sawOldDuringCommit = false;
      let sawNewDuringCommit = false;
      let committedFile = "";
      const result = applyTransactionalAvatarUpdate(
        temp.dir,
        currentRow,
        { avatarDataUrl: JPEG_B_DATA_URL },
        1_767_052_800_000,
        (fields) => {
          committedFile = fields.avatarFile ?? "";
          sawOldDuringCommit = existsSync(path.join(avatarDir, oldFile));
          sawNewDuringCommit = existsSync(path.join(avatarDir, committedFile));
          return { committedFile };
        },
      );

      expect(result).toEqual({ committedFile });
      expect(sawOldDuringCommit).toBe(true);
      expect(sawNewDuringCommit).toBe(true);
      expect(existsSync(path.join(avatarDir, oldFile))).toBe(false);
      expect(existsSync(path.join(avatarDir, committedFile))).toBe(true);
      expect(existsSync(path.join(avatarDir, initialFile))).toBe(true);
    } finally {
      handle.close();
    }
  });
});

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

interface HttpHarness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
}

async function createHttpHarness(
  temp: TempDir,
  options: { sandboxConfigured: boolean },
): Promise<HttpHarness> {
  let sandboxClient: SandboxClientLike | undefined;
  if (options.sandboxConfigured) {
    const workspaceRoot = path.join(temp.dir, "workspace");
    const artifactsRoot = path.join(temp.dir, "artifacts");
    const browserProfileRoot = path.join(temp.dir, "browser-profile");
    await mkdir(workspaceRoot, { recursive: true });
    await mkdir(artifactsRoot, { recursive: true });
    await mkdir(browserProfileRoot, { recursive: true });
    sandboxClient = new LocalTempSandboxClient(
      new SandboxWorkspace({
        root: workspaceRoot,
        artifactsRoot,
        browserProfileRoot,
      }),
    );
  }
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    sandboxClient,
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
  return { cp, server, cookie: sessionCookieFrom(setup) };
}

function createSandboxRoutesTestApp(overrides: {
  sandboxClient?: Partial<SandboxClientLike>;
  browserSession?: Partial<{
    getState: () => Promise<unknown>;
    clearCookies: () => Promise<void>;
    thumbnail: (runId?: string) => Promise<{
      base64: string;
      mimeType: string;
      url: string;
    }>;
  }>;
}) {
  const app = new Hono<MuseAppEnv>();
  const sandboxClient = {
    isConfigured: () => true,
    health: vi.fn().mockResolvedValue({
      ok: true,
      health: { status: "ok", service: "muse-sandbox", version: "test" },
      latencyMs: 0,
    }),
    readFileRaw: vi.fn().mockRejectedValue(
      new SandboxRpcError("NOT_FOUND", "missing", 404),
    ),
    resetWorkspace: vi.fn().mockResolvedValue({
      cleared: true,
      browserProfileCleared: false,
    }),
    browserClearCookies: vi.fn().mockResolvedValue({ cleared: true }),
    browserThumbnail: vi.fn().mockResolvedValue({
      base64: PNG_A.toString("base64"),
      mimeType: "image/png",
      url: "https://example.com/live",
    }),
    ...overrides.sandboxClient,
  } as unknown as SandboxClientLike;

  const browserSession = {
    getState: vi.fn().mockResolvedValue({ status: "idle", tabs: [] }),
    clearCookies: vi.fn().mockResolvedValue(undefined),
    thumbnail: vi.fn().mockResolvedValue({
      base64: PNG_A.toString("base64"),
      mimeType: "image/png",
      url: "https://example.com/live",
    }),
    ...overrides.browserSession,
  };

  registerSandboxRoutes(app, {
    sandboxClient,
    systemFiles: {} as Parameters<typeof registerSandboxRoutes>[1]["systemFiles"],
    browserSession: browserSession as unknown as Parameters<
      typeof registerSandboxRoutes
    >[1]["browserSession"],
    chat: {
      startBrowserTakeover: vi.fn().mockResolvedValue({ status: "takeover" }),
      endBrowserTakeover: vi.fn().mockResolvedValue({ status: "released" }),
    } as unknown as Parameters<typeof registerSandboxRoutes>[1]["chat"],
  });

  return app;
}

describe("Slice 2: Remaining sensitive API Cache-Control: no-store & browser thumbnail safe headers", () => {
  let temp: TempDir;
  let harness: HttpHarness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v22-no-store");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("emits Cache-Control: no-store across all 7 sensitive route groups on 200 and 400/404 responses", async () => {
    harness = await createHttpHarness(temp, { sandboxConfigured: true });
    const authHeaders = { cookie: harness.cookie };
    const jsonHeaders = {
      cookie: harness.cookie,
      "content-type": "application/json",
    };

    const cases: Array<{
      label: string;
      method: string;
      path: string;
      body?: unknown;
      expectedStatus: number;
      checkExportHeaders?: boolean;
    }> = [
      // 1. Data controls
      {
        label: "data export 200",
        method: "GET",
        path: "/api/data/export",
        expectedStatus: 200,
        checkExportHeaders: true,
      },
      {
        label: "data reset 400",
        method: "POST",
        path: "/api/data/reset",
        body: { confirmation: "NOPE" },
        expectedStatus: 400,
      },
      // 2. Usage
      { label: "usage overview 200", method: "GET", path: "/api/usage/overview", expectedStatus: 200 },
      { label: "usage budgets get 200", method: "GET", path: "/api/usage/budgets", expectedStatus: 200 },
      { label: "usage budgets put 400", method: "PUT", path: "/api/usage/budgets", body: {}, expectedStatus: 400 },
      { label: "usage records 200", method: "GET", path: "/api/usage/records", expectedStatus: 200 },
      { label: "usage records bad limit 400", method: "GET", path: "/api/usage/records?limit=0", expectedStatus: 400 },
      { label: "run budget relax missing 404", method: "POST", path: "/api/runs/missing-run/budget/relax", expectedStatus: 404 },
      // 3. System
      { label: "system overview 200", method: "GET", path: "/api/system/overview", expectedStatus: 200 },
      { label: "system activity 200", method: "GET", path: "/api/system/activity", expectedStatus: 200 },
      // 4. Assistant settings
      { label: "settings assistant get 200", method: "GET", path: "/api/settings/assistant", expectedStatus: 200 },
      { label: "settings assistant put 400", method: "PUT", path: "/api/settings/assistant", body: { name: "   " }, expectedStatus: 400 },
      { label: "assistant profile get 200", method: "GET", path: "/api/assistant/profile", expectedStatus: 200 },
      { label: "assistant profile patch 400", method: "PATCH", path: "/api/assistant/profile", body: { avatarPreset: "invalid" }, expectedStatus: 400 },
      { label: "assistant status 200", method: "GET", path: "/api/assistant/status", expectedStatus: 200 },
      { label: "assistant avatar 404", method: "GET", path: "/api/assistant/avatar", expectedStatus: 404 },
      { label: "assistant soul get 200", method: "GET", path: "/api/assistant/soul", expectedStatus: 200 },
      { label: "assistant soul put 400", method: "PUT", path: "/api/assistant/soul", body: {}, expectedStatus: 400 },
      // 5. Owner & Heartbeat settings
      { label: "settings search get 200", method: "GET", path: "/api/settings/search", expectedStatus: 200 },
      { label: "settings owner get 200", method: "GET", path: "/api/settings/owner", expectedStatus: 200 },
      { label: "settings owner put 400", method: "PUT", path: "/api/settings/owner", body: { timezone: "Invalid/Zone" }, expectedStatus: 400 },
      { label: "heartbeat settings get 200", method: "GET", path: "/api/heartbeat/settings", expectedStatus: 200 },
      { label: "heartbeat settings put 400", method: "PUT", path: "/api/heartbeat/settings", body: { intervalMinutes: 0 }, expectedStatus: 400 },
      // 6. Sandbox files & System files
      { label: "sandbox files list 200", method: "GET", path: "/api/sandbox/files", expectedStatus: 200 },
      { label: "sandbox files content missing path 400", method: "GET", path: "/api/sandbox/files/content", expectedStatus: 400 },
      { label: "sandbox files raw missing path 400", method: "GET", path: "/api/sandbox/files/raw", expectedStatus: 400 },
      { label: "sandbox files delete missing path 400", method: "DELETE", path: "/api/sandbox/files", expectedStatus: 400 },
      { label: "system-files list 200", method: "GET", path: "/api/system-files", expectedStatus: 200 },
      { label: "system-files content missing path 400", method: "GET", path: "/api/system-files/content", expectedStatus: 400 },
      { label: "system-files content put 400", method: "PUT", path: "/api/system-files/content", body: {}, expectedStatus: 400 },
      // 7. Sandbox & Browser
      { label: "sandbox health 200", method: "GET", path: "/api/sandbox/health", expectedStatus: 200 },
      { label: "sandbox reset invalid 400", method: "POST", path: "/api/sandbox/reset", body: { clearBrowserProfile: "bad" }, expectedStatus: 400 },
      { label: "browser state 200", method: "GET", path: "/api/browser/state", expectedStatus: 200 },
      { label: "browser clear-cookies 503", method: "POST", path: "/api/browser/clear-cookies", expectedStatus: 503 },
      { label: "browser thumbnail 503", method: "GET", path: "/api/browser/thumbnail", expectedStatus: 503 },
    ];

    for (const testCase of cases) {
      const res = await fetch(`${harness.server.url}${testCase.path}`, {
        method: testCase.method,
        headers: testCase.body !== undefined ? jsonHeaders : authHeaders,
        body: testCase.body !== undefined ? JSON.stringify(testCase.body) : undefined,
      });
      expect(res.status, testCase.label).toBe(testCase.expectedStatus);
      expect(res.headers.get("cache-control") ?? "", testCase.label).toMatch(
        /\bno-store\b/i,
      );
      if (testCase.checkExportHeaders) {
        expect(res.headers.get("content-disposition"), testCase.label).toBe(
          'attachment; filename="muse-export.json"',
        );
      }
    }

    // Consume JSON on one check to ensure error envelopes still match expected structure.
    const relaxRes = await fetch(
      `${harness.server.url}/api/runs/missing-run/budget/relax`,
      { method: "POST", headers: authHeaders },
    );
    expect((await readJson<{ error: { code: string } }>(relaxRes)).error.code).toBe(
      "RUN_NOT_FOUND",
    );
  });

  it("emits Cache-Control: no-store on sandbox 503 unconfigured responses", async () => {
    harness = await createHttpHarness(temp, { sandboxConfigured: false });
    const authHeaders = { cookie: harness.cookie };

    for (const route of ["/api/sandbox/health", "/api/sandbox/files"]) {
      const res = await fetch(`${harness.server.url}${route}`, {
        headers: authHeaders,
      });
      expect(res.status, route).toBe(503);
      expect(res.headers.get("cache-control") ?? "", route).toMatch(
        /\bno-store\b/i,
      );
    }
  });

  it("enforces safe download headers on GET /api/browser/thumbnail while preserving x-browser-url and no-store on 404/503", async () => {
    const pngApp = createSandboxRoutesTestApp({});
    const missingRaw = await pngApp.request("/api/sandbox/files/raw?path=missing.txt");
    expect(missingRaw.status).toBe(404);
    expect(missingRaw.headers.get("cache-control") ?? "").toMatch(/\bno-store\b/i);

    const pngRes = await pngApp.request("/api/browser/thumbnail?runId=r1");
    expect(pngRes.status).toBe(200);
    expect(pngRes.headers.get("content-type")).toBe("image/png");
    expect(pngRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(pngRes.headers.get("content-security-policy")).toBe(
      "sandbox; default-src 'none'",
    );
    expect(pngRes.headers.get("cache-control")).toBe("no-store");
    expect(pngRes.headers.get("content-disposition") ?? "").toMatch(/^inline;/);
    expect(pngRes.headers.get("x-browser-url")).toBe("https://example.com/live");

    for (const activeMime of ["image/svg+xml", "text/html"]) {
      const activeApp = createSandboxRoutesTestApp({
        browserSession: {
          thumbnail: vi.fn().mockResolvedValue({
            base64: Buffer.from("<svg/>", "utf8").toString("base64"),
            mimeType: activeMime,
            url: `https://example.com/${activeMime}`,
          }),
        },
      });
      const res = await activeApp.request("/api/browser/thumbnail");
      expect(res.status, activeMime).toBe(200);
      expect(res.headers.get("x-content-type-options"), activeMime).toBe("nosniff");
      expect(res.headers.get("content-security-policy"), activeMime).toBe(
        "sandbox; default-src 'none'",
      );
      expect(res.headers.get("cache-control"), activeMime).toBe("no-store");
      expect(res.headers.get("content-disposition") ?? "", activeMime).toMatch(
        /^attachment;/,
      );
      expect(res.headers.get("content-type") ?? "", activeMime).toContain(
        "charset=utf-8",
      );
      expect(res.headers.get("x-browser-url"), activeMime).toBe(
        `https://example.com/${activeMime}`,
      );
    }

    const failingApp = createSandboxRoutesTestApp({
      browserSession: {
        thumbnail: vi.fn().mockRejectedValue(new Error("no active tab")),
      },
    });
    const errRes = await failingApp.request("/api/browser/thumbnail");
    expect(errRes.status).toBe(404);
    expect(errRes.headers.get("cache-control") ?? "").toMatch(/\bno-store\b/i);

    const unsupportedApp = createSandboxRoutesTestApp({
      sandboxClient: { browserThumbnail: undefined },
    });
    const unavailRes = await unsupportedApp.request("/api/browser/thumbnail");
    expect(unavailRes.status).toBe(503);
    expect(unavailRes.headers.get("cache-control") ?? "").toMatch(/\bno-store\b/i);
  });

  it("sanitizes untrusted CR/LF and non-ASCII characters in x-browser-url and enforces no-store on POST /api/sandbox/reset", async () => {
    const dirtyUrlApp = createSandboxRoutesTestApp({
      browserSession: {
        thumbnail: vi.fn().mockResolvedValue({
          base64: PNG_A.toString("base64"),
          mimeType: "image/png",
          url: "https://example.com/文档\r\nX-Injected: evil\u0007?q=1",
        }),
      },
    });
    const res = await dirtyUrlApp.request("/api/browser/thumbnail");
    expect(res.status).toBe(200);
    expect(res.headers.get("x-injected")).toBeNull();
    const browserUrl = res.headers.get("x-browser-url") ?? "";
    expect(browserUrl).toContain("https://example.com/");
    expect(browserUrl).not.toMatch(/[\r\n\u0000-\u001f\u007f]/);
    expect(res.headers.get("cache-control")).toBe("no-store");

    const resetRes = await dirtyUrlApp.request("/api/sandbox/reset", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ clearBrowserProfile: false }),
    });
    expect(resetRes.status).toBe(200);
    expect(resetRes.headers.get("cache-control") ?? "").toMatch(/\bno-store\b/i);
  });
});
