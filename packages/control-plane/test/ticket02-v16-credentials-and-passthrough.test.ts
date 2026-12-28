import { afterEach, describe, expect, it } from "vitest";
import type {
  PassthroughDomainListResponse,
  PassthroughDomainResponse,
  WebsiteCredentialResponse,
  WebsiteCredentialRevealResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { WebsiteCredentialService } from "../src/credentials/service.js";
import { openDatabase } from "../src/db/client.js";
import { AppError } from "../src/errors.js";
import { Vault } from "../src/vault/vault.js";
import {
  createTempDir,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type RunningServer,
  type TempDir,
} from "./helpers.js";

const BASE_NOW = Date.parse("2026-12-29T00:00:00.000Z");

interface RawCredentialSecretRow {
  password_ciphertext: string;
  password_iv: string;
  password_auth_tag: string;
  password_key_version: number;
}

function createServiceFixture() {
  let now = BASE_NOW;
  const clock = () => new Date(now);
  const handle = openDatabase({ dbPath: ":memory:" });
  const vault = new Vault(handle.db, TEST_MASTER_KEY, { clock });
  const service = new WebsiteCredentialService({ db: handle.db, vault, clock });
  return {
    handle,
    vault,
    service,
    advance(ms: number) {
      now += ms;
    },
    count(): number {
      const row = handle.sqlite
        .prepare("select count(*) as count from website_credentials")
        .get() as { count: number };
      return row.count;
    },
    rawSecret(id: string): RawCredentialSecretRow | undefined {
      return handle.sqlite
        .prepare(
          "select password_ciphertext, password_iv, password_auth_tag, password_key_version from website_credentials where id = ?",
        )
        .get(id) as RawCredentialSecretRow | undefined;
    },
  };
}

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

function expectValidationError(fn: () => unknown) {
  try {
    fn();
    expect.fail("Expected AppError(400, VALIDATION_ERROR)");
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    const appError = error as AppError;
    expect(appError.status).toBe(400);
    expect(appError.code).toBe("VALIDATION_ERROR");
  }
}

describe("Ticket 02 v16 WebsiteCredentialService validation hardening", () => {
  it("rejects whitespace-only name, username, and empty/whitespace password on create without persisting", () => {
    const fixture = createServiceFixture();
    try {
      expectValidationError(() =>
        fixture.service.create({
          url: "https://example.com/login",
          name: "   ",
          username: "owner@example.com",
          password: "secret",
        }),
      );
      expectValidationError(() =>
        fixture.service.create({
          url: "https://example.com/login",
          name: "Example",
          username: "   ",
          password: "secret",
        }),
      );
      expectValidationError(() =>
        fixture.service.create({
          url: "https://example.com/login",
          name: "Example",
          username: "owner@example.com",
          password: "",
        }),
      );
      expectValidationError(() =>
        fixture.service.create({
          url: "https://example.com/login",
          name: "Example",
          username: "owner@example.com",
          password: "   ",
        }),
      );
      expect(fixture.count()).toBe(0);
    } finally {
      fixture.handle.sqlite.close();
    }
  });

  it("trims name and username while preserving non-blank password bytes verbatim", () => {
    const fixture = createServiceFixture();
    try {
      const created = fixture.service.create({
        url: "https://example.com/login",
        name: "  Example Login  ",
        username: "  owner@example.com  ",
        password: "  s3cr3t  ",
      });
      expect(created.name).toBe("Example Login");
      expect(created.username).toBe("owner@example.com");
      expect(fixture.service.reveal(created.id).password).toBe("  s3cr3t  ");
    } finally {
      fixture.handle.sqlite.close();
    }
  });

  it("rejects blank name, username, or password on update without mutating stored data", () => {
    const fixture = createServiceFixture();
    try {
      const created = fixture.service.create({
        url: "https://example.com/login",
        name: "Example",
        username: "owner@example.com",
        password: "initial-password",
      });
      const before = fixture.rawSecret(created.id);

      expectValidationError(() =>
        fixture.service.update(created.id, { name: "   " }),
      );
      expectValidationError(() =>
        fixture.service.update(created.id, { username: "   " }),
      );
      expectValidationError(() =>
        fixture.service.update(created.id, { password: "" }),
      );
      expectValidationError(() =>
        fixture.service.update(created.id, { password: "   " }),
      );

      expect(fixture.service.get(created.id)).toEqual(created);
      expect(fixture.rawSecret(created.id)).toEqual(before);
      expect(fixture.service.reveal(created.id).password).toBe(
        "initial-password",
      );
    } finally {
      fixture.handle.sqlite.close();
    }
  });

  it("preserves exact AES-256-GCM ciphertext when password is omitted on update and re-seals when supplied", () => {
    const fixture = createServiceFixture();
    try {
      const created = fixture.service.create({
        url: "https://example.com/login",
        name: "Example",
        username: "owner@example.com",
        password: "initial-password",
      });
      const before = fixture.rawSecret(created.id);
      expect(before).toBeDefined();

      fixture.advance(5_000);
      const updatedMeta = fixture.service.update(created.id, {
        url: "https://example.com/signin",
        name: "  Updated Example  ",
        username: "  updated@example.com  ",
      });
      expect(updatedMeta.name).toBe("Updated Example");
      expect(updatedMeta.username).toBe("updated@example.com");
      expect(updatedMeta.url).toBe("https://example.com/signin");
      expect(fixture.rawSecret(created.id)).toEqual(before);
      expect(fixture.service.reveal(created.id).password).toBe(
        "initial-password",
      );

      fixture.advance(5_000);
      fixture.service.update(created.id, { password: "rotated-password" });
      const after = fixture.rawSecret(created.id);
      expect(after).toBeDefined();
      expect(after?.password_ciphertext).not.toBe(before?.password_ciphertext);
      expect(after?.password_iv).not.toBe(before?.password_iv);
      expect(fixture.service.reveal(created.id).password).toBe(
        "rotated-password",
      );
    } finally {
      fixture.handle.sqlite.close();
    }
  });
});

describe("Ticket 02 v16 HTTP seams for credentials and Sentinel passthrough", () => {
  let temp: TempDir | null = null;
  let harness: Harness | null = null;

  afterEach(async () => {
    if (harness) {
      await harness.server.close();
      await harness.cp.close();
      harness = null;
    }
    if (temp) {
      await temp.cleanup();
      temp = null;
    }
  });

  it("enforces VALIDATION_ERROR on blank credential fields and preserves password on omitted update", async () => {
    temp = await createTempDir("muse-t02-v16-");
    harness = await createHarness(temp);
    const { server, cookie } = harness;

    for (const payload of [
      {
        url: "https://example.com",
        name: "   ",
        username: "alice",
        password: "pw",
      },
      {
        url: "https://example.com",
        name: "Example",
        username: "   ",
        password: "pw",
      },
      {
        url: "https://example.com",
        name: "Example",
        username: "alice",
        password: "   ",
      },
    ]) {
      const bad = await apiJson<{ error: { code: string } }>(
        server.url,
        cookie,
        "/api/credentials",
        { method: "POST", body: payload },
      );
      expect(bad.status).toBe(400);
      expect(bad.body.error.code).toBe("VALIDATION_ERROR");
    }

    const created = await apiJson<WebsiteCredentialResponse>(
      server.url,
      cookie,
      "/api/credentials",
      {
        method: "POST",
        body: {
          url: "https://example.com",
          name: "Example",
          username: "alice",
          password: "kept-password",
        },
      },
    );
    expect(created.status).toBe(201);
    const id = created.body.credential.id;

    const badUpdateName = await apiJson<{ error: { code: string } }>(
      server.url,
      cookie,
      `/api/credentials/${id}`,
      { method: "PUT", body: { name: "   " } },
    );
    expect(badUpdateName.status).toBe(400);
    expect(badUpdateName.body.error.code).toBe("VALIDATION_ERROR");

    const badUpdatePassword = await apiJson<{ error: { code: string } }>(
      server.url,
      cookie,
      `/api/credentials/${id}`,
      { method: "PUT", body: { password: "   " } },
    );
    expect(badUpdatePassword.status).toBe(400);
    expect(badUpdatePassword.body.error.code).toBe("VALIDATION_ERROR");

    const updated = await apiJson<WebsiteCredentialResponse>(
      server.url,
      cookie,
      `/api/credentials/${id}`,
      { method: "PUT", body: { name: "Renamed Example" } },
    );
    expect(updated.status).toBe(200);
    expect(updated.body.credential.name).toBe("Renamed Example");

    const revealed = await apiJson<WebsiteCredentialRevealResponse>(
      server.url,
      cookie,
      `/api/credentials/${id}/reveal`,
      { method: "POST" },
    );
    expect(revealed.status).toBe(200);
    expect(revealed.body.password).toBe("kept-password");
  });

  it("persists Sentinel passthrough description and live enabled toggles", async () => {
    temp = await createTempDir("muse-t02-v16-pt-");
    harness = await createHarness(temp);
    const { server, cookie } = harness;

    const created = await apiJson<PassthroughDomainResponse>(
      server.url,
      cookie,
      "/api/sentinel/passthrough",
      {
        method: "POST",
        body: {
          domain: "api.internal.example",
          description: "Internal gateway bypass",
        },
      },
    );
    expect(created.status).toBe(201);
    expect(created.body.passthroughDomain.description).toBe(
      "Internal gateway bypass",
    );
    expect(created.body.passthroughDomain.enabled).toBe(true);
    const id = created.body.passthroughDomain.id;

    const disabled = await apiJson<PassthroughDomainResponse>(
      server.url,
      cookie,
      `/api/sentinel/passthrough/${id}`,
      { method: "PUT", body: { enabled: false } },
    );
    expect(disabled.status).toBe(200);
    expect(disabled.body.passthroughDomain.enabled).toBe(false);

    const listAfterDisable = await apiJson<PassthroughDomainListResponse>(
      server.url,
      cookie,
      "/api/sentinel/passthrough",
    );
    expect(
      listAfterDisable.body.passthroughDomains.find((item) => item.id === id)
        ?.enabled,
    ).toBe(false);

    const enabled = await apiJson<PassthroughDomainResponse>(
      server.url,
      cookie,
      `/api/sentinel/passthrough/${id}`,
      { method: "PUT", body: { enabled: true } },
    );
    expect(enabled.status).toBe(200);
    expect(enabled.body.passthroughDomain.enabled).toBe(true);

    const listAfterEnable = await apiJson<PassthroughDomainListResponse>(
      server.url,
      cookie,
      "/api/sentinel/passthrough",
    );
    expect(
      listAfterEnable.body.passthroughDomains.find((item) => item.id === id)
        ?.enabled,
    ).toBe(true);
  });
});
