import { afterEach, beforeEach, describe, expect, it } from "vitest";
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

interface AuthenticatedHarness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  request: (routePath: string, init?: RequestInit) => Promise<Response>;
}

async function createAuthenticatedHarness(
  temp: TempDir,
): Promise<AuthenticatedHarness> {
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    approvalSweepIntervalMs: 0,
    routineSweepIntervalMs: 0,
    heartbeatSweepIntervalMs: 0,
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  const cookie = sessionCookieFrom(setup);

  const request = (routePath: string, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers);
    headers.set("cookie", cookie);
    if (init?.body !== undefined && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    return fetch(`${server.url}${routePath}`, {
      ...init,
      headers,
    });
  };

  return { cp, server, cookie, request };
}

function expectNoStore(response: Response, label: string): void {
  expect(response.headers.get("cache-control") ?? "", label).toMatch(
    /\bno-store\b/i,
  );
}

describe("Slice 1: notification-settings-routes.ts Cache-Control: no-store coverage", () => {
  let temp: TempDir;
  let harness: AuthenticatedHarness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket06-v23-notifications-no-store");
    harness = await createAuthenticatedHarness(temp);
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("emits Cache-Control: no-store across notification settings, VAPID, and test endpoints (2xx and 400)", async () => {
    if (!harness) throw new Error("Harness was not initialized");

    const getNotifications = await harness.request(
      "/api/notifications/settings",
    );
    expect(getNotifications.status).toBe(200);
    expectNoStore(getNotifications, "GET /api/notifications/settings");

    const putNotificationsOk = await harness.request(
      "/api/notifications/settings",
      {
        method: "PUT",
        body: JSON.stringify({ enabled: true }),
      },
    );
    expect(putNotificationsOk.status).toBe(200);
    expectNoStore(putNotificationsOk, "PUT /api/notifications/settings (200)");

    const putNotificationsInvalid = await harness.request(
      "/api/notifications/settings",
      {
        method: "PUT",
        body: JSON.stringify({}),
      },
    );
    expect(putNotificationsInvalid.status).toBe(400);
    expectNoStore(
      putNotificationsInvalid,
      "PUT /api/notifications/settings (400)",
    );

    const getSettingsAlias = await harness.request(
      "/api/settings/notifications",
    );
    expect(getSettingsAlias.status).toBe(200);
    expectNoStore(getSettingsAlias, "GET /api/settings/notifications");

    const putSettingsAlias = await harness.request(
      "/api/settings/notifications",
      {
        method: "PUT",
        body: JSON.stringify({ dedupWindowMinutes: 5 }),
      },
    );
    expect(putSettingsAlias.status).toBe(200);
    expectNoStore(putSettingsAlias, "PUT /api/settings/notifications");

    const vapidKey = await harness.request(
      "/api/notifications/vapid-public-key",
    );
    expect(vapidKey.status).toBe(200);
    expectNoStore(vapidKey, "GET /api/notifications/vapid-public-key");

    const testPushOk = await harness.request("/api/notifications/test-push", {
      method: "POST",
    });
    expect(testPushOk.status).toBe(200);
    expectNoStore(testPushOk, "POST /api/notifications/test-push (200)");

    const testPushBadJson = await harness.request(
      "/api/notifications/test-push",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{invalid-json",
      },
    );
    expect(testPushBadJson.status).toBe(400);
    expectNoStore(testPushBadJson, "POST /api/notifications/test-push (400)");

    const testDispatch = await harness.request("/api/notifications/test", {
      method: "POST",
    });
    expect(testDispatch.status).toBe(200);
    expectNoStore(testDispatch, "POST /api/notifications/test");
  });
});

