import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { revokeOtherSessionsResponseSchema } from "@muse/shared";
import { createControlPlane } from "../src/app.js";
import {
  createTempDir,
  rawSessionSetCookie,
  readJson,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type TempDir,
} from "./helpers.js";

describe("Ticket 01 v18 auth session security and bulk revocation", () => {
  let temp: TempDir;

  beforeEach(async () => {
    temp = await createTempDir("auth-sessions-v18");
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  async function setupAndLoginDevice(
    url: string,
    userAgent: string,
    endpoint: "setup" | "login",
  ): Promise<string> {
    const res = await fetch(`${url}/api/auth/${endpoint}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": userAgent,
      },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    expect(res.status).toBe(endpoint === "setup" ? 201 : 200);
    return sessionCookieFrom(res);
  }

  it("sets Cache-Control: no-store on status, me, and sessions endpoints", async () => {
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    const server = await startHttpServer(cp.app);
    try {
      const statusBefore = await fetch(`${server.url}/api/auth/status`);
      expect(statusBefore.status).toBe(200);
      expect(statusBefore.headers.get("cache-control") ?? "").toContain("no-store");

      const cookie = await setupAndLoginDevice(
        server.url,
        "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0",
        "setup",
      );

      const statusAfter = await fetch(`${server.url}/api/auth/status`, {
        headers: { cookie },
      });
      expect(statusAfter.status).toBe(200);
      expect(statusAfter.headers.get("cache-control") ?? "").toContain("no-store");

      const me = await fetch(`${server.url}/api/auth/me`, {
        headers: { cookie },
      });
      expect(me.status).toBe(200);
      expect(me.headers.get("cache-control") ?? "").toContain("no-store");

      const sessions = await fetch(`${server.url}/api/auth/sessions`, {
        headers: { cookie },
      });
      expect(sessions.status).toBe(200);
      expect(sessions.headers.get("cache-control") ?? "").toContain("no-store");
    } finally {
      await server.close();
      cp.close();
    }
  });

  it("clears the session cookie only when DELETE /api/auth/sessions/:sessionId revokes the caller's current session", async () => {
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      cookieSecure: "auto",
    });
    const server = await startHttpServer(cp.app);
    try {
      const cookieA = await setupAndLoginDevice(
        server.url,
        "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0",
        "setup",
      );
      const cookieB = await setupAndLoginDevice(
        server.url,
        "Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605.1",
        "login",
      );

      const listRes = await fetch(`${server.url}/api/auth/sessions`, {
        headers: { cookie: cookieA },
      });
      expect(listRes.status).toBe(200);
      const { sessions } = await readJson<{
        sessions: Array<{ id: string; current: boolean }>;
      }>(listRes);
      const current = sessions.find((s) => s.current)!;
      const other = sessions.find((s) => !s.current)!;
      expect(current).toBeTruthy();
      expect(other).toBeTruthy();

      const revokeOther = await fetch(
        `${server.url}/api/auth/sessions/${encodeURIComponent(other.id)}`,
        { method: "DELETE", headers: { cookie: cookieA } },
      );
      expect(revokeOther.status).toBe(204);
      expect(rawSessionSetCookie(revokeOther)).toBe("");

      const deviceBMe = await fetch(`${server.url}/api/auth/me`, {
        headers: { cookie: cookieB },
      });
      expect(deviceBMe.status).toBe(401);

      const deviceAMe = await fetch(`${server.url}/api/auth/me`, {
        headers: { cookie: cookieA },
      });
      expect(deviceAMe.status).toBe(200);

      const missing = await fetch(
        `${server.url}/api/auth/sessions/does-not-exist`,
        { method: "DELETE", headers: { cookie: cookieA } },
      );
      expect(missing.status).toBe(404);
      expect((await readJson<{ error: { code: string } }>(missing)).error.code).toBe(
        "SESSION_NOT_FOUND",
      );
      expect(rawSessionSetCookie(missing)).toBe("");

      const revokeCurrent = await fetch(
        `${server.url}/api/auth/sessions/${encodeURIComponent(current.id)}`,
        {
          method: "DELETE",
          headers: {
            cookie: cookieA,
            "x-forwarded-proto": "https",
          },
        },
      );
      expect(revokeCurrent.status).toBe(204);
      const clearHeader = rawSessionSetCookie(revokeCurrent);
      expect(clearHeader).toMatch(/^muse_session=;/);
      expect(clearHeader).toMatch(/Max-Age=0/i);
      expect(clearHeader).toMatch(/HttpOnly/i);
      expect(clearHeader).toMatch(/SameSite=Lax/i);
      expect(clearHeader).toMatch(/Path=\//);
      expect(clearHeader).toMatch(/Secure/i);

      const deviceAAfter = await fetch(`${server.url}/api/auth/me`, {
        headers: { cookie: cookieA },
      });
      expect(deviceAAfter.status).toBe(401);

      const statusAfter = await fetch(`${server.url}/api/auth/status`, {
        headers: { cookie: cookieA },
      });
      expect(statusAfter.status).toBe(200);
      expect(statusAfter.headers.get("cache-control") ?? "").toContain("no-store");
      expect(await readJson(statusAfter)).toEqual({
        setupRequired: false,
        authenticated: false,
      });
    } finally {
      await server.close();
      cp.close();
    }
  });

  it("bulk-revokes all other active sessions via DELETE /api/auth/sessions while preserving the current session", async () => {
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    const server = await startHttpServer(cp.app);
    try {
      const unauth = await fetch(`${server.url}/api/auth/sessions`, {
        method: "DELETE",
      });
      expect(unauth.status).toBe(401);
      expect((await readJson<{ error: { code: string } }>(unauth)).error.code).toBe(
        "UNAUTHENTICATED",
      );

      const cookieA = await setupAndLoginDevice(
        server.url,
        "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0",
        "setup",
      );
      const cookieB = await setupAndLoginDevice(
        server.url,
        "Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605.1",
        "login",
      );
      const cookieC = await setupAndLoginDevice(
        server.url,
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) CriOS/131.0",
        "login",
      );

      const bulk = await fetch(`${server.url}/api/auth/sessions`, {
        method: "DELETE",
        headers: { cookie: cookieA },
      });
      expect(bulk.status).toBe(200);
      expect(bulk.headers.get("cache-control") ?? "").toContain("no-store");
      const bulkBody = revokeOtherSessionsResponseSchema.parse(await readJson(bulk));
      expect(bulkBody).toEqual({ revoked: 2 });

      expect(
        (await fetch(`${server.url}/api/auth/me`, { headers: { cookie: cookieB } }))
          .status,
      ).toBe(401);
      expect(
        (await fetch(`${server.url}/api/auth/me`, { headers: { cookie: cookieC } }))
          .status,
      ).toBe(401);
      expect(
        (await fetch(`${server.url}/api/auth/me`, { headers: { cookie: cookieA } }))
          .status,
      ).toBe(200);

      const remaining = await fetch(`${server.url}/api/auth/sessions`, {
        headers: { cookie: cookieA },
      });
      expect(remaining.status).toBe(200);
      const { sessions } = await readJson<{
        sessions: Array<{ current: boolean; userAgent: string | null }>;
      }>(remaining);
      expect(sessions).toHaveLength(1);
      expect(sessions[0]?.current).toBe(true);
      expect(sessions[0]?.userAgent).toBe(
        "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0",
      );

      const bulkAgain = await fetch(`${server.url}/api/auth/sessions`, {
        method: "DELETE",
        headers: { cookie: cookieA },
      });
      expect(bulkAgain.status).toBe(200);
      expect(await readJson(bulkAgain)).toEqual({ revoked: 0 });
      expect(
        (await fetch(`${server.url}/api/auth/me`, { headers: { cookie: cookieA } }))
          .status,
      ).toBe(200);
    } finally {
      await server.close();
      cp.close();
    }
  });

  it("cleans up expired sessions and excludes them from the revoked count", async () => {
    let now = new Date("2026-12-29T00:00:00.000Z");
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
      clock: () => now,
      sessionTtlMs: 60_000,
    });
    const server = await startHttpServer(cp.app);
    try {
      // Device B signs in at t=0 and expires at t=60s.
      await setupAndLoginDevice(
        server.url,
        "Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605.1",
        "setup",
      );

      // Advance clock so Device B is expired, then sign in Device A and Device C.
      now = new Date("2026-12-29T00:02:00.000Z");
      const cookieA = await setupAndLoginDevice(
        server.url,
        "Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0",
        "login",
      );
      const cookieC = await setupAndLoginDevice(
        server.url,
        "Mozilla/5.0 (Windows NT 10.0) Edg/131.0",
        "login",
      );

      const bulk = await fetch(`${server.url}/api/auth/sessions`, {
        method: "DELETE",
        headers: { cookie: cookieA },
      });
      expect(bulk.status).toBe(200);
      expect(await readJson(bulk)).toEqual({ revoked: 1 });

      expect(
        (await fetch(`${server.url}/api/auth/me`, { headers: { cookie: cookieC } }))
          .status,
      ).toBe(401);
      expect(
        (await fetch(`${server.url}/api/auth/me`, { headers: { cookie: cookieA } }))
          .status,
      ).toBe(200);

      const countRow = cp.sqlite
        .prepare("select count(*) as cnt from sessions")
        .get() as { cnt: number };
      expect(countRow.cnt).toBe(1);

      // Direct service guard: empty or invalid token must refuse to delete active Owner sessions.
      expect(cp.auth.revokeOtherSessions("")).toBe(0);
      expect(cp.auth.revokeOtherSessions("non-existent-session-token")).toBe(0);
      const countAfterInvalid = cp.sqlite
        .prepare("select count(*) as cnt from sessions")
        .get() as { cnt: number };
      expect(countAfterInvalid.cnt).toBe(1);

      // Auth middleware enforces Cache-Control: no-store across all /api/auth/* routes including passkeys.
      const passkeysRes = await fetch(`${server.url}/api/auth/passkeys`, {
        headers: { cookie: cookieA },
      });
      expect(passkeysRes.status).toBe(200);
      expect(passkeysRes.headers.get("cache-control")).toBe("no-store");
    } finally {
      await server.close();
      cp.close();
    }
  });
});
