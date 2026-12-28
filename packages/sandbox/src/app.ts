import path from "node:path";
import { Hono } from "hono";
import { SERVICE_NAMES, type SandboxHealthResponse } from "@muse/shared";
import {
  SandboxBrowser,
  defaultBrowserOptions,
  type SandboxBrowserOptions,
} from "./browser.js";
import { registerSandboxRpcRoute } from "./rpc-router.js";
import {
  SandboxWorkspace,
  type SandboxWorkspaceOptions,
} from "./workspace.js";

export const SANDBOX_VERSION = "0.1.0";

export {
  SandboxBrowser,
  SandboxBrowserError,
  defaultBrowserOptions,
  type SandboxBrowserOptions,
} from "./browser.js";
export {
  SandboxWorkspace,
  SandboxWorkspaceError,
  type SandboxOperationOptions,
  type SandboxResetOptions,
  type SandboxShellOptions,
  type SandboxWorkspaceOptions,
  type SandboxWriteOptions,
} from "./workspace.js";

export interface SandboxAppOptions {
  workspaceRoot?: string;
  artifactsRoot?: string;
  browserProfileRoot?: string;
  maxReadBytes?: number;
  maxWriteBytes?: number;
  maxOutputBytes?: number;
  maxArtifactBytes?: number;
  defaultCommandTimeoutMs?: number;
  maxCommandTimeoutMs?: number;
  browserProfileDir?: string;
  browserIdleTimeoutMs?: number;
  browserOptions?: Partial<SandboxBrowserOptions>;
}

export interface SandboxRuntime {
  app: Hono;
  browser: SandboxBrowser;
  close: () => Promise<void>;
}

function parseOptionalPositiveInt(
  raw: string | undefined,
  fallback: number,
): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function defaultWorkspaceRoot(): string {
  return path.resolve(
    process.env.MUSE_SANDBOX_WORKSPACE_ROOT?.trim() ||
      path.join(process.cwd(), "sandbox-workspace"),
  );
}

function defaultSiblingRoot(
  workspaceRoot: string,
  envName: string,
  sibling: string,
): string {
  const raw = process.env[envName]?.trim();
  return raw ? path.resolve(raw) : path.resolve(workspaceRoot, "..", sibling);
}

export function createSandboxRuntime(
  options: SandboxAppOptions = {},
): SandboxRuntime {
  const workspaceRoot = options.workspaceRoot ?? defaultWorkspaceRoot();
  const workspaceOptions: SandboxWorkspaceOptions = {
    root: workspaceRoot,
    artifactsRoot:
      options.artifactsRoot ??
      defaultSiblingRoot(
        workspaceRoot,
        "MUSE_SANDBOX_ARTIFACTS_ROOT",
        "artifacts",
      ),
    browserProfileRoot:
      options.browserProfileRoot ??
      defaultSiblingRoot(
        workspaceRoot,
        "MUSE_SANDBOX_BROWSER_PROFILE_ROOT",
        "browser-profile",
      ),
    maxReadBytes:
      options.maxReadBytes ??
      parseOptionalPositiveInt(
        process.env.MUSE_SANDBOX_MAX_READ_BYTES,
        256 * 1024,
      ),
    maxWriteBytes:
      options.maxWriteBytes ??
      parseOptionalPositiveInt(
        process.env.MUSE_SANDBOX_MAX_WRITE_BYTES,
        1024 * 1024,
      ),
    maxOutputBytes:
      options.maxOutputBytes ??
      parseOptionalPositiveInt(
        process.env.MUSE_SANDBOX_MAX_OUTPUT_BYTES,
        64 * 1024,
      ),
    maxArtifactBytes:
      options.maxArtifactBytes ??
      parseOptionalPositiveInt(
        process.env.MUSE_SANDBOX_MAX_ARTIFACT_BYTES,
        25 * 1024 * 1024,
      ),
    defaultCommandTimeoutMs:
      options.defaultCommandTimeoutMs ??
      parseOptionalPositiveInt(
        process.env.MUSE_SANDBOX_COMMAND_TIMEOUT_MS,
        10_000,
      ),
    maxCommandTimeoutMs:
      options.maxCommandTimeoutMs ??
      parseOptionalPositiveInt(
        process.env.MUSE_SANDBOX_MAX_COMMAND_TIMEOUT_MS,
        30_000,
      ),
  };
  const workspace = new SandboxWorkspace(workspaceOptions);
  const browser = new SandboxBrowser({
    ...defaultBrowserOptions(workspaceOptions.root, options.browserProfileDir),
    ...(options.browserIdleTimeoutMs !== undefined
      ? { idleTimeoutMs: options.browserIdleTimeoutMs }
      : {}),
    ...options.browserOptions,
  });
  const app = new Hono();

  app.get("/health", (c) => {
    const body: SandboxHealthResponse = {
      status: "ok",
      service: SERVICE_NAMES.sandbox,
      version: SANDBOX_VERSION,
    };
    return c.json(body, 200);
  });

  registerSandboxRpcRoute(app, { workspace, browser });

  app.notFound((c) =>
    c.json(
      { error: { code: "NOT_FOUND", message: "Sandbox route not found" } },
      404,
    ),
  );

  app.onError((error, c) => {
    console.error("[muse-sandbox] unhandled request error", error);
    return c.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Sandbox request failed",
        },
      },
      500,
    );
  });

  return {
    app,
    browser,
    close: async () => {
      await browser.close();
    },
  };
}

export function createSandboxApp(options: SandboxAppOptions = {}): Hono {
  return createSandboxRuntime(options).app;
}