describe("Slice 2: sentinel-security-routes.ts Cache-Control: no-store coverage and public /api/health", () => {
  let temp: TempDir;
  let harness: AuthenticatedHarness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket06-v23-sentinel-security-no-store");
    harness = await createAuthenticatedHarness(temp);
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("emits Cache-Control: no-store across passthrough, browser-permissions, permission-presets, and permissions-overview routes", async () => {
    if (!harness) throw new Error("Harness was not initialized");

    const getPassthrough = await harness.request("/api/sentinel/passthrough");
    expect(getPassthrough.status).toBe(200);
    expectNoStore(getPassthrough, "GET /api/sentinel/passthrough");

    const postPassthroughBad = await harness.request(
      "/api/sentinel/passthrough",
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    );
    expect(postPassthroughBad.status).toBe(400);
    expectNoStore(postPassthroughBad, "POST /api/sentinel/passthrough (400)");

    const putPassthroughMissing = await harness.request(
      "/api/sentinel/passthrough/missing-id",
      {
        method: "PUT",
        body: JSON.stringify({ enabled: false }),
      },
    );
    expect([400, 404]).toContain(putPassthroughMissing.status);
    expectNoStore(
      putPassthroughMissing,
      "PUT /api/sentinel/passthrough/missing-id",
    );

    const deletePassthroughMissing = await harness.request(
      "/api/sentinel/passthrough/missing-id",
      { method: "DELETE" },
    );
    expect([204, 404]).toContain(deletePassthroughMissing.status);
    expectNoStore(
      deletePassthroughMissing,
      "DELETE /api/sentinel/passthrough/missing-id",
    );

    const getBrowserPerms = await harness.request(
      "/api/settings/browser-permissions",
    );
    expect(getBrowserPerms.status).toBe(200);
    expectNoStore(getBrowserPerms, "GET /api/settings/browser-permissions");

    const putBrowserPermsBad = await harness.request(
      "/api/settings/browser-permissions",
      {
        method: "PUT",
        body: JSON.stringify({}),
      },
    );
    expect(putBrowserPermsBad.status).toBe(400);
    expectNoStore(
      putBrowserPermsBad,
      "PUT /api/settings/browser-permissions (400)",
    );

    const resetBrowserPerms = await harness.request(
      "/api/settings/browser-permissions/reset",
      { method: "POST" },
    );
    expect(resetBrowserPerms.status).toBe(200);
    expectNoStore(
      resetBrowserPerms,
      "POST /api/settings/browser-permissions/reset",
    );

    const getPresets = await harness.request("/api/settings/permission-presets");
    expect(getPresets.status).toBe(200);
    expectNoStore(getPresets, "GET /api/settings/permission-presets");

    const putPresetsBad = await harness.request(
      "/api/settings/permission-presets",
      {
        method: "PUT",
        body: JSON.stringify({}),
      },
    );
    expect(putPresetsBad.status).toBe(400);
    expectNoStore(putPresetsBad, "PUT /api/settings/permission-presets (400)");

    const resetPresets = await harness.request(
      "/api/settings/permission-presets/reset",
      { method: "POST" },
    );
    expect(resetPresets.status).toBe(200);
    expectNoStore(resetPresets, "POST /api/settings/permission-presets/reset");

    const getOverview = await harness.request(
      "/api/settings/permissions-overview",
    );
    expect(getOverview.status).toBe(200);
    expectNoStore(getOverview, "GET /api/settings/permissions-overview");

    const resetAllPermissions = await harness.request(
      "/api/settings/permissions/reset",
      { method: "POST" },
    );
    expect(resetAllPermissions.status).toBe(200);
    expectNoStore(resetAllPermissions, "POST /api/settings/permissions/reset");

    const publicHealth = await fetch(`${harness.server.url}/api/health`);
    expect(publicHealth.status).toBe(200);
    const healthJson: unknown = await publicHealth.json();
    expect(
      typeof healthJson === "object" &&
        healthJson !== null &&
        "status" in healthJson &&
        healthJson.status === "ok",
    ).toBe(true);

    const unknownApi = await harness.request("/api/nonexistent-v23-fallback");
    expect(unknownApi.status).toBe(404);
    expectNoStore(unknownApi, "GET /api/nonexistent-v23-fallback (404)");
  });
});
