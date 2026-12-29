import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  searchSettingsUpdateRequestSchema,
  type SearchSettingsResponse,
} from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { openDatabase } from "../src/db/client.js";
import { AppError } from "../src/errors.js";
import { Vault } from "../src/vault/vault.js";
import {
  SEARCH_SECRET_SCOPE,
  SearchSettingsService,
} from "../src/web/search-settings.js";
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

function createServiceFixture() {
  let now = BASE_NOW;
  const clock = () => new Date(now);
  const handle = openDatabase({ dbPath: ":memory:" });
  const vault = new Vault(handle.db, TEST_MASTER_KEY, { clock });
  const service = new SearchSettingsService({ db: handle.db, vault, clock });
  return {
    handle,
    vault,
    service,
    advance(ms: number) {
      now += ms;
    },
    vaultCount(): number {
      const row = handle.sqlite
        .prepare("select count(*) as count from vault_secrets where scope = ?")
        .get(SEARCH_SECRET_SCOPE) as { count: number };
      return row.count;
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
): Promise<{ status: number; text: string; body: T }> {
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
    text,
    body: (text ? JSON.parse(text) : null) as T,
  };
}

describe("Ticket 01 v16 searchSettingsUpdateRequestSchema tri-state keys", () => {
  it("accepts null to clear, trims non-empty keys, and rejects empty or whitespace strings", () => {
    expect(searchSettingsUpdateRequestSchema.safeParse({ apiKey: null }).success).toBe(true);
    expect(searchSettingsUpdateRequestSchema.safeParse({ tavilyApiKey: null }).success).toBe(true);
    expect(searchSettingsUpdateRequestSchema.safeParse({ braveApiKey: null }).success).toBe(true);

    const parsed = searchSettingsUpdateRequestSchema.parse({
      tavilyApiKey: "  tvly-key-1234  ",
      braveApiKey: "  brv-key-5678  ",
      apiKey: "  generic-key-0000  ",
    });
    expect(parsed.tavilyApiKey).toBe("tvly-key-1234");
    expect(parsed.braveApiKey).toBe("brv-key-5678");
    expect(parsed.apiKey).toBe("generic-key-0000");

    for (const field of ["apiKey", "tavilyApiKey", "braveApiKey"] as const) {
      expect(
        searchSettingsUpdateRequestSchema.safeParse({ [field]: "" }).success,
      ).toBe(false);
      expect(
        searchSettingsUpdateRequestSchema.safeParse({ [field]: "   " }).success,
      ).toBe(false);
    }

    expect(searchSettingsUpdateRequestSchema.safeParse({}).success).toBe(false);
  });
});

describe("Ticket 01 v16 SearchSettingsService atomic Vault transactions", () => {
  it("preserves, replaces, and explicitly clears Vault keys independently", () => {
    const fixture = createServiceFixture();
    try {
      const saved = fixture.service.update({
        provider: "tavily",
        tavilyApiKey: "tvly-initial-1111",
        braveApiKey: "brv-initial-2222",
      });
      expect(saved).toMatchObject({
        provider: "tavily",
        configured: true,
        hasApiKey: true,
        apiKeyMasked: "••••••••1111",
        keys: {
          tavily: { configured: true, apiKeyMasked: "••••••••1111" },
          brave: { configured: true, apiKeyMasked: "••••••••2222" },
        },
      });
      expect(JSON.stringify(saved)).not.toContain("tvly-initial-1111");
      expect(JSON.stringify(saved)).not.toContain("brv-initial-2222");

      // Omitting key fields preserves both Vault secrets.
      const preserved = fixture.service.update({
        provider: "tavily",
        searxngUrl: null,
      });
      expect(preserved.keys).toEqual({
        tavily: { configured: true, apiKeyMasked: "••••••••1111" },
        brave: { configured: true, apiKeyMasked: "••••••••2222" },
      });
      expect(fixture.service.getApiKey("tavily")).toBe("tvly-initial-1111");
      expect(fixture.service.getApiKey("brave")).toBe("brv-initial-2222");

      // Replacing Tavily keeps Brave untouched.
      const replaced = fixture.service.update({
        tavilyApiKey: "tvly-next-9999",
      });
      expect(replaced.keys).toEqual({
        tavily: { configured: true, apiKeyMasked: "••••••••9999" },
        brave: { configured: true, apiKeyMasked: "••••••••2222" },
      });
      expect(fixture.service.getApiKey("tavily")).toBe("tvly-next-9999");
      expect(fixture.service.getApiKey("brave")).toBe("brv-initial-2222");

      // Explicit null deletes Tavily key only.
      const clearedTavily = fixture.service.update({
        tavilyApiKey: null,
      });
      expect(clearedTavily).toMatchObject({
        provider: "tavily",
        configured: false,
        hasApiKey: false,
        apiKeyMasked: null,
        keys: {
          tavily: { configured: false, apiKeyMasked: null },
          brave: { configured: true, apiKeyMasked: "••••••••2222" },
        },
      });
      expect(fixture.vaultCount()).toBe(1);
      expect(fixture.service.getApiKey("tavily")).toBeNull();

      // Explicit apiKey: null clears active Brave provider key.
      const clearedBrave = fixture.service.update({
        provider: "brave",
        apiKey: null,
      });
      expect(clearedBrave).toMatchObject({
        provider: "brave",
        configured: false,
        hasApiKey: false,
        apiKeyMasked: null,
        keys: {
          tavily: { configured: false, apiKeyMasked: null },
          brave: { configured: false, apiKeyMasked: null },
        },
      });
      expect(fixture.vaultCount()).toBe(0);
    } finally {
      fixture.handle.close();
    }
  });

  it("rejects invalid apiKey usage and mixed validation errors before mutating Vault", () => {
    const fixture = createServiceFixture();
    try {
      for (const provider of ["duckduckgo", "searxng"] as const) {
        const payload =
          provider === "searxng"
            ? { provider, searxngUrl: "https://search.example.com", apiKey: null }
            : { provider, apiKey: null };
        expect(() => fixture.service.update(payload)).toThrowError(AppError);
        expect(() =>
          fixture.service.update({
            ...payload,
            apiKey: "should-not-save",
          }),
        ).toThrowError(/tavily or brave/i);
      }

      expect(() =>
        fixture.service.update({
          provider: "tavily",
          tavilyApiKey: "tvly-good-1234",
          braveApiKey: "   ",
        }),
      ).toThrowError(/Search API key is required/i);
      expect(fixture.vaultCount()).toBe(0);

      expect(() =>
        fixture.service.update({
          provider: "tavily",
          searxngUrl: "ftp://invalid.example.com",
          tavilyApiKey: "tvly-good-1234",
        }),
      ).toThrowError(/http or https/i);
      expect(fixture.vaultCount()).toBe(0);
    } finally {
      fixture.handle.close();
    }
  });

  it("rolls back Vault writes when initial search_settings insert fails", () => {
    const fixture = createServiceFixture();
    try {
      fixture.handle.sqlite.exec(
        "create trigger fail_search_insert before insert on search_settings begin select raise(abort, 'insert_failed'); end;",
      );
      expect(() =>
        fixture.service.update({
          provider: "tavily",
          tavilyApiKey: "tvly-orphan-1234",
        }),
      ).toThrow(/insert_failed/);

      expect(fixture.vaultCount()).toBe(0);
      expect(fixture.vault.getSecret(SEARCH_SECRET_SCOPE, "tavily")).toBeNull();
    } finally {
      fixture.handle.close();
    }
  });

  it("rolls back Vault replacement and clear mutations when search_settings update fails", () => {
    const fixture = createServiceFixture();
    try {
      fixture.service.update({
        provider: "tavily",
        tavilyApiKey: "tvly-original-1111",
      });
      fixture.handle.sqlite.exec(
        "create trigger fail_search_update before update on search_settings begin select raise(abort, 'update_failed'); end;",
      );

      expect(() =>
        fixture.service.update({
          provider: "brave",
          tavilyApiKey: "tvly-replaced-2222",
        }),
      ).toThrow(/update_failed/);
      expect(fixture.service.getSettings()).toMatchObject({
        provider: "tavily",
        configured: true,
        apiKeyMasked: "••••••••1111",
      });
      expect(fixture.service.getApiKey("tavily")).toBe("tvly-original-1111");

      expect(() =>
        fixture.service.update({
          provider: "duckduckgo",
          tavilyApiKey: null,
        }),
      ).toThrow(/update_failed/);
      expect(fixture.service.getSettings()).toMatchObject({
        provider: "tavily",
        configured: true,
        apiKeyMasked: "••••••••1111",
      });
      expect(fixture.service.getApiKey("tavily")).toBe("tvly-original-1111");
    } finally {
      fixture.handle.close();
    }
  });

  it("rolls back search_settings update when Vault secret deletion fails", () => {
    const fixture = createServiceFixture();
    try {
      fixture.service.update({
        provider: "tavily",
        tavilyApiKey: "tvly-protected-3333",
      });
      fixture.handle.sqlite.exec(
        "create trigger fail_search_vault_delete before delete on vault_secrets when old.scope = 'search' begin select raise(abort, 'vault_delete_failed'); end;",
      );

      expect(() =>
        fixture.service.update({
          provider: "duckduckgo",
          tavilyApiKey: null,
        }),
      ).toThrow(/vault_delete_failed/);
      expect(fixture.service.getSettings()).toMatchObject({
        provider: "tavily",
        configured: true,
        apiKeyMasked: "••••••••3333",
      });
      expect(fixture.service.getApiKey("tavily")).toBe("tvly-protected-3333");
    } finally {
      fixture.handle.close();
    }
  });
});

describe("Ticket 01 v16 search settings HTTP tri-state Vault key preservation", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v16-search-keys");
  });

  afterEach(async () => {
    if (harness) {
      await harness.server.close();
      await harness.cp.close();
      harness = null;
    }
    await temp.cleanup();
  });

  it("saves, preserves, rejects blank strings, and clears Tavily Vault keys via PUT", async () => {
    harness = await createHarness(temp);
    const saved = await apiJson<SearchSettingsResponse>(
      harness.server.url,
      harness.cookie,
      "/api/settings/search",
      {
        method: "PUT",
        body: { provider: "tavily", tavilyApiKey: "tvly-http-secret-4321" },
      },
    );
    expect(saved.status).toBe(200);
    expect(saved.text).not.toContain("tvly-http-secret-4321");
    expect(saved.body).toMatchObject({
      provider: "tavily",
      configured: true,
      hasApiKey: true,
      apiKeyMasked: "••••••••4321",
      keys: { tavily: { configured: true, apiKeyMasked: "••••••••4321" } },
    });

    const preserved = await apiJson<SearchSettingsResponse>(
      harness.server.url,
      harness.cookie,
      "/api/settings/search",
      {
        method: "PUT",
        body: { provider: "tavily", searxngUrl: null },
      },
    );
    expect(preserved.status).toBe(200);
    expect(preserved.body.keys.tavily).toEqual({
      configured: true,
      apiKeyMasked: "••••••••4321",
    });
    expect(harness.cp.vault.getSecret(SEARCH_SECRET_SCOPE, "tavily")).toBe(
      "tvly-http-secret-4321",
    );

    for (const blank of ["", "   "]) {
      const rejected = await apiJson(
        harness.server.url,
        harness.cookie,
        "/api/settings/search",
        {
          method: "PUT",
          body: { provider: "tavily", tavilyApiKey: blank },
        },
      );
      expect(rejected.status).toBe(400);
    }

    const conflicting = await apiJson(
      harness.server.url,
      harness.cookie,
      "/api/settings/search",
      {
        method: "PUT",
        body: { provider: "tavily", tavilyApiKey: "tvly-a", apiKey: null },
      },
    );
    expect(conflicting.status).toBe(400);
    expect(harness.cp.vault.getSecret(SEARCH_SECRET_SCOPE, "tavily")).toBe(
      "tvly-http-secret-4321",
    );

    const cleared = await apiJson<SearchSettingsResponse>(
      harness.server.url,
      harness.cookie,
      "/api/settings/search",
      {
        method: "PUT",
        body: { provider: "tavily", tavilyApiKey: null },
      },
    );
    expect(cleared.status).toBe(200);
    expect(cleared.body).toMatchObject({
      provider: "tavily",
      configured: false,
      hasApiKey: false,
      apiKeyMasked: null,
      keys: { tavily: { configured: false, apiKeyMasked: null } },
    });

    const persisted = await apiJson<SearchSettingsResponse>(
      harness.server.url,
      harness.cookie,
      "/api/settings/search",
    );
    expect(persisted.status).toBe(200);
    expect(persisted.body).toMatchObject({
      provider: "tavily",
      configured: false,
      hasApiKey: false,
      apiKeyMasked: null,
      keys: { tavily: { configured: false, apiKeyMasked: null } },
    });
    expect(harness.cp.vault.getSecret(SEARCH_SECRET_SCOPE, "tavily")).toBeNull();
  });
});
