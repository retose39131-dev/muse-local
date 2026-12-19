import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
import { ScriptedLlmGateway, streamText } from "./scripted-gateway.js";

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  gateway: ScriptedLlmGateway;
}

async function createHarness(temp: TempDir): Promise<Harness> {
  const gateway = new ScriptedLlmGateway();
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    llmGateway: gateway,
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
  return { cp, server, cookie, gateway };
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

describe("Followup v4 Ticket 03 quick options enforcement", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("followup03-options");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("teaches the model to call present_options instead of writing numbered prose choices", async () => {
    harness = await createHarness(temp);
    harness.gateway.enqueue(streamText(["Sure."]));
    const response = await fetch(
      `${harness.server.url}/api/threads/main/messages`,
      {
        method: "POST",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ content: "Help me choose an option." }),
      },
    );
    expect(response.status).toBe(201);
    await readJson(response);

    const request = await waitUntil(async () => {
      const found = harness!.gateway.requests[0];
      return found ?? null;
    });

    const systemText = request.messages
      .filter((message) => message.role === "system")
      .map((message) => (typeof message.content === "string" ? message.content : ""))
      .join("\n");
    expect(systemText).toContain("present_options");
    expect(systemText).toMatch(/MUST call present_options/i);
    expect(systemText).toMatch(/numbered/i);

    const presentOptionsTool = (request.tools ?? []).find(
      (tool) => tool.name === "present_options",
    );
    expect(presentOptionsTool).toBeDefined();
    expect(presentOptionsTool?.description).toMatch(/MUST be used/i);
    expect(presentOptionsTool?.description).toMatch(/numbered/i);
  });
});
