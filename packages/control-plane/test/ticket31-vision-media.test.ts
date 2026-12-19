import { mkdir } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SandboxWorkspace } from "@muse/sandbox";
import type {
  AttachmentResponse,
  MainChatStateResponse,
  SendMessageResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type { SandboxClientLike, SandboxHealthOutcome } from "../src/sandbox/client.js";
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
import { ScriptedLlmGateway, streamText } from "./scripted-gateway.js";

const IMAGE_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03,
]);
const IMAGE_BASE64 = IMAGE_BYTES.toString("base64");

class LocalTempSandboxClient implements SandboxClientLike {
  failRawReads = false;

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
    if (this.failRawReads) {
      return Promise.reject(new Error("simulated unreadable Sandbox attachment"));
    }
    return this.workspace.readFileRaw(filePath, { signal: options?.signal });
  }

  writeFile(filePath: string, content: string, options?: { signal?: AbortSignal }) {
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
  sandbox: LocalTempSandboxClient;
}

async function createHarness(temp: TempDir, gateway: ScriptedLlmGateway): Promise<Harness> {
  const workspaceRoot = path.join(temp.dir, "workspace");
  const artifactsRoot = path.join(temp.dir, "artifacts");
  const browserProfileRoot = path.join(temp.dir, "browser-profile");
  await mkdir(workspaceRoot, { recursive: true });
  await mkdir(browserProfileRoot, { recursive: true });
  const sandbox = new LocalTempSandboxClient(
    new SandboxWorkspace({
      root: workspaceRoot,
      artifactsRoot,
      browserProfileRoot,
      maxWriteBytes: 10 * 1024 * 1024,
    }),
  );
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    sandboxClient: sandbox,
    llmGateway: gateway,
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
  const cookie = sessionCookieFrom(setup);
  for (const [pathName, body] of [
    ["/api/settings/models/providers/anthropic", { apiKey: "sk-ant-ticket31-4321" }],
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
  return { cp, server, cookie, gateway, sandbox };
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

async function uploadAttachment(
  harness: Harness,
  threadId: string,
  name: string,
  mimeType: string,
  contentBase64: string,
) {
  const uploaded = await api<AttachmentResponse>(
    harness,
    `/api/threads/${threadId}/attachments`,
    {
      method: "POST",
      body: JSON.stringify({ name, mimeType, contentBase64 }),
    },
  );
  return uploaded.attachment;
}

async function sendMessage(
  harness: Harness,
  threadId: string,
  content: string,
  attachmentIds: string[],
): Promise<SendMessageResponse> {
  return api<SendMessageResponse>(harness, `/api/threads/${threadId}/messages`, {
    method: "POST",
    body: JSON.stringify({ content, attachmentIds }),
  });
}

async function getThreadState(harness: Harness, threadId: string) {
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

describe("Ticket 31 multimodal vision input and raw attachment endpoint", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket31-vision");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("sends uploaded image attachments to the model as vision parts and serves binary raw previews", async () => {
    const gateway = new ScriptedLlmGateway();
    harness = await createHarness(temp, gateway);
    const attachment = await uploadAttachment(
      harness,
      "main",
      "diagram.png",
      "image/png",
      IMAGE_BASE64,
    );

    const raw = await fetch(
      `${harness.server.url}/api/attachments/${attachment.id}/raw`,
      { headers: { cookie: harness.cookie } },
    );
    expect(raw.status).toBe(200);
    expect(raw.headers.get("content-type")).toBe("image/png");
    expect(raw.headers.get("content-disposition")).toMatch(/^inline;/);
    expect(Buffer.from(await raw.arrayBuffer())).toEqual(IMAGE_BYTES);

    const download = await fetch(
      `${harness.server.url}/api/attachments/${attachment.id}/raw?download=1`,
      { headers: { cookie: harness.cookie } },
    );
    expect(download.status).toBe(200);
    expect(download.headers.get("content-disposition")).toMatch(/^attachment;/);

    const unauthenticated = await fetch(
      `${harness.server.url}/api/attachments/${attachment.id}/raw`,
    );
    expect(unauthenticated.status).toBe(401);

    const htmlAttachment = await uploadAttachment(
      harness,
      "main",
      "page.html",
      "text/html",
      Buffer.from("<script>alert(1)</script>").toString("base64"),
    );
    const unsafeRaw = await fetch(
      `${harness.server.url}/api/attachments/${htmlAttachment.id}/raw`,
      { headers: { cookie: harness.cookie } },
    );
    expect(unsafeRaw.status).toBe(200);
    expect(unsafeRaw.headers.get("content-type")).toContain("text/html");
    expect(unsafeRaw.headers.get("content-disposition")).toMatch(/^attachment;/);

    const injectedMime = await uploadAttachment(
      harness,
      "main",
      "payload.bin",
      "image/png\r\nX-Injected: yes",
      IMAGE_BASE64,
    );
    expect(injectedMime.mimeType).toBe("application/octet-stream");
    const injectedRaw = await fetch(
      `${harness.server.url}/api/attachments/${injectedMime.id}/raw`,
      { headers: { cookie: harness.cookie } },
    );
    expect(injectedRaw.status).toBe(200);
    expect(injectedRaw.headers.get("content-type")).toBe(
      "application/octet-stream",
    );
    expect(injectedRaw.headers.get("x-injected")).toBeNull();
    expect(injectedRaw.headers.get("content-disposition")).toMatch(
      /^attachment;/,
    );

    const sent = await sendMessage(harness, "main", "请分析这张图", [attachment.id]);
    await waitUntil(async () => {
      const state = await getThreadState(harness, "main");
      return state.latestRun?.id === sent.run.id && state.latestRun.status === "completed";
    });
    expect(gateway.requests.length).toBeGreaterThan(0);
    const request = gateway.requests.find((item) => item.threadId === "main");
    expect(request).toBeDefined();
    const ownerMessage = request!.messages.find(
      (message) => message.role === "user",
    );
    expect(Array.isArray(ownerMessage?.content)).toBe(true);
    const parts = ownerMessage!.content as Array<Record<string, unknown>>;
    expect(parts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "text",
          text: expect.stringContaining("请分析这张图"),
        }),
        expect.objectContaining({
          type: "image",
          image: IMAGE_BASE64,
          mimeType: "image/png",
        }),
      ]),
    );
  });

  it("falls back to a text notice when an image attachment cannot be read from the Sandbox", async () => {
    const gateway = new ScriptedLlmGateway(streamText(["Fallback acknowledged."]));
    harness = await createHarness(temp, gateway);
    const attachment = await uploadAttachment(
      harness,
      "main",
      "diagram.png",
      "image/png",
      IMAGE_BASE64,
    );
    harness.sandbox.failRawReads = true;
    const sent = await sendMessage(harness, "main", "读取图片", [attachment.id]);
    await waitUntil(async () => {
      const state = await getThreadState(harness, "main");
      return state.latestRun?.id === sent.run.id && state.latestRun.status === "completed";
    });
    const request = gateway.requests.find((item) => item.threadId === "main");
    const ownerMessage = request?.messages.find((message) => message.role === "user");
    expect(typeof ownerMessage?.content).toBe("string");
    expect(ownerMessage?.content).toContain("omitted from vision input");
    expect(ownerMessage?.content).toContain("diagram.png");
    expect(ownerMessage?.content).toContain(attachment.workspacePath);
  });

  it("omits oversized images from vision parts while keeping the text manifest", async () => {
    const gateway = new ScriptedLlmGateway(streamText(["Oversized acknowledged."]));
    harness = await createHarness(temp, gateway);
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 1, 1);
    const attachment = await uploadAttachment(
      harness,
      "main",
      "huge.png",
      "image/png",
      oversized.toString("base64"),
    );
    const sent = await sendMessage(harness, "main", "读取超大图片", [attachment.id]);
    await waitUntil(async () => {
      const state = await getThreadState(harness, "main");
      return state.latestRun?.id === sent.run.id && state.latestRun.status === "completed";
    });
    const request = gateway.requests.find((item) => item.threadId === "main");
    const ownerMessage = request?.messages.find((message) => message.role === "user");
    expect(typeof ownerMessage?.content).toBe("string");
    expect(ownerMessage?.content).toContain("omitted from vision input");
    expect(ownerMessage?.content).toContain("huge.png");
    expect(ownerMessage?.content).toContain(attachment.workspacePath);
  });
});
