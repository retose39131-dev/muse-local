import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSandboxApp, SandboxWorkspace } from "@muse/sandbox";
import type {
  MainChatStateResponse,
  RealtimeServerEvent,
  SandboxHealthResponse,
  SandboxListDirectoryResult,
  SandboxReadFileResult,
  SandboxShellExecResult,
  SandboxWriteFileResult,
  SendMessageResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type { SandboxHealthOutcome } from "../src/sandbox/client.js";
import {
  SandboxClient,
  type SandboxClientLike,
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
    const health: SandboxHealthResponse = {
      status: "ok",
      service: "muse-sandbox",
      version: "test",
    };
    return { ok: true, health, latencyMs: 0 };
  }

  readFile(
    filePath: string,
    options?: { signal?: AbortSignal },
  ): Promise<SandboxReadFileResult> {
    return this.workspace.readFile(filePath, { signal: options?.signal });
  }

  writeFile(
    filePath: string,
    content: string,
    options?: { signal?: AbortSignal },
  ): Promise<SandboxWriteFileResult> {
    return this.workspace.writeFile(filePath, content, {
      signal: options?.signal,
    });
  }

  listDirectory(
    dirPath = ".",
    options?: { signal?: AbortSignal },
  ): Promise<SandboxListDirectoryResult> {
    return this.workspace.listDirectory(dirPath, { signal: options?.signal });
  }

  runShell(
    command: string,
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ): Promise<SandboxShellExecResult> {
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
}

async function createHarness(
  temp: TempDir,
  gateway: ScriptedLlmGateway,
  options: { workspace?: SandboxWorkspace; sandboxUrl?: string } = {},
): Promise<Harness> {
  const sandboxClient = options.sandboxUrl
    ? undefined
    : new LocalTempSandboxClient(
        options.workspace ?? new SandboxWorkspace({ root: path.join(temp.dir, "workspace") }),
      );
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: options.sandboxUrl ?? null,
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
  const key = await fetch(
    `${server.url}/api/settings/models/providers/anthropic`,
    {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ apiKey: "sk-ant-test-key-4321" }),
    },
  );
  expect(key.status).toBe(200);
  const route = await fetch(
    `${server.url}/api/settings/models/routes/reasoning`,
    {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        provider: "anthropic",
        model: "claude-sonnet-4-5",
      }),
    },
  );
  expect(route.status).toBe(200);
  return { cp, server, cookie, gateway };
}

async function sendMessage(
  serverUrl: string,
  cookie: string,
  content: string,
): Promise<SendMessageResponse> {
  const response = await fetch(`${serverUrl}/api/threads/main/messages`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ content }),
  });
  expect(response.status).toBe(201);
  return readJson<SendMessageResponse>(response);
}

async function getState(
  serverUrl: string,
  cookie: string,
): Promise<MainChatStateResponse> {
  const response = await fetch(`${serverUrl}/api/threads/main`, {
    headers: { cookie },
  });
  expect(response.status).toBe(200);
  return readJson<MainChatStateResponse>(response);
}

