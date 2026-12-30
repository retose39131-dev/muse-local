import type { Hono } from "hono";
import {
  browserPermissionsUpdateRequestSchema,
  passthroughDomainCreateRequestSchema,
  passthroughDomainUpdateRequestSchema,
  permissionPresetsUpdateRequestSchema,
  standInTokenCreateRequestSchema,
  websiteCredentialCreateRequestSchema,
  websiteCredentialUpdateRequestSchema,
  type BrowserPermissionsResponse,
  type PassthroughDomainListResponse,
  type PassthroughDomainResponse,
  type PermissionPresetsResponse,
  type PermissionsOverviewResponse,
  type PermissionsResetResponse,
  type StandInTokenListResponse,
  type StandInTokenResponse,
  type WebsiteCredentialListResponse,
  type WebsiteCredentialResponse,
  type WebsiteCredentialRevealResponse,
} from "@muse/shared";
import type { WebsiteCredentialService } from "../../credentials/service.js";
import type { SentinelService } from "../../sentinel/service.js";
import { readValidatedBody, type MuseAppEnv } from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface SentinelSecurityRouteDeps {
  sentinel: SentinelService;
  credentials: WebsiteCredentialService;
}

export function registerSentinelSecurityRoutes(
  app: Hono<MuseAppEnv>,
  deps: SentinelSecurityRouteDeps,
): void {
  const { sentinel, credentials } = deps;

  registerNoStorePaths(app, [
    "/api/sentinel/passthrough",
    "/api/sentinel/passthrough/*",
    "/api/sentinel/standin-tokens",
    "/api/sentinel/standin-tokens/*",
    "/api/credentials",
    "/api/credentials/*",
    "/api/settings/browser-permissions",
    "/api/settings/browser-permissions/*",
    "/api/settings/permission-presets",
    "/api/settings/permission-presets/*",
    "/api/settings/permissions-overview",
    "/api/settings/permissions/*",
  ]);

  app.get("/api/sentinel/passthrough", (c) => {
    const body: PassthroughDomainListResponse = {
      passthroughDomains: sentinel.passthrough.list(),
    };
    return c.json(body, 200);
  });

  app.post("/api/sentinel/passthrough", async (c) => {
    const parsed = await readValidatedBody(
      c,
      passthroughDomainCreateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: PassthroughDomainResponse = {
      passthroughDomain: sentinel.passthrough.create(parsed.data),
    };
    return c.json(body, 201);
  });

  app.put("/api/sentinel/passthrough/:passthroughId", async (c) => {
    const parsed = await readValidatedBody(
      c,
      passthroughDomainUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: PassthroughDomainResponse = {
      passthroughDomain: sentinel.passthrough.update(
        c.req.param("passthroughId"),
        parsed.data,
      ),
    };
    return c.json(body, 200);
  });

  app.delete("/api/sentinel/passthrough/:passthroughId", (c) => {
    sentinel.passthrough.delete(c.req.param("passthroughId"));
    return c.body(null, 204);
  });

  app.get("/api/sentinel/standin-tokens", (c) => {
    const body: StandInTokenListResponse = {
      standInTokens: sentinel.standInTokens.list(),
    };
    return c.json(body, 200);
  });

  app.post("/api/sentinel/standin-tokens", async (c) => {
    const parsed = await readValidatedBody(
      c,
      standInTokenCreateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: StandInTokenResponse = {
      standInToken: sentinel.standInTokens.create(parsed.data),
    };
    return c.json(body, 201);
  });

  app.delete("/api/sentinel/standin-tokens/:standInTokenId", (c) => {
    sentinel.standInTokens.delete(c.req.param("standInTokenId"));
    return c.body(null, 204);
  });

  app.get("/api/credentials", (c) => {
    const body: WebsiteCredentialListResponse = {
      credentials: credentials.list(),
    };
    return c.json(body, 200);
  });

  app.post("/api/credentials", async (c) => {
    const parsed = await readValidatedBody(
      c,
      websiteCredentialCreateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: WebsiteCredentialResponse = {
      credential: credentials.create(parsed.data),
    };
    return c.json(body, 201);
  });

  app.put("/api/credentials/:credentialId", async (c) => {
    const parsed = await readValidatedBody(
      c,
      websiteCredentialUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: WebsiteCredentialResponse = {
      credential: credentials.update(c.req.param("credentialId"), parsed.data),
    };
    return c.json(body, 200);
  });

  app.delete("/api/credentials/:credentialId", (c) => {
    credentials.delete(c.req.param("credentialId"));
    return c.body(null, 204);
  });

  app.post("/api/credentials/:credentialId/reveal", (c) => {
    const body: WebsiteCredentialRevealResponse = credentials.reveal(
      c.req.param("credentialId"),
    );
    return c.json(body, 200);
  });

  app.get("/api/settings/browser-permissions", (c) => {
    const body: BrowserPermissionsResponse = {
      permissions: sentinel.securitySettings.getBrowserPermissions(),
    };
    return c.json(body, 200);
  });

  app.put("/api/settings/browser-permissions", async (c) => {
    const parsed = await readValidatedBody(
      c,
      browserPermissionsUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: BrowserPermissionsResponse = {
      permissions: sentinel.securitySettings.updateBrowserPermissions(
        parsed.data,
      ),
    };
    return c.json(body, 200);
  });

  app.post("/api/settings/browser-permissions/reset", (c) => {
    const body: BrowserPermissionsResponse = {
      permissions: sentinel.securitySettings.resetBrowserPermissions(),
    };
    return c.json(body, 200);
  });

  app.get("/api/settings/permission-presets", (c) => {
    const body: PermissionPresetsResponse = {
      presets: sentinel.securitySettings.getPresets(),
    };
    return c.json(body, 200);
  });

  app.put("/api/settings/permission-presets", async (c) => {
    const parsed = await readValidatedBody(
      c,
      permissionPresetsUpdateRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: PermissionPresetsResponse = {
      presets: sentinel.securitySettings.updatePresets(parsed.data),
    };
    return c.json(body, 200);
  });

  app.post("/api/settings/permission-presets/reset", (c) => {
    const body: PermissionPresetsResponse = {
      presets: sentinel.securitySettings.resetPresets(),
    };
    return c.json(body, 200);
  });

  app.get("/api/settings/permissions-overview", (c) => {
    const body: PermissionsOverviewResponse =
      sentinel.securitySettings.getOverview();
    return c.json(body, 200);
  });

  app.post("/api/settings/permissions/reset", (c) => {
    const body: PermissionsResetResponse =
      sentinel.securitySettings.resetDefaults();
    return c.json(body, 200);
  });
}
