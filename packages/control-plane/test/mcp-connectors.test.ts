import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  ApprovalListResponse,
  ApprovalResponse,
  AuditLogListResponse,
  MainChatStateResponse,
  McpServerListResponse,
  McpServerResponse,
  McpServerTestResponse,
  McpToolPolicyResponse,
  PolicyListResponse,
  RunDto,
  SendMessageResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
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
  startMcpTestServer,
  type McpTestServer,
} from "./mcp-fixtures.js";
import {
  ScriptedLlmGateway,
  streamText,
  toolCallStream,
} from "./scripted-gateway.js";

const STDIO_FIXTURE = fileURLToPath(
  new URL("./fixtures/mcp-stdio-server.mjs", import.meta.url),
);

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  gateway: ScriptedLlmGateway;
}

async function createHarness(
  temp: TempDir,
  options: {
    mcpRestartDelayMs?: number;
    mcpMaxRestarts?: number;
    mcpRequestTimeoutMs?: number;
  } = {},
): Promise<Harness> {
  const gateway = new ScriptedLlmGateway();
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    llmGateway: gateway,
    approvalSweepIntervalMs: 0,
    mcpRestartDelayMs: options.mcpRestartDelayMs,
    mcpMaxRestarts: options.mcpMaxRestarts,
    mcpRequestTimeoutMs: options.mcpRequestTimeoutMs,
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const cookie = sessionCookieFrom(setup);
  await apiJson(server.url, cookie, "/api/settings/models/providers/anthropic", {
    method: "PUT",
    body: { apiKey: "sk-ant-mcp-test-key" },
  });
  await apiJson(server.url, cookie, "/api/settings/models/routes/reasoning", {
    method: "PUT",
    body: { provider: "anthropic", model: "claude-sonnet-4-5" },
  });
  return { cp, server, cookie, gateway };
}

