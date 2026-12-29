import type { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import {
  passkeyLoginVerifyRequestSchema,
  passkeyRegisterVerifyRequestSchema,
  passkeyRenameRequestSchema,
  loginRequestSchema,
  SERVICE_NAMES,
  setupRequestSchema,
  SESSION_COOKIE_NAME,
  type AuthStatusResponse,
  type PasskeyAvailabilityResponse,
  type PasskeyListResponse,
  type PasskeyOptionsResponse,
  type PasskeyResponse,
  type RevokeOtherSessionsResponse,
  type SessionListResponse,
  type SessionResponse,
} from "@muse/shared";
import { AlreadySetupError, type AuthService } from "../../auth/service.js";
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

export interface PublicAuthRouteDeps {
  version: string;
  auth: AuthService;
  cookieSecure: CookieSecurePreference;
  sessionMaxAgeSeconds: number;
}

export function registerPublicAuthRoutes(
  app: Hono<MuseAppEnv>,
  deps: PublicAuthRouteDeps,
): void {
  const { version, auth, cookieSecure, sessionMaxAgeSeconds } = deps;
  registerNoStorePaths(app, ["/api/auth/*"]);

  app.get("/api/health", (c) =>
    c.json(
      {
        status: "ok",
        service: SERVICE_NAMES.controlPlane,
        version,
      },
      200,
    ),
  );

  app.get("/api/auth/status", (c) => {
    c.header("Cache-Control", "no-store");
    const owner = auth.getOwner();
    const token = getCookie(c, SESSION_COOKIE_NAME);
    const session = owner ? auth.validateSession(token) : null;
    const body: AuthStatusResponse = {
      setupRequired: owner === undefined,
      authenticated: session !== null,
    };
    return c.json(body, 200);
  });

  app.post("/api/auth/setup", async (c) => {
    const userAgent = c.req.header("user-agent");
    if (!auth.isSetupRequired()) {
      return apiError(
        c,
        409,
        "ALREADY_SETUP",
        "Owner setup has already been completed",
      );
    }
    const parsed = await readValidatedBody(c, setupRequestSchema);
    if (!parsed.ok) return parsed.response;

    try {
      const bundle = auth.setupOwner(parsed.data.password, userAgent);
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
      return c.json(body, 201);
    } catch (error) {
      if (error instanceof AlreadySetupError) {
        return apiError(
          c,
          409,
          "ALREADY_SETUP",
          "Owner setup has already been completed",
        );
      }
      throw error;
    }
  });

  app.post("/api/auth/login", async (c) => {
    const userAgent = c.req.header("user-agent");
    if (auth.isSetupRequired()) {
      return apiError(
        c,
        409,
        "SETUP_REQUIRED",
        "Owner setup must be completed before logging in",
      );
    }
    const parsed = await readValidatedBody(c, loginRequestSchema);
    if (!parsed.ok) return parsed.response;

    const bundle = auth.login(parsed.data.password, userAgent);
    if (!bundle) {
      return apiError(
        c,
        401,
        "INVALID_CREDENTIALS",
        "Invalid Owner passphrase",
      );
    }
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

export interface AuthenticatedAuthRouteDeps {
  auth: AuthService;
  cookieSecure: CookieSecurePreference;
}

export function registerAuthenticatedAuthRoutes(
  app: Hono<MuseAppEnv>,
  deps: AuthenticatedAuthRouteDeps,
): void {
  const { auth, cookieSecure } = deps;
  app.post("/api/auth/logout", (c) => {
    const token = getCookie(c, SESSION_COOKIE_NAME);
    if (token) auth.revokeSession(token);
    deleteCookie(c, SESSION_COOKIE_NAME, {
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
      secure: shouldUseSecureCookie(c, cookieSecure),
    });
    return c.body(null, 204);
  });

  app.get("/api/auth/me", (c) => {
    c.header("Cache-Control", "no-store");
    const owner = c.get("owner");
    const body: SessionResponse = {
      authenticated: true,
      owner: auth.toProfile(owner),
    };
    return c.json(body, 200);
  });

  app.get("/api/auth/sessions", (c) => {
    c.header("Cache-Control", "no-store");
    const token = getCookie(c, SESSION_COOKIE_NAME);
    const body: SessionListResponse = { sessions: auth.listSessions(token) };
    return c.json(body, 200);
  });

  app.delete("/api/auth/sessions", (c) => {
    const token = getCookie(c, SESSION_COOKIE_NAME);
    if (!token) {
      return apiError(c, 401, "UNAUTHENTICATED", "Authentication required");
    }
    c.header("Cache-Control", "no-store");
    const body: RevokeOtherSessionsResponse = {
      revoked: auth.revokeOtherSessions(token),
    };
    return c.json(body, 200);
  });

  app.delete("/api/auth/sessions/:sessionId", (c) => {
    const sessionId = c.req.param("sessionId");
    const token = getCookie(c, SESSION_COOKIE_NAME);
    const revokingCurrent = auth.isCurrentSession(sessionId, token);
    const revoked = auth.revokeSessionById(sessionId);
    if (!revoked) {
      return apiError(c, 404, "SESSION_NOT_FOUND", "Session was not found");
    }
    if (revokingCurrent) {
      deleteCookie(c, SESSION_COOKIE_NAME, {
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
        secure: shouldUseSecureCookie(c, cookieSecure),
      });
    }
    return c.body(null, 204);
  });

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

export function registerAuthGuard(
  app: Hono<MuseAppEnv>,
  auth: AuthService,
): void {
  app.use("/api/*", async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE_NAME);
    const session = auth.validateSession(token);
    if (!session) {
      c.header("Cache-Control", "no-store");
      return apiError(c, 401, "UNAUTHENTICATED", "Authentication required");
    }
    c.set("owner", session.owner);
    await next();
  });
}
