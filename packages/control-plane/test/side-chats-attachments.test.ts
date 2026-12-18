import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SandboxWorkspace } from "@muse/sandbox";
import {
  MAX_ATTACHMENT_BYTES,
  type AttachmentListResponse,
  type AttachmentResponse,
  type MainChatStateResponse,
  type MemoryResponse,
  type SendMessageResponse,
  type ThreadListResponse,
  type ThreadResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type { SandboxHealthOutcome } from "../src/sandbox/client.js";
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
import {
  ScriptedLlmGateway,
  deferred,
  streamText,
  waitWithAbort,
} from "./scripted-gateway.js";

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
    return this.workspace.readArtifact(artifactId, {
      signal: options?.signal,
    });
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
  gateway: ScriptedLlmGateway;
  workspaceRoot: string;
}

async function createHarness(
  temp: TempDir,
  gateway = new ScriptedLlmGateway(),
): Promise<Harness> {
  const workspaceRoot = path.join(temp.dir, "workspace");
  await mkdir(workspaceRoot, { recursive: true });
  const sandboxClient = new LocalTempSandboxClient(
    new SandboxWorkspace({ root: workspaceRoot }),
  );
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    sandboxClient,
    llmGateway: gateway,
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const cookie = sessionCookieFrom(setup);
  for (const [pathName, body] of [
    [
      "/api/settings/models/providers/anthropic",
      { apiKey: "sk-ant-test-key-4321" },
    ],
    [
      "/api/settings/models/routes/reasoning",
      { provider: "anthropic", model: "claude-sonnet-4-5" },
    ],
  ] as const) {
    const response = await fetch(`${server.url}${pathName}`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(200);
  }
  return { cp, server, cookie, gateway, workspaceRoot };
}

async function api<T>(
  harness: Harness,
  pathName: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${harness.server.url}${pathName}`, {
    ...init,
    headers: {
      cookie: harness.cookie,
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });
  expect(response.ok, `${init.method ?? "GET"} ${pathName}`).toBe(true);
  return readJson<T>(response);
}

async function sendMessage(
  harness: Harness,
  threadId: string,
  content: string,
  attachmentIds?: string[],
): Promise<SendMessageResponse> {
  const response = await fetch(
    `${harness.server.url}/api/threads/${threadId}/messages`,
    {
      method: "POST",
      headers: { cookie: harness.cookie, "content-type": "application/json" },
      body: JSON.stringify({ content, ...(attachmentIds ? { attachmentIds } : {}) }),
    },
  );
  expect(response.status).toBe(201);
  return readJson<SendMessageResponse>(response);
}

async function getThreadState(
  harness: Harness,
  threadId: string,
): Promise<MainChatStateResponse> {
  return api<MainChatStateResponse>(harness, `/api/threads/${threadId}`);
}

async function waitUntil<T>(
  check: () => Promise<T | null | undefined | false>,
  timeoutMs = 5_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out waiting for condition: ${String(last ?? "")}`);
}

