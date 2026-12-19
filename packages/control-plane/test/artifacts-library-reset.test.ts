import { existsSync } from "node:fs";
import {
  mkdir,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SandboxWorkspace } from "@muse/sandbox";
import type {
  ArtifactListResponse,
  ArtifactResponse,
  MainChatStateResponse,
  RealtimeServerEvent,
  SandboxResetResponse,
  SendMessageResponse,
  ThreadResponse,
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
  artifactsRoot: string;
  browserProfileRoot: string;
}

async function createHarness(temp: TempDir): Promise<Harness> {
  const workspaceRoot = path.join(temp.dir, "workspace");
  const artifactsRoot = path.join(temp.dir, "artifacts");
  const browserProfileRoot = path.join(temp.dir, "browser-profile");
  await mkdir(workspaceRoot, { recursive: true });
  await mkdir(browserProfileRoot, { recursive: true });
  const gateway = new ScriptedLlmGateway();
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
  return {
    cp,
    server,
    cookie,
    gateway,
    workspaceRoot,
    artifactsRoot,
    browserProfileRoot,
  };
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
): Promise<SendMessageResponse> {
  const response = await fetch(
    `${harness.server.url}/api/threads/${threadId}/messages`,
    {
      method: "POST",
      headers: { cookie: harness.cookie, "content-type": "application/json" },
      body: JSON.stringify({ content }),
    },
  );
  expect(response.status).toBe(201);
  return readJson<SendMessageResponse>(response);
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

async function waitForRunStatus(
  harness: Harness,
  threadId: string,
  runId: string,
  status: string,
): Promise<MainChatStateResponse> {
  return waitUntil(async () => {
    const state = await api<MainChatStateResponse>(
      harness,
      `/api/threads/${threadId}`,
    );
    const run = state.latestRun;
    if (run && run.id === runId && run.status === status) return state;
    return null;
  });
}

async function writeWorkspaceFile(
  workspaceRoot: string,
  relativePath: string,
  content: string | Buffer,
): Promise<Buffer> {
  const bytes = typeof content === "string" ? Buffer.from(content, "utf8") : content;
  const target = path.join(workspaceRoot, relativePath);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes);
  return bytes;
}

