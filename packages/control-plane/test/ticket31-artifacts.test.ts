import { mkdir } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SandboxWorkspace } from "@muse/sandbox";
import type {
  ArtifactListResponse,
  ArtifactResponse,
  MainChatStateResponse,
  RunDetailResponse,
  SendMessageResponse,
} from "@muse/shared";
import { eq } from "drizzle-orm";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { artifacts, runSteps } from "../src/db/schema.js";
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
import {
  ScriptedLlmGateway,
  streamText,
  streamToolCalls,
} from "./scripted-gateway.js";
import { connectRealtime } from "./ws-helpers.js";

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
  writeFile(filePath: string, content: string, options?: { signal?: AbortSignal }) {
    return this.workspace.writeFile(filePath, content, { signal: options?.signal });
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
    return this.workspace.deleteArtifact(artifactId, { signal: options?.signal });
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

async function createHarness(temp: TempDir): Promise<Harness> {
  const workspaceRoot = path.join(temp.dir, "workspace");
  const artifactsRoot = path.join(temp.dir, "artifacts");
  const browserProfileRoot = path.join(temp.dir, "browser-profile");
  await mkdir(workspaceRoot, { recursive: true });
  await mkdir(browserProfileRoot, { recursive: true });
  const sandbox = new LocalTempSandboxClient(
    new SandboxWorkspace({ root: workspaceRoot, artifactsRoot, browserProfileRoot }),
  );
  const gateway = new ScriptedLlmGateway();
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

async function runTools(
  harness: Harness,
  calls: Array<{ id: string; name: string; input: Record<string, unknown> }>,
): Promise<RunDetailResponse> {
  harness.gateway.enqueue(streamToolCalls(calls));
  harness.gateway.enqueue(streamText(["Done."]));
  const response = await fetch(`${harness.server.url}/api/threads/main/messages`, {
    method: "POST",
    headers: { cookie: harness.cookie, "content-type": "application/json" },
    body: JSON.stringify({ content: "Run requested tools" }),
  });
  expect(response.status).toBe(201);
  const sent = await readJson<SendMessageResponse>(response);
  await waitUntil(async () => {
    const state = await api<MainChatStateResponse>(harness, "/api/threads/main");
    return (
      state.latestRun?.id === sent.run.id &&
      state.latestRun.status === "completed"
    );
  });
  return api<RunDetailResponse>(harness, `/api/runs/${sent.run.id}/detail`);
}

describe("Ticket 31 audio/video artifacts and update_artifact tool", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket31-artifacts");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("publishes first-class audio and video artifacts and filters them by kind", async () => {
    harness = await createHarness(temp);
    await harness.sandbox.writeFileBytes(
      "media/episode.mp3",
      Buffer.from("ID3fake-audio"),
    );
    await harness.sandbox.writeFileBytes(
      "media/demo.mp4",
      Buffer.from("fake-video-bytes"),
    );
    await runTools(harness, [
      {
        id: "call-publish-audio",
        name: "publish_artifact",
        input: { path: "media/episode.mp3", title: "Episode 1" },
      },
      {
        id: "call-publish-video",
        name: "publish_artifact",
        input: { path: "media/demo.mp4", title: "Demo Clip" },
      },
    ]);
    const all = await api<ArtifactListResponse>(harness, "/api/artifacts");
    const audio = all.artifacts.find((item) => item.title === "Episode 1");
    const video = all.artifacts.find((item) => item.title === "Demo Clip");
    expect(audio).toMatchObject({
      kind: "audio",
      mimeType: "audio/mpeg",
      fileName: "episode.mp3",
    });
    expect(video).toMatchObject({
      kind: "video",
      mimeType: "video/mp4",
      fileName: "demo.mp4",
    });
    const audioList = await api<ArtifactListResponse>(
      harness,
      "/api/artifacts?kind=audio",
    );
    expect(audioList.artifacts.map((item) => item.title)).toEqual(["Episode 1"]);
    const videoList = await api<ArtifactListResponse>(
      harness,
      "/api/artifacts?kind=video",
    );
    expect(videoList.artifacts.map((item) => item.title)).toEqual(["Demo Clip"]);
  });

  it("updates Documents and Spaces in place through update_artifact with artifact.updated broadcasts", async () => {
    harness = await createHarness(temp);
    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      const htmlV1 = "<!doctype html><html><body><h1>V1</h1></body></html>";
      const markdownV1 = "# Notes\n\nOld body";
      await runTools(harness, [
        {
          id: "call-create-space",
          name: "create_space",
          input: { title: "Tracker", html: htmlV1, fileName: "tracker.html" },
        },
        {
          id: "call-create-doc",
          name: "create_document",
          input: { title: "Notes", content: markdownV1, fileName: "notes.md" },
        },
      ]);
      const created = await api<ArtifactListResponse>(harness, "/api/artifacts");
      const space = created.artifacts.find((item) => item.title === "Tracker");
      const document = created.artifacts.find((item) => item.title === "Notes");
      expect(space).toBeDefined();
      expect(document).toBeDefined();

      socket.events.length = 0;
      const htmlV2 =
        "<!doctype html><html><body><h1>Tracker V2</h1><p>Updated space</p></body></html>";
      const markdownV2 = "# Notes V2\n\nUpdated in place.\n";
      const run = await runTools(harness, [
        {
          id: "call-update-space",
          name: "update_artifact",
          input: {
            artifactId: space!.id,
            title: "Tracker V2",
            content: htmlV2,
          },
        },
        {
          id: "call-update-doc",
          name: "update_artifact",
          input: {
            artifactId: document!.id,
            title: "Notes V2",
            content: markdownV2,
          },
        },
      ]);

      const updatedEvents = await socket.waitFor(
        (event) =>
          event.type === "artifact.updated" &&
          event.artifact &&
          event.artifact.id === space!.id,
      );
      expect(updatedEvents.type).toBe("artifact.updated");
      if (updatedEvents.type === "artifact.updated") {
        expect(updatedEvents.artifact).toMatchObject({
          id: space!.id,
          title: "Tracker V2",
          kind: "code",
          mimeType: "text/html",
          size: Buffer.byteLength(htmlV2),
        });
      }
      await socket.waitFor(
        (event) =>
          event.type === "artifact.updated" &&
          event.artifact &&
          event.artifact.id === document!.id,
      );

      const updatedSpace = await api<ArtifactResponse>(
        harness,
        `/api/artifacts/${space!.id}`,
      );
      expect(updatedSpace.artifact).toMatchObject({
        title: "Tracker V2",
        size: Buffer.byteLength(htmlV2),
      });
      const updatedDoc = await api<ArtifactResponse>(
        harness,
        `/api/artifacts/${document!.id}`,
      );
      expect(updatedDoc.artifact).toMatchObject({
        title: "Notes V2",
        size: Buffer.byteLength(markdownV2),
      });
      const spaceContent = await fetch(
        `${harness.server.url}/api/artifacts/${space!.id}/content`,
        { headers: { cookie: harness.cookie } },
      );
      expect(await spaceContent.text()).toBe(htmlV2);
      const docContent = await fetch(
        `${harness.server.url}/api/artifacts/${document!.id}/content`,
        { headers: { cookie: harness.cookie } },
      );
      expect(await docContent.text()).toBe(markdownV2);
      const steps = run.mainSteps.filter((step) => step.toolName === "update_artifact");
      expect(steps).toHaveLength(2);
      expect(steps.every((step) => step.status === "completed")).toBe(true);
      expect(steps[0]?.detail).toContain("已更新产物");
    } finally {
      await socket.close();
    }
  });
  it("marks browser_screenshot artifacts for inline filtering while keeping them in Library", async () => {
    harness = await createHarness(temp);
    await harness.sandbox.writeFileBytes(
      "screenshots/baidu.png",
      Buffer.from("fake-png-bytes"),
    );
    await harness.sandbox.writeFileBytes(
      "notes/regular.txt",
      Buffer.from("hello"),
    );
    const run = await runTools(harness, [
      {
        id: "call-publish-shot",
        name: "publish_artifact",
        input: { path: "screenshots/baidu.png", title: "百度首页截图" },
      },
      {
        id: "call-publish-note",
        name: "publish_artifact",
        input: { path: "notes/regular.txt", title: "Regular note" },
      },
    ]);
    harness.cp.db
      .insert(runSteps)
      .values({
        runId: run.runId,
        stepIndex: 99,
        kind: "tool",
        status: "completed",
        toolName: "browser_screenshot",
        output: JSON.stringify({
          path: "screenshots/baidu.png",
          mimeType: "image/png",
          bytes: 13,
          url: "https://www.baidu.com/",
          title: "百度一下，你就知道",
        }),
        startedAt: Date.now(),
        completedAt: Date.now(),
      })
      .run();

    const listed = await api<ArtifactListResponse>(harness, "/api/artifacts");
    const screenshot = listed.artifacts.find((item) => item.title === "百度首页截图");
    const note = listed.artifacts.find((item) => item.title === "Regular note");
    expect(screenshot).toMatchObject({
      kind: "image",
      browserScreenshot: true,
    });
    expect(note?.browserScreenshot).toBe(false);
    // Library still lists and serves the screenshot artifact unchanged.
    expect(listed.artifacts.some((item) => item.id === screenshot?.id)).toBe(true);
    const content = await fetch(
      `${harness.server.url}/api/artifacts/${screenshot!.id}/content`,
      { headers: { cookie: harness.cookie } },
    );
    expect(content.status).toBe(200);

    // Historical artifacts without source_path still match via the step path basename.
    harness.cp.db
      .update(artifacts)
      .set({ sourcePath: null })
      .where(eq(artifacts.id, screenshot!.id))
      .run();
    const historical = await api<ArtifactListResponse>(harness, "/api/artifacts");
    expect(
      historical.artifacts.find((item) => item.id === screenshot!.id)
        ?.browserScreenshot,
    ).toBe(true);
  });
});