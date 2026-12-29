import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createControlPlane } from "../src/app.js";
import { AppError } from "../src/errors.js";
import {
  createTempDir,
  readJson,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type TempDir,
} from "./helpers.js";

describe("Ticket 01 v19 Vault credentials and Stand-in Token no-store and validation", () => {
  let temp: TempDir;

  beforeEach(async () => {
    temp = await createTempDir("vault-no-store-v19");
  });

  afterEach(async () => {
    await temp.cleanup();
  });

  async function setupOwner(url: string): Promise<string> {
    const res = await fetch(`${url}/api/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
    });
    expect(res.status).toBe(201);
    return sessionCookieFrom(res);
  }

  function expectNoStore(res: Response, label: string): void {
    expect(
      res.headers.get("cache-control") ?? "",
      `${label} must set Cache-Control: no-store`,
    ).toContain("no-store");
  }

  it("sets Cache-Control: no-store on all /api/credentials routes including reveal and errors", async () => {
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    const server = await startHttpServer(cp.app);
    try {
      const cookie = await setupOwner(server.url);
      const headers = { cookie, "content-type": "application/json" };

      const listRes = await fetch(`${server.url}/api/credentials`, {
        headers: { cookie },
      });
      expect(listRes.status).toBe(200);
      expectNoStore(listRes, "GET /api/credentials");

      const invalidCreateRes = await fetch(`${server.url}/api/credentials`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          url: "https://example.com",
          name: "   ",
          username: "owner",
          password: "secret",
        }),
      });
      expect(invalidCreateRes.status).toBe(400);
      expectNoStore(invalidCreateRes, "POST /api/credentials (400)");

      const createRes = await fetch(`${server.url}/api/credentials`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          url: "https://example.com/login",
          name: "Example",
          username: "owner@example.com",
          password: "super-secret-password",
        }),
      });
      expect(createRes.status).toBe(201);
      expectNoStore(createRes, "POST /api/credentials (201)");
      const { credential } = await readJson<{ credential: { id: string } }>(
        createRes,
      );

      const updateRes = await fetch(
        `${server.url}/api/credentials/${encodeURIComponent(credential.id)}`,
        {
          method: "PUT",
          headers,
          body: JSON.stringify({ name: "Example Updated" }),
        },
      );
      expect(updateRes.status).toBe(200);
      expectNoStore(updateRes, "PUT /api/credentials/:id (200)");

      const updateMissingRes = await fetch(
        `${server.url}/api/credentials/missing-credential`,
        {
          method: "PUT",
          headers,
          body: JSON.stringify({ name: "Missing" }),
        },
      );
      expect(updateMissingRes.status).toBe(404);
      expectNoStore(updateMissingRes, "PUT /api/credentials/:id (404)");

      const revealRes = await fetch(
        `${server.url}/api/credentials/${encodeURIComponent(credential.id)}/reveal`,
        { method: "POST", headers: { cookie } },
      );
      expect(revealRes.status).toBe(200);
      expectNoStore(revealRes, "POST /api/credentials/:id/reveal (200)");
      const revealed = await readJson<{ password: string }>(revealRes);
      expect(revealed.password).toBe("super-secret-password");

      const revealMissingRes = await fetch(
        `${server.url}/api/credentials/missing-credential/reveal`,
        { method: "POST", headers: { cookie } },
      );
      expect(revealMissingRes.status).toBe(404);
      expectNoStore(revealMissingRes, "POST /api/credentials/:id/reveal (404)");

      const deleteMissingRes = await fetch(
        `${server.url}/api/credentials/missing-credential`,
        { method: "DELETE", headers: { cookie } },
      );
      expect(deleteMissingRes.status).toBe(404);
      expectNoStore(deleteMissingRes, "DELETE /api/credentials/:id (404)");

      const deleteRes = await fetch(
        `${server.url}/api/credentials/${encodeURIComponent(credential.id)}`,
        { method: "DELETE", headers: { cookie } },
      );
      expect(deleteRes.status).toBe(204);
      expectNoStore(deleteRes, "DELETE /api/credentials/:id (204)");
    } finally {
      await server.close();
      cp.close();
    }
  });

  it("sets Cache-Control: no-store on all /api/sentinel/standin-tokens routes including errors", async () => {
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    const server = await startHttpServer(cp.app);
    try {
      const cookie = await setupOwner(server.url);
      const headers = { cookie, "content-type": "application/json" };

      const listRes = await fetch(`${server.url}/api/sentinel/standin-tokens`, {
        headers: { cookie },
      });
      expect(listRes.status).toBe(200);
      expectNoStore(listRes, "GET /api/sentinel/standin-tokens");

      const invalidCreateRes = await fetch(
        `${server.url}/api/sentinel/standin-tokens`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            label: "   ",
            allowedHosts: ["api.github.com"],
            vaultScope: "vault",
            vaultName: "github_pat",
          }),
        },
      );
      expect(invalidCreateRes.status).toBe(400);
      expectNoStore(invalidCreateRes, "POST /api/sentinel/standin-tokens (400)");

      const createRes = await fetch(
        `${server.url}/api/sentinel/standin-tokens`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            label: "GitHub Token",
            allowedHosts: ["api.github.com"],
            vaultScope: "vault",
            vaultName: "github_pat",
          }),
        },
      );
      expect(createRes.status).toBe(201);
      expectNoStore(createRes, "POST /api/sentinel/standin-tokens (201)");
      const { standInToken } = await readJson<{
        standInToken: { id: string; token: string };
      }>(createRes);
      expect(standInToken.token).toMatch(/^muse_st_/);

      const deleteMissingRes = await fetch(
        `${server.url}/api/sentinel/standin-tokens/missing-token`,
        { method: "DELETE", headers: { cookie } },
      );
      expect(deleteMissingRes.status).toBe(404);
      expectNoStore(
        deleteMissingRes,
        "DELETE /api/sentinel/standin-tokens/:id (404)",
      );

      const deleteRes = await fetch(
        `${server.url}/api/sentinel/standin-tokens/${encodeURIComponent(standInToken.id)}`,
        { method: "DELETE", headers: { cookie } },
      );
      expect(deleteRes.status).toBe(204);
      expectNoStore(
        deleteRes,
        "DELETE /api/sentinel/standin-tokens/:id (204)",
      );
    } finally {
      await server.close();
      cp.close();
    }
  });

  it("rejects empty or whitespace-only label, vaultScope, and vaultName over HTTP and in StandInTokenService.create()", async () => {
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    const server = await startHttpServer(cp.app);
    try {
      const cookie = await setupOwner(server.url);
      const headers = { cookie, "content-type": "application/json" };
      const blankCases = [
        {
          name: "whitespace label",
          payload: {
            label: "   ",
            allowedHosts: ["api.github.com"],
            vaultScope: "vault",
            vaultName: "github_pat",
          },
        },
        {
          name: "whitespace vaultScope",
          payload: {
            label: "GitHub",
            allowedHosts: ["api.github.com"],
            vaultScope: " \t ",
            vaultName: "github_pat",
          },
        },
        {
          name: "whitespace vaultName",
          payload: {
            label: "GitHub",
            allowedHosts: ["api.github.com"],
            vaultScope: "vault",
            vaultName: "  \n ",
          },
        },
      ];

      for (const testCase of blankCases) {
        const res = await fetch(`${server.url}/api/sentinel/standin-tokens`, {
          method: "POST",
          headers,
          body: JSON.stringify(testCase.payload),
        });
        expect(res.status, testCase.name).toBe(400);
        const body = await readJson<{ error: { code: string } }>(res);
        expect(body.error.code, testCase.name).toBe("VALIDATION_ERROR");
      }

      const listRes = await fetch(`${server.url}/api/sentinel/standin-tokens`, {
        headers: { cookie },
      });
      const listBody = await readJson<{ standInTokens: unknown[] }>(listRes);
      expect(listBody.standInTokens).toEqual([]);

      for (const testCase of blankCases) {
        let caught: unknown;
        try {
          cp.sentinel.standInTokens.create(testCase.payload);
        } catch (error) {
          caught = error;
        }
        expect(caught, testCase.name).toBeInstanceOf(AppError);
        expect((caught as AppError).status, testCase.name).toBe(400);
        expect((caught as AppError).code, testCase.name).toBe(
          "VALIDATION_ERROR",
        );
      }

      expect(cp.sentinel.standInTokens.list()).toEqual([]);

      const created = cp.sentinel.standInTokens.create({
        label: "  GitHub API  ",
        allowedHosts: ["api.github.com"],
        vaultScope: "  vault  ",
        vaultName: "  github_pat  ",
      });
      expect(created.label).toBe("GitHub API");
      expect(created.vaultScope).toBe("vault");
      expect(created.vaultName).toBe("github_pat");
    } finally {
      await server.close();
      cp.close();
    }
  });
});
