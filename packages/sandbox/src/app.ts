import path from "node:path";
import { Hono } from "hono";
import {
  sandboxRpcRequestSchema,
  SERVICE_NAMES,
  type SandboxHealthResponse,
  type SandboxRpcResponse,
} from "@muse/shared";
import {
  SandboxBrowser,
  SandboxBrowserError,
  defaultBrowserOptions,
  type SandboxBrowserOptions,
} from "./browser.js";
import {
  SandboxWorkspace,
  SandboxWorkspaceError,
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
      defaultSiblingRoot(workspaceRoot, "MUSE_SANDBOX_ARTIFACTS_ROOT", "artifacts"),
    browserProfileRoot:
      options.browserProfileRoot ??
      defaultSiblingRoot(
        workspaceRoot,
        "MUSE_SANDBOX_BROWSER_PROFILE_ROOT",
        "browser-profile",
      ),
    maxReadBytes:
      options.maxReadBytes ??
      parseOptionalPositiveInt(process.env.MUSE_SANDBOX_MAX_READ_BYTES, 256 * 1024),
    maxWriteBytes:
      options.maxWriteBytes ??
      parseOptionalPositiveInt(process.env.MUSE_SANDBOX_MAX_WRITE_BYTES, 1024 * 1024),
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

  app.post("/rpc", async (c) => {
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      const body: SandboxRpcResponse = {
        ok: false,
        error: { code: "INVALID_REQUEST", message: "Request body must be valid JSON" },
      };
      return c.json(body, 400);
    }
    const parsed = sandboxRpcRequestSchema.safeParse(raw);
    if (!parsed.success) {
      const body: SandboxRpcResponse = {
        ok: false,
        error: {
          code: "INVALID_REQUEST",
          message:
            parsed.error.issues[0]?.message ?? "Invalid Sandbox RPC request",
        },
      };
      return c.json(body, 400);
    }

    try {
      let result;
      switch (parsed.data.method) {
        case "fs.read":
          result = await workspace.readFile(parsed.data.path);
          break;
        case "fs.readRaw":
          result = await workspace.readFileRaw(parsed.data.path);
          break;
        case "fs.write":
          result = await workspace.writeFile(
            parsed.data.path,
            parsed.data.content,
            parsed.data.encoding ? { encoding: parsed.data.encoding } : {},
          );
          break;
        case "fs.delete":
          result = await workspace.deleteFile(parsed.data.path);
          break;
        case "fs.move":
          result = await workspace.moveFile(parsed.data.from, parsed.data.to);
          break;
        case "fs.glob":
          result = await workspace.glob(parsed.data.pattern, parsed.data.path);
          break;
        case "fs.list":
          result = await workspace.listDirectory(parsed.data.path);
          break;
        case "shell.exec":
          result = await workspace.runShell(parsed.data.command, {
            timeoutMs: parsed.data.timeoutMs,
            ...(parsed.data.proxyAuth
              ? { proxyAuth: parsed.data.proxyAuth }
              : {}),
          });
          break;
        case "browser.navigate":
          result = await browser.navigate({
            runId: parsed.data.runId,
            url: parsed.data.url,
            ...(parsed.data.waitUntil !== undefined
              ? { waitUntil: parsed.data.waitUntil }
              : {}),
            ...(parsed.data.timeoutMs !== undefined
              ? { timeoutMs: parsed.data.timeoutMs }
              : {}),
          });
          break;
        case "browser.read":
          result = await browser.read(parsed.data.runId);
          break;
        case "browser.snapshot":
          result = await browser.snapshot(parsed.data.runId);
          break;
        case "browser.click":
          result = await browser.click({
            runId: parsed.data.runId,
            ...(parsed.data.selector !== undefined
              ? { selector: parsed.data.selector }
              : {}),
            ...(parsed.data.ref !== undefined ? { ref: parsed.data.ref } : {}),
            ...(parsed.data.timeoutMs !== undefined
              ? { timeoutMs: parsed.data.timeoutMs }
              : {}),
          });
          break;
        case "browser.fill":
          result = await browser.fill({
            runId: parsed.data.runId,
            ...(parsed.data.selector !== undefined
              ? { selector: parsed.data.selector }
              : {}),
            ...(parsed.data.ref !== undefined ? { ref: parsed.data.ref } : {}),
            value: parsed.data.value,
            ...(parsed.data.submit !== undefined
              ? { submit: parsed.data.submit }
              : {}),
            ...(parsed.data.timeoutMs !== undefined
              ? { timeoutMs: parsed.data.timeoutMs }
              : {}),
          });
          break;
        case "browser.scroll":
          result = await browser.scroll({
            runId: parsed.data.runId,
            ...(parsed.data.deltaX !== undefined
              ? { deltaX: parsed.data.deltaX }
              : {}),
            ...(parsed.data.deltaY !== undefined
              ? { deltaY: parsed.data.deltaY }
              : {}),
            ...(parsed.data.selector !== undefined
              ? { selector: parsed.data.selector }
              : {}),
            ...(parsed.data.timeoutMs !== undefined
              ? { timeoutMs: parsed.data.timeoutMs }
              : {}),
          });
          break;
        case "browser.back":
          result = await browser.back({
            runId: parsed.data.runId,
            ...(parsed.data.timeoutMs !== undefined
              ? { timeoutMs: parsed.data.timeoutMs }
              : {}),
          });
          break;
        case "browser.tabs":
          result = await browser.tabs({
            runId: parsed.data.runId,
            action: parsed.data.action,
            ...(parsed.data.targetRunId !== undefined
              ? { targetRunId: parsed.data.targetRunId }
              : {}),
          });
          break;
        case "browser.wait":
          result = await browser.wait({
            runId: parsed.data.runId,
            ...(parsed.data.ms !== undefined ? { ms: parsed.data.ms } : {}),
            ...(parsed.data.selector !== undefined
              ? { selector: parsed.data.selector }
              : {}),
            ...(parsed.data.timeoutMs !== undefined
              ? { timeoutMs: parsed.data.timeoutMs }
              : {}),
          });
          break;
        case "browser.keyboard":
          result = await browser.keyboard({
            runId: parsed.data.runId,
            ...(parsed.data.key !== undefined ? { key: parsed.data.key } : {}),
            ...(parsed.data.text !== undefined ? { text: parsed.data.text } : {}),
            ...(parsed.data.selector !== undefined
              ? { selector: parsed.data.selector }
              : {}),
            ...(parsed.data.timeoutMs !== undefined
              ? { timeoutMs: parsed.data.timeoutMs }
              : {}),
          });
          break;
        case "browser.thumbnail":
          result = await browser.thumbnail({
            ...(parsed.data.runId !== undefined
              ? { runId: parsed.data.runId }
              : {}),
          });
          break;
        case "browser.clearCookies":
          result = await browser.clearCookies();
          break;
        case "browser.screenshot":
          result = await browser.screenshot({
            runId: parsed.data.runId,
            ...(parsed.data.path !== undefined
              ? { path: parsed.data.path }
              : {}),
          });
          break;
        case "browser.state":
          result = await browser.state();
          break;
        case "browser.closeTab":
          result = await browser.closeTab(parsed.data.runId);
          break;
        case "browser.takeover.lock":
          result = await browser.lockTakeover();
          break;
        case "browser.takeover.release":
          result = await browser.releaseTakeover();
          break;
        case "artifact.publish":
          result = await workspace.publishArtifact(
            parsed.data.artifactId,
            parsed.data.path,
          );
          break;
        case "artifact.read":
          result = await workspace.readArtifact(parsed.data.artifactId);
          break;
        case "artifact.delete":
          result = await workspace.deleteArtifact(parsed.data.artifactId);
          break;
        case "workspace.reset": {
          if (parsed.data.clearBrowserProfile) {
            const browserState = await browser.state();
            if (browserState.available) {
              await browser.closeContext();
            }
          }
          result = await workspace.resetWorkspace({
            clearBrowserProfile: parsed.data.clearBrowserProfile,
          });
          break;
        }
      }
      const body: SandboxRpcResponse = { ok: true, result };
      return c.json(body, 200);
    } catch (error) {
      if (
        error instanceof SandboxWorkspaceError ||
        error instanceof SandboxBrowserError
      ) {
        const body: SandboxRpcResponse = {
          ok: false,
          error: { code: error.code, message: error.message },
        };
        return c.json(body, error.status as 400);
      }
      console.error("[muse-sandbox] RPC failure", error);
      const body: SandboxRpcResponse = {
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "Sandbox RPC failed" },
      };
      return c.json(body, 500);
    }
  });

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
