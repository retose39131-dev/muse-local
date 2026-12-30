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
});
