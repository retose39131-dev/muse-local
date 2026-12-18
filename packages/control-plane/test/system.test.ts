import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSandboxApp } from "@muse/sandbox";
import { createControlPlane } from "../src/app.js";
import {
  createTempDir,
  readJson,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type TempDir,
} from "./helpers.js";

describe("Control Plane ↔ Sandbox health RPC", () => {
  let temp: TempDir;

  beforeEach(async () => {
    temp = await createTempDir("sandbox-rpc");
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  it("reports sandbox online through the real sandbox HTTP service", async () => {
    const sandboxServer = await startHttpServer(createSandboxApp());
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: sandboxServer.url,
    });
    const controlServer = await startHttpServer(cp.app);

    try {
      const setup = await fetch(`${controlServer.url}/api/auth/setup`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
      });
      const cookie = sessionCookieFrom(setup);

      const health = await fetch(`${controlServer.url}/api/sandbox/health`, {
        headers: { cookie },
      });
      expect(health.status).toBe(200);
      expect(await readJson(health)).toMatchObject({
        status: "ok",
        service: "muse-sandbox",
        latencyMs: expect.any(Number),
      });

      const overview = await fetch(`${controlServer.url}/api/system/overview`, {
        headers: { cookie },
      });
      expect(overview.status).toBe(200);
      expect(await readJson(overview)).toMatchObject({
        service: "muse-control",
        vault: { unlocked: true, algorithm: "aes-256-gcm" },
        sandbox: { status: "online", version: expect.any(String) },
      });
    } finally {
      await controlServer.close();
      cp.close();
      await sandboxServer.close();
    }
  });

  it("reports not_configured and unreachable states without crashing APIs", async () => {
    const notConfigured = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    const serverA = await startHttpServer(notConfigured.app);
    try {
      const setup = await fetch(`${serverA.url}/api/auth/setup`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
      });
      const cookie = sessionCookieFrom(setup);

      const overview = await fetch(`${serverA.url}/api/system/overview`, {
        headers: { cookie },
      });
      expect(await readJson(overview)).toMatchObject({
        sandbox: { status: "not_configured" },
      });

      const health = await fetch(`${serverA.url}/api/sandbox/health`, {
        headers: { cookie },
      });
      expect(health.status).toBe(503);
    } finally {
      await serverA.close();
      notConfigured.close();
    }

    const unreachable = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: "http://127.0.0.1:1",
      sandboxTimeoutMs: 500,
    });
    const serverB = await startHttpServer(unreachable.app);
    try {
      const login = await fetch(`${serverB.url}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
      });
      const cookie = sessionCookieFrom(login);

      const overview = await fetch(`${serverB.url}/api/system/overview`, {
        headers: { cookie },
      });
      expect(overview.status).toBe(200);
      const body = await readJson<{ sandbox: { status: string } }>(overview);
      expect(body.sandbox.status).toBe("unreachable");

      const health = await fetch(`${serverB.url}/api/sandbox/health`, {
        headers: { cookie },
      });
      expect(health.status).toBe(503);
      expect(await readJson(health)).toMatchObject({ status: "unreachable" });
    } finally {
      await serverB.close();
      unreachable.close();
    }
  });
});
