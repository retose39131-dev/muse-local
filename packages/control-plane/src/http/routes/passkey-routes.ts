import type { Hono } from "hono";
import { setCookie } from "hono/cookie";
import {
  passkeyLoginVerifyRequestSchema,
  passkeyRegisterVerifyRequestSchema,
  passkeyRenameRequestSchema,
  SESSION_COOKIE_NAME,
  type PasskeyAvailabilityResponse,
  type PasskeyListResponse,
  type PasskeyOptionsResponse,
  type PasskeyResponse,
  type SessionResponse,
} from "@muse/shared";
import type { AuthService } from "../../auth/service.js";
import type { CookieSecurePreference } from "../../config.js";
import {
  apiError,
  passkeyRpId,
  readValidatedBody,
  requestOrigin,
  shouldUseSecureCookie,
  type MuseAppEnv,
} from "../context.js";
import { registerNoStorePaths } from "../no-store.js";

export interface PublicPasskeyRouteDeps {
  auth: AuthService;
  cookieSecure: CookieSecurePreference;
  sessionMaxAgeSeconds: number;
}

export function registerPublicPasskeyRoutes(
  app: Hono<MuseAppEnv>,
  deps: PublicPasskeyRouteDeps,
): void {
  const { auth, cookieSecure, sessionMaxAgeSeconds } = deps;
  registerNoStorePaths(app, ["/api/auth/passkeys/*"]);

  app.get("/api/auth/passkeys/availability", (c) => {
    const body: PasskeyAvailabilityResponse = auth.passkeyAvailability();
    return c.json(body, 200);
  });

  app.post("/api/auth/passkeys/login/options", async (c) => {
    if (auth.isSetupRequired()) {
      return apiError(
        c,
        409,
        "SETUP_REQUIRED",
        "Owner setup must be completed before logging in",
      );
    }
    const rpID = passkeyRpId(c);
    const started = await auth.startPasskeyLogin(rpID);
    const body: PasskeyOptionsResponse = started;
    return c.json(body, 200);
  });

  app.post("/api/auth/passkeys/login/verify", async (c) => {
    if (auth.isSetupRequired()) {
      return apiError(
        c,
        409,
        "SETUP_REQUIRED",
        "Owner setup must be completed before logging in",
      );
    }
    const parsed = await readValidatedBody(
      c,
      passkeyLoginVerifyRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const bundle = await auth.verifyPasskeyLogin({
      flowId: parsed.data.flowId,
      response: parsed.data.response as never,
      origin: requestOrigin(c),
      rpID: passkeyRpId(c),
      userAgent: c.req.header("user-agent"),
    });
    setCookie(c, SESSION_COOKIE_NAME, bundle.token, {
      httpOnly: true,
      sameSite: "Lax",
      secure: shouldUseSecureCookie(c, cookieSecure),
      path: "/",
      maxAge: sessionMaxAgeSeconds,
    });
    const body: SessionResponse = {
      authenticated: true,
      owner: auth.toProfile(bundle.owner),
    };
    return c.json(body, 200);
  });
}

export interface AuthenticatedPasskeyRouteDeps {
  auth: AuthService;
}

export function registerAuthenticatedPasskeyRoutes(
  app: Hono<MuseAppEnv>,
  deps: AuthenticatedPasskeyRouteDeps,
): void {
  const { auth } = deps;
  registerNoStorePaths(app, ["/api/auth/passkeys", "/api/auth/passkeys/*"]);

  app.get("/api/auth/passkeys", (c) => {
    const body: PasskeyListResponse = { passkeys: auth.listPasskeys() };
    return c.json(body, 200);
  });

  app.post("/api/auth/passkeys/register/options", async (c) => {
    const started = await auth.startPasskeyRegistration(passkeyRpId(c));
    const body: PasskeyOptionsResponse = started;
    return c.json(body, 200);
  });

  app.post("/api/auth/passkeys/register/verify", async (c) => {
    const parsed = await readValidatedBody(
      c,
      passkeyRegisterVerifyRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const passkey = await auth.verifyPasskeyRegistration({
      flowId: parsed.data.flowId,
      response: parsed.data.response as never,
      origin: requestOrigin(c),
      rpID: passkeyRpId(c),
      ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
    });
    const body: PasskeyResponse = { passkey };
    return c.json(body, 201);
  });

  app.patch("/api/auth/passkeys/:passkeyId", async (c) => {
    const parsed = await readValidatedBody(c, passkeyRenameRequestSchema);
    if (!parsed.ok) return parsed.response;
    const body: PasskeyResponse = {
      passkey: auth.renamePasskey(c.req.param("passkeyId"), parsed.data.name),
    };
    return c.json(body, 200);
  });

  app.delete("/api/auth/passkeys/:passkeyId", (c) => {
    auth.deletePasskey(c.req.param("passkeyId"));
    return c.body(null, 204);
  });
}
