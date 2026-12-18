import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createControlPlane } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import {
  createTempDir,
  rawSessionSetCookie,
  readJson,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_MASTER_KEY_B64,
  TEST_OWNER_PASSWORD,
  type TempDir,
} from "./helpers.js";

describe("Control Plane startup configuration", () => {
  let temp: TempDir;

  beforeEach(async () => {
    temp = await createTempDir("config");
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  it("reports a clear startup error when the Vault master key is missing", () => {
    expect(() => loadConfig({ MUSE_DATA_DIR: temp.dir })).toThrow(
      /missing vault master key/i,
    );
  });

  it("loads configuration from the environment and defaults to port 8787", () => {
    const config = loadConfig({
      MUSE_DATA_DIR: temp.dir,
      MUSE_MASTER_KEY: TEST_MASTER_KEY_B64,
    });
    expect(config.port).toBe(8787);
    expect(config.host).toBe("0.0.0.0");
    expect(config.dataDir).toBe(temp.dir);
    expect(config.masterKey).toEqual(TEST_MASTER_KEY);
  });
});

describe("single Owner setup, login, sessions and protected APIs", () => {
  let temp: TempDir;

  beforeEach(async () => {
    temp = await createTempDir("auth");
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  it("guards protected APIs before setup and completes the first-run setup flow", async () => {
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    const server = await startHttpServer(cp.app);

    try {
      const statusBefore = await fetch(`${server.url}/api/auth/status`);
      expect(statusBefore.status).toBe(200);
      expect(await readJson(statusBefore)).toEqual({
        setupRequired: true,
        authenticated: false,
      });

      for (const [method, route] of [
        ["GET", "/api/auth/me"],
        ["GET", "/api/system/overview"],
        ["GET", "/api/sandbox/health"],
        ["POST", "/api/auth/logout"],
        ["GET", "/api/unknown"],
      ] as const) {
        const response = await fetch(`${server.url}${route}`, { method });
        expect(response.status, `${method} ${route}`).toBe(401);
        const body = await readJson<{ error: { code: string } }>(response);
        expect(body.error.code).toBe("UNAUTHENTICATED");
      }

      const weak = await fetch(`${server.url}/api/auth/setup`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "short" }),
      });
      expect(weak.status).toBe(400);
      expect((await readJson<{ error: { code: string } }>(weak)).error.code).toBe(
        "VALIDATION_ERROR",
      );

      const setup = await fetch(`${server.url}/api/auth/setup`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
      });
      expect(setup.status).toBe(201);
      const setupBody = await readJson<{
        authenticated: boolean;
        owner: { id: number; createdAt: string };
      }>(setup);
      expect(setupBody.authenticated).toBe(true);
      expect(setupBody.owner.id).toBe(1);

      const setCookie = rawSessionSetCookie(setup);
      expect(setCookie).toMatch(/^muse_session=/);
      expect(setCookie).toMatch(/HttpOnly/i);
      expect(setCookie).toMatch(/SameSite=Lax/i);
      expect(setCookie).toMatch(/Path=\//);
      expect(setCookie).toMatch(/Max-Age=/);

      const cookie = sessionCookieFrom(setup);

      const me = await fetch(`${server.url}/api/auth/me`, {
        headers: { cookie },
      });
      expect(me.status).toBe(200);
      expect(await readJson(me)).toMatchObject({
        authenticated: true,
        owner: { id: 1 },
      });

      const statusAfter = await fetch(`${server.url}/api/auth/status`, {
        headers: { cookie },
      });
      expect(await readJson(statusAfter)).toEqual({
        setupRequired: false,
        authenticated: true,
      });

      const secondSetup = await fetch(`${server.url}/api/auth/setup`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "another-valid-password" }),
      });
      expect(secondSetup.status).toBe(409);
      expect(
        (await readJson<{ error: { code: string } }>(secondSetup)).error.code,
      ).toBe("ALREADY_SETUP");

      const ownerRow = cp.sqlite
        .prepare("select password_hash from owners where id = 1")
        .get() as { password_hash: string };
      expect(ownerRow.password_hash).not.toContain(TEST_OWNER_PASSWORD);
      expect(ownerRow.password_hash).toMatch(/^scrypt\$/);

      const logout = await fetch(`${server.url}/api/auth/logout`, {
        method: "POST",
        headers: { cookie },
      });
      expect(logout.status).toBe(204);
      expect(rawSessionSetCookie(logout)).toMatch(/Max-Age=0/i);

      const afterLogout = await fetch(`${server.url}/api/auth/me`, {
        headers: { cookie },
      });
      expect(afterLogout.status).toBe(401);
    } finally {
      await server.close();
      cp.close();
    }
  });

  it("rejects wrong passphrases and issues a fresh session for the right one", async () => {
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    const server = await startHttpServer(cp.app);

    try {
      const setup = await fetch(`${server.url}/api/auth/setup`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
      });
      expect(setup.status).toBe(201);

      const wrong = await fetch(`${server.url}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "not-the-passphrase" }),
      });
      expect(wrong.status).toBe(401);
      expect(
        (await readJson<{ error: { code: string } }>(wrong)).error.code,
      ).toBe("INVALID_CREDENTIALS");

      const login = await fetch(`${server.url}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
      });
      expect(login.status).toBe(200);
      const cookie = sessionCookieFrom(login);
      expect(cookie).not.toBe(sessionCookieFrom(setup));
      const me = await fetch(`${server.url}/api/auth/me`, {
        headers: { cookie },
      });
      expect(me.status).toBe(200);
    } finally {
      await server.close();
      cp.close();
    }
  });

  it("expires sessions after the configured TTL using the injected Clock", async () => {
    let now = Date.UTC(2026, 0, 1, 12, 0, 0);
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      clock: () => new Date(now),
      sessionTtlMs: 60_000,
    });
    const server = await startHttpServer(cp.app);

    try {
      const setup = await fetch(`${server.url}/api/auth/setup`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
      });
      const cookie = sessionCookieFrom(setup);

      now += 30_000;
      const stillValid = await fetch(`${server.url}/api/auth/me`, {
        headers: { cookie },
      });
      expect(stillValid.status).toBe(200);

      now += 30_001;
      const expired = await fetch(`${server.url}/api/auth/me`, {
        headers: { cookie },
      });
      expect(expired.status).toBe(401);

      const status = await fetch(`${server.url}/api/auth/status`, {
        headers: { cookie },
      });
      expect(await readJson(status)).toEqual({
        setupRequired: false,
        authenticated: false,
      });
    } finally {
      await server.close();
      cp.close();
    }
  });

  it("marks the session cookie Secure when the request arrives over HTTPS", async () => {
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    const server = await startHttpServer(cp.app);

    try {
      const setup = await fetch(`${server.url}/api/auth/setup`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-proto": "https",
        },
        body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
      });
      expect(setup.status).toBe(201);
      const setCookie = rawSessionSetCookie(setup);
      expect(setCookie).toMatch(/; Secure/i);
      expect(setCookie).toMatch(/HttpOnly/i);
    } finally {
      await server.close();
      cp.close();
    }
  });

  it("persists the Owner, sessions and Vault secrets across restarts", async () => {
    const dbPath = path.join(temp.dir, "muse.sqlite3");

    const first = createControlPlane({
      dataDir: temp.dir,
      dbPath,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    const firstServer = await startHttpServer(first.app);
    let cookie: string;
    try {
      const setup = await fetch(`${firstServer.url}/api/auth/setup`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
      });
      expect(setup.status).toBe(201);
      cookie = sessionCookieFrom(setup);
      first.vault.putSecret("model_provider", "anthropic", "sk-ant-persisted");
    } finally {
      await firstServer.close();
      first.close();
    }

    const second = createControlPlane({
      dataDir: temp.dir,
      dbPath,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    const secondServer = await startHttpServer(second.app);
    try {
      const status = await fetch(`${secondServer.url}/api/auth/status`, {
        headers: { cookie },
      });
      expect(await readJson(status)).toEqual({
        setupRequired: false,
        authenticated: true,
      });

      expect(second.vault.getSecret("model_provider", "anthropic")).toBe(
        "sk-ant-persisted",
      );

      const login = await fetch(`${secondServer.url}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
      });
      expect(login.status).toBe(200);
    } finally {
      await secondServer.close();
      second.close();
    }
  });
});
