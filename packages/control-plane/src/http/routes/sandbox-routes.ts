import type { Hono } from "hono";
import {
  browserReleaseRequestSchema,
  browserTakeoverRequestSchema,
  sandboxResetRequestSchema,
  type BrowserClearCookiesResponse,
  type BrowserReleaseResponse,
  type BrowserStateResponse,
  type BrowserTakeoverResponse,
  type SandboxResetResponse,
} from "@muse/shared";
import type { BrowserSessionService } from "../../browser/service.js";
import type { ChatOrchestrator } from "../../chat/orchestrator.js";
import { SandboxRpcError, type SandboxClientLike } from "../../sandbox/client.js";
import type { SystemFilesService } from "../../system-files/service.js";
import { buildSafeDownloadHeaders, sanitizeHttpHeaderValue } from "../content-headers.js";
import { apiError, readOptionalValidatedBody, type MuseAppEnv } from "../context.js";
import { registerNoStorePaths } from "../no-store.js";
import { mapSandboxRpcError, registerSandboxFileRoutes } from "./sandbox-file-routes.js";

export interface SandboxRouteDeps {
  sandboxClient: SandboxClientLike;
  systemFiles: SystemFilesService;
  browserSession: BrowserSessionService;
  chat: ChatOrchestrator;
}

export function registerSandboxRoutes(
  app: Hono<MuseAppEnv>,
  deps: SandboxRouteDeps,
): void {
  const { sandboxClient, systemFiles, browserSession, chat } = deps;
  registerNoStorePaths(app, ["/api/sandbox/*", "/api/browser/*"]);
  registerSandboxFileRoutes(app, { sandboxClient, systemFiles });
  app.get("/api/sandbox/health", async (c) => {
    if (!sandboxClient.isConfigured()) {
      return c.json({ status: "not_configured" as const }, 503);
    }
    const outcome = await sandboxClient.health();
    if (!outcome.ok) {
      return c.json(
        { status: "unreachable" as const, detail: outcome.detail },
        503,
      );
    }
    return c.json(
      {
        status: "ok" as const,
        service: outcome.health.service,
        version: outcome.health.version,
        latencyMs: outcome.latencyMs,
      },
      200,
    );
  });

  app.post("/api/sandbox/reset", async (c) => {
    const parsed = await readOptionalValidatedBody(
      c,
      sandboxResetRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    try {
      const result = await sandboxClient.resetWorkspace({
        clearBrowserProfile: parsed.data.clearBrowserProfile,
      });
      const body: SandboxResetResponse = {
        cleared: true,
        browserProfileCleared: result.browserProfileCleared,
        artifactsPreserved: true,
      };
      return c.json(body, 200);
    } catch (error) {
      if (error instanceof SandboxRpcError) {
        return mapSandboxRpcError(c, error);
      }
      throw error;
    }
  });

  app.get("/api/browser/state", async (c) => {
    const browser = await browserSession.getState(c.req.query("threadId")?.trim() || undefined);
    const body: BrowserStateResponse = { browser };
    return c.json(body, 200);
  });

  app.post("/api/browser/takeover", async (c) => {
    const parsed = await readOptionalValidatedBody(
      c,
      browserTakeoverRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: BrowserTakeoverResponse = await chat.startBrowserTakeover(
      parsed.data,
    );
    return c.json(body, 200);
  });

  app.post("/api/browser/release", async (c) => {
    const parsed = await readOptionalValidatedBody(
      c,
      browserReleaseRequestSchema,
    );
    if (!parsed.ok) return parsed.response;
    const body: BrowserReleaseResponse = await chat.endBrowserTakeover(
      parsed.data,
    );
    return c.json(body, 200);
  });

  app.post("/api/browser/clear-cookies", async (c) => {
    if (typeof sandboxClient.browserClearCookies !== "function") {
      return apiError(
        c,
        503,
        "BROWSER_UNAVAILABLE",
        "Sandbox browser control is not available",
      );
    }
    try {
      await browserSession.clearCookies();
      const body: BrowserClearCookiesResponse = { cleared: true };
      return c.json(body, 200);
    } catch (error) {
      return apiError(
        c,
        502,
        "BROWSER_CLEAR_FAILED",
        error instanceof Error ? error.message : String(error),
      );
    }
  });

  app.get("/api/browser/thumbnail", async (c) => {
    if (typeof sandboxClient.browserThumbnail !== "function") {
      return apiError(c, 503, "BROWSER_UNAVAILABLE", "Sandbox browser control is not available");
    }
    const rawRunId = c.req.query("runId");
    const runId = rawRunId === undefined ? undefined : rawRunId.trim();
    if (rawRunId !== undefined && !runId) {
      return apiError(c, 400, "VALIDATION_ERROR", "runId must not be empty");
    }
    try {
      const thumbnail = await browserSession.thumbnail(runId);
      const bytes = Buffer.from(thumbnail.base64, "base64");
      return c.body(new Uint8Array(bytes), 200, {
        ...buildSafeDownloadHeaders({
          fileName: "browser-thumbnail",
          mimeType: thumbnail.mimeType,
          byteLength: bytes.byteLength,
        }),
        "x-browser-url": sanitizeHttpHeaderValue(thumbnail.url),
      });
    } catch (error) {
      return apiError(c, 404, "BROWSER_THUMBNAIL_UNAVAILABLE", error instanceof Error ? error.message : String(error));
    }
  });
}
