import { mkdir } from "node:fs/promises";
import path from "node:path";
import { SandboxWorkspace } from "@muse/sandbox";
import type {
  AttachmentResponse,
  ThreadResponse,
} from "@muse/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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

interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
  };
}

async function createHttpHarness(temp: TempDir): Promise<HttpHarness> {
  const workspaceRoot = path.join(temp.dir, "workspace");
  const artifactsRoot = path.join(temp.dir, "artifacts");
  const browserProfileRoot = path.join(temp.dir, "browser-profile");
  await mkdir(workspaceRoot, { recursive: true });
  await mkdir(artifactsRoot, { recursive: true });
  await mkdir(browserProfileRoot, { recursive: true });

  const sandboxClient = new LocalTempSandboxClient(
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

function expectNoStore(response: Response, label: string): void {
  expect(response.headers.get("cache-control") ?? "", label).toMatch(
    /\bno-store\b/i,
  );
}

describe("Slice 1: Chat, Thread, Run & Activity Cache-Control: no-store coverage", () => {
  let temp: TempDir;
  let harness: HttpHarness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v23-chat-no-store");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("emits Cache-Control: no-store across thread, message, reaction, command, attachment, run, and activity routes (2xx and 400/404)", async () => {
    harness = await createHttpHarness(temp);
    const authHeaders = { cookie: harness.cookie };
    const jsonHeaders = {
      cookie: harness.cookie,
      "content-type": "application/json",
    };

    const request = async (
      label: string,
      method: string,
      routePath: string,
      expectedStatus: number,
      body?: unknown,
    ): Promise<Response> => {
      const res = await fetch(`${harness!.server.url}${routePath}`, {
        method,
        headers: body !== undefined ? jsonHeaders : authHeaders,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      expect(res.status, label).toBe(expectedStatus);
      expectNoStore(res, label);
      return res;
    };

    await request("GET /api/threads 200", "GET", "/api/threads", 200);

    const createThreadRes = await request(
      "POST /api/threads 201",
      "POST",
      "/api/threads",
      201,
      { title: "Side check" },
    );
    const createdThread = await readJson<ThreadResponse>(createThreadRes);
    const threadId = createdThread.thread.id;

    await request(
      "GET /api/threads/:threadId 200",
      "GET",
      `/api/threads/${threadId}`,
      200,
    );
    await request(
      "PATCH /api/threads/:threadId 200",
      "PATCH",
      `/api/threads/${threadId}`,
      200,
      { title: "Side check updated" },
    );
    await request(
      "POST /api/threads/:threadId/read 200",
      "POST",
      `/api/threads/${threadId}/read`,
      200,
    );
    await request(
      "GET /api/threads/:threadId/attachments 200",
      "GET",
      `/api/threads/${threadId}/attachments`,
      200,
    );

    const uploadAttachmentRes = await request(
      "POST /api/threads/:threadId/attachments 201",
      "POST",
      `/api/threads/${threadId}/attachments`,
      201,
      { name: "note.txt", mimeType: "text/plain", content: "hello" },
    );
    const uploadedAttachment =
      await readJson<AttachmentResponse>(uploadAttachmentRes);

    await request(
      "GET /api/attachments/:attachmentId/raw 200",
      "GET",
      `/api/attachments/${uploadedAttachment.attachment.id}/raw`,
      200,
    );

    await request(
      "POST /api/threads/:threadId/messages 400",
      "POST",
      `/api/threads/${threadId}/messages`,
      400,
      {},
    );
    await request(
      "POST /api/threads/:threadId/commands 400",
      "POST",
      `/api/threads/${threadId}/commands`,
      400,
      {},
    );
    await request(
      "POST /api/threads/:threadId/messages/0/selected-option 400",
      "POST",
      `/api/threads/${threadId}/messages/0/selected-option`,
      400,
      { option: "A" },
    );
    await request(
      "POST /api/threads/:threadId/messages/0/reactions 400",
      "POST",
      `/api/threads/${threadId}/messages/0/reactions`,
      400,
      { emoji: "👍" },
    );
    await request(
      "DELETE /api/threads/:threadId/messages/0/reactions 400",
      "DELETE",
      `/api/threads/${threadId}/messages/0/reactions?emoji=${encodeURIComponent("👍")}`,
      400,
    );
    await request(
      "DELETE /api/threads/:threadId/messages/0 400",
      "DELETE",
      `/api/threads/${threadId}/messages/0`,
      400,
    );
    await request(
      "DELETE /api/threads/:threadId 204",
      "DELETE",
      `/api/threads/${threadId}`,
      204,
    );

    await request("GET /api/activities 200", "GET", "/api/activities", 200);

    const badActivitiesRes = await request(
      "GET /api/activities?limit=0 400",
      "GET",
      "/api/activities?limit=0",
      400,
    );
    expect(
      (await readJson<ApiErrorEnvelope>(badActivitiesRes)).error.code,
    ).toBe("VALIDATION_ERROR");

    const badArchivedRes = await request(
      "GET /api/threads?archived=bogus 400",
      "GET",
      "/api/threads?archived=bogus",
      400,
    );
    expect(
      (await readJson<ApiErrorEnvelope>(badArchivedRes)).error.code,
    ).toBe("VALIDATION_ERROR");

    const missingThreadRes = await request(
      "GET /api/threads/missing-thread 404",
      "GET",
      "/api/threads/missing-thread",
      404,
    );
    expect(
      (await readJson<ApiErrorEnvelope>(missingThreadRes)).error.code,
    ).toBe("THREAD_NOT_FOUND");

    await request(
      "GET /api/attachments/missing-attachment/raw 404",
      "GET",
      "/api/attachments/missing-attachment/raw",
      404,
    );

    const missingRunRes = await request(
      "GET /api/runs/missing-run 404",
      "GET",
      "/api/runs/missing-run",
      404,
    );
    expect(
      (await readJson<ApiErrorEnvelope>(missingRunRes)).error.code,
    ).toBe("RUN_NOT_FOUND");

    const missingRunDetailRes = await request(
      "GET /api/runs/missing-run/detail 404",
      "GET",
      "/api/runs/missing-run/detail",
      404,
    );
    expect(
      (await readJson<ApiErrorEnvelope>(missingRunDetailRes)).error.code,
    ).toBe("RUN_NOT_FOUND");

    await request(
      "POST /api/runs/missing-run/pause 404",
      "POST",
      "/api/runs/missing-run/pause",
      404,
    );
    await request(
      "POST /api/runs/missing-run/cancel 404",
      "POST",
      "/api/runs/missing-run/cancel",
      404,
    );
    await request(
      "POST /api/runs/missing-run/takeover 404",
      "POST",
      "/api/runs/missing-run/takeover",
      404,
    );
    await request(
      "POST /api/runs/missing-run/release-takeover 404",
      "POST",
      "/api/runs/missing-run/release-takeover",
      404,
    );
  });
});

describe("Slice 2: Workspace routes Cache-Control: no-store coverage", () => {
  let temp: TempDir;
  let harness: HttpHarness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v23-workspace-no-store");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("emits Cache-Control: no-store across goals, feed, ideas, artifacts, memories, memory settings, and routines (2xx and 400/404)", async () => {
    harness = await createHttpHarness(temp);
    const authHeaders = { cookie: harness.cookie };
    const jsonHeaders = {
      cookie: harness.cookie,
      "content-type": "application/json",
    };

    const request = async (
      label: string,
      method: string,
      routePath: string,
      expectedStatus: number,
      body?: unknown,
    ): Promise<Response> => {
      const res = await fetch(`${harness!.server.url}${routePath}`, {
        method,
        headers: body !== undefined ? jsonHeaders : authHeaders,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      expect(res.status, label).toBe(expectedStatus);
      expectNoStore(res, label);
      return res;
    };

    await request("GET /api/goals 200", "GET", "/api/goals", 200);
    await request("POST /api/goals 400", "POST", "/api/goals", 400, {});

    const missingGoalPatchRes = await request(
      "PATCH /api/goals/missing-goal 404",
      "PATCH",
      "/api/goals/missing-goal",
      404,
      { title: "Updated title" },
    );
    expect(
      (await readJson<ApiErrorEnvelope>(missingGoalPatchRes)).error.code,
    ).toBe("GOAL_NOT_FOUND");

    const emptyGoalPatchRes = await request(
      "PATCH /api/goals/missing-goal empty 400",
      "PATCH",
      "/api/goals/missing-goal",
      400,
      {},
    );
    expect(
      (await readJson<ApiErrorEnvelope>(emptyGoalPatchRes)).error.code,
    ).toBe("VALIDATION_ERROR");

    await request(
      "DELETE /api/goals/missing-goal 404",
      "DELETE",
      "/api/goals/missing-goal",
      404,
    );

    await request("GET /api/feed 200", "GET", "/api/feed", 200);
    await request(
      "GET /api/feed/settings 200",
      "GET",
      "/api/feed/settings",
      200,
    );
    await request(
      "PATCH /api/feed/missing-post/like 404",
      "PATCH",
      "/api/feed/missing-post/like",
      404,
      { liked: true },
    );
    await request(
      "GET /api/feed/missing-post/provenance 404",
      "GET",
      "/api/feed/missing-post/provenance",
      404,
    );

    await request("GET /api/ideas 200", "GET", "/api/ideas", 200);
    const badIdeasRes = await request(
      "GET /api/ideas?status=bogus 400",
      "GET",
      "/api/ideas?status=bogus",
      400,
    );
    expect((await readJson<ApiErrorEnvelope>(badIdeasRes)).error.code).toBe(
      "VALIDATION_ERROR",
    );
    await request(
      "PATCH /api/ideas/missing-idea 404",
      "PATCH",
      "/api/ideas/missing-idea",
      404,
      { status: "dismissed" },
    );

    await request("GET /api/artifacts 200", "GET", "/api/artifacts", 200);
    const badArtifactsRes = await request(
      "GET /api/artifacts?kind=bogus 400",
      "GET",
      "/api/artifacts?kind=bogus",
      400,
    );
    expect(
      (await readJson<ApiErrorEnvelope>(badArtifactsRes)).error.code,
    ).toBe("VALIDATION_ERROR");

    const missingArtifactRes = await request(
      "GET /api/artifacts/missing-artifact 404",
      "GET",
      "/api/artifacts/missing-artifact",
      404,
    );
    expect(
      (await readJson<ApiErrorEnvelope>(missingArtifactRes)).error.code,
    ).toBe("ARTIFACT_NOT_FOUND");
    await request(
      "GET /api/artifacts/missing-artifact/content 404",
      "GET",
      "/api/artifacts/missing-artifact/content",
      404,
    );

    await request("GET /api/memories 200", "GET", "/api/memories", 200);
    const exportRes = await request(
      "GET /api/memories/export 200",
      "GET",
      "/api/memories/export",
      200,
    );
    expect(exportRes.headers.get("content-disposition")).toBe(
      'attachment; filename="muse-memory.md"',
    );
    expect(exportRes.headers.get("content-type") ?? "").toContain(
      "text/markdown",
    );
    await request(
      "PUT /api/memories/0 400",
      "PUT",
      "/api/memories/0",
      400,
      { content: "bad" },
    );

    await request(
      "GET /api/settings/memory 200",
      "GET",
      "/api/settings/memory",
      200,
    );
    await request(
      "PUT /api/settings/memory 400",
      "PUT",
      "/api/settings/memory",
      400,
      {},
    );

    await request("GET /api/routines 200", "GET", "/api/routines", 200);
    const missingRoutineRes = await request(
      "GET /api/routines/missing-routine 404",
      "GET",
      "/api/routines/missing-routine",
      404,
    );
    expect(
      (await readJson<ApiErrorEnvelope>(missingRoutineRes)).error.code,
    ).toBe("ROUTINE_NOT_FOUND");
    await request(
      "PATCH /api/routines/missing-routine 404",
      "PATCH",
      "/api/routines/missing-routine",
      404,
      { name: "Updated" },
    );
    await request(
      "POST /api/routines/missing-routine/pause 404",
      "POST",
      "/api/routines/missing-routine/pause",
      404,
    );
  });
});
