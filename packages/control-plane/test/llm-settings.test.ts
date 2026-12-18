import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ModelSettingsResponse } from "@muse/shared";
import { createControlPlane } from "../src/app.js";
import {
  createTempDir,
  readJson,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type RunningServer,
  type TempDir,
} from "./helpers.js";

async function setupOwner(serverUrl: string): Promise<string> {
  const setup = await fetch(`${serverUrl}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  return sessionCookieFrom(setup);
}

describe("cloud model provider settings and routing", () => {
  let temp: TempDir;
  let server: RunningServer | null = null;
  let closeControlPlane: (() => void) | null = null;

  beforeEach(async () => {
    temp = await createTempDir("llm-settings");
  });

  afterEach(async () => {
    await server?.close();
    server = null;
    closeControlPlane?.();
    closeControlPlane = null;
    await temp.cleanup();
  });

  it("stores provider keys in the Vault, masks them on read and routes roles", async () => {
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    closeControlPlane = cp.close;
    server = await startHttpServer(cp.app);
    const cookie = await setupOwner(server.url);

    const initial = await fetch(`${server.url}/api/settings/models`, {
      headers: { cookie },
    });
    expect(initial.status).toBe(200);
    const initialBody = await readJson<ModelSettingsResponse>(initial);
    expect(initialBody.providers.map((provider) => provider.id)).toEqual([
      "anthropic",
      "openai",
      "gemini",
      "openrouter",
    ]);
    expect(initialBody.providers.every((provider) => !provider.configured)).toBe(
      true,
    );
    expect(initialBody.routes.reasoning.configured).toBe(false);
    expect(initialBody.routes.vision.configured).toBe(false);
    expect(initialBody.routes.memory.configured).toBe(false);

    const anthropicKey = "sk-ant-very-secret-key-1234";
    const saveKey = await fetch(
      `${server.url}/api/settings/models/providers/anthropic`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ apiKey: anthropicKey }),
      },
    );
    expect(saveKey.status).toBe(200);
    const saveKeyText = await saveKey.text();
    expect(saveKeyText).not.toContain(anthropicKey);
    const savedProvider = JSON.parse(saveKeyText) as {
      provider: { configured: boolean; keyMasked: string };
    };
    expect(savedProvider.provider.configured).toBe(true);
    expect(savedProvider.provider.keyMasked).toMatch(/1234$/);

    expect(cp.vault.getSecret("model_provider", "anthropic")).toBe(anthropicKey);
    const secretRow = cp.sqlite
      .prepare(
        "select ciphertext from vault_secrets where scope = 'model_provider' and name = 'anthropic'",
      )
      .get() as { ciphertext: string };
    expect(secretRow.ciphertext).not.toContain(anthropicKey);
    expect(Buffer.from(secretRow.ciphertext, "base64").toString("utf8")).not.toContain(
      "sk-ant",
    );

    const afterKey = await fetch(`${server.url}/api/settings/models`, {
      headers: { cookie },
    });
    const afterKeyBody = await readJson<ModelSettingsResponse>(afterKey);
    expect(afterKeyBody.routes.reasoning).toMatchObject({
      provider: "anthropic",
      model: "claude-sonnet-4-5",
      configured: true,
    });
    expect(afterKeyBody.routes.vision.configured).toBe(true);
    expect(afterKeyBody.routes.memory.configured).toBe(true);

    const unconfiguredRoute = await fetch(
      `${server.url}/api/settings/models/routes/reasoning`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ provider: "openai", model: "gpt-5-mini" }),
      },
    );
    expect(unconfiguredRoute.status).toBe(400);
    expect(
      (await readJson<{ error: { code: string } }>(unconfiguredRoute)).error.code,
    ).toBe("PROVIDER_NOT_CONFIGURED");

    const openaiKey = "sk-openai-secret-9876";
    const saveOpenai = await fetch(
      `${server.url}/api/settings/models/providers/openai`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ apiKey: openaiKey }),
      },
    );
    expect(saveOpenai.status).toBe(200);

    const routeReasoning = await fetch(
      `${server.url}/api/settings/models/routes/reasoning`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ provider: "openai", model: "gpt-5-mini" }),
      },
    );
    expect(routeReasoning.status).toBe(200);
    expect(await readJson(routeReasoning)).toMatchObject({
      route: {
        role: "reasoning",
        provider: "openai",
        model: "gpt-5-mini",
        configured: true,
      },
    });

    const routeVision = await fetch(
      `${server.url}/api/settings/models/routes/vision`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ provider: "openai", model: "gpt-4.1" }),
      },
    );
    expect(routeVision.status).toBe(200);

    const settings = await fetch(`${server.url}/api/settings/models`, {
      headers: { cookie },
    });
    const settingsText = await settings.text();
    expect(settingsText).not.toContain(anthropicKey);
    expect(settingsText).not.toContain(openaiKey);
    const settingsBody = JSON.parse(settingsText) as ModelSettingsResponse;
    expect(settingsBody.routes.reasoning).toMatchObject({
      provider: "openai",
      model: "gpt-5-mini",
      configured: true,
    });
    expect(settingsBody.routes.vision).toMatchObject({
      provider: "openai",
      model: "gpt-4.1",
      configured: true,
    });
    expect(settingsBody.routes.memory).toMatchObject({
      provider: "anthropic",
      configured: true,
    });

    const deleteKey = await fetch(
      `${server.url}/api/settings/models/providers/openai`,
      { method: "DELETE", headers: { cookie } },
    );
    expect(deleteKey.status).toBe(200);
    expect(await readJson(deleteKey)).toMatchObject({
      provider: { id: "openai", configured: false, keyMasked: null },
    });
    expect(cp.vault.getSecret("model_provider", "openai")).toBeNull();

    const afterDelete = await fetch(`${server.url}/api/settings/models`, {
      headers: { cookie },
    });
    const afterDeleteBody = await readJson<ModelSettingsResponse>(afterDelete);
    expect(afterDeleteBody.routes.reasoning.configured).toBe(false);
  });

  it("rejects unknown providers, unknown roles and invalid payloads", async () => {
    const cp = createControlPlane({
      dataDir: temp.dir,
      masterKey: TEST_MASTER_KEY,
      sandboxUrl: null,
    });
    closeControlPlane = cp.close;
    server = await startHttpServer(cp.app);
    const cookie = await setupOwner(server.url);

    const unknownProvider = await fetch(
      `${server.url}/api/settings/models/providers/acme`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ apiKey: "key" }),
      },
    );
    expect(unknownProvider.status).toBe(400);
    expect(
      (await readJson<{ error: { code: string } }>(unknownProvider)).error.code,
    ).toBe("UNKNOWN_PROVIDER");

    const emptyKey = await fetch(
      `${server.url}/api/settings/models/providers/anthropic`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ apiKey: "   " }),
      },
    );
    expect(emptyKey.status).toBe(400);
    expect((await readJson<{ error: { code: string } }>(emptyKey)).error.code).toBe(
      "VALIDATION_ERROR",
    );

    const unknownRole = await fetch(
      `${server.url}/api/settings/models/routes/judge`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ provider: "anthropic", model: "claude-sonnet-4-5" }),
      },
    );
    expect(unknownRole.status).toBe(400);
    expect(
      (await readJson<{ error: { code: string } }>(unknownRole)).error.code,
    ).toBe("UNKNOWN_MODEL_ROLE");

    const invalidProvider = await fetch(
      `${server.url}/api/settings/models/routes/reasoning`,
      {
        method: "PUT",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ provider: "not-a-provider", model: "x" }),
      },
    );
    expect(invalidProvider.status).toBe(400);
    expect(
      (await readJson<{ error: { code: string } }>(invalidProvider)).error.code,
    ).toBe("VALIDATION_ERROR");
  });
});
