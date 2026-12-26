import type { Context, Hono } from "hono";
import {
  browserReleaseRequestSchema,
  browserTakeoverRequestSchema,
  sandboxFileWriteRequestSchema,
  sandboxResetRequestSchema,
  systemFileWriteRequestSchema,
  type BrowserClearCookiesResponse,
  type BrowserReleaseResponse,
  type BrowserStateResponse,
  type BrowserTakeoverResponse,
  type SandboxFileContentResponse,
  type SandboxResetResponse,
  type SystemFileContentResponse,
  type SystemFilesListResponse,
} from "@muse/shared";
import type { BrowserSessionService } from "../../browser/service.js";
import type { ChatOrchestrator } from "../../chat/orchestrator.js";
import { AppError } from "../../errors.js";
import {
  contentTypeForMime,
  detectFileKind,
  readSandboxFileBytes,
} from "../../sandbox/files.js";
import {
  SandboxRpcError,
  type SandboxClientLike,
} from "../../sandbox/client.js";
import type { SystemFilesService } from "../../system-files/service.js";
import {
  apiError,
  readOptionalValidatedBody,
  readValidatedBody,
  type MuseAppEnv,
} from "../context.js";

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

  const mapSandboxError = (
    c: Context<MuseAppEnv>,
    error: unknown,
  ): Response => {
    if (error instanceof SandboxRpcError) {
      const status = ([400, 403, 404, 409, 413, 503] as const).includes(
        error.status as 400 | 403 | 404 | 409 | 413 | 503,
      )
        ? (error.status as 400 | 403 | 404 | 409 | 413 | 503)
        : 503;
      return apiError(c, status, error.code, error.message);
    }
    if (error instanceof AppError) {
      const status = ([400, 403, 404] as const).includes(
        error.status as 400 | 403 | 404,
      )
        ? (error.status as 400 | 403 | 404)
        : 400;
      return apiError(c, status, error.code, error.message);
    }
    return apiError(c, 503, "SANDBOX_ERROR", "Sandbox workspace is unavailable");
  };

  app.get("/api/sandbox/files", async (c) => {
    const dirPath = c.req.query("path")?.trim() || ".";
    if (!sandboxClient.isConfigured()) {
      return apiError(c, 503, "SANDBOX_NOT_CONFIGURED", "Sandbox is not configured");
    }
    try {
      const result = await sandboxClient.listDirectory(dirPath);
      return c.json(result, 200);
    } catch (error) {
      return mapSandboxError(c, error);
    }
  });

  app.get("/api/sandbox/files/content", async (c) => {
    const filePath = c.req.query("path")?.trim() || "";
    if (!filePath) {
      return apiError(c, 400, "VALIDATION_ERROR", "Path is required");
    }
    if (!sandboxClient.isConfigured()) {
      return apiError(c, 503, "SANDBOX_NOT_CONFIGURED", "Sandbox is not configured");
    }
    try {
      const file = await readSandboxFileBytes(sandboxClient, filePath);
      const detected = detectFileKind(file.path, file.bytes);
      const body: SandboxFileContentResponse = {
        path: file.path,
        isBinary: detected.isBinary,
        mimeType: detected.mimeType,
        size: file.size,
        truncated: file.truncated,
        ...(detected.isBinary
          ? {}
          : { content: file.bytes.toString("utf8") }),
      };
      return c.json(body, 200);
    } catch (error) {
      return mapSandboxError(c, error);
    }
  });

  app.get("/api/sandbox/files/raw", async (c) => {
    const filePath = c.req.query("path")?.trim() || "";
    if (!filePath) {
      return apiError(c, 400, "VALIDATION_ERROR", "Path is required");
    }
    if (!sandboxClient.isConfigured()) {
      return apiError(c, 503, "SANDBOX_NOT_CONFIGURED", "Sandbox is not configured");
    }
    try {
      const file = await readSandboxFileBytes(sandboxClient, filePath);
      const detected = detectFileKind(file.path, file.bytes);
      const fileName = file.path.split("/").pop() || "file";
      const headerSafeName = fileName.replace(/[^A-Za-z0-9._-]+/g, "_");
      const download = ["1", "true"].includes(
        (c.req.query("download") ?? "").toLowerCase(),
      );
      return c.body(new Uint8Array(file.bytes), 200, {
        "content-type": contentTypeForMime(detected.mimeType),
        "content-length": String(file.bytes.byteLength),
        "content-disposition": `${download ? "attachment" : "inline"}; filename="${headerSafeName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        "cache-control": "no-store",
      });
    } catch (error) {
      return mapSandboxError(c, error);
    }
  });

  app.put("/api/sandbox/files/content", async (c) => {
    const parsed = await readValidatedBody(c, sandboxFileWriteRequestSchema);
    if (!parsed.ok) return parsed.response;
    if (!sandboxClient.isConfigured()) {
      return apiError(c, 503, "SANDBOX_NOT_CONFIGURED", "Sandbox is not configured");
    }
    try {
      const result = await sandboxClient.writeFile(
        parsed.data.path,
        parsed.data.content,
      );
      return c.json(result, 200);
    } catch (error) {
      return mapSandboxError(c, error);
    }
  });

  app.delete("/api/sandbox/files", async (c) => {
    const filePath = c.req.query("path")?.trim() || "";
    if (!filePath) {
      return apiError(c, 400, "VALIDATION_ERROR", "Path is required");
    }
    if (!sandboxClient.isConfigured()) {
      return apiError(c, 503, "SANDBOX_NOT_CONFIGURED", "Sandbox is not configured");
    }
    if (!sandboxClient.deleteFile) {
      return apiError(
        c,
        503,
        "SANDBOX_DELETE_UNSUPPORTED",
        "Sandbox does not support deleting files",
      );
    }
    try {
      await sandboxClient.deleteFile(filePath);
      return c.body(null, 204);
    } catch (error) {
      return mapSandboxError(c, error);
    }
  });

  app.get("/api/system-files", async (c) => {
    try {
      const body: SystemFilesListResponse = await systemFiles.list();
      return c.json(body, 200);
    } catch (error) {
      if (error instanceof SandboxRpcError) {
        return mapSandboxError(c, error);
      }
      throw error;
    }
  });

  app.get("/api/system-files/content", async (c) => {
    const filePath = c.req.query("path")?.trim() || "";
    if (!filePath) {
      return apiError(c, 400, "VALIDATION_ERROR", "Path is required");
    }
    try {
      const body: SystemFileContentResponse =
        await systemFiles.getContent(filePath);
      return c.json(body, 200);
    } catch (error) {
      if (error instanceof SandboxRpcError) {
        return mapSandboxError(c, error);
      }
      throw error;
    }
  });

  app.put("/api/system-files/content", async (c) => {
    const parsed = await readValidatedBody(c, systemFileWriteRequestSchema);
    if (!parsed.ok) return parsed.response;
    try {
      const body: SystemFileContentResponse = await systemFiles.saveContent(
        parsed.data.path,
        parsed.data.content,
      );
      return c.json(body, 200);
    } catch (error) {
      if (error instanceof SandboxRpcError) {
        return mapSandboxError(c, error);
      }
      throw error;
    }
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
        const status = ([400, 403, 404, 409, 413, 503] as const).includes(
          error.status as 400 | 403 | 404 | 409 | 413 | 503,
        )
          ? (error.status as 400 | 403 | 404 | 409 | 413 | 503)
          : 503;
        return apiError(c, status, error.code, error.message);
      }
      throw error;
    }
  });

  app.get("/api/browser/state", async (c) => {
    const browser = await browserSession.getState();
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
      return apiError(
        c,
        503,
        "BROWSER_UNAVAILABLE",
        "Sandbox browser control is not available",
      );
    }
    const runId = c.req.query("runId") || undefined;
    try {
      const thumbnail = await browserSession.thumbnail(runId);
      const bytes = Buffer.from(thumbnail.base64, "base64");
      return new Response(new Uint8Array(bytes), {
        status: 200,
        headers: {
          "content-type": thumbnail.mimeType,
          "cache-control": "no-store",
          "x-browser-url": thumbnail.url,
        },
      });
    } catch (error) {
      return apiError(
        c,
        404,
        "BROWSER_THUMBNAIL_UNAVAILABLE",
        error instanceof Error ? error.message : String(error),
      );
    }
  });
}
