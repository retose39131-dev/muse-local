import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { McpServerResponse } from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import {
  createTempDir,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type RunningServer,
  type TempDir,
} from "./helpers.js";

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
}

async function createHarness(temp: TempDir): Promise<Harness> {
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    approvalSweepIntervalMs: 0,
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

async function apiJson<T>(
  baseUrl: string,
  cookie: string,
  route: string,
  init: { method?: string; body?: unknown } = {},
): Promise<{ status: number; body: T }> {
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
  };
}

describe("Ticket 01 v14 MCP Vault secret preservation", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v14-mcp-secrets");
  });

  afterEach(async () => {
    if (harness) {
      await harness.server.close();
      await harness.cp.close();
      harness = null;
    }
    await temp.cleanup();
  });

  it("preserves, replaces and explicitly clears remote Vault headers via PUT", async () => {
    harness = await createHarness(temp);
    const created = await apiJson<McpServerResponse>(
      harness.server.url,
      harness.cookie,
      "/api/connectors/mcp",
      {
        method: "POST",
        body: {
          name: "Remote Vault MCP",
          transport: "http",
          url: "https://mcp.example.com/mcp",
          headers: { Authorization: "Bearer initial-secret" },
          enabled: false,
        },
      },
    );
    expect(created.status).toBe(201);
    const id = created.body.server.id;
    expect(created.body.server.headerNames).toEqual(["Authorization"]);
    expect(
      harness.cp.vault.getSecret("connector_mcp", `${id}:headers`),
    ).toContain("initial-secret");

    const renamed = await apiJson<McpServerResponse>(
      harness.server.url,
      harness.cookie,
      `/api/connectors/mcp/${id}`,
      {
        method: "PUT",
        body: { name: "Remote Vault MCP Renamed" },
      },
    );
    expect(renamed.status).toBe(200);
    expect(renamed.body.server.headerNames).toEqual(["Authorization"]);
    expect(
      harness.cp.vault.getSecret("connector_mcp", `${id}:headers`),
    ).toContain("initial-secret");

    const replaced = await apiJson<McpServerResponse>(
      harness.server.url,
      harness.cookie,
      `/api/connectors/mcp/${id}`,
      {
        method: "PUT",
        body: { headers: { "X-Api-Key": "replacement-secret" } },
      },
    );
    expect(replaced.status).toBe(200);
    expect(replaced.body.server.headerNames).toEqual(["X-Api-Key"]);
    const replacedSecret = harness.cp.vault.getSecret(
      "connector_mcp",
      `${id}:headers`,
    );
    expect(replacedSecret).toContain("replacement-secret");
    expect(replacedSecret).not.toContain("initial-secret");

    const cleared = await apiJson<McpServerResponse>(
      harness.server.url,
      harness.cookie,
      `/api/connectors/mcp/${id}`,
      {
        method: "PUT",
        body: { headers: null },
      },
    );
    expect(cleared.status).toBe(200);
    expect(cleared.body.server.headerNames).toEqual([]);
    expect(
      harness.cp.vault.getSecret("connector_mcp", `${id}:headers`),
    ).toBeNull();
  });

  it("preserves, replaces and explicitly clears stdio Vault env via PUT", async () => {
    harness = await createHarness(temp);
    const created = await apiJson<McpServerResponse>(
      harness.server.url,
      harness.cookie,
      "/api/connectors/mcp",
      {
        method: "POST",
        body: {
          name: "Local Vault MCP",
          transport: "stdio",
          command: "node",
          args: ["server.mjs"],
          env: { MCP_TEST_TOKEN: "stdio-env-initial" },
          enabled: false,
        },
      },
    );
    expect(created.status).toBe(201);
    const id = created.body.server.id;
    expect(created.body.server.envNames).toEqual(["MCP_TEST_TOKEN"]);
    expect(
      harness.cp.vault.getSecret("connector_mcp", `${id}:env`),
    ).toContain("stdio-env-initial");

    const renamed = await apiJson<McpServerResponse>(
      harness.server.url,
      harness.cookie,
      `/api/connectors/mcp/${id}`,
      {
        method: "PUT",
        body: { name: "Local Vault MCP Renamed" },
      },
    );
    expect(renamed.status).toBe(200);
    expect(renamed.body.server.envNames).toEqual(["MCP_TEST_TOKEN"]);
    expect(
      harness.cp.vault.getSecret("connector_mcp", `${id}:env`),
    ).toContain("stdio-env-initial");

    const replaced = await apiJson<McpServerResponse>(
      harness.server.url,
      harness.cookie,
      `/api/connectors/mcp/${id}`,
      {
        method: "PUT",
        body: { env: { MCP_NEW_TOKEN: "stdio-env-replacement" } },
      },
    );
    expect(replaced.status).toBe(200);
    expect(replaced.body.server.envNames).toEqual(["MCP_NEW_TOKEN"]);
    const replacedSecret = harness.cp.vault.getSecret(
      "connector_mcp",
      `${id}:env`,
    );
    expect(replacedSecret).toContain("stdio-env-replacement");
    expect(replacedSecret).not.toContain("stdio-env-initial");

    const cleared = await apiJson<McpServerResponse>(
      harness.server.url,
      harness.cookie,
      `/api/connectors/mcp/${id}`,
      {
        method: "PUT",
        body: { env: null },
      },
    );
    expect(cleared.status).toBe(200);
    expect(cleared.body.server.envNames).toEqual([]);
    expect(harness.cp.vault.getSecret("connector_mcp", `${id}:env`)).toBeNull();
  });
});