describe("Artifacts, Library API and Sandbox workspace reset", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("artifacts-library");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("publishes workspace files through publish_artifact with provenance and rejects path escapes", async () => {
    harness = await createHarness(temp);

    harness.gateway.enqueue(
      streamToolCalls([
        {
          id: "call-escape",
          name: "publish_artifact",
          input: { path: "../outside.txt", title: "Escape Attempt" },
        },
        {
          id: "call-absolute",
          name: "publish_artifact",
          input: { path: "/etc/passwd", title: "Absolute Attempt" },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Those paths stay outside the workspace."]));

    const rejected = await sendMessage(harness, "main", "Publish an escaped file");
    const rejectedState = await waitForRunStatus(
      harness,
      "main",
      rejected.run.id,
      "completed",
    );
    const failedSteps = rejectedState.latestRun?.steps.filter(
      (step) => step.kind === "tool" && step.toolName === "publish_artifact",
    );
    expect(failedSteps?.map((step) => step.status)).toEqual(["failed", "failed"]);
    expect(failedSteps?.[0]?.error).toContain("INVALID_ARTIFACT_PATH");
    expect(failedSteps?.[1]?.error).toContain("INVALID_ARTIFACT_PATH");
    const afterRejected = await api<ArtifactListResponse>(harness, "/api/artifacts");
    expect(afterRejected.artifacts).toEqual([]);

    const sideThread = await api<ThreadResponse>(harness, "/api/threads", {
      method: "POST",
      body: JSON.stringify({ title: "Artifact provenance" }),
    });
    const markdown = "# Weekly Summary\n\n- Shipped Ticket 09\n- Verified Artifact\n";
    await writeWorkspaceFile(harness.workspaceRoot, "reports/summary.md", markdown);

    harness.gateway.enqueue(
      streamToolCalls([
        {
          id: "call-publish",
          name: "publish_artifact",
          input: { path: "reports/summary.md", title: "Weekly Summary" },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Published Weekly Summary to the Library."]));

    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      const sent = await sendMessage(
        harness,
        sideThread.thread.id,
        "Publish my weekly report",
      );
      const event = await socket.waitFor(
        (candidate): candidate is Extract<RealtimeServerEvent, { type: "artifact.published" }> =>
          candidate.type === "artifact.published" &&
          candidate.artifact.title === "Weekly Summary",
      );
      expect(event.artifact).toMatchObject({
        title: "Weekly Summary",
        fileName: "summary.md",
        kind: "markdown",
        mimeType: "text/markdown",
        size: Buffer.byteLength(markdown),
        threadId: sideThread.thread.id,
        runId: sent.run.id,
      });

      const completed = await waitForRunStatus(
        harness,
        sideThread.thread.id,
        sent.run.id,
        "completed",
      );
      expect(completed.artifacts).toHaveLength(1);
      expect(completed.artifacts[0]?.id).toBe(event.artifact.id);

      expect(harness.gateway.requests[0]?.tools?.map((tool) => tool.name)).toEqual(
        expect.arrayContaining([
          "sandbox_write_file",
          "sandbox_run_command",
          "publish_artifact",
        ]),
      );

      const list = await api<ArtifactListResponse>(harness, "/api/artifacts");
      expect(list.artifacts).toHaveLength(1);
      const detail = await api<ArtifactResponse>(
        harness,
        `/api/artifacts/${event.artifact.id}`,
      );
      expect(detail.artifact).toEqual(event.artifact);
      expect(Number.isNaN(Date.parse(detail.artifact.createdAt))).toBe(false);

      const storedPath = path.join(harness.artifactsRoot, event.artifact.id);
      expect(await readFile(storedPath, "utf8")).toBe(markdown);
      expect(
        await readFile(path.join(harness.workspaceRoot, "reports/summary.md"), "utf8"),
      ).toBe(markdown);
    } finally {
      await socket.close();
    }
  });

  it("serves multi-format Artifact reads, filters the Library and deletes stored files", async () => {
    harness = await createHarness(temp);
    const fixtures = [
      {
        path: "docs/guide.md",
        title: "Weekly Guide",
        kind: "markdown",
        mime: "text/markdown",
        content: Buffer.from("# Weekly Guide\n\nHello **Owner**.\n", "utf8"),
      },
      {
        path: "images/pixel.png",
        title: "Pixel Preview",
        kind: "image",
        mime: "image/png",
        content: Buffer.from([
          0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0xff,
        ]),
      },
      {
        path: "docs/report.pdf",
        title: "Quarterly Report",
        kind: "pdf",
        mime: "application/pdf",
        content: Buffer.from("%PDF-1.4\n% Muse Local test\n", "utf8"),
      },
      {
        path: "data/table.csv",
        title: "Scores Table",
        kind: "csv",
        mime: "text/csv",
        content: Buffer.from("name,score\nAlice,10\nBob,20\n", "utf8"),
      },
      {
        path: "src/script.ts",
        title: "Script Source",
        kind: "code",
        mime: "text/x-typescript",
        content: Buffer.from("export const value = 42;\n", "utf8"),
      },
    ] as const;

    for (const fixture of fixtures) {
      await writeWorkspaceFile(harness.workspaceRoot, fixture.path, fixture.content);
    }

    harness.gateway.enqueue(
      streamToolCalls(
        fixtures.map((fixture, index) => ({
          id: `call-publish-${index}`,
          name: "publish_artifact",
          input: { path: fixture.path, title: fixture.title },
        })),
      ),
    );
    harness.gateway.enqueue(streamText(["Published all five deliverables."]));

    const sent = await sendMessage(harness, "main", "Publish every deliverable format");
    await waitForRunStatus(harness, "main", sent.run.id, "completed");

    const list = await api<ArtifactListResponse>(harness, "/api/artifacts");
    expect(list.artifacts).toHaveLength(fixtures.length);
    const byTitle = new Map(list.artifacts.map((artifact) => [artifact.title, artifact]));
    for (const fixture of fixtures) {
      const artifact = byTitle.get(fixture.title);
      expect(artifact).toMatchObject({
        kind: fixture.kind,
        mimeType: fixture.mime,
        size: fixture.content.byteLength,
        threadId: "main",
        runId: sent.run.id,
      });
    }

    const imageOnly = await api<ArtifactListResponse>(
      harness,
      "/api/artifacts?kind=image",
    );
    expect(imageOnly.artifacts.map((artifact) => artifact.title)).toEqual([
      "Pixel Preview",
    ]);
    const weekly = await api<ArtifactListResponse>(
      harness,
      "/api/artifacts?q=WEEKLY",
    );
    expect(weekly.artifacts.map((artifact) => artifact.title)).toEqual([
      "Weekly Guide",
    ]);
    const csvFiltered = await api<ArtifactListResponse>(
      harness,
      "/api/artifacts?kind=csv&q=score",
    );
    expect(csvFiltered.artifacts.map((artifact) => artifact.title)).toEqual([
      "Scores Table",
    ]);
    const invalidFilter = await fetch(
      `${harness.server.url}/api/artifacts?kind=unsupported`,
      { headers: { cookie: harness.cookie } },
    );
    expect(invalidFilter.status).toBe(400);

    for (const fixture of fixtures) {
      const artifact = byTitle.get(fixture.title)!;
      const inlineResponse = await fetch(
        `${harness.server.url}/api/artifacts/${artifact.id}/content`,
        { headers: { cookie: harness.cookie } },
      );
      expect(inlineResponse.status).toBe(200);
      expect(inlineResponse.headers.get("content-type")).toContain(fixture.mime);
      expect(inlineResponse.headers.get("content-disposition")).toMatch(/^inline;/);
      expect(inlineResponse.headers.get("content-length")).toBe(
        String(fixture.content.byteLength),
      );
      const inlineBytes = Buffer.from(await inlineResponse.arrayBuffer());
      expect(Buffer.compare(inlineBytes, fixture.content)).toBe(0);

      const downloadResponse = await fetch(
        `${harness.server.url}/api/artifacts/${artifact.id}/content?download=1`,
        { headers: { cookie: harness.cookie } },
      );
      expect(downloadResponse.status).toBe(200);
      const disposition = downloadResponse.headers.get("content-disposition") ?? "";
      expect(disposition).toMatch(/^attachment;/);
      expect(disposition).toContain(
        `filename="${artifact.fileName.replace(/[^A-Za-z0-9._-]+/g, "_")}"`,
      );
      const downloadBytes = Buffer.from(await downloadResponse.arrayBuffer());
      expect(Buffer.compare(downloadBytes, fixture.content)).toBe(0);
    }

    const pixel = byTitle.get("Pixel Preview")!;
    const deleteResponse = await fetch(
      `${harness.server.url}/api/artifacts/${pixel.id}`,
      { method: "DELETE", headers: { cookie: harness.cookie } },
    );
    expect(deleteResponse.status).toBe(204);
    expect(existsSync(path.join(harness.artifactsRoot, pixel.id))).toBe(false);
    const missingMetadata = await fetch(
      `${harness.server.url}/api/artifacts/${pixel.id}`,
      { headers: { cookie: harness.cookie } },
    );
    expect(missingMetadata.status).toBe(404);
    const missingContent = await fetch(
      `${harness.server.url}/api/artifacts/${pixel.id}/content`,
      { headers: { cookie: harness.cookie } },
    );
    expect(missingContent.status).toBe(404);
    const afterDelete = await api<ArtifactListResponse>(harness, "/api/artifacts");
    expect(afterDelete.artifacts).toHaveLength(fixtures.length - 1);
    expect(afterDelete.artifacts.map((artifact) => artifact.id)).not.toContain(pixel.id);
    const deleteMissing = await fetch(
      `${harness.server.url}/api/artifacts/${pixel.id}`,
      { method: "DELETE", headers: { cookie: harness.cookie } },
    );
    expect(deleteMissing.status).toBe(404);
  });

  it("resets the temporary workspace by default and clears the browser profile only when opted in, preserving Artifacts", async () => {
    harness = await createHarness(temp);
    const markdown = "# Durable Deliverable\n\nThis must survive resets.\n";
    await writeWorkspaceFile(harness.workspaceRoot, "deliverables/final.md", markdown);
    await writeWorkspaceFile(harness.workspaceRoot, "scratch/temp.txt", "temporary");
    await writeWorkspaceFile(
      harness.browserProfileRoot,
      "Default/Cookies",
      "session-cookie",
    );

    harness.gateway.enqueue(
      streamToolCalls([
        {
          id: "call-publish-durable",
          name: "publish_artifact",
          input: { path: "deliverables/final.md", title: "Durable Deliverable" },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Published the durable deliverable."]));
    const sent = await sendMessage(harness, "main", "Publish a durable deliverable");
    await waitForRunStatus(harness, "main", sent.run.id, "completed");
    const artifacts = (await api<ArtifactListResponse>(harness, "/api/artifacts"))
      .artifacts;
    expect(artifacts).toHaveLength(1);
    const artifact = artifacts[0]!;

    const unauthenticatedReset = await fetch(
      `${harness.server.url}/api/sandbox/reset`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      },
    );
    expect(unauthenticatedReset.status).toBe(401);

    const defaultReset = await api<SandboxResetResponse>(
      harness,
      "/api/sandbox/reset",
      { method: "POST", body: "{}" },
    );
    expect(defaultReset).toEqual({
      cleared: true,
      browserProfileCleared: false,
      artifactsPreserved: true,
    });
    expect(await readdir(harness.workspaceRoot)).toEqual([]);
    expect(
      await readFile(path.join(harness.browserProfileRoot, "Default/Cookies"), "utf8"),
    ).toBe("session-cookie");
    const preservedAfterDefault = await fetch(
      `${harness.server.url}/api/artifacts/${artifact.id}/content`,
      { headers: { cookie: harness.cookie } },
    );
    expect(preservedAfterDefault.status).toBe(200);
    expect(await preservedAfterDefault.text()).toBe(markdown);
    expect(
      (await api<ArtifactListResponse>(harness, "/api/artifacts")).artifacts,
    ).toHaveLength(1);

    await writeWorkspaceFile(harness.workspaceRoot, "scratch/new-temp.txt", "temp");
    await writeWorkspaceFile(
      harness.browserProfileRoot,
      "Default/Cookies",
      "session-cookie-2",
    );
    const browserReset = await api<SandboxResetResponse>(
      harness,
      "/api/sandbox/reset",
      {
        method: "POST",
        body: JSON.stringify({ clearBrowserProfile: true }),
      },
    );
    expect(browserReset).toEqual({
      cleared: true,
      browserProfileCleared: true,
      artifactsPreserved: true,
    });
    expect(await readdir(harness.workspaceRoot)).toEqual([]);
    expect(await readdir(harness.browserProfileRoot)).toEqual([]);
    const preservedAfterBrowserReset = await fetch(
      `${harness.server.url}/api/artifacts/${artifact.id}/content`,
      { headers: { cookie: harness.cookie } },
    );
    expect(preservedAfterBrowserReset.status).toBe(200);
    expect(await preservedAfterBrowserReset.text()).toBe(markdown);
    expect(await readFile(path.join(harness.artifactsRoot, artifact.id), "utf8")).toBe(
      markdown,
    );
  });
});
