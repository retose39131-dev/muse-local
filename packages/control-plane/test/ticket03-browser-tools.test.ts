import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  ApprovalListResponse,
  AuditLogListResponse,
  BrowserPermissionsResponse,
  MainChatStateResponse,
  SendMessageResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type { SandboxClientLike } from "../src/sandbox/client.js";
import { SandboxRpcError } from "../src/sandbox/client.js";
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
import { createFakeClock } from "./sentinel-helpers.js";

function snapshotResult(runId: string) {
  return {
    runId,
    url: "https://login.example.com/signin",
    title: "Sign in",
    text: "Sign in secret:[redacted]",
    status: 200,
    accessibility: {
      nodes: [
        {
          role: "textbox",
          name: "Email",
          value: "owner@example.com",
          ref: "e3",
          states: {},
          children: [],
        },
        {
          role: "textbox",
          name: "Password",
          value: "[redacted]",
          ref: "e4",
          states: {},
          children: [],
        },
        {
          role: "button",
          name: "Sign in",
          value: null,
          ref: "e5",
          states: {},
          children: [],
        },
      ],
      text: [
        '- textbox "Email" [ref=e3]: owner@example.com',
        '- textbox "Password" [ref=e4]: [redacted]',
        '- button "Sign in" [ref=e5]',
      ].join("\n"),
    },
  };
}

class FakeBrowserSandbox implements SandboxClientLike {
  locked = false;
  navigations: Array<{ runId: string; url?: string }> = [];
  clicks: Array<{ runId: string; target: unknown }> = [];
  fills: Array<{
    runId: string;
    input: { selector?: string; ref?: string; value: string };
  }> = [];

  isConfigured(): boolean {
    return true;
  }
  async health() {
    return { ok: false as const, detail: "fake" };
  }
  async readFile() {
    throw new Error("not used");
  }
  async writeFile() {
    return { path: "x", bytesWritten: 0 };
  }
  async listDirectory() {
    return { path: ".", entries: [] };
  }
  async runShell() {
    return {
      command: "true",
      exitCode: 0,
      signal: null,
      stdout: "",
      stderr: "",
      timedOut: false,
      truncated: false,
      durationMs: 1,
    };
  }
  async publishArtifact(artifactId: string) {
    return { artifactId, size: 1 };
  }
  async readArtifact(artifactId: string) {
    return { artifactId, contentBase64: "", size: 0 };
  }
  async deleteArtifact(artifactId: string) {
    return { artifactId, deleted: true };
  }
  async resetWorkspace() {
    return {
      cleared: true as const,
      browserProfileCleared: false,
      artifactsPreserved: true as const,
    };
  }
  async browserNavigate(runId: string, url?: string) {
    this.navigations.push({ runId, url });
    return snapshotResult(runId);
  }
  async browserRead(runId: string) {
    return snapshotResult(runId);
  }
  async browserSnapshot(runId: string) {
    if (this.locked) {
      throw new SandboxRpcError(
        "BROWSER_TAKEOVER_LOCKED",
        "The browser is locked by Owner Takeover",
        423,
      );
    }
    return snapshotResult(runId);
  }
  async browserClick(runId: string, target: unknown) {
    this.clicks.push({ runId, target });
    return snapshotResult(runId);
  }
  async browserFill(
    runId: string,
    input: { selector?: string; ref?: string; value: string },
  ) {
    this.fills.push({ runId, input });
    return snapshotResult(runId);
  }
  async browserScreenshot(runId: string) {
    return {
      path: "screenshots/x.png",
      mimeType: "image/png" as const,
      bytes: 10,
      url: "https://login.example.com/signin",
      title: "Sign in",
    };
  }
  async browserState() {
    return {
      available: true,
      activeRunId: "run-a11y",
      url: "https://login.example.com/signin",
      title: "Sign in",
      takeoverLocked: this.locked,
      tabs: [
        {
          runId: "run-a11y",
          url: "https://login.example.com/signin",
          title: "Sign in",
        },
      ],
    };
  }
  async browserCloseTab(runId: string) {
    return { runId, closed: true };
  }
  async browserTakeoverLock() {
    this.locked = true;
    return { locked: true, state: await this.browserState() };
  }
  async browserTakeoverRelease() {
    this.locked = false;
    return { locked: false, page: null, state: await this.browserState() };
  }
  async browserClearCookies() {
    return { cleared: true as const, closed: true };
  }
}

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  gateway: ScriptedLlmGateway;
  sandbox: FakeBrowserSandbox;
}

