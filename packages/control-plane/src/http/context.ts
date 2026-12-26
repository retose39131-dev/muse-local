import type { Context } from "hono";
import type { z } from "zod";
import type { ApiErrorBody } from "@muse/shared";
import type { OwnerRecord } from "../auth/service.js";
import type { CookieSecurePreference } from "../config.js";

export type MuseAppEnv = {
  Variables: {
    owner: OwnerRecord;
  };
};

export type ApiErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 500 | 502 | 503;

export function errorBody(
  code: string,
  message: string,
  details?: unknown,
): ApiErrorBody {
  const error: ApiErrorBody["error"] = { code, message };
  if (details !== undefined) error.details = details;
  return { error };
}

export function apiError(
  c: Context,
  status: ApiErrorStatus,
  code: string,
  message: string,
  details?: unknown,
): Response {
  return c.json(errorBody(code, message, details), status);
}

export async function readValidatedBody<T>(
  c: Context,
  schema: z.ZodType<T>,
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return {
      ok: false,
      response: apiError(
        c,
        400,
        "INVALID_JSON",
        "Request body must be valid JSON",
      ),
    };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: apiError(
        c,
        400,
        "VALIDATION_ERROR",
        "Request validation failed",
        {
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

export async function readOptionalValidatedBody<T>(
  c: Context,
  schema: z.ZodType<T>,
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  let raw: unknown = {};
  const text = await c.req.text();
  if (text.trim().length > 0) {
    try {
      raw = JSON.parse(text);
    } catch {
      return {
        ok: false,
        response: apiError(
          c,
          400,
          "INVALID_JSON",
          "Request body must be valid JSON",
        ),
      };
    }
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: apiError(
        c,
        400,
        "VALIDATION_ERROR",
        "Request validation failed",
        {
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

export function shouldUseSecureCookie(
  c: Context,
  preference: CookieSecurePreference,
): boolean {
  if (preference !== "auto") return preference;
  const forwarded = c.req
    .header("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwarded === "https") return true;
  try {
    return new URL(c.req.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function requestOrigin(c: Context): string {
  let url: URL;
  try {
    url = new URL(c.req.url);
  } catch {
    url = new URL("http://localhost");
  }
  const forwardedProto = c.req
    .header("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  const forwardedHost = c.req
    .header("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const protocol = forwardedProto || url.protocol.replace(/:$/, "");
  const host = forwardedHost || c.req.header("host") || url.host;
  return `${protocol}://${host}`;
}

export function googleCallbackUri(c: Context): string {
  return `${requestOrigin(c)}/api/connectors/google/callback`;
}

export function passkeyRpId(c: Context): string {
  const origin = requestOrigin(c);
  try {
    return new URL(origin).hostname;
  } catch {
    return "localhost";
  }
}

export function parsePositiveMessageId(raw: string): number | null {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : null;
}
