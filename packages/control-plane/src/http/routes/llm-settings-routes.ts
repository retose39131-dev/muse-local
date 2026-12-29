import type { Hono } from "hono";
import {
  customProviderCreateRequestSchema,
  customProviderUpdateRequestSchema,
  modelRouteRequestSchema,
  providerKeyRequestSchema,
  providerModelRequestSchema,
  type ModelRouteResponse,
  type ModelSettingsResponse,
  type ProviderKeyResponse,
  type ProviderModelsFetchResponse,
  type ProviderTestResponse,
} from "@muse/shared";
import type { ModelSettingsService } from "../../llm/settings.js";
import {
  readValidatedBody,
  type MuseAppEnv,
} from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface LlmSettingsRouteDeps {
  models: ModelSettingsService;
}

export function registerLlmSettingsRoutes(
  app: Hono<MuseAppEnv>,
  deps: LlmSettingsRouteDeps,
): void {
  const { models } = deps;
  registerNoStorePaths(app, ["/api/settings/models", "/api/settings/models/*"]);
  app.get("/api/settings/models", (c) => {
    const body: ModelSettingsResponse = models.getSettings();
    return c.json(body, 200);
  });

  app.post("/api/settings/models/providers", async (c) => {
    const parsed = await readValidatedBody(
      c,
      customProviderCreateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const provider = models.createCustomProvider(parsed.data);
    const body: ProviderKeyResponse = { provider };
    return c.json(body, 201);
  });

  app.put("/api/settings/models/providers/:provider", async (c) => {
    const providerId = c.req.param("provider");
    if (models.isCustomProvider(providerId)) {
      const parsed = await readValidatedBody(
        c,
        customProviderUpdateRequestSchema,
      );
      if (!parsed.ok) return parsed.response;
      const provider = models.updateCustomProvider(providerId, parsed.data);
      const body: ProviderKeyResponse = { provider };
      return c.json(body, 200);
    }
    const parsed = await readValidatedBody(c, providerKeyRequestSchema);
    if (!parsed.ok) return parsed.response;
    const provider = models.setProviderKey(providerId, parsed.data.apiKey);
    const body: ProviderKeyResponse = { provider };
    return c.json(body, 200);
  });

  app.delete("/api/settings/models/providers/:provider", (c) => {
    const providerId = c.req.param("provider");
    const provider = models.isCustomProvider(providerId)
      ? models.deleteCustomProvider(providerId)
      : models.deleteProviderKey(providerId);
    const body: ProviderKeyResponse = { provider };
    return c.json(body, 200);
  });

  app.post("/api/settings/models/providers/:provider/test", async (c) => {
    const outcome = await models.testProvider(c.req.param("provider"));
    const body: ProviderTestResponse = outcome;
    return c.json(body, 200);
  });

  app.post(
    "/api/settings/models/providers/:provider/models/fetch",
    async (c) => {
      const outcome = await models.fetchProviderModels(c.req.param("provider"));
      const body: ProviderModelsFetchResponse = outcome;
      return c.json(body, 200);
    },
  );

  app.post("/api/settings/models/providers/:provider/models", async (c) => {
    const parsed = await readValidatedBody(c, providerModelRequestSchema);
    if (!parsed.ok) return parsed.response;
    const provider = models.addProviderModel(
      c.req.param("provider"),
      parsed.data.model,
    );
    const body: ProviderKeyResponse = { provider };
    return c.json(body, 200);
  });

  app.delete("/api/settings/models/providers/:provider/models", async (c) => {
    const parsed = await readValidatedBody(c, providerModelRequestSchema);
    if (!parsed.ok) return parsed.response;
    const provider = models.removeProviderModel(
      c.req.param("provider"),
      parsed.data.model,
    );
    const body: ProviderKeyResponse = { provider };
    return c.json(body, 200);
  });

  app.put("/api/settings/models/routes/:role", async (c) => {
    const parsed = await readValidatedBody(c, modelRouteRequestSchema);
    if (!parsed.ok) return parsed.response;
    const route = models.setRoute(
      c.req.param("role"),
      parsed.data.provider,
      parsed.data.model,
    );
    const body: ModelRouteResponse = { route };
    return c.json(body, 200);
  });
}