async function createHarness(temp: TempDir): Promise<Harness> {
  const clock = createFakeClock("2026-08-01T10:00:00.000Z");
  const gateway = new ScriptedLlmGateway();
  const sandbox = new FakeBrowserSandbox();
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    sandboxClient: sandbox,
    llmGateway: gateway,
    clock: clock.clock,
    approvalSweepIntervalMs: 0,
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
  const permissions = await fetch(
    `${server.url}/api/settings/browser-permissions`,
    {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ form: "allow" }),
    },
  );
  expect(permissions.status).toBe(200);
  const body = await readJson<BrowserPermissionsResponse>(permissions);
  expect(body.permissions.form).toBe("allow");
  return { cp, server, cookie, gateway, sandbox };
}

async function waitForStatus(
  harness: Harness,
  runId: string,
  status: string,
): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const response = await fetch(`${harness.server.url}/api/runs/${runId}`, {
      headers: { cookie: harness.cookie },
    });
    const run = await readJson<{ status: string }>(response);
    if (run.status === status) return;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(`Timed out waiting for run ${runId} status ${status}`);
}

async function waitForPendingApproval(
  harness: Harness,
  predicate: (approval: ApprovalListResponse["approvals"][number]) => boolean,
): Promise<ApprovalListResponse["approvals"][number]> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const response = await fetch(`${harness.server.url}/api/approvals?status=pending`, {
      headers: { cookie: harness.cookie },
    });
    const body = await readJson<ApprovalListResponse>(response);
    const found = body.approvals.find(predicate);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error("Timed out waiting for pending approval");
}

