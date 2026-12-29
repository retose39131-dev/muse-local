import type { Context, Hono } from "hono";
import {
  sandboxFileWriteRequestSchema,
  systemFileWriteRequestSchema,
  type SandboxFileContentResponse,
  type SystemFileContentResponse,
  type SystemFilesListResponse,
} from "@muse/shared";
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
  readValidatedBody,
  type MuseAppEnv,
} from "../context.js";

const SANDBOX_RPC_PASS_THROUGH_STATUSES = [
  400, 403, 404, 409, 413, 503,
] as const;

type SandboxRpcPassThroughStatus =
  (typeof SANDBOX_RPC_PASS_THROUGH_STATUSES)[number];

const ACTIVE_SANDBOX_CONTENT_MIME_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
]);

export interface SandboxFileRouteDeps {
  sandboxClient: SandboxClientLike;
  systemFiles: SystemFilesService;
}

export function mapSandboxRpcError(
  c: Context<MuseAppEnv>,
  error: SandboxRpcError,
): Response {
  const status = SANDBOX_RPC_PASS_THROUGH_STATUSES.includes(
    error.status as SandboxRpcPassThroughStatus,
  )
    ? (error.status as SandboxRpcPassThroughStatus)
    : 503;
  return apiError(c, status, error.code, error.message);
}

export function mapSandboxError(
  c: Context<MuseAppEnv>,
  error: unknown,
): Response {
  if (error instanceof SandboxRpcError) {
    return mapSandboxRpcError(c, error);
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
}

export function registerSandboxFileRoutes(
  app: Hono<MuseAppEnv>,
  deps: SandboxFileRouteDeps,
): void {
  const { sandboxClient, systemFiles } = deps;

  app.get("/api/sandbox/files", async (c) => {
    const dirPath = c.req.query("path")?.trim() || ".";
    if (!sandboxClient.isConfigured()) {
      return apiError(
        c,
        503,
        "SANDBOX_NOT_CONFIGURED",
        "Sandbox is not configured",
      );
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
      return apiError(
        c,
        503,
        "SANDBOX_NOT_CONFIGURED",
        "Sandbox is not configured",
      );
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
      return apiError(
        c,
        503,
        "SANDBOX_NOT_CONFIGURED",
        "Sandbox is not configured",
      );
    }
    try {
      const file = await readSandboxFileBytes(sandboxClient, filePath);
      const detected = detectFileKind(file.path, file.bytes);
      const fileName = file.path.replaceAll("\\", "/").split("/").pop() || "file";
      const headerSafeName = fileName.replace(/[^A-Za-z0-9._-]+/g, "_");
      const forceAttachment =
        ["1", "true"].includes((c.req.query("download") ?? "").toLowerCase()) ||
        ACTIVE_SANDBOX_CONTENT_MIME_TYPES.has(detected.mimeType);
      return c.body(new Uint8Array(file.bytes), 200, {
        "content-type": contentTypeForMime(detected.mimeType),
        "content-length": String(file.bytes.byteLength),
        "content-disposition": `${forceAttachment ? "attachment" : "inline"}; filename="${headerSafeName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        "x-content-type-options": "nosniff",
        "content-security-policy": "sandbox; default-src 'none'",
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
      return apiError(
        c,
        503,
        "SANDBOX_NOT_CONFIGURED",
        "Sandbox is not configured",
      );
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
      return apiError(
        c,
        503,
        "SANDBOX_NOT_CONFIGURED",
        "Sandbox is not configured",
      );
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
        return mapSandboxRpcError(c, error);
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
        return mapSandboxRpcError(c, error);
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
        return mapSandboxRpcError(c, error);
      }
      throw error;
    }
  });
}
