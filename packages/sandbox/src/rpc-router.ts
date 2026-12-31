import type { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  sandboxRpcRequestSchema,
  type SandboxRpcRequest,
  type SandboxRpcResponse,
  type SandboxRpcResult,
} from "@muse/shared";
import { SandboxBrowserError, type SandboxBrowser } from "./browser.js";
import { SandboxWorkspaceError, type SandboxWorkspace } from "./workspace.js";

export interface SandboxRpcDeps {
  workspace: SandboxWorkspace;
  browser: SandboxBrowser;
}

export interface SandboxRpcErrorResult {
  status: ContentfulStatusCode;
  body: SandboxRpcResponse;
}

export async function dispatchSandboxRpc(
  request: SandboxRpcRequest,
  deps: SandboxRpcDeps,
): Promise<SandboxRpcResult> {
  const { workspace, browser } = deps;
  switch (request.method) {
    case "fs.read":
      return workspace.readFile(request.path);
    case "fs.readRaw":
      return workspace.readFileRaw(request.path);
    case "fs.write":
      return workspace.writeFile(
        request.path,
        request.content,
        request.encoding ? { encoding: request.encoding } : {},
      );
    case "fs.edit":
      return workspace.editFile(request.path, {
        target: request.target,
        replacement: request.replacement,
        ...(request.replaceAll !== undefined
          ? { replaceAll: request.replaceAll }
          : {}),
      });
    case "fs.delete":
      return workspace.deleteFile(request.path);
    case "fs.move":
      return workspace.moveFile(request.from, request.to);
    case "fs.glob":
      return workspace.glob(request.pattern, request.path);
    case "fs.list":
      return workspace.listDirectory(request.path);
    case "shell.exec":
      return workspace.runShell(request.command, {
        timeoutMs: request.timeoutMs,
        ...(request.proxyAuth ? { proxyAuth: request.proxyAuth } : {}),
      });
    case "browser.navigate":
      return browser.navigate({
        runId: request.runId,
        url: request.url,
        ...(request.waitUntil !== undefined
          ? { waitUntil: request.waitUntil }
          : {}),
        ...(request.timeoutMs !== undefined
          ? { timeoutMs: request.timeoutMs }
          : {}),
      });
    case "browser.read":
      return browser.read(request.runId);
    case "browser.snapshot":
      return browser.snapshot(request.runId);
    case "browser.click":
      return browser.click({
        runId: request.runId,
        ...(request.selector !== undefined
          ? { selector: request.selector }
          : {}),
        ...(request.ref !== undefined ? { ref: request.ref } : {}),
        ...(request.timeoutMs !== undefined
          ? { timeoutMs: request.timeoutMs }
          : {}),
      });
    case "browser.fill":
      return browser.fill({
        runId: request.runId,
        ...(request.selector !== undefined
          ? { selector: request.selector }
          : {}),
        ...(request.ref !== undefined ? { ref: request.ref } : {}),
        value: request.value,
        ...(request.submit !== undefined ? { submit: request.submit } : {}),
        ...(request.timeoutMs !== undefined
          ? { timeoutMs: request.timeoutMs }
          : {}),
      });
    case "browser.scroll":
      return browser.scroll({
        runId: request.runId,
        ...(request.deltaX !== undefined ? { deltaX: request.deltaX } : {}),
        ...(request.deltaY !== undefined ? { deltaY: request.deltaY } : {}),
        ...(request.selector !== undefined
          ? { selector: request.selector }
          : {}),
        ...(request.timeoutMs !== undefined
          ? { timeoutMs: request.timeoutMs }
          : {}),
      });
    case "browser.back":
      return browser.back({
        runId: request.runId,
        ...(request.timeoutMs !== undefined
          ? { timeoutMs: request.timeoutMs }
          : {}),
      });
    case "browser.tabs":
      return browser.tabs({
        runId: request.runId,
        action: request.action,
        ...(request.targetRunId !== undefined
          ? { targetRunId: request.targetRunId }
          : {}),
      });
    case "browser.wait":
      return browser.wait({
        runId: request.runId,
        ...(request.ms !== undefined ? { ms: request.ms } : {}),
        ...(request.selector !== undefined
          ? { selector: request.selector }
          : {}),
        ...(request.timeoutMs !== undefined
          ? { timeoutMs: request.timeoutMs }
          : {}),
      });
    case "browser.keyboard":
      return browser.keyboard({
        runId: request.runId,
        ...(request.key !== undefined ? { key: request.key } : {}),
        ...(request.text !== undefined ? { text: request.text } : {}),
        ...(request.selector !== undefined
          ? { selector: request.selector }
          : {}),
        ...(request.timeoutMs !== undefined
          ? { timeoutMs: request.timeoutMs }
          : {}),
      });
    case "browser.thumbnail":
      return browser.thumbnail({
        ...(request.runId !== undefined ? { runId: request.runId } : {}),
      });
    case "browser.clearCookies":
      return browser.clearCookies();
    case "browser.screenshot":
      return browser.screenshot({
        runId: request.runId,
        ...(request.path !== undefined ? { path: request.path } : {}),
      });
    case "browser.state":
      return browser.state();
    case "browser.closeTab":
      return browser.closeTab(request.runId);
    case "browser.takeover.lock":
      return browser.lockTakeover();
    case "browser.takeover.release":
      return browser.releaseTakeover();
    case "browser.download":
      return browser.download({
        ...(request.runId !== undefined ? { runId: request.runId } : {}),
        ...(request.ref !== undefined ? { ref: request.ref } : {}),
        ...(request.selector !== undefined
          ? { selector: request.selector }
          : {}),
        ...(request.url !== undefined ? { url: request.url } : {}),
        ...(request.savePath !== undefined
          ? { savePath: request.savePath }
          : {}),
        ...(request.timeoutMs !== undefined
          ? { timeoutMs: request.timeoutMs }
          : {}),
      });
    case "browser.upload":
      return browser.upload({
        ...(request.runId !== undefined ? { runId: request.runId } : {}),
        ...(request.ref !== undefined ? { ref: request.ref } : {}),
        ...(request.selector !== undefined
          ? { selector: request.selector }
          : {}),
        paths: request.paths,
        ...(request.timeoutMs !== undefined
          ? { timeoutMs: request.timeoutMs }
          : {}),
      });
    case "artifact.publish":
      return workspace.publishArtifact(request.artifactId, request.path);
    case "artifact.read":
      return workspace.readArtifact(request.artifactId);
    case "artifact.delete":
      return workspace.deleteArtifact(request.artifactId);
    case "workspace.reset": {
      if (request.clearBrowserProfile) {
        const browserState = await browser.state();
        if (browserState.available) {
          await browser.closeContext();
        }
      }
      return workspace.resetWorkspace({
        clearBrowserProfile: request.clearBrowserProfile,
      });
    }
  }
}

export function mapSandboxRpcError(error: unknown): SandboxRpcErrorResult {
  if (
    error instanceof SandboxWorkspaceError ||
    error instanceof SandboxBrowserError
  ) {
    return {
      status: error.status as ContentfulStatusCode,
      body: {
        ok: false,
        error: { code: error.code, message: error.message },
      },
    };
  }
  console.error("[muse-sandbox] RPC failure", error);
  return {
    status: 500,
    body: {
      ok: false,
      error: { code: "INTERNAL_ERROR", message: "Sandbox RPC failed" },
    },
  };
}

export function registerSandboxRpcRoute(
  app: Hono,
  deps: SandboxRpcDeps,
): void {
  app.post("/rpc", async (c) => {
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      const body: SandboxRpcResponse = {
        ok: false,
        error: {
          code: "INVALID_REQUEST",
          message: "Request body must be valid JSON",
        },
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
      const result = await dispatchSandboxRpc(parsed.data, deps);
      const body: SandboxRpcResponse = { ok: true, result };
      return c.json(body, 200);
    } catch (error) {
      const mapped = mapSandboxRpcError(error);
      return c.json(mapped.body, mapped.status);
    }
  });
}
