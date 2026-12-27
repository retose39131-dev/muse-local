import { mkdir } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSandboxRuntime } from "../src/app.js";
import { SandboxWorkspace } from "../src/workspace.js";
import { createTempDir, type TempDir } from "./browser-helpers.js";

const PROXY_KEYS = [
  "HTTP_PROXY",
  "http_proxy",
  "HTTPS_PROXY",
  "https_proxy",
] as const;

function readEnvJsonCommand(): string {
  return `node -e '
const expected = process.env.MUSE_EXPECTED_PROXY_TOKEN;
const inspect = (key) => {
  const raw = process.env[key];
  if (!raw) return null;
  const url = new URL(raw);
  return {
    protocol: url.protocol,
    hostname: url.hostname,
    port: url.port,
    pathname: url.pathname,
    username: url.username,
    hasExpectedPassword: url.password === expected,
  };
};
console.log(JSON.stringify({
  HTTP_PROXY: inspect("HTTP_PROXY"),
  http_proxy: inspect("http_proxy"),
  HTTPS_PROXY: inspect("HTTPS_PROXY"),
  https_proxy: inspect("https_proxy"),
  NO_PROXY: process.env.NO_PROXY ?? null,
  ALL_PROXY: process.env.ALL_PROXY ?? null,
}));
'`;
}

describe("SandboxWorkspace per-Run proxy auth environment injection", () => {
  let temp: TempDir;
  let workspace: SandboxWorkspace;
  let savedEnv: Record<string, string | undefined>;

  beforeEach(async () => {
    savedEnv = {};
    for (const key of [
      ...PROXY_KEYS,
      "NO_PROXY",
      "ALL_PROXY",
      "MUSE_EXPECTED_PROXY_TOKEN",
    ]) {
      savedEnv[key] = process.env[key];
    }
    temp = await createTempDir("sandbox-workspace-proxy-auth");
    const root = path.join(temp.dir, "workspace");
    await mkdir(root, { recursive: true });
    workspace = new SandboxWorkspace({ root });
  });

  afterEach(async () => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await temp.cleanup();
  });

  it("embeds username and password only into already-configured proxy env URLs while preserving protocol, host, port and path", async () => {
    process.env.HTTP_PROXY = "http://127.0.0.1:4100";
    process.env.http_proxy = "http://127.0.0.1:4100";
    process.env.HTTPS_PROXY = "https://proxy.internal:8443";
    process.env.https_proxy = "http://old-user:old-pass@127.0.0.1:4200/base";
    process.env.NO_PROXY = "localhost,127.0.0.1";
    process.env.MUSE_EXPECTED_PROXY_TOKEN = "tok-abc_123";

    const result = await workspace.runShell(readEnvJsonCommand(), {
      proxyAuth: { username: "muse", password: "tok-abc_123" },
    });
    expect(result.exitCode).toBe(0);
    const env = JSON.parse(result.stdout) as Record<string, unknown>;
    expect(env.HTTP_PROXY).toEqual({
      protocol: "http:",
      hostname: "127.0.0.1",
      port: "4100",
      pathname: "/",
      username: "muse",
      hasExpectedPassword: true,
    });
    expect(env.http_proxy).toEqual({
      protocol: "http:",
      hostname: "127.0.0.1",
      port: "4100",
      pathname: "/",
      username: "muse",
      hasExpectedPassword: true,
    });
    expect(env.HTTPS_PROXY).toEqual({
      protocol: "https:",
      hostname: "proxy.internal",
      port: "8443",
      pathname: "/",
      username: "muse",
      hasExpectedPassword: true,
    });
    expect(env.https_proxy).toEqual({
      protocol: "http:",
      hostname: "127.0.0.1",
      port: "4200",
      pathname: "/base",
      username: "muse",
      hasExpectedPassword: true,
    });
    expect(env.NO_PROXY).toBe("localhost,127.0.0.1");
    expect(env.ALL_PROXY).toBeNull();
    expect(result.stdout).not.toContain("old-pass");
    expect(result.stdout).not.toContain("tok-abc_123");
  });

  it("never creates proxy URLs when none are configured", async () => {
    for (const key of PROXY_KEYS) delete process.env[key];
    process.env.ALL_PROXY = "socks5://127.0.0.1:1080";

    const result = await workspace.runShell(readEnvJsonCommand(), {
      proxyAuth: { username: "muse", password: "tok-abc_123" },
    });
    expect(result.exitCode).toBe(0);
    const env = JSON.parse(result.stdout) as Record<string, string | null>;
    expect(env.HTTP_PROXY).toBeNull();
    expect(env.http_proxy).toBeNull();
    expect(env.HTTPS_PROXY).toBeNull();
    expect(env.https_proxy).toBeNull();
    expect(env.ALL_PROXY).toBe("socks5://127.0.0.1:1080");
    expect(result.stdout).not.toContain("tok-abc_123");
  });

  it("scrubs the per-Run token from stdout, stderr and error output", async () => {
    process.env.HTTP_PROXY = "http://127.0.0.1:4100";
    process.env.MUSE_EXPECTED_PROXY_TOKEN = "super-secret-proxy-token-987";
    const token = "super-secret-proxy-token-987";
    const result = await workspace.runShell(
      `node -e 'console.log(process.env.HTTP_PROXY); console.error(process.env.HTTP_PROXY); process.exit(1)'`,
      { proxyAuth: { username: "muse", password: token } },
    );
    expect(result.exitCode).toBe(1);
    expect(result.stdout).not.toContain(token);
    expect(result.stderr).not.toContain(token);
    expect(result.stdout).toContain("[redacted]");
    expect(result.stderr).toContain("[redacted]");

    await expect(
      workspace.runShell("   ", {
        proxyAuth: { username: "muse", password: token },
      }),
    ).rejects.toThrow(/Command must not be empty/);
  });

  it("passes proxyAuth through the Sandbox RPC shell.exec schema to runShell", async () => {
    process.env.HTTP_PROXY = "http://127.0.0.1:4100";
    process.env.MUSE_EXPECTED_PROXY_TOKEN = "rpc-token-456";
    const root = path.join(temp.dir, "rpc-workspace");
    await mkdir(root, { recursive: true });
    const runtime = createSandboxRuntime({ workspaceRoot: root });
    try {
      const response = await runtime.app.request("/rpc", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          method: "shell.exec",
          command: `node -e 'const u = new URL(process.env.HTTP_PROXY); console.log(JSON.stringify({ username: u.username, hasExpectedPassword: u.password === process.env.MUSE_EXPECTED_PROXY_TOKEN, host: u.host }))'`,
          proxyAuth: { username: "muse", password: "rpc-token-456" },
        }),
      });
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        ok: boolean;
        result?: { stdout: string; exitCode: number };
      };
      expect(body.ok).toBe(true);
      expect(body.result?.exitCode).toBe(0);
      expect(JSON.parse(body.result?.stdout.trim() ?? "{}")).toEqual({
        username: "muse",
        hasExpectedPassword: true,
        host: "127.0.0.1:4100",
      });
      expect(body.result?.stdout).not.toContain("rpc-token-456");

      const invalid = await runtime.app.request("/rpc", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          method: "shell.exec",
          command: "echo hi",
          proxyAuth: { username: "muse", password: "" },
        }),
      });
      expect(invalid.status).toBe(400);
    } finally {
      await runtime.close();
    }
  });
});