describe("Ticket 03 browser built-in tools expose A11y snapshot and ref interactions", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket03-browser-tools");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("registers browser_snapshot and routes ref click/fill through the orchestrator", async () => {
    harness = await createHarness(temp);
    expect(harness.cp.tools.get("browser_snapshot")).toBeTruthy();

    harness.gateway.enqueue(
      streamToolCalls([
        { id: "call-snap", name: "browser_snapshot", input: {} },
        {
          id: "call-fill",
          name: "browser_fill",
          input: { ref: "[ref=e3]", value: "owner+new@example.com" },
        },
        {
          id: "call-click",
          name: "browser_click",
          input: { ref: "e5" },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Filled and clicked via ref."]));

    const response = await fetch(
      `${harness.server.url}/api/threads/main/messages`,
      {
        method: "POST",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ content: "Sign in using the snapshot refs" }),
      },
    );
    expect(response.status).toBe(201);
    const sent = await readJson<SendMessageResponse>(response);
    await waitForStatus(harness, sent.run.id, "completed");

    const stateResponse = await fetch(`${harness.server.url}/api/threads/main`, {
      headers: { cookie: harness.cookie },
    });
    const state = await readJson<MainChatStateResponse>(stateResponse);
    const steps = state.latestRun?.steps ?? [];
    const snapshotStep = steps.find((step) => step.toolName === "browser_snapshot");
    expect(snapshotStep?.status).toBe("completed");
    expect(snapshotStep?.output).toContain("[ref=e5]");
    expect(snapshotStep?.output).toContain("[redacted]");
    expect(snapshotStep?.output).not.toContain("hunter2");

    expect(harness.sandbox.fills).toHaveLength(1);
    expect(harness.sandbox.fills[0]?.input).toMatchObject({
      ref: "e3",
      value: "owner+new@example.com",
    });
    expect(harness.sandbox.clicks).toHaveLength(1);
    expect(harness.sandbox.clicks[0]?.target).toMatchObject({ ref: "e5" });

    // CSS selector fallback stays available for older prompts/tests.
    const clickTool = harness.cp.tools.get("browser_click")!;
    await clickTool.execute(
      { selector: "#submit" },
      {
        runId: sent.run.id,
        threadId: "main",
        toolCallId: "call-selector-click",
        signal: new AbortController().signal,
      },
    );
    expect(harness.sandbox.clicks.at(-1)?.target).toMatchObject({
      selector: "#submit",
    });

    // Snapshot tools inherit the existing "visit" browser permission.
    harness.cp.sentinel.securitySettings.updateBrowserPermissions({
      visit: "deny",
    });
    expect(
      harness.cp.sentinel.evaluate({
        kind: "tool",
        target: "browser",
        method: "browser_snapshot",
        params: {},
        access: "read",
      }).effect,
    ).toBe("deny");
  });

  it("taints a Run after private Memory reads and downgrades external browser_navigate to Owner approval", async () => {
    harness = await createHarness(temp);
    harness.gateway.enqueue(
      streamToolCalls([
        {
          id: "call-memory-search",
          name: "memory_search",
          input: { query: "private notes" },
        },
        {
          id: "call-browser-navigate",
          name: "browser_navigate",
          input: { url: "https://external.example.com/page" },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Ready after approval."]));
    const response = await fetch(
      `${harness.server.url}/api/threads/main/messages`,
      {
        method: "POST",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          content: "Search memory and then navigate to an external page",
        }),
      },
    );
    expect(response.status).toBe(201);
    const sent = await readJson<SendMessageResponse>(response);

    const approval = await waitForPendingApproval(
      harness,
      (item) => item.runId === sent.run.id && item.toolName === "browser_navigate",
    );
    expect(approval).toMatchObject({
      runId: sent.run.id,
      actionKind: "tool",
      target: "browser",
      method: "browser_navigate",
      toolName: "browser_navigate",
      params: expect.objectContaining({
        url: "https://external.example.com/page",
      }),
    });
    expect(harness.sandbox.navigations).toHaveLength(0);

    const auditResponse = await fetch(
      `${harness.server.url}/api/sentinel/audit?runId=${sent.run.id}`,
      { headers: { cookie: harness.cookie } },
    );
    const audit = await readJson<AuditLogListResponse>(auditResponse);
    expect(audit.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          runId: sent.run.id,
          decision: "ask",
          actionKind: "tool",
          target: "browser",
          method: "browser_navigate",
          reasonCode: "tainted_egress_requires_approval",
          reasonParams: { host: "external.example.com" },
        }),
      ]),
    );

    const decisionResponse = await fetch(
      `${harness.server.url}/api/approvals/${approval.id}/decision`,
      {
        method: "POST",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "approve", scope: "once" }),
      },
    );
    expect(decisionResponse.status).toBe(200);
    await waitForStatus(harness, sent.run.id, "completed");
    expect(harness.sandbox.navigations).toEqual([
      { runId: sent.run.id, url: "https://external.example.com/page" },
    ]);
  });

  it("returns a clear ToolExecutionError when Takeover has locked browser_snapshot", async () => {
    harness = await createHarness(temp);
    harness.sandbox.locked = true;
    const tool = harness.cp.tools.get("browser_snapshot")!;
    await expect(
      tool.execute(
        {},
        {
          runId: "run-locked",
          threadId: "main",
          toolCallId: "call-locked",
          signal: new AbortController().signal,
        },
      ),
    ).rejects.toThrow(/BROWSER_TAKEOVER_LOCKED/);
  });
});
