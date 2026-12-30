import { mkdir } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SandboxWorkspace } from "@muse/sandbox";
import type { ApiErrorBody, ArtifactResponse } from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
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
import { connectRealtime } from "./ws-helpers.js";

class LocalSandboxClient implements SandboxClientLike {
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

describe("PUT /api/artifacts/:artifactId/content", () => {
  let temp: TempDir;
  let cp: ControlPlane | null = null;
  let server: RunningServer | null = null;
  let sandbox: LocalSandboxClient;

  beforeEach(async () => {
    temp = await createTempDir("artifact-content-update");
    const workspaceRoot = path.join(temp.dir, "workspace");
    const artifactsRoot = path.join(temp.dir, "artifacts");
    const browserProfileRoot = path.join(temp.dir, "browser-profile");
    await mkdir(workspaceRoot, { recursive: true });
    await mkdir(browserProfileRoot, { recursive: true });
    sandbox = new LocalSandboxClient(
      new SandboxWorkspace({
        root: workspaceRoot,
        artifactsRoot,
        browserProfileRoot,
      }),
    );
  });

  afterEach(async () => {
    await server?.close();
    server = null;
    cp?.close();
    cp = null;
    await temp.cleanup();
  });

  async function bootAuthenticated() {
    cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      sandboxClient: sandbox,
      approvalSweepIntervalMs: 0,
      routineSweepIntervalMs: 0,
      heartbeatSweepIntervalMs: 0,
    });
    server = await startHttpServer(cp.app);
    const setupRes = await fetch(`${server.url}/api/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    expect(setupRes.status).toBe(201);
    return { cp, server, cookie: sessionCookieFrom(setupRes) };
  }

  it("persists updated Markdown content and title, sets Cache-Control: no-store, and broadcasts artifact.updated", async () => {
    const { cp: plane, server: srv, cookie } = await bootAuthenticated();
    await sandbox.writeFile("docs/weekly.md", "# Weekly\n\nInitial draft\n");
    const created = await plane.artifacts.publish({
      path: "docs/weekly.md",
      title: "Weekly Report",
      threadId: "main",
      runId: "run-1",
    });

    const socket = await connectRealtime(srv.url, cookie);
    try {
      socket.events.length = 0;
      const updatedMarkdown = "# Weekly Report\n\n## Highlights\n\nShipped live editor.\n";
      const putRes = await fetch(
        `${srv.url}/api/artifacts/${created.id}/content`,
        {
          method: "PUT",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify({
            content: updatedMarkdown,
            title: "Weekly Report v2",
          }),
        },
      );
      expect(putRes.status).toBe(200);
      expect(putRes.headers.get("cache-control")).toBe("no-store");

      const body = await readJson<ArtifactResponse>(putRes);
      expect(body.artifact).toMatchObject({
        id: created.id,
        title: "Weekly Report v2",
        fileName: "weekly.md",
        kind: "markdown",
        mimeType: "text/markdown",
        size: Buffer.byteLength(updatedMarkdown),
      });
      expect(body.artifact.updatedAt).toBeTruthy();

      const getRes = await fetch(
        `${srv.url}/api/artifacts/${created.id}/content`,
        { headers: { cookie } },
      );
      expect(getRes.status).toBe(200);
      expect(getRes.headers.get("cache-control")).toBe("no-store");
      expect(await getRes.text()).toBe(updatedMarkdown);

      const event = await socket.waitFor(
        (evt) =>
          evt.type === "artifact.updated" && evt.artifact?.id === created.id,
      );
      expect(event.type).toBe("artifact.updated");
      if (event.type === "artifact.updated") {
        expect(event.artifact.title).toBe("Weekly Report v2");
        expect(event.artifact.size).toBe(Buffer.byteLength(updatedMarkdown));
      }
    } finally {
      await socket.close();
    }
  });

  it("rejects empty content, invalid title, binary artifacts, unknown ids, and unauthenticated requests", async () => {
    const { cp: plane, server: srv, cookie } = await bootAuthenticated();
    await sandbox.writeFile("docs/notes.md", "# Notes\n");
    const doc = await plane.artifacts.publish({
      path: "docs/notes.md",
      title: "Notes",
      threadId: "main",
      runId: "run-1",
    });
    await sandbox.writeFileBytes(
      "images/cover.png",
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    );
    const png = await plane.artifacts.publish({
      path: "images/cover.png",
      title: "Cover",
      threadId: "main",
      runId: "run-1",
    });

    // Empty content -> 400 VALIDATION_ERROR with no-store.
    const emptyRes = await fetch(`${srv.url}/api/artifacts/${doc.id}/content`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ content: "" }),
    });
    expect(emptyRes.status).toBe(400);
    expect(emptyRes.headers.get("cache-control")).toBe("no-store");
    expect((await readJson<ApiErrorBody>(emptyRes)).error.code).toBe(
      "VALIDATION_ERROR",
    );

    // Whitespace-only title -> 400 VALIDATION_ERROR.
    const badTitleRes = await fetch(
      `${srv.url}/api/artifacts/${doc.id}/content`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ content: "# Valid", title: "   " }),
      },
    );
    expect(badTitleRes.status).toBe(400);
    expect((await readJson<ApiErrorBody>(badTitleRes)).error.code).toBe(
      "VALIDATION_ERROR",
    );

    // Non-editable binary artifact -> 400 ARTIFACT_NOT_EDITABLE.
    const binaryRes = await fetch(
      `${srv.url}/api/artifacts/${png.id}/content`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ content: "not a png" }),
      },
    );
    expect(binaryRes.status).toBe(400);
    expect(binaryRes.headers.get("cache-control")).toBe("no-store");
    expect((await readJson<ApiErrorBody>(binaryRes)).error.code).toBe(
      "ARTIFACT_NOT_EDITABLE",
    );

    // Unknown artifact -> 404 ARTIFACT_NOT_FOUND.
    const missingRes = await fetch(
      `${srv.url}/api/artifacts/does-not-exist/content`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ content: "# Missing" }),
      },
    );
    expect(missingRes.status).toBe(404);
    expect(missingRes.headers.get("cache-control")).toBe("no-store");
    expect((await readJson<ApiErrorBody>(missingRes)).error.code).toBe(
      "ARTIFACT_NOT_FOUND",
    );

    // Unauthenticated request -> 401.
    const unauthRes = await fetch(`${srv.url}/api/artifacts/${doc.id}/content`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "# Unauthorized" }),
    });
    expect(unauthRes.status).toBe(401);
  });
});