describe("Side Chat lifecycle and parallel Threads", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("side-chats");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("creates, searches, renames, pins, archives and deletes Side Chats while protecting Main Chat", async () => {
    harness = await createHarness(temp);

    const initial = await api<ThreadListResponse>(harness, "/api/threads");
    expect(initial.threads[0]).toMatchObject({
      id: "main",
      kind: "main",
      title: "Main Chat",
      archived: false,
    });

    const createdResponse = await fetch(`${harness.server.url}/api/threads`, {
      method: "POST",
      headers: { cookie: harness.cookie, "content-type": "application/json" },
      body: JSON.stringify({ title: "Tokyo trip" }),
    });
    expect(createdResponse.status).toBe(201);
    const tokyo = (await readJson<ThreadResponse>(createdResponse)).thread;
    expect(tokyo).toMatchObject({
      kind: "side",
      title: "Tokyo trip",
      pinned: false,
      archived: false,
    });

    const defaultTitle = await api<ThreadResponse>(harness, "/api/threads", {
      method: "POST",
      body: JSON.stringify({}),
    });
    expect(defaultTitle.thread.title).toBe("New side chat");

    const search = await api<ThreadListResponse>(
      harness,
      "/api/threads?q=tokyo",
    );
    expect(search.threads.map((thread) => thread.id)).toEqual([tokyo.id]);

    const renamed = await api<ThreadResponse>(
      harness,
      `/api/threads/${tokyo.id}`,
      { method: "PATCH", body: JSON.stringify({ title: "Tokyo itinerary" }) },
    );
    expect(renamed.thread.title).toBe("Tokyo itinerary");

    const pinned = await api<ThreadResponse>(
      harness,
      `/api/threads/${tokyo.id}`,
      { method: "PATCH", body: JSON.stringify({ pinned: true }) },
    );
    expect(pinned.thread.pinned).toBe(true);

    const listed = await api<ThreadListResponse>(harness, "/api/threads");
    expect(listed.threads.map((thread) => thread.id)).toEqual([
      "main",
      tokyo.id,
      defaultTitle.thread.id,
    ]);

    await api<ThreadResponse>(harness, `/api/threads/${tokyo.id}`, {
      method: "PATCH",
      body: JSON.stringify({ archived: true }),
    });
    const activeOnly = await api<ThreadListResponse>(harness, "/api/threads");
    expect(activeOnly.threads.map((thread) => thread.id)).not.toContain(tokyo.id);
    const archivedOnly = await api<ThreadListResponse>(
      harness,
      "/api/threads?archived=archived",
    );
    expect(archivedOnly.threads.map((thread) => thread.id)).toEqual([
      "main",
      tokyo.id,
    ]);
    const all = await api<ThreadListResponse>(
      harness,
      "/api/threads?archived=all",
    );
    expect(all.threads.map((thread) => thread.id)).toContain(tokyo.id);

    for (const [method, pathName, body] of [
      ["PATCH", "/api/threads/main", JSON.stringify({ title: "Hacked" })],
      ["DELETE", "/api/threads/main", undefined],
    ] as const) {
      const response = await fetch(`${harness.server.url}${pathName}`, {
        method,
        headers: {
          cookie: harness.cookie,
          ...(body ? { "content-type": "application/json" } : {}),
        },
        ...(body ? { body } : {}),
      });
      expect(response.status).toBe(409);
      expect(await readJson<{ error: { code: string } }>(response)).toMatchObject(
        { error: { code: "MAIN_THREAD_IMMUTABLE" } },
      );
    }

    const deleteDefault = await fetch(
      `${harness.server.url}/api/threads/${defaultTitle.thread.id}`,
      { method: "DELETE", headers: { cookie: harness.cookie } },
    );
    expect(deleteDefault.status).toBe(204);
    const missing = await fetch(
      `${harness.server.url}/api/threads/${defaultTitle.thread.id}`,
      { headers: { cookie: harness.cookie } },
    );
    expect(missing.status).toBe(404);

    const deleteTokyo = await fetch(
      `${harness.server.url}/api/threads/${tokyo.id}`,
      { method: "DELETE", headers: { cookie: harness.cookie } },
    );
    expect(deleteTokyo.status).toBe(204);
    const afterDeletes = await api<ThreadListResponse>(
      harness,
      "/api/threads?archived=all",
    );
    expect(afterDeletes.threads.map((thread) => thread.id)).toEqual(["main"]);
  });

  it("runs Main Chat and a Side Chat in parallel with isolated histories and shared Memory", async () => {
    const gateway = new ScriptedLlmGateway();
    harness = await createHarness(temp, gateway);
    const memory = await api<MemoryResponse>(harness, "/api/memories", {
      method: "POST",
      body: JSON.stringify({
        content: "Owner is vegetarian and dislikes cilantro",
        category: "preference",
        pinned: true,
      }),
    });
    expect(memory.memory.pinned).toBe(true);

    const side = await api<ThreadResponse>(harness, "/api/threads", {
      method: "POST",
      body: JSON.stringify({ title: "Meal planning" }),
    });

    const mainStarted = deferred();
    const mainGate = deferred();
    const sideStarted = deferred();
    const sideGate = deferred();
    gateway.enqueue(async function* (request) {
      yield { type: "text-delta", text: "Main partial " };
      mainStarted.resolve();
      await waitWithAbort(mainGate.promise, request.signal);
      yield { type: "text-delta", text: "main complete." };
      yield {
        type: "done",
        usage: { inputTokens: 10, outputTokens: 5 },
        finishReason: "stop",
      };
    });
    gateway.enqueue(async function* (request) {
      yield { type: "text-delta", text: "Side partial " };
      sideStarted.resolve();
      await waitWithAbort(sideGate.promise, request.signal);
      yield { type: "text-delta", text: "side complete." };
      yield {
        type: "done",
        usage: { inputTokens: 11, outputTokens: 4 },
        finishReason: "stop",
      };
    });

    const mainSend = await sendMessage(harness, "main", "Plan my main task");
    await mainStarted.promise;
    const sideSend = await sendMessage(
      harness,
      side.thread.id,
      "Plan meals for the week",
    );
    await sideStarted.promise;

    const mainMid = await getThreadState(harness, "main");
    const sideMid = await getThreadState(harness, side.thread.id);
    expect(mainMid.activeRun).toMatchObject({ id: mainSend.run.id, status: "running" });
    expect(sideMid.activeRun).toMatchObject({ id: sideSend.run.id, status: "running" });
    expect(mainMid.activeRun?.id).not.toBe(sideMid.activeRun?.id);

    mainGate.resolve();
    sideGate.resolve();
    await waitUntil(async () => {
      const mainState = await getThreadState(harness, "main");
      const sideState = await getThreadState(harness, side.thread.id);
      return (
        mainState.latestRun?.status === "completed" &&
        sideState.latestRun?.status === "completed"
      );
    });

    expect(gateway.requests).toHaveLength(2);
    const mainRequest = gateway.requests.find((request) => request.threadId === "main");
    const sideRequest = gateway.requests.find(
      (request) => request.threadId === side.thread.id,
    );
    expect(mainRequest).toBeDefined();
    expect(sideRequest).toBeDefined();
    for (const request of [mainRequest!, sideRequest!]) {
      const system = request.messages.find((message) => message.role === "system");
      expect(system?.content).toContain("Owner is vegetarian");
    }

    const mainFinal = await getThreadState(harness, "main");
    const sideFinal = await getThreadState(harness, side.thread.id);
    expect(mainFinal.messages.map((message) => message.content)).toEqual([
      "Plan my main task",
      "Main partial main complete.",
    ]);
    expect(sideFinal.messages.map((message) => message.content)).toEqual([
      "Plan meals for the week",
      "Side partial side complete.",
    ]);
    expect(mainFinal.latestRun?.status).toBe("completed");
    expect(sideFinal.latestRun?.status).toBe("completed");
  });
});