async function apiJson<T>(
  baseUrl: string,
  cookie: string,
  route: string,
  init: { method?: string; body?: unknown } = {},
): Promise<{ status: number; body: T; text: string }> {
  const response = await fetch(`${baseUrl}${route}`, {
    method: init.method ?? "GET",
    headers: {
      cookie,
      ...(init.body !== undefined
        ? { "content-type": "application/json" }
        : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: (text ? JSON.parse(text) : null) as T,
    text,
  };
}

async function waitUntil<T>(
  check: () => Promise<T | null | undefined | false> | T | null | undefined | false,
  timeoutMs = 6_000,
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
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(`Timed out waiting for condition: ${String(last ?? "")}`);
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function sendMessage(
  harness: Harness,
  content: string,
): Promise<SendMessageResponse> {
  const result = await apiJson<SendMessageResponse>(
    harness.server.url,
    harness.cookie,
    "/api/threads/main/messages",
    { method: "POST", body: { content } },
  );
  expect(result.status).toBe(201);
  return result.body;
}

async function getRun(harness: Harness, runId: string): Promise<RunDto> {
  const result = await apiJson<RunDto>(
    harness.server.url,
    harness.cookie,
    `/api/runs/${runId}`,
  );
  expect(result.status).toBe(200);
  return result.body;
}

async function waitForRun(
  harness: Harness,
  runId: string,
  status: RunDto["status"],
): Promise<RunDto> {
  return waitUntil(async () => {
    const run = await getRun(harness, runId);
    return run.status === status ? run : null;
  });
}

async function getThreadState(harness: Harness): Promise<MainChatStateResponse> {
  const result = await apiJson<MainChatStateResponse>(
    harness.server.url,
    harness.cookie,
    "/api/threads/main",
  );
  expect(result.status).toBe(200);
  return result.body;
}

async function getServer(
  harness: Harness,
  serverId: string,
): Promise<McpServerResponse["server"]> {
  const result = await apiJson<McpServerListResponse>(
    harness.server.url,
    harness.cookie,
    "/api/connectors/mcp",
  );
  expect(result.status).toBe(200);
  const server = result.body.servers.find((item) => item.id === serverId);
  if (!server) throw new Error(`MCP server ${serverId} not found`);
  return server;
}

describe("Generic MCP Connector and tool-level Sentinel policy matrix", () => {
  let temp: TempDir;
  let harness: Harness | null = null;
  const testServers: McpTestServer[] = [];

  beforeEach(async () => {
    temp = await createTempDir("mcp-connectors");
  });

  afterEach(async () => {
    if (harness) {
      await harness.server.close();
      await harness.cp.close();
      harness = null;
    }
    for (const server of testServers.splice(0)) {
      await server.close();
    }
    await temp.cleanup();
  });

  it("stores remote HTTP credentials in Vault, discovers tools and maps default policies", async () => {
    const mcpServer = await startMcpTestServer({
      transport: "http",
      expectedAuth: "Bearer mcp-secret-token-123",
      streamableSseResponses: true,
    });
    testServers.push(mcpServer);
    harness = await createHarness(temp);

    const created = await apiJson<McpServerResponse>(
      harness.server.url,
      harness.cookie,
      "/api/connectors/mcp",
      {
        method: "POST",
        body: {
          name: "Remote Notes",
          transport: "http",
          url: mcpServer.url,
          headers: { Authorization: "Bearer mcp-secret-token-123" },
        },
      },
    );
    expect(created.status).toBe(201);
    const server = created.body.server;
    expect(server.status).toBe("connected");
    expect(server.transport).toBe("http");
    expect(server.headerNames).toEqual(["Authorization"]);
    expect(server.tools.map((tool) => tool.name).sort()).toEqual([
      "lookup_weather",
      "save_note",
    ]);
    const weather = server.tools.find((tool) => tool.name === "lookup_weather")!;
    const saveNote = server.tools.find((tool) => tool.name === "save_note")!;
    expect(weather.readOnly).toBe(true);
    expect(weather.defaultEffect).toBe("allow");
    expect(weather.effect).toBe("allow");
    expect(weather.inputSchema).toMatchObject({
      type: "object",
      required: ["city"],
    });
    expect(saveNote.readOnly).toBe(false);
    expect(saveNote.defaultEffect).toBe("ask");
    expect(saveNote.effect).toBe("ask");

    expect(created.text).not.toContain("mcp-secret-token-123");
    const listed = await apiJson<McpServerListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/connectors/mcp",
    );
    expect(listed.text).not.toContain("mcp-secret-token-123");

    const rawRow = harness.cp.sqlite
      .prepare("select * from connector_mcp_servers where id = ?")
      .get(server.id) as Record<string, unknown>;
    expect(JSON.stringify(rawRow)).not.toContain("mcp-secret-token-123");
    const vaultRow = harness.cp.sqlite
      .prepare("select ciphertext from vault_secrets where scope = ? and name = ?")
      .get("connector_mcp", `${server.id}:headers`) as { ciphertext: string };
    expect(vaultRow).toBeDefined();
    expect(vaultRow.ciphertext).not.toContain("mcp-secret-token-123");
    expect(
      harness.cp.vault.getSecret("connector_mcp", `${server.id}:headers`),
    ).toContain("mcp-secret-token-123");
    expect(
      mcpServer.requests.some(
        (request) =>
          request.headers.authorization === "Bearer mcp-secret-token-123",
      ),
    ).toBe(true);

    const policies = await apiJson<PolicyListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/sentinel/policies",
    );
    const managed = policies.body.policies.filter(
      (policy) => policy.connector === `mcp:${server.id}`,
    );
    expect(managed).toHaveLength(2);
    expect(
      managed.find((policy) => policy.action === "lookup_weather")?.effect,
    ).toBe("allow");
    expect(managed.find((policy) => policy.action === "save_note")?.effect).toBe(
      "ask",
    );

    const agentTool = harness.cp.tools.get(weather.agentToolName);
    expect(agentTool).toBeDefined();
    expect(
      agentTool!.buildAction({ city: "Tokyo" }),
    ).toMatchObject({
      kind: "connector",
      target: `mcp:${server.id}`,
      method: "lookup_weather",
      access: "read",
    });

    const tested = await apiJson<McpServerTestResponse>(
      harness.server.url,
      harness.cookie,
      `/api/connectors/mcp/${server.id}/test`,
      { method: "POST" },
    );
    expect(tested.status).toBe(200);
    expect(tested.body.ok).toBe(true);
    expect(tested.body.tools).toHaveLength(2);

    const denied = await apiJson<McpToolPolicyResponse>(
      harness.server.url,
      harness.cookie,
      `/api/connectors/mcp/${server.id}/tools/save_note/policy`,
      { method: "PUT", body: { effect: "deny" } },
    );
    expect(denied.status).toBe(200);
    expect(denied.body.tool.effect).toBe("deny");
    expect(denied.body.tool.isOverride).toBe(true);
    expect(
      harness.cp.sentinel.evaluate({
        kind: "connector",
        target: `mcp:${server.id}`,
        method: "save_note",
        params: {},
        access: "write",
      }).effect,
    ).toBe("deny");

    const allowed = await apiJson<McpToolPolicyResponse>(
      harness.server.url,
      harness.cookie,
      `/api/connectors/mcp/${server.id}/tools/${saveNote.id}/policy`,
      { method: "PUT", body: { effect: "allow" } },
    );
    expect(allowed.status).toBe(200);
    expect(allowed.body.tool.effect).toBe("allow");
    expect(
      harness.cp.sentinel.evaluate({
        kind: "connector",
        target: `mcp:${server.id}`,
        method: "save_note",
        params: {},
        access: "write",
      }).effect,
    ).toBe("allow");

    const disabled = await apiJson<McpServerResponse>(
      harness.server.url,
      harness.cookie,
      `/api/connectors/mcp/${server.id}/disable`,
      { method: "POST" },
    );
    expect(disabled.body.server.status).toBe("disconnected");
    expect(harness.cp.tools.get(weather.agentToolName)).toBeUndefined();

    const enabled = await apiJson<McpServerResponse>(
      harness.server.url,
      harness.cookie,
      `/api/connectors/mcp/${server.id}/enable`,
      { method: "POST" },
    );
    expect(enabled.body.server.status).toBe("connected");
    expect(harness.cp.tools.get(weather.agentToolName)).toBeDefined();

    const removed = await apiJson<null>(
      harness.server.url,
      harness.cookie,
      `/api/connectors/mcp/${server.id}`,
      { method: "DELETE" },
    );
    expect(removed.status).toBe(204);
    expect(harness.cp.tools.get(weather.agentToolName)).toBeUndefined();
    expect(
      harness.cp.sentinel.policies
        .list()
        .filter((policy) => policy.connector === `mcp:${server.id}`),
    ).toHaveLength(0);
    expect(
      harness.cp.vault.getSecret("connector_mcp", `${server.id}:headers`),
    ).toBeNull();
  });

  it("runs MCP tools through Sentinel Allow/Ask/Deny, Approval and Audit", async () => {
    const mcpServer = await startMcpTestServer({
      transport: "http",
      expectedAuth: "Bearer agent-mcp-secret",
    });
    testServers.push(mcpServer);
    harness = await createHarness(temp);
    const created = await apiJson<McpServerResponse>(
      harness.server.url,
      harness.cookie,
      "/api/connectors/mcp",
      {
        method: "POST",
        body: {
          name: "Agent MCP",
          transport: "http",
          url: mcpServer.url,
          headers: { Authorization: "Bearer agent-mcp-secret" },
        },
      },
    );
    expect(created.status).toBe(201);
    const server = created.body.server;
    const saveTool = server.tools.find((tool) => tool.name === "save_note")!;
    const weatherTool = server.tools.find(
      (tool) => tool.name === "lookup_weather",
    )!;

    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "mcp-save-1",
          name: saveTool.agentToolName,
          arguments: { title: "Plan", body: "Ship ticket 14" },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Saved through MCP."]));
    const first = await sendMessage(harness, "save mcp note");
    await waitForRun(harness, first.run.id, "waiting_approval");
    const approvals = await apiJson<ApprovalListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/approvals?status=pending",
    );
    const approval = approvals.body.approvals.find(
      (item) => item.runId === first.run.id,
    );
    expect(approval).toBeDefined();
    expect(approval!.target).toBe(`mcp:${server.id}`);
    expect(approval!.method).toBe("save_note");
    expect(approval!.params).toMatchObject({
      title: "Plan",
      body: "Ship ticket 14",
    });
    expect(mcpServer.calls).toHaveLength(0);

    const decided = await apiJson<ApprovalResponse>(
      harness.server.url,
      harness.cookie,
      `/api/approvals/${approval!.id}/decision`,
      { method: "POST", body: { action: "approve" } },
    );
    expect(decided.status).toBe(200);
    await waitForRun(harness, first.run.id, "completed");
    expect(mcpServer.calls).toEqual([
      { name: "save_note", args: { title: "Plan", body: "Ship ticket 14" } },
    ]);

    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "mcp-weather-1",
          name: weatherTool.agentToolName,
          arguments: { city: "Tokyo" },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Weather checked."]));
    const second = await sendMessage(harness, "check mcp weather");
    await waitForRun(harness, second.run.id, "completed");
    expect(mcpServer.calls).toContainEqual({
      name: "lookup_weather",
      args: { city: "Tokyo" },
    });

    await apiJson<McpToolPolicyResponse>(
      harness.server.url,
      harness.cookie,
      `/api/connectors/mcp/${server.id}/tools/save_note/policy`,
      { method: "PUT", body: { effect: "deny" } },
    );
    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "mcp-save-2",
          name: saveTool.agentToolName,
          arguments: { title: "Blocked", body: "Should not execute" },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Denied by Sentinel."]));
    const third = await sendMessage(harness, "save another mcp note");
    await waitForRun(harness, third.run.id, "completed");
    expect(mcpServer.calls.filter((call) => call.name === "save_note")).toHaveLength(1);

    const audit = await apiJson<AuditLogListResponse>(
      harness.server.url,
      harness.cookie,
      `/api/sentinel/audit?target=${encodeURIComponent(`mcp:${server.id}`)}`,
    );
    expect(audit.status).toBe(200);
    const entries = audit.body.entries.filter(
      (entry) => entry.target === `mcp:${server.id}`,
    );
    expect(entries.some((entry) => entry.decision === "ask")).toBe(true);
    expect(entries.some((entry) => entry.decision === "allow")).toBe(true);
    expect(entries.some((entry) => entry.decision === "deny")).toBe(true);
    const askEntry = entries.find((entry) => entry.decision === "ask");
    expect(askEntry?.approvalId).toBe(approval!.id);
    expect(askEntry?.approvalStatus).toBe("approved");

    const weatherRun = await getRun(harness, second.run.id);
    expect(
      weatherRun.steps.some((step) =>
        (step.output ?? "").includes("Weather in Tokyo"),
      ),
    ).toBe(true);
  });

  it("connects a real legacy HTTP/SSE MCP server with Vault-injected credentials", async () => {
    const mcpServer = await startMcpTestServer({
      transport: "sse",
      expectedAuth: "Bearer sse-secret-456",
    });
    testServers.push(mcpServer);
    harness = await createHarness(temp);
    const created = await apiJson<McpServerResponse>(
      harness.server.url,
      harness.cookie,
      "/api/connectors/mcp",
      {
        method: "POST",
        body: {
          name: "SSE MCP",
          transport: "sse",
          url: mcpServer.url,
          headers: { Authorization: "Bearer sse-secret-456" },
        },
      },
    );
    expect(created.status).toBe(201);
    const server = created.body.server;
    expect(server.status).toBe("connected");
    expect(server.tools.map((tool) => tool.name).sort()).toEqual([
      "lookup_weather",
      "save_note",
    ]);
    expect(
      mcpServer.requests.some(
        (request) =>
          request.method === "GET" &&
          request.headers.authorization === "Bearer sse-secret-456",
      ),
    ).toBe(true);

    const weatherTool = server.tools.find(
      (tool) => tool.name === "lookup_weather",
    )!;
    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "sse-weather-1",
          name: weatherTool.agentToolName,
          arguments: { city: "Paris" },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["SSE weather checked."]));
    const run = await sendMessage(harness, "check sse mcp weather");
    await waitForRun(harness, run.run.id, "completed");
    expect(mcpServer.calls).toContainEqual({
      name: "lookup_weather",
      args: { city: "Paris" },
    });
    const sseRun = await getRun(harness, run.run.id);
    expect(
      sseRun.steps.some((step) =>
        (step.output ?? "").includes("Weather in Paris"),
      ),
    ).toBe(true);
  });

  it("manages a local stdio MCP child process, env secrets and clean shutdown", async () => {
    harness = await createHarness(temp);
    const pidFile = path.join(temp.dir, "stdio.pid");
    const created = await apiJson<McpServerResponse>(
      harness.server.url,
      harness.cookie,
      "/api/connectors/mcp",
      {
        method: "POST",
        body: {
          name: "Local Notes",
          transport: "stdio",
          command: process.execPath,
          args: [STDIO_FIXTURE, "--pid-file", pidFile],
          env: { MCP_TEST_TOKEN: "stdio-secret-789" },
        },
      },
    );
    expect(created.status).toBe(201);
    const server = created.body.server;
    expect(server.status).toBe("connected");
    expect(server.envNames).toEqual(["MCP_TEST_TOKEN"]);
    expect(created.text).not.toContain("stdio-secret-789");
    expect(server.tools.map((tool) => tool.name).sort()).toEqual([
      "add_note",
      "read_env",
      "read_notes",
    ]);
    expect(
      server.tools.find((tool) => tool.name === "read_notes")?.defaultEffect,
    ).toBe("allow");
    expect(
      server.tools.find((tool) => tool.name === "add_note")?.defaultEffect,
    ).toBe("ask");

    const rawRow = harness.cp.sqlite
      .prepare("select * from connector_mcp_servers where id = ?")
      .get(server.id) as Record<string, unknown>;
    expect(JSON.stringify(rawRow)).not.toContain("stdio-secret-789");
    expect(
      harness.cp.vault.getSecret("connector_mcp", `${server.id}:env`),
    ).toContain("stdio-secret-789");

    await waitUntil(() => existsSync(pidFile));
    const pid = Number(readFileSync(pidFile, "utf8").trim());
    expect(Number.isInteger(pid) && pid > 0).toBe(true);
    expect(isProcessAlive(pid)).toBe(true);

    const readEnvTool = server.tools.find((tool) => tool.name === "read_env")!;
    const addNoteTool = server.tools.find((tool) => tool.name === "add_note")!;
    const readNotesTool = server.tools.find(
      (tool) => tool.name === "read_notes",
    )!;

    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "stdio-env-1",
          name: readEnvTool.agentToolName,
          arguments: { name: "MCP_TEST_TOKEN" },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Env checked."]));
    const envRun = await sendMessage(harness, "read stdio env");
    await waitForRun(harness, envRun.run.id, "completed");
    const envRunState = await getRun(harness, envRun.run.id);
    expect(
      envRunState.steps.some((step) =>
        (step.output ?? "").includes("ENV MCP_TEST_TOKEN=stdio-secret-789"),
      ),
    ).toBe(true);

    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "stdio-add-1",
          name: addNoteTool.agentToolName,
          arguments: { text: "Hello stdio" },
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Note added."]));
    const addRun = await sendMessage(harness, "add stdio note");
    await waitForRun(harness, addRun.run.id, "waiting_approval");
    const pending = await apiJson<ApprovalListResponse>(
      harness.server.url,
      harness.cookie,
      "/api/approvals?status=pending",
    );
    const approval = pending.body.approvals.find(
      (item) => item.runId === addRun.run.id,
    );
    expect(approval?.target).toBe(`mcp:${server.id}`);
    await apiJson<ApprovalResponse>(
      harness.server.url,
      harness.cookie,
      `/api/approvals/${approval!.id}/decision`,
      { method: "POST", body: { action: "approve" } },
    );
    await waitForRun(harness, addRun.run.id, "completed");

    harness.gateway.enqueue(
      toolCallStream([
        {
          id: "stdio-read-1",
          name: readNotesTool.agentToolName,
          arguments: {},
        },
      ]),
    );
    harness.gateway.enqueue(streamText(["Notes read."]));
    const readRun = await sendMessage(harness, "read stdio notes");
    await waitForRun(harness, readRun.run.id, "completed");
    const notesRun = await getRun(harness, readRun.run.id);
    expect(
      notesRun.steps.some((step) =>
        (step.output ?? "").includes("Notes: Hello stdio"),
      ),
    ).toBe(true);

    const disabled = await apiJson<McpServerResponse>(
      harness.server.url,
      harness.cookie,
      `/api/connectors/mcp/${server.id}/disable`,
      { method: "POST" },
    );
    expect(disabled.body.server.status).toBe("disconnected");
    await waitUntil(() => !isProcessAlive(pid));
    expect(harness.cp.tools.get(readNotesTool.agentToolName)).toBeUndefined();

    const enabled = await apiJson<McpServerResponse>(
      harness.server.url,
      harness.cookie,
      `/api/connectors/mcp/${server.id}/enable`,
      { method: "POST" },
    );
    expect(enabled.body.server.status).toBe("connected");
    await waitUntil(() => {
      if (!existsSync(pidFile)) return false;
      const nextPid = Number(readFileSync(pidFile, "utf8").trim());
      return Number.isInteger(nextPid) && nextPid > 0 && isProcessAlive(nextPid);
    });
    const secondPid = Number(readFileSync(pidFile, "utf8").trim());
    expect(secondPid).not.toBe(pid);

    const removed = await apiJson<null>(
      harness.server.url,
      harness.cookie,
      `/api/connectors/mcp/${server.id}`,
      { method: "DELETE" },
    );
    expect(removed.status).toBe(204);
    await waitUntil(() => !isProcessAlive(secondPid));
    expect(
      harness.cp.vault.getSecret("connector_mcp", `${server.id}:env`),
    ).toBeNull();
    expect(
      harness.cp.sentinel.policies
        .list()
        .filter((policy) => policy.connector === `mcp:${server.id}`),
    ).toHaveLength(0);
  });

  it("reports a stdio crash and restarts the child process under control", async () => {
    harness = await createHarness(temp, {
      mcpRestartDelayMs: 500,
      mcpMaxRestarts: 3,
      mcpRequestTimeoutMs: 2_000,
    });
    const pidFile = path.join(temp.dir, "crash.pid");
    const created = await apiJson<McpServerResponse>(
      harness.server.url,
      harness.cookie,
      "/api/connectors/mcp",
      {
        method: "POST",
        body: {
          name: "Crashy MCP",
          transport: "stdio",
          command: process.execPath,
          args: [STDIO_FIXTURE, "--pid-file", pidFile],
        },
      },
    );
    expect(created.status).toBe(201);
    const server = created.body.server;
    expect(server.status).toBe("connected");
    await waitUntil(() => existsSync(pidFile));
    const firstPid = Number(readFileSync(pidFile, "utf8").trim());
    expect(isProcessAlive(firstPid)).toBe(true);

    process.kill(firstPid, "SIGKILL");
    const errored = await waitUntil(async () => {
      const current = await getServer(harness!, server.id);
      return current.status === "error" && current.lastError ? current : null;
    });
    expect(errored.lastError).toBeTruthy();
    expect(
      harness.cp.tools.get(created.body.server.tools[0]!.agentToolName),
    ).toBeUndefined();

    const restarted = await waitUntil(async () => {
      const current = await getServer(harness!, server.id);
      return current.status === "connected" && current.restartCount >= 1
        ? current
        : null;
    });
    expect(restarted.restartCount).toBeGreaterThanOrEqual(1);
    await waitUntil(() => {
      const nextPid = Number(readFileSync(pidFile, "utf8").trim());
      return nextPid !== firstPid && isProcessAlive(nextPid);
    });
    const secondPid = Number(readFileSync(pidFile, "utf8").trim());
    expect(secondPid).not.toBe(firstPid);
    expect(
      harness.cp.tools.get(restarted.tools[0]!.agentToolName),
    ).toBeDefined();

    await apiJson<null>(
      harness.server.url,
      harness.cookie,
      `/api/connectors/mcp/${server.id}`,
      { method: "DELETE" },
    );
    await waitUntil(() => !isProcessAlive(secondPid));
  });
});
