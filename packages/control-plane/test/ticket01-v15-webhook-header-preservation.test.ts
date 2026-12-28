import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WebhookResponse } from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import { openDatabase } from "../src/db/client.js";
import { WebhookStore } from "../src/notifications/webhook-store.js";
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

function createStoreFixture() {
  let now = BASE_NOW;
  const clock = () => new Date(now);
  const handle = openDatabase({ dbPath: ":memory:" });
  const vault = new Vault(handle.db, TEST_MASTER_KEY, { clock });
  const store = new WebhookStore({ db: handle.db, vault, clock });
  return {
    handle,
    vault,
    store,
    advance(ms: number) {
      now += ms;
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

describe("Ticket 01 v15 WebhookStore atomic transactions and tri-state headers", () => {
  it("preserves, replaces, and explicitly clears Vault headers and templates", () => {
    const fixture = createStoreFixture();
    try {
      const created = fixture.store.createWebhook({
        name: "Primary alerts",
        url: "https://hooks.example/alerts",
        template: '{"title":"{{title}}"}',
        headers: {
          Authorization: "Bearer initial-secret",
          "X-Trace": "trace-1",
        },
      });
      expect(created.headerNames).toEqual(["Authorization", "X-Trace"]);
      expect(JSON.stringify(created)).not.toContain("initial-secret");

      fixture.advance(1_000);
      const renamed = fixture.store.updateWebhook(created.id, {
        name: "Renamed alerts",
        template: '{"t":"{{title}}"}',
      });
      expect(renamed.name).toBe("Renamed alerts");
      expect(renamed.template).toBe('{"t":"{{title}}"}');
      expect(renamed.headerNames).toEqual(["Authorization", "X-Trace"]);
      expect(fixture.store.readWebhookHeaders(created.id)).toEqual({
        Authorization: "Bearer initial-secret",
        "X-Trace": "trace-1",
      });

      const templatePreserved = fixture.store.updateWebhook(created.id, {
        name: "Renamed again",
      });
      expect(templatePreserved.template).toBe('{"t":"{{title}}"}');

      const replaced = fixture.store.updateWebhook(created.id, {
        headers: { "X-New": "secret-2" },
        template: null,
      });
      expect(replaced.template).toBeNull();
      expect(replaced.headerNames).toEqual(["X-New"]);
      expect(fixture.store.readWebhookHeaders(created.id)).toEqual({
        "X-New": "secret-2",
      });

      const cleared = fixture.store.updateWebhook(created.id, {
        headers: null,
      });
      expect(cleared.headerNames).toEqual([]);
      expect(fixture.store.readWebhookHeaders(created.id)).toEqual({});
      const secretCount = fixture.handle.sqlite
        .prepare(
          "select count(*) as count from vault_secrets where scope = ? and name = ?",
        )
        .get("notification_webhook", created.id) as { count: number };
      expect(secretCount.count).toBe(0);

      // Whitespace-only header values and blank keys are dropped defensively.
      const filtered = fixture.store.updateWebhook(created.id, {
        headers: {
          "  Authorization  ": "Bearer keep-me",
          "X-Empty": "   ",
          "   ": "ignored",
        },
      });
      expect(filtered.headerNames).toEqual(["Authorization"]);
      expect(fixture.store.readWebhookHeaders(created.id)).toEqual({
        Authorization: "Bearer keep-me",
      });
    } finally {
      fixture.handle.close();
    }
  });

  it("rolls back Vault secret writes when createWebhook insert fails", () => {
    const fixture = createStoreFixture();
    try {
      fixture.handle.sqlite.exec(
        "create trigger fail_webhook_insert before insert on notification_webhooks when new.name = 'Broken' begin select raise(abort, 'insert_failed'); end;",
      );
      expect(() =>
        fixture.store.createWebhook({
          name: "Broken",
          url: "https://hooks.example/broken",
          headers: { Authorization: "Bearer orphan-secret" },
        }),
      ).toThrow(/insert_failed/);

      const secretCount = fixture.handle.sqlite
        .prepare("select count(*) as count from vault_secrets where scope = ?")
        .get("notification_webhook") as { count: number };
      expect(secretCount.count).toBe(0);
      expect(fixture.store.listWebhooks()).toHaveLength(0);
    } finally {
      fixture.handle.close();
    }
  });

  it("rolls back Vault replacement and clear mutations when updateWebhook row update fails", () => {
    const fixture = createStoreFixture();
    try {
      const created = fixture.store.createWebhook({
        name: "Stable",
        url: "https://hooks.example/stable",
        headers: { Authorization: "Bearer original-secret" },
      });
      fixture.handle.sqlite.exec(
        "create trigger fail_webhook_update before update on notification_webhooks when new.name = 'BadUpdate' begin select raise(abort, 'update_failed'); end;",
      );

      expect(() =>
        fixture.store.updateWebhook(created.id, {
          name: "BadUpdate",
          headers: { "X-Replaced": "new-secret" },
        }),
      ).toThrow(/update_failed/);
      expect(fixture.store.getWebhook(created.id)).toMatchObject({
        name: "Stable",
        headerNames: ["Authorization"],
      });
      expect(fixture.store.readWebhookHeaders(created.id)).toEqual({
        Authorization: "Bearer original-secret",
      });

      expect(() =>
        fixture.store.updateWebhook(created.id, {
          name: "BadUpdate",
          headers: null,
        }),
      ).toThrow(/update_failed/);
      expect(fixture.store.getWebhook(created.id)).toMatchObject({
        name: "Stable",
        headerNames: ["Authorization"],
      });
      expect(fixture.store.readWebhookHeaders(created.id)).toEqual({
        Authorization: "Bearer original-secret",
      });
    } finally {
      fixture.handle.close();
    }
  });

  it("rolls back notification_webhooks row delete when Vault secret deletion fails", () => {
    const fixture = createStoreFixture();
    try {
      const created = fixture.store.createWebhook({
        name: "Protected",
        url: "https://hooks.example/protected",
        headers: { Authorization: "Bearer kept-secret" },
      });
      fixture.handle.sqlite.exec(
        "create trigger fail_vault_delete before delete on vault_secrets when old.scope = 'notification_webhook' begin select raise(abort, 'vault_delete_failed'); end;",
      );

      expect(() => fixture.store.deleteWebhook(created.id)).toThrow(
        /vault_delete_failed/,
      );
      expect(fixture.store.getWebhook(created.id)).toMatchObject({
        id: created.id,
        name: "Protected",
        headerNames: ["Authorization"],
      });
      expect(fixture.store.readWebhookHeaders(created.id)).toEqual({
        Authorization: "Bearer kept-secret",
      });
    } finally {
      fixture.handle.close();
    }
  });
});

describe("Ticket 01 v15 webhook HTTP tri-state header preservation", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v15-webhook-headers");
  });

  afterEach(async () => {
    if (harness) {
      await harness.server.close();
      await harness.cp.close();
      harness = null;
    }
    await temp.cleanup();
  });

  it("preserves, replaces, and explicitly clears Vault headers via PUT", async () => {
    harness = await createHarness(temp);
    const created = await apiJson<WebhookResponse>(
      harness.server.url,
      harness.cookie,
      "/api/notifications/webhooks",
      {
        method: "POST",
        body: {
          name: "Vault Hook",
          url: "https://hooks.example/vault",
          headers: { Authorization: "Bearer initial-secret" },
        },
      },
    );
    expect(created.status).toBe(201);
    const id = created.body.webhook.id;
    expect(created.body.webhook.headerNames).toEqual(["Authorization"]);
    expect(
      harness.cp.vault.getSecret("notification_webhook", id),
    ).toContain("initial-secret");

    const renamed = await apiJson<WebhookResponse>(
      harness.server.url,
      harness.cookie,
      `/api/notifications/webhooks/${id}`,
      {
        method: "PUT",
        body: { name: "Vault Hook Renamed" },
      },
    );
    expect(renamed.status).toBe(200);
    expect(renamed.body.webhook.name).toBe("Vault Hook Renamed");
    expect(renamed.body.webhook.headerNames).toEqual(["Authorization"]);
    expect(
      harness.cp.vault.getSecret("notification_webhook", id),
    ).toContain("initial-secret");

    const replaced = await apiJson<WebhookResponse>(
      harness.server.url,
      harness.cookie,
      `/api/notifications/webhooks/${id}`,
      {
        method: "PUT",
        body: { headers: { "X-Api-Key": "replacement-secret" } },
      },
    );
    expect(replaced.status).toBe(200);
    expect(replaced.body.webhook.headerNames).toEqual(["X-Api-Key"]);
    const replacedRaw = harness.cp.vault.getSecret("notification_webhook", id);
    expect(replacedRaw).toContain("replacement-secret");
    expect(replacedRaw).not.toContain("initial-secret");

    const cleared = await apiJson<WebhookResponse>(
      harness.server.url,
      harness.cookie,
      `/api/notifications/webhooks/${id}`,
      {
        method: "PUT",
        body: { headers: null },
      },
    );
    expect(cleared.status).toBe(200);
    expect(cleared.body.webhook.headerNames).toEqual([]);
    expect(
      harness.cp.vault.getSecret("notification_webhook", id),
    ).toBeNull();
  });
});