describe("Thread attachment upload and workspace references", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("attachments");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("stores uploaded files in the Sandbox workspace and references them in the current and later Runs", async () => {
    const gateway = new ScriptedLlmGateway();
    harness = await createHarness(temp, gateway);
    const side = await api<ThreadResponse>(harness, "/api/threads", {
      method: "POST",
      body: JSON.stringify({ title: "Notes review" }),
    });

    const form = new FormData();
    form.append(
      "file",
      new File(["line one\nline two\n"], "meeting-notes.txt", {
        type: "text/plain",
      }),
    );
    const uploadResponse = await fetch(
      `${harness.server.url}/api/threads/${side.thread.id}/attachments`,
      {
        method: "POST",
        headers: { cookie: harness.cookie },
        body: form,
      },
    );
    expect(uploadResponse.status).toBe(201);
    const uploaded = (await readJson<AttachmentResponse>(uploadResponse)).attachment;
    expect(uploaded).toMatchObject({
      threadId: side.thread.id,
      messageId: null,
      name: "meeting-notes.txt",
      mimeType: "text/plain",
      size: Buffer.byteLength("line one\nline two\n"),
    });
    expect(uploaded.workspacePath).toMatch(/^attachments\//);
    expect(
      await readFile(path.join(harness.workspaceRoot, uploaded.workspacePath), "utf8"),
    ).toBe("line one\nline two\n");

    const binaryBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);
    const binaryUpload = await api<AttachmentResponse>(
      harness,
      `/api/threads/${side.thread.id}/attachments`,
      {
        method: "POST",
        body: JSON.stringify({
          name: "../screens/image.png",
          mimeType: "image/png",
          contentBase64: binaryBytes.toString("base64"),
        }),
      },
    );
    expect(binaryUpload.attachment.name).toBe("image.png");
    const storedBinary = await readFile(
      path.join(harness.workspaceRoot, binaryUpload.attachment.workspacePath),
    );
    expect(Buffer.compare(storedBinary, binaryBytes)).toBe(0);

    const list = await api<AttachmentListResponse>(
      harness,
      `/api/threads/${side.thread.id}/attachments`,
    );
    expect(list.attachments).toHaveLength(2);

    gateway.enqueue(streamText(["I reviewed meeting-notes.txt."]));
    const sent = await sendMessage(
      harness,
      side.thread.id,
      "Please review the attached notes",
      [uploaded.id],
    );
    expect(sent.message.attachments?.map((attachment) => attachment.name)).toEqual([
      "meeting-notes.txt",
    ]);
    await waitUntil(async () => {
      const state = await getThreadState(harness, side.thread.id);
      return state.latestRun?.status === "completed" ? state : null;
    });

    const firstRequestUser = gateway.requests[0]?.messages.find(
      (message) => message.role === "user",
    );
    expect(firstRequestUser?.content).toContain("Please review the attached notes");
    expect(firstRequestUser?.content).toContain(uploaded.workspacePath);
    expect(firstRequestUser?.content).toContain("meeting-notes.txt");

    const stateAfter = await getThreadState(harness, side.thread.id);
    expect(stateAfter.messages[0]).toMatchObject({
      role: "owner",
      content: "Please review the attached notes",
      attachments: [
        expect.objectContaining({
          id: uploaded.id,
          name: "meeting-notes.txt",
          workspacePath: uploaded.workspacePath,
        }),
      ],
    });

    gateway.enqueue(streamText(["You attached meeting-notes.txt."]));
    await sendMessage(harness, side.thread.id, "What did I attach earlier?");
    await waitUntil(async () => {
      const state = await getThreadState(harness, side.thread.id);
      return state.latestRun?.status === "completed" ? state : null;
    });
    const secondRequest = gateway.requests[1];
    const earlierUser = secondRequest?.messages.find(
      (message) =>
        message.role === "user" &&
        message.content.includes("Please review the attached notes"),
    );
    expect(earlierUser?.content).toContain(uploaded.workspacePath);
  });

  it("rejects oversized, malformed and cross-thread attachments", async () => {
    harness = await createHarness(temp);
    const side = await api<ThreadResponse>(harness, "/api/threads", {
      method: "POST",
      body: JSON.stringify({ title: "Validation" }),
    });

    const oversizedForm = new FormData();
    oversizedForm.append(
      "file",
      new File([new Uint8Array(MAX_ATTACHMENT_BYTES + 1)], "huge.bin", {
        type: "application/octet-stream",
      }),
    );
    const oversized = await fetch(
      `${harness.server.url}/api/threads/${side.thread.id}/attachments`,
      {
        method: "POST",
        headers: { cookie: harness.cookie },
        body: oversizedForm,
      },
    );
    expect(oversized.status).toBe(413);
    expect(
      await readJson<{ error: { code: string } }>(oversized),
    ).toMatchObject({ error: { code: "ATTACHMENT_TOO_LARGE" } });

    const missingFile = await fetch(
      `${harness.server.url}/api/threads/${side.thread.id}/attachments`,
      {
        method: "POST",
        headers: { cookie: harness.cookie, "content-type": "application/json" },
        body: JSON.stringify({ name: "empty.txt" }),
      },
    );
    expect(missingFile.status).toBe(400);

    const missingThread = await fetch(
      `${harness.server.url}/api/threads/side-does-not-exist/attachments`,
      {
        method: "POST",
        headers: { cookie: harness.cookie, "content-type": "application/json" },
        body: JSON.stringify({ name: "a.txt", content: "hello" }),
      },
    );
    expect(missingThread.status).toBe(404);

    const uploaded = await api<AttachmentResponse>(
      harness,
      `/api/threads/${side.thread.id}/attachments`,
      {
        method: "POST",
        body: JSON.stringify({ name: "a.txt", content: "hello" }),
      },
    );
    const crossThread = await fetch(
      `${harness.server.url}/api/threads/main/messages`,
      {
        method: "POST",
        headers: { cookie: harness.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          content: "Use wrong thread attachment",
          attachmentIds: [uploaded.attachment.id],
        }),
      },
    );
    expect(crossThread.status).toBe(400);
    expect(
      await readJson<{ error: { code: string } }>(crossThread),
    ).toMatchObject({ error: { code: "INVALID_ATTACHMENTS" } });
    const mainState = await getThreadState(harness, "main");
    expect(mainState.messages).toHaveLength(0);
  });
});
