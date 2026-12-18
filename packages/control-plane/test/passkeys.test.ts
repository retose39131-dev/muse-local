import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
import { SoftwareAuthenticator } from "./passkey-authenticator.js";

describe("Owner Passkey (WebAuthn) authentication", () => {
  let temp: TempDir;

  beforeEach(async () => {
    temp = await createTempDir("passkeys");
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  async function setupOwner(url: string): Promise<string> {
    const setup = await fetch(`${url}/api/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    expect(setup.status).toBe(201);
    return sessionCookieFrom(setup);
  }

  async function registerPasskey(
    url: string,
    cookie: string,
    authenticator: SoftwareAuthenticator,
    name?: string,
  ): Promise<{ id: string; name: string }> {
    const optionsResponse = await fetch(
      `${url}/api/auth/passkeys/register/options`,
      { method: "POST", headers: { cookie } },
    );
    expect(optionsResponse.status).toBe(200);
    const { flowId, options } = await readJson<{
      flowId: string;
      options: {
        challenge: string;
        rp: { id: string };
        excludeCredentials?: Array<{ id: string }>;
      };
    }>(optionsResponse);
    expect(options.rp.id).toBe(new URL(url).hostname);
    const response = authenticator.registrationResponse({
      challenge: options.challenge,
      origin: url,
    });
    const verify = await fetch(`${url}/api/auth/passkeys/register/verify`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        flowId,
        response,
        ...(name ? { name } : {}),
      }),
    });
    expect(verify.status).toBe(201);
    const body = await readJson<{ passkey: { id: string; name: string } }>(
      verify,
    );
    return body.passkey;
  }

  it("registers a Passkey with real WebAuthn attestation and lists it", async () => {
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    const server = await startHttpServer(cp.app);
    try {
      const cookie = await setupOwner(server.url);

      const before = await fetch(
        `${server.url}/api/auth/passkeys/availability`,
      );
      expect(before.status).toBe(200);
      expect(await readJson(before)).toEqual({ available: false, count: 0 });

      const unauthenticated = await fetch(`${server.url}/api/auth/passkeys`);
      expect(unauthenticated.status).toBe(401);

      const authenticator = new SoftwareAuthenticator(
        new URL(server.url).hostname,
      );
      const passkey = await registerPasskey(
        server.url,
        cookie,
        authenticator,
        "Laptop Touch ID",
      );
      expect(passkey.name).toBe("Laptop Touch ID");
      expect(passkey.id).toBe(authenticator.credentialId.toString("base64url"));

      const list = await fetch(`${server.url}/api/auth/passkeys`, {
        headers: { cookie },
      });
      expect(list.status).toBe(200);
      const listBody = await readJson<{
        passkeys: Array<{
          id: string;
          name: string;
          transports: string[];
          deviceType: string;
          backedUp: boolean;
          lastUsedAt: string | null;
        }>;
      }>(list);
      expect(listBody.passkeys).toHaveLength(1);
      expect(listBody.passkeys[0]).toMatchObject({
        id: passkey.id,
        name: "Laptop Touch ID",
        transports: ["internal"],
        deviceType: "singleDevice",
        backedUp: false,
        lastUsedAt: null,
      });

      const availability = await fetch(
        `${server.url}/api/auth/passkeys/availability`,
      );
      expect(await readJson(availability)).toEqual({
        available: true,
        count: 1,
      });

      const nextOptions = await fetch(
        `${server.url}/api/auth/passkeys/register/options`,
        { method: "POST", headers: { cookie } },
      );
      const nextOptionsBody = await readJson<{
        options: { excludeCredentials?: Array<{ id: string }> };
      }>(nextOptions);
      expect(nextOptionsBody.options.excludeCredentials?.map((c) => c.id)).toEqual([
        passkey.id,
      ]);

      const row = cp.sqlite
        .prepare("select id, public_key, counter, transports from passkeys")
        .get() as {
        id: string;
        public_key: string;
        counter: number;
        transports: string;
      };
      expect(row.id).toBe(passkey.id);
      expect(row.public_key.length).toBeGreaterThan(40);
      expect(row.counter).toBe(0);
      expect(JSON.parse(row.transports)).toEqual(["internal"]);
    } finally {
      await server.close();
      cp.close();
    }
  });

  it("rejects tampered registration attestations and duplicate credentials", async () => {
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    const server = await startHttpServer(cp.app);
    try {
      const cookie = await setupOwner(server.url);
      const rpID = new URL(server.url).hostname;
      const authenticator = new SoftwareAuthenticator(rpID);

      const optionsResponse = await fetch(
        `${server.url}/api/auth/passkeys/register/options`,
        { method: "POST", headers: { cookie } },
      );
      const { flowId, options } = await readJson<{
        flowId: string;
        options: { challenge: string };
      }>(optionsResponse);
      const wrongOriginResponse = await fetch(
        `${server.url}/api/auth/passkeys/register/verify`,
        {
          method: "POST",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify({
            flowId,
            response: authenticator.registrationResponse({
              challenge: options.challenge,
              origin: "https://evil.example",
            }),
          }),
        },
      );
      expect(wrongOriginResponse.status).toBe(400);
      expect(
        (
          await readJson<{ error: { code: string } }>(wrongOriginResponse)
        ).error.code,
      ).toBe("PASSKEY_VERIFICATION_FAILED");

      const replayResponse = await fetch(
        `${server.url}/api/auth/passkeys/register/verify`,
        {
          method: "POST",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify({
            flowId,
            response: authenticator.registrationResponse({
              challenge: options.challenge,
              origin: server.url,
            }),
          }),
        },
      );
      expect(replayResponse.status).toBe(400);
      expect(
        (await readJson<{ error: { code: string } }>(replayResponse)).error
          .code,
      ).toBe("PASSKEY_CHALLENGE_INVALID");

      await registerPasskey(server.url, cookie, authenticator, "Primary");
      const duplicateOptions = await fetch(
        `${server.url}/api/auth/passkeys/register/options`,
        { method: "POST", headers: { cookie } },
      );
      const duplicateBody = await readJson<{
        flowId: string;
        options: { challenge: string };
      }>(duplicateOptions);
      const duplicate = await fetch(
        `${server.url}/api/auth/passkeys/register/verify`,
        {
          method: "POST",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify({
            flowId: duplicateBody.flowId,
            response: authenticator.registrationResponse({
              challenge: duplicateBody.options.challenge,
              origin: server.url,
            }),
          }),
        },
      );
      expect(duplicate.status).toBe(409);
      expect(
        (await readJson<{ error: { code: string } }>(duplicate)).error.code,
      ).toBe("PASSKEY_EXISTS");
    } finally {
      await server.close();
      cp.close();
    }
  });

  it("logs in with a real signed assertion, updates the counter and rejects replay", async () => {
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    const server = await startHttpServer(cp.app);
    try {
      const setupCookie = await setupOwner(server.url);
      const authenticator = new SoftwareAuthenticator(
        new URL(server.url).hostname,
      );
      const passkey = await registerPasskey(
        server.url,
        setupCookie,
        authenticator,
      );

      const availability = await fetch(
        `${server.url}/api/auth/passkeys/availability`,
      );
      expect(await readJson(availability)).toEqual({
        available: true,
        count: 1,
      });

      const optionsResponse = await fetch(
        `${server.url}/api/auth/passkeys/login/options`,
        { method: "POST" },
      );
      expect(optionsResponse.status).toBe(200);
      const { flowId, options } = await readJson<{
        flowId: string;
        options: {
          challenge: string;
          allowCredentials: Array<{ id: string }>;
        };
      }>(optionsResponse);
      expect(options.allowCredentials.map((c) => c.id)).toEqual([passkey.id]);

      const badSignature = await fetch(
        `${server.url}/api/auth/passkeys/login/verify`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            flowId,
            response: authenticator.authenticationResponse({
              challenge: options.challenge,
              origin: server.url,
              signatureOverride: Buffer.from("not-a-valid-signature"),
            }),
          }),
        },
      );
      expect(badSignature.status).toBe(401);
      expect(
        (await readJson<{ error: { code: string } }>(badSignature)).error.code,
      ).toBe("PASSKEY_AUTH_FAILED");

      const retryOptionsResponse = await fetch(
        `${server.url}/api/auth/passkeys/login/options`,
        { method: "POST" },
      );
      const retry = await readJson<{
        flowId: string;
        options: { challenge: string };
      }>(retryOptionsResponse);
      const response = authenticator.authenticationResponse({
        challenge: retry.options.challenge,
        origin: server.url,
      });
      const login = await fetch(`${server.url}/api/auth/passkeys/login/verify`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ flowId: retry.flowId, response }),
      });
      expect(login.status).toBe(200);
      const setCookie = rawSessionSetCookie(login);
      expect(setCookie).toMatch(/^muse_session=/);
      expect(setCookie).toMatch(/HttpOnly/i);
      const cookie = sessionCookieFrom(login);
      const me = await fetch(`${server.url}/api/auth/me`, {
        headers: { cookie },
      });
      expect(me.status).toBe(200);
      expect(await readJson(me)).toMatchObject({
        authenticated: true,
        owner: { id: 1 },
      });

      const row = cp.sqlite
        .prepare("select counter, last_used_at from passkeys where id = ?")
        .get(passkey.id) as { counter: number; last_used_at: number | null };
      expect(row.counter).toBeGreaterThanOrEqual(1);
      expect(row.last_used_at).not.toBeNull();

      const replay = await fetch(`${server.url}/api/auth/passkeys/login/verify`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ flowId: retry.flowId, response }),
      });
      expect(replay.status).toBe(400);
      expect(
        (await readJson<{ error: { code: string } }>(replay)).error.code,
      ).toBe("PASSKEY_CHALLENGE_INVALID");

      const staleOptionsResponse = await fetch(
        `${server.url}/api/auth/passkeys/login/options`,
        { method: "POST" },
      );
      const staleOptions = await readJson<{
        flowId: string;
        options: { challenge: string };
      }>(staleOptionsResponse);
      const staleVerify = await fetch(
        `${server.url}/api/auth/passkeys/login/verify`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ flowId: staleOptions.flowId, response }),
        },
      );
      expect(staleVerify.status).toBe(401);

      const passwordLogin = await fetch(`${server.url}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
      });
      expect(passwordLogin.status).toBe(200);
      expect(sessionCookieFrom(passwordLogin)).toMatch(/^muse_session=/);
    } finally {
      await server.close();
      cp.close();
    }
  });

  it("renames and deletes Passkeys while keeping passphrase fallback", async () => {
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    const server = await startHttpServer(cp.app);
    try {
      const cookie = await setupOwner(server.url);
      const authenticator = new SoftwareAuthenticator(
        new URL(server.url).hostname,
      );
      const passkey = await registerPasskey(
        server.url,
        cookie,
        authenticator,
        "Old name",
      );

      const rename = await fetch(
        `${server.url}/api/auth/passkeys/${encodeURIComponent(passkey.id)}`,
        {
          method: "PATCH",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify({ name: "Work MacBook" }),
        },
      );
      expect(rename.status).toBe(200);
      expect(
        (await readJson<{ passkey: { name: string } }>(rename)).passkey.name,
      ).toBe("Work MacBook");

      const remove = await fetch(
        `${server.url}/api/auth/passkeys/${encodeURIComponent(passkey.id)}`,
        { method: "DELETE", headers: { cookie } },
      );
      expect(remove.status).toBe(204);
      const missing = await fetch(
        `${server.url}/api/auth/passkeys/${encodeURIComponent(passkey.id)}`,
        { method: "DELETE", headers: { cookie } },
      );
      expect(missing.status).toBe(404);

      const availability = await fetch(
        `${server.url}/api/auth/passkeys/availability`,
      );
      expect(await readJson(availability)).toEqual({
        available: false,
        count: 0,
      });

      const noPasskeyOptions = await fetch(
        `${server.url}/api/auth/passkeys/login/options`,
        { method: "POST" },
      );
      expect(noPasskeyOptions.status).toBe(409);
      expect(
        (await readJson<{ error: { code: string } }>(noPasskeyOptions)).error
          .code,
      ).toBe("NO_PASSKEYS");

      const passwordLogin = await fetch(`${server.url}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
      });
      expect(passwordLogin.status).toBe(200);
    } finally {
      await server.close();
      cp.close();
    }
  });

  it("persists Passkeys in SQLite across Control Plane restarts", async () => {
    const dbPath = path.join(temp.dir, "muse.sqlite3");
    const first = createControlPlane({
      dataDir: temp.dir,
      dbPath,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    const firstServer = await startHttpServer(first.app);
    let cookie: string;
    let authenticator: SoftwareAuthenticator;
    try {
      cookie = await setupOwner(firstServer.url);
      authenticator = new SoftwareAuthenticator(
        new URL(firstServer.url).hostname,
      );
      await registerPasskey(
        firstServer.url,
        cookie,
        authenticator,
        "Persisted Passkey",
      );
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
      const optionsResponse = await fetch(
        `${secondServer.url}/api/auth/passkeys/login/options`,
        { method: "POST" },
      );
      expect(optionsResponse.status).toBe(200);
      const { flowId, options } = await readJson<{
        flowId: string;
        options: { challenge: string };
      }>(optionsResponse);
      const login = await fetch(
        `${secondServer.url}/api/auth/passkeys/login/verify`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            flowId,
            response: authenticator.authenticationResponse({
              challenge: options.challenge,
              origin: secondServer.url,
            }),
          }),
        },
      );
      expect(login.status).toBe(200);
      expect(sessionCookieFrom(login)).toMatch(/^muse_session=/);
    } finally {
      await secondServer.close();
      second.close();
    }
  });
});