describe("Sandbox tool execution in Runs", () => {
  let temp: TempDir;
  let harness: Harness | null = null;
  let sandboxServer: RunningServer | null = null;

  beforeEach(async () => {
    temp = await createTempDir("sandbox-tools");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await sandboxServer?.close();
    sandboxServer = null;
    await temp.cleanup();
  });

  it("executes file and shell tools, persists every step and streams live tool events", async () => {
    const workspace = new SandboxWorkspace({
      root: path.join(temp.dir, "workspace"),
    });
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(
      streamToolCalls([
        {
          id: "call-write",
          name: "sandbox_write_file",
          input: {
            path: "notes/plan.md",
            content: "Weekly plan\n- Ship Ticket 04",
          },
        },
      ]),
    );
    gateway.enqueue(
      streamToolCalls([
        {
          id: "call-list",
          name: "sandbox_list_dir",
          input: { path: "notes" },
        },
        {
          id: "call-shell",
          name: "sandbox_run_command",
          input: { command: "cat notes/plan.md" },
        },
      ]),
    );
    gateway.enqueue(streamText(["Saved and verified ", "notes/plan.md."]));

    harness = await createHarness(temp, gateway, { workspace });
    const socket = await connectRealtime(harness.server.url, harness.cookie);
    try {
      const sent = await sendMessage(
        harness.server.url,
        harness.cookie,
        "Create notes/plan.md and verify it",
      );

      const completed = await socket.waitFor(
        (event) =>
          event.type === "run.updated" &&
          event.run.id === sent.run.id &&
          event.run.status === "completed",
      );
      expect(completed.type).toBe("run.updated");

      const onDisk = await readFile(
        path.join(temp.dir, "workspace", "notes", "plan.md"),
        "utf8",
      );
      expect(onDisk).toBe("Weekly plan\n- Ship Ticket 04");

      const toolStepEvents = socket.events.filter(
        (
          event,
        ): event is Extract<RealtimeServerEvent, { type: "run.step" }> =>
          event.type === "run.step" &&
          event.runId === sent.run.id &&
          event.step.kind === "tool",
      );
      expect(toolStepEvents.map((event) => event.step.status)).toEqual(
        expect.arrayContaining(["running", "completed"]),
      );
      expect(toolStepEvents.map((event) => event.step.toolName)).toEqual(
        expect.arrayContaining([
          "sandbox_write_file",
          "sandbox_list_dir",
          "sandbox_run_command",
        ]),
      );

      expect(gateway.requests[0]?.tools?.map((tool) => tool.name)).toEqual(
        expect.arrayContaining([
          "sandbox_read_file",
          "sandbox_write_file",
          "sandbox_list_dir",
          "sandbox_run_command",
        ]),
      );
      expect(gateway.requests[1]?.messages).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            role: "assistant",
            toolCalls: [
              expect.objectContaining({
                id: "call-write",
                name: "sandbox_write_file",
              }),
            ],
          }),
          expect.objectContaining({
            role: "tool",
            toolCallId: "call-write",
            toolName: "sandbox_write_file",
          }),
        ]),
      );

      const state = await getState(harness.server.url, harness.cookie);
      const latest = state.latestRun;
      expect(latest?.status).toBe("completed");
      expect(latest?.steps.map((step) => step.kind)).toEqual([
        "model",
        "tool",
        "model",
        "tool",
        "tool",
        "model",
      ]);

      const writeStep = latest?.steps.find(
        (step) => step.toolName === "sandbox_write_file",
      );
      expect(writeStep).toMatchObject({
        kind: "tool",
        status: "completed",
        detail: expect.stringContaining("notes/plan.md"),
        error: null,
      });
      expect(writeStep?.output).toContain("Wrote");
      expect(writeStep?.durationMs).not.toBeNull();
      expect((writeStep?.durationMs ?? -1) >= 0).toBe(true);

      const listStep = latest?.steps.find(
        (step) => step.toolName === "sandbox_list_dir",
      );
      expect(listStep?.output).toContain("plan.md");

      const shellStep = latest?.steps.find(
        (step) => step.toolName === "sandbox_run_command",
      );
      expect(shellStep?.detail).toContain("cat notes/plan.md");
      expect(shellStep?.output).toContain("Weekly plan");
      expect(shellStep?.output).toContain("exitCode: 0");

      expect(state.messages.at(-1)).toMatchObject({
        role: "assistant",
        content: "Saved and verified notes/plan.md.",
        status: "complete",
      });

      await socket.close();
      const replayed = await getState(harness.server.url, harness.cookie);
      expect(replayed.latestRun?.steps).toHaveLength(6);
      expect(
        replayed.latestRun?.steps.find(
          (step) => step.toolName === "sandbox_run_command",
        )?.output,
      ).toContain("Weekly plan");
    } finally {
      await socket.close();
    }
  });

  it("rejects path escapes from tool calls and feeds the failure back to the model", async () => {
    const workspace = new SandboxWorkspace({
      root: path.join(temp.dir, "workspace"),
    });
    await mkdir(path.join(temp.dir, "workspace"), { recursive: true });
    await writeFile(path.join(temp.dir, "secret.txt"), "TOP-SECRET", "utf8");

    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(
      streamToolCalls([
        {
          id: "call-escape",
          name: "sandbox_read_file",
          input: { path: "../secret.txt" },
        },
      ]),
    );
    gateway.enqueue(
      streamText(["I could not read outside the workspace."]),
    );

    harness = await createHarness(temp, gateway, { workspace });
    const sent = await sendMessage(
      harness.server.url,
      harness.cookie,
      "Read ../secret.txt",
    );

    const state = await (async () => {
      const deadline = Date.now() + 5_000;
      while (Date.now() < deadline) {
        const current = await getState(harness.server.url, harness.cookie);
        if (current.activeRun === null && current.latestRun?.id === sent.run.id) {
          return current;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error("Timed out waiting for escaped tool call Run");
    })();

    expect(state.latestRun?.status).toBe("completed");
    const escapeStep = state.latestRun?.steps.find(
      (step) => step.toolName === "sandbox_read_file",
    );
    expect(escapeStep).toMatchObject({
      kind: "tool",
      status: "failed",
      toolName: "sandbox_read_file",
    });
    expect(escapeStep?.error).toMatch(/PATH_ESCAPE|outside/i);
    expect(JSON.stringify(state)).not.toContain("TOP-SECRET");

    const secondRequest = gateway.requests[1];
    const toolResult = secondRequest?.messages.find(
      (message) => message.role === "tool",
    );
    expect(toolResult).toBeDefined();
    expect(toolResult?.content).toMatch(/PATH_ESCAPE|outside/i);
  });

  it("records shell timeouts and output truncation in tool steps while the Run recovers", async () => {
    const workspace = new SandboxWorkspace({
      root: path.join(temp.dir, "workspace"),
      maxOutputBytes: 256,
    });
    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(
      streamToolCalls([
        {
          id: "call-timeout",
          name: "sandbox_run_command",
          input: { command: "sleep 5", timeoutMs: 120 },
        },
        {
          id: "call-large",
          name: "sandbox_run_command",
          input: {
            command: "node -e \"process.stdout.write('x'.repeat(5000))\"",
          },
        },
      ]),
    );
    gateway.enqueue(streamText(["Checked command guardrails."]));

    harness = await createHarness(temp, gateway, { workspace });
    const sent = await sendMessage(
      harness.server.url,
      harness.cookie,
      "Run slow and noisy commands",
    );

    const state = await (async () => {
      const deadline = Date.now() + 5_000;
      while (Date.now() < deadline) {
        const current = await getState(harness.server.url, harness.cookie);
        if (current.activeRun === null && current.latestRun?.id === sent.run.id) {
          return current;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error("Timed out waiting for timeout/truncation Run");
    })();

    expect(state.latestRun?.status).toBe("completed");
    const toolSteps = state.latestRun?.steps.filter(
      (step) => step.kind === "tool",
    );
    expect(toolSteps).toHaveLength(2);

    const timeoutStep = toolSteps?.[0];
    expect(timeoutStep).toMatchObject({
      toolName: "sandbox_run_command",
      status: "failed",
      detail: expect.stringContaining("sleep 5"),
    });
    expect(timeoutStep?.error).toMatch(/timed out/i);
    expect(timeoutStep?.output).toContain("timedOut: true");
    expect((timeoutStep?.durationMs ?? 10_000) < 2_000).toBe(true);

    const truncationStep = toolSteps?.[1];
    expect(truncationStep?.status).toBe("completed");
    expect(truncationStep?.output).toContain("truncated: true");
    expect(state.messages.at(-1)).toMatchObject({
      role: "assistant",
      content: "Checked command guardrails.",
    });
  });

  it("calls a real Sandbox HTTP service through SandboxClient", async () => {
    const workspaceRoot = path.join(temp.dir, "http-workspace");
    await mkdir(workspaceRoot, { recursive: true });
    const sandboxHttp = await startHttpServer(
      createSandboxApp({ workspaceRoot }),
    );
    sandboxServer = sandboxHttp;

    const gateway = new ScriptedLlmGateway();
    gateway.enqueue(
      streamToolCalls([
        {
          id: "call-http-write",
          name: "sandbox_write_file",
          input: { path: "hello.txt", content: "hello over HTTP" },
        },
      ]),
    );
    gateway.enqueue(
      streamToolCalls([
        {
          id: "call-http-read",
          name: "sandbox_read_file",
          input: { path: "hello.txt" },
        },
      ]),
    );
    gateway.enqueue(streamText(["HTTP roundtrip complete."]));

    harness = await createHarness(temp, gateway, {
      sandboxUrl: sandboxHttp.url,
    });
    const sent = await sendMessage(
      harness.server.url,
      harness.cookie,
      "Write and read hello.txt",
    );
    const state = await (async () => {
      const deadline = Date.now() + 5_000;
      while (Date.now() < deadline) {
        const current = await getState(harness.server.url, harness.cookie);
        if (current.activeRun === null && current.latestRun?.id === sent.run.id) {
          return current;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error("Timed out waiting for real HTTP sandbox Run");
    })();

    expect(state.latestRun?.status).toBe("completed");
    expect(
      state.latestRun?.steps.find(
        (step) => step.toolName === "sandbox_read_file",
      )?.output,
    ).toBe("hello over HTTP");
    expect(
      await readFile(path.join(workspaceRoot, "hello.txt"), "utf8"),
    ).toBe("hello over HTTP");
  });
});

describe("SandboxClient dynamic URL file support", () => {
  let temp: TempDir;

  beforeEach(async () => {
    temp = await createTempDir("sandbox-url-file");
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  it("reads MUSE_SANDBOX_URL_FILE on every RPC and falls back to MUSE_SANDBOX_URL", async () => {
    const workspaceRoot = path.join(temp.dir, "workspace");
    await mkdir(workspaceRoot, { recursive: true });
    const sandboxServer = await startHttpServer(
      createSandboxApp({ workspaceRoot }),
    );
    const urlFile = path.join(temp.dir, "sandbox.url");
    try {
      const fallbackClient = new SandboxClient({
        url: sandboxServer.url,
        urlFile,
        timeoutMs: 2_000,
      });
      const fallbackHealth = await fallbackClient.health();
      expect(fallbackHealth.ok).toBe(true);

      const fileClient = new SandboxClient({
        url: null,
        urlFile,
        timeoutMs: 2_000,
      });
      expect(fileClient.isConfigured()).toBe(true);
      const beforeFile = await fileClient.health();
      expect(beforeFile.ok).toBe(false);

      await writeFile(urlFile, `${sandboxServer.url}\n`, "utf8");
      const afterFile = await fileClient.health();
      expect(afterFile.ok).toBe(true);

      const write = await fileClient.writeFile("dynamic.txt", "dynamic url");
      expect(write.bytesWritten).toBe(11);
      const read = await fileClient.readFile("dynamic.txt");
      expect(read.content).toBe("dynamic url");
    } finally {
      await sandboxServer.close();
    }
  });

  it("lets the Control Plane become online after up.sh writes /data/sandbox.url", async () => {
    const workspaceRoot = path.join(temp.dir, "workspace");
    await mkdir(workspaceRoot, { recursive: true });
    const sandboxServer = await startHttpServer(
      createSandboxApp({ workspaceRoot }),
    );
    const urlFile = path.join(temp.dir, "sandbox.url");
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      sandboxUrlFile: urlFile,
    });
    const controlServer = await startHttpServer(cp.app);
    try {
      const setup = await fetch(`${controlServer.url}/api/auth/setup`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
      });
      const cookie = sessionCookieFrom(setup);

      const before = await fetch(`${controlServer.url}/api/system/overview`, {
        headers: { cookie },
      });
      expect(before.status).toBe(200);
      expect(await readJson<{ sandbox: { status: string } }>(before)).toMatchObject(
        { sandbox: { status: "unreachable" } },
      );

      await writeFile(urlFile, `${sandboxServer.url}\n`, "utf8");
      const after = await fetch(`${controlServer.url}/api/system/overview`, {
        headers: { cookie },
      });
      expect(await readJson<{ sandbox: { status: string } }>(after)).toMatchObject(
        { sandbox: { status: "online" } },
      );
      const health = await fetch(`${controlServer.url}/api/sandbox/health`, {
        headers: { cookie },
      });
      expect(health.status).toBe(200);
    } finally {
      await controlServer.close();
      cp.close();
      await sandboxServer.close();
    }
  });
});
