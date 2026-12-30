import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SpaceStateResponse } from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { artifacts } from "../src/db/schema.js";
import type { SandboxClientLike } from "../src/sandbox/client.js";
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

function createFakeSandbox(): SandboxClientLike {
  return {
    isConfigured: () => true,
    health: async () => ({ ok: true, detail: "ok" }),
    readFile: async (filePath) => ({ path: filePath, content: "", size: 0, truncated: false }),
    writeFile: async (filePath) => ({ path: filePath, bytesWritten: 0 }),
    listDirectory: async (dirPath = ".") => ({ path: dirPath, entries: [] }),
    runShell: async (command) => ({
      command, exitCode: 0, signal: null, stdout: "", stderr: "",
      timedOut: false, truncated: false, durationMs: 0,
    }),
    publishArtifact: async (artifactId) => ({ artifactId, size: 0 }),
    readArtifact: async (artifactId) => ({ artifactId, contentBase64: "", size: 0 }),
    deleteArtifact: async (artifactId) => ({ artifactId, deleted: true }),
    resetWorkspace: async () => ({ cleared: true, browserProfileCleared: false, artifactsPreserved: true }),
  };
}

describe("Interactive Space persistent state API", () => {
  let temp: TempDir;
  let cp: ControlPlane | null = null;
  let server: RunningServer | null = null;

  beforeEach(async () => {
    temp = await createTempDir("space-state");
  });

  afterEach(async () => {
    await server?.close();
    server = null;
    cp?.close();
    cp = null;
    await temp.cleanup();
  });

  it("persists interactive Space state across reloads and cleans up on delete", async () => {
    const dbPath = path.join(temp.dir, "muse.sqlite3");
    cp = createControlPlane({
      dataDir: temp.dir,
      dbPath,
      masterKey: TEST_MASTER_KEY,
      sandboxClient: createFakeSandbox(),
    });
    server = await startHttpServer(cp.app);
    const setupRes = await fetch(`${server.url}/api/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    const cookie = sessionCookieFrom(setupRes);

    const spaceId = "space-pg-ha-1";
    cp.db
      .insert(artifacts)
      .values({
        id: spaceId,
        title: "pg-ha 切换演练检查表",
        fileName: "pg-ha.html",
        sourcePath: "pg-ha.html",
        storagePath: "pg-ha.html",
        kind: "code",
        mimeType: "text/html",
        size: 1024,
        createdAt: Date.now(),
      })
      .run();

    // Default state is empty with no-store header.
    const initialRes = await fetch(
      `${server.url}/api/artifacts/${spaceId}/state`,
      { headers: { cookie } },
    );
    expect(initialRes.status).toBe(200);
    expect(initialRes.headers.get("cache-control")).toBe("no-store");
    expect(await readJson<SpaceStateResponse>(initialRes)).toEqual({
      artifactId: spaceId,
      state: {},
      updatedAt: null,
    });

    // Save checkbox progress state.
    const saveRes = await fetch(
      `${server.url}/api/artifacts/${spaceId}/state`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({
          state: {
            __controls: { "step-1": true, "step-2": true },
            notes: "Pre-check green",
          },
        }),
      },
    );
    expect(saveRes.status).toBe(200);
    expect(saveRes.headers.get("cache-control")).toBe("no-store");
    const saved = await readJson<SpaceStateResponse>(saveRes);
    expect(saved.state).toEqual({
      __controls: { "step-1": true, "step-2": true },
      notes: "Pre-check green",
    });
    expect(saved.updatedAt).not.toBeNull();

    // Missing artifact returns 404.
    const missingRes = await fetch(
      `${server.url}/api/artifacts/does-not-exist/state`,
      { headers: { cookie } },
    );
    expect(missingRes.status).toBe(404);

    // Oversized state rejected with 413.
    const hugeRes = await fetch(
      `${server.url}/api/artifacts/${spaceId}/state`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ state: { blob: "x".repeat(600 * 1024) } }),
      },
    );
    expect(hugeRes.status).toBe(413);

    // Persisted across Control Plane restarts.
    await server.close();
    cp.close();
    cp = createControlPlane({
      dataDir: temp.dir,
      dbPath,
      masterKey: TEST_MASTER_KEY,
      sandboxClient: createFakeSandbox(),
    });
    server = await startHttpServer(cp.app);
    const loginRes = await fetch(`${server.url}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    const loginCookie = sessionCookieFrom(loginRes);
    const reloaded = await readJson<SpaceStateResponse>(
      await fetch(`${server.url}/api/artifacts/${spaceId}/state`, {
        headers: { cookie: loginCookie },
      }),
    );
    expect(reloaded.state).toEqual({
      __controls: { "step-1": true, "step-2": true },
      notes: "Pre-check green",
    });

    const stateFilePath = path.join(temp.dir, "space-states", `${spaceId}.json`);
    expect(fs.existsSync(stateFilePath)).toBe(true);

    // Deleting the Artifact via HTTP purges its persisted Space state file on disk.
    const deleteRes = await fetch(`${server.url}/api/artifacts/${spaceId}`, {
      method: "DELETE",
      headers: { cookie: loginCookie },
    });
    expect(deleteRes.status).toBe(204);
    expect(fs.existsSync(stateFilePath)).toBe(false);
    const afterDeleteRes = await fetch(
      `${server.url}/api/artifacts/${spaceId}/state`,
      { headers: { cookie: loginCookie } },
    );
    expect(afterDeleteRes.status).toBe(404);
  });

  it("supports renaming, pinning, changing icon, and recording lastOpenedAt on Spaces across restarts", async () => {
    const dbPath = path.join(temp.dir, "muse-meta.sqlite3");
    cp = createControlPlane({
      dataDir: temp.dir,
      dbPath,
      masterKey: TEST_MASTER_KEY,
      sandboxClient: createFakeSandbox(),
    });
    server = await startHttpServer(cp.app);
    const setupRes = await fetch(`${server.url}/api/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    const cookie = sessionCookieFrom(setupRes);

    const spaceId = "space-usage-1";
    cp.db
      .insert(artifacts)
      .values({
        id: spaceId,
        title: "用量与账单",
        fileName: "usage.html",
        sourcePath: "usage.html",
        storagePath: "usage.html",
        kind: "code",
        mimeType: "text/html",
        size: 512,
        createdAt: Date.now() - 10_000,
      })
      .run();

    // Update title, pin to left rail, and set custom Space icon.
    const patchRes = await fetch(`${server.url}/api/artifacts/${spaceId}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ title: "用量与账单看板", pinned: true, icon: "chart" }),
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.headers.get("cache-control")).toBe("no-store");
    const patched = await readJson<{ artifact: { title: string; pinned?: boolean; icon?: string | null; updatedAt?: string } }>(patchRes);
    expect(patched.artifact.title).toBe("用量与账单看板");
    expect(patched.artifact.pinned).toBe(true);
    expect(patched.artifact.icon).toBe("chart");
    expect(patched.artifact.updatedAt).toBeTruthy();

    // Record open timestamp for "上次打开" sorting.
    const openRes = await fetch(`${server.url}/api/artifacts/${spaceId}/open`, {
      method: "POST",
      headers: { cookie },
    });
    expect(openRes.status).toBe(200);
    expect(openRes.headers.get("cache-control")).toBe("no-store");
    const opened = await readJson<{ artifact: { lastOpenedAt?: string | null } }>(openRes);
    expect(opened.artifact.lastOpenedAt).toBeTruthy();

    // Survives Control Plane restart and appears in GET /api/artifacts.
    await server.close();
    cp.close();
    cp = createControlPlane({
      dataDir: temp.dir,
      dbPath,
      masterKey: TEST_MASTER_KEY,
      sandboxClient: createFakeSandbox(),
    });
    server = await startHttpServer(cp.app);
    const loginRes = await fetch(`${server.url}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    const loginCookie = sessionCookieFrom(loginRes);
    const listBody = await readJson<{ artifacts: Array<{ id: string; title: string; pinned?: boolean; icon?: string | null; lastOpenedAt?: string | null }> }>(
      await fetch(`${server.url}/api/artifacts`, { headers: { cookie: loginCookie } }),
    );
    const item = listBody.artifacts.find((a) => a.id === spaceId);
    expect(item?.title).toBe("用量与账单看板");
    expect(item?.pinned).toBe(true);
    expect(item?.icon).toBe("chart");
    expect(item?.lastOpenedAt).toBe(opened.artifact.lastOpenedAt);

    // Negative cases: empty PATCH -> 400, invalid icon -> 400, unknown id -> 404.
    const emptyPatch = await fetch(`${server.url}/api/artifacts/${spaceId}`, {
      method: "PATCH",
      headers: { cookie: loginCookie, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(emptyPatch.status).toBe(400);

    const badIconPatch = await fetch(`${server.url}/api/artifacts/${spaceId}`, {
      method: "PATCH",
      headers: { cookie: loginCookie, "content-type": "application/json" },
      body: JSON.stringify({ icon: "not-a-valid-icon" }),
    });
    expect(badIconPatch.status).toBe(400);

    const missingPatch = await fetch(`${server.url}/api/artifacts/nonexistent-id`, {
      method: "PATCH",
      headers: { cookie: loginCookie, "content-type": "application/json" },
      body: JSON.stringify({ pinned: true }),
    });
    expect(missingPatch.status).toBe(404);
  });

  it("defaults HTML Spaces to pinned: true and persists explicit pinned: false across restarts", async () => {
    const dbPath = path.join(temp.dir, "muse-default-pin.sqlite3");
    cp = createControlPlane({
      dataDir: temp.dir,
      dbPath,
      masterKey: TEST_MASTER_KEY,
      sandboxClient: createFakeSandbox(),
    });
    server = await startHttpServer(cp.app);
    const setupRes = await fetch(`${server.url}/api/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    const cookie = sessionCookieFrom(setupRes);

    const now = Date.now();
    cp.db
      .insert(artifacts)
      .values([
        {
          id: "space-html-default",
          title: "默认置顶空间",
          fileName: "checklist.html",
          sourcePath: "checklist.html",
          storagePath: "checklist.html",
          kind: "code",
          mimeType: "text/html; charset=utf-8",
          size: 512,
          createdAt: now - 3_000,
        },
        {
          id: "space-htm-ext",
          title: "扩展名空间",
          fileName: "board.HTM",
          sourcePath: "board.HTM",
          storagePath: "board.HTM",
          kind: "code",
          mimeType: "application/octet-stream",
          size: 256,
          createdAt: now - 2_000,
        },
        {
          id: "doc-markdown",
          title: "普通文档",
          fileName: "notes.md",
          sourcePath: "notes.md",
          storagePath: "notes.md",
          kind: "markdown",
          mimeType: "text/markdown",
          size: 128,
          createdAt: now - 1_000,
        },
      ])
      .run();

    // Newly created & existing HTML Spaces default to pinned: true; non-HTML Artifacts stay undefined.
    const initialList = await readJson<{
      artifacts: Array<{ id: string; pinned?: boolean; lastOpenedAt?: string | null }>;
    }>(await fetch(`${server.url}/api/artifacts`, { headers: { cookie } }));
    expect(initialList.artifacts.find((a) => a.id === "space-html-default")?.pinned).toBe(true);
    expect(initialList.artifacts.find((a) => a.id === "space-htm-ext")?.pinned).toBe(true);
    expect(initialList.artifacts.find((a) => a.id === "doc-markdown")?.pinned).toBeUndefined();

    // Recording open metadata does not clear the default pinned: true on an HTML Space.
    const openRes = await fetch(`${server.url}/api/artifacts/space-html-default/open`, {
      method: "POST",
      headers: { cookie },
    });
    expect(openRes.status).toBe(200);
    const opened = await readJson<{ artifact: { pinned?: boolean; lastOpenedAt?: string | null } }>(openRes);
    expect(opened.artifact.pinned).toBe(true);
    expect(opened.artifact.lastOpenedAt).toBeTruthy();

    // Explicitly moving a Space to Library sets pinned: false and persists in space-metadata.json.
    const unpinRes = await fetch(`${server.url}/api/artifacts/space-html-default`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ pinned: false }),
    });
    expect(unpinRes.status).toBe(200);
    const unpinned = await readJson<{ artifact: { pinned?: boolean } }>(unpinRes);
    expect(unpinned.artifact.pinned).toBe(false);

    // Survives Control Plane restart: unpinned Space stays false, untouched HTML Space stays true.
    await server.close();
    cp.close();
    cp = createControlPlane({
      dataDir: temp.dir,
      dbPath,
      masterKey: TEST_MASTER_KEY,
      sandboxClient: createFakeSandbox(),
    });
    server = await startHttpServer(cp.app);
    const loginRes = await fetch(`${server.url}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    const loginCookie = sessionCookieFrom(loginRes);

    const afterRestart = await readJson<{
      artifacts: Array<{ id: string; pinned?: boolean }>;
    }>(await fetch(`${server.url}/api/artifacts`, { headers: { cookie: loginCookie } }));
    expect(afterRestart.artifacts.find((a) => a.id === "space-html-default")?.pinned).toBe(false);
    expect(afterRestart.artifacts.find((a) => a.id === "space-htm-ext")?.pinned).toBe(true);
    expect(afterRestart.artifacts.find((a) => a.id === "doc-markdown")?.pinned).toBeUndefined();

    // Re-pinning restores pinned: true.
    const repinRes = await fetch(`${server.url}/api/artifacts/space-html-default`, {
      method: "PATCH",
      headers: { cookie: loginCookie, "content-type": "application/json" },
      body: JSON.stringify({ pinned: true }),
    });
    expect(repinRes.status).toBe(200);
    expect((await readJson<{ artifact: { pinned?: boolean } }>(repinRes)).artifact.pinned).toBe(true);
  });
});
