import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import {
  browserRefSchema,
  SANDBOX_RPC_METHODS,
  sandboxFileWriteRequestSchema,
  sandboxResetRequestSchema,
  sandboxRpcFailureSchema,
  sandboxRpcRequestSchema,
} from "@muse/shared";
import type { BrowserSessionService } from "../src/browser/service.js";
import type { ChatOrchestrator } from "../src/chat/orchestrator.js";
import { AppError } from "../src/errors.js";
import type { MuseAppEnv } from "../src/http/context.js";
import { registerSandboxRoutes } from "../src/http/routes/sandbox-routes.js";
import {
  SandboxRpcError,
  type SandboxClientLike,
} from "../src/sandbox/client.js";
import type { SystemFilesService } from "../src/system-files/service.js";
import type { SentinelService } from "../src/sentinel/service.js";
import { SearchProviderError } from "../src/web/providers.js";
import type { SearchSettingsService } from "../src/web/search-settings.js";
import {
  createWebAgentTools,
  WEB_TOOL_NAMES,
} from "../src/web/tools.js";
import {
  buildServerRequestResponse,
  createAbortError,
  isAbortError,
  isJsonRpcRequest,
  isJsonRpcResponse,
  MCP_CLIENT_INFO,
  MCP_PROTOCOL_VERSION,
  McpProtocolError,
  McpTransportError,
  normalizeJsonRpcMessage,
  parseJsonRpcMessage,
  parseSseEventBlock,
  readSseEvents,
  RequestTracker,
  splitSseBuffer,
  unwrapJsonRpcResponse,
  type JsonRpcMessage,
  type JsonRpcRequestMessage,
} from "../src/connectors/mcp/protocol.js";
import {
  backArgsSchema,
  BROWSER_TOOL_DEFINITIONS,
  BROWSER_TOOL_NAMES,
  BROWSER_TOOL_NAMES_LIST,
  clickArgsSchema,
  fillArgsSchema,
  fillCredentialArgsSchema,
  keyboardArgsSchema,
  listCredentialsArgsSchema,
  navigateArgsSchema,
  readArgsSchema,
  screenshotArgsSchema,
  scrollArgsSchema,
  snapshotArgsSchema,
  tabsArgsSchema,
  waitArgsSchema,
} from "../src/sandbox/browser-tool-schemas.js";

describe("Ticket 03 v19 browser-tool-schemas facade", () => {
  it("aligns all 13 browser tool names, list entries, and LLM definitions without duplicates", () => {
    const expectedNames = [
      "browser_navigate",
      "browser_read",
      "browser_snapshot",
      "browser_click",
      "browser_fill",
      "browser_scroll",
      "browser_back",
      "browser_tabs",
      "browser_wait",
      "browser_keyboard",
      "browser_list_credentials",
      "browser_fill_credential",
      "browser_screenshot",
      "browser_download",
      "browser_upload",
    ];
    expect(Object.values(BROWSER_TOOL_NAMES).sort()).toEqual(
      [...expectedNames].sort(),
    );
    expect([...BROWSER_TOOL_NAMES_LIST].sort()).toEqual(
      [...expectedNames].sort(),
    );
    const definitionNames = BROWSER_TOOL_DEFINITIONS.map((item) => item.name);
    expect(definitionNames).toHaveLength(15);
    expect(new Set(definitionNames).size).toBe(15);
    expect([...definitionNames].sort()).toEqual([...expectedNames].sort());
  });

  it("validates browser navigation URLs and element/form argument boundaries", () => {
    expect(
      navigateArgsSchema.parse({
        url: " https://example.com/path ",
        waitUntil: "domcontentloaded",
        timeoutMs: 5_000,
      }),
    ).toEqual({
      url: "https://example.com/path",
      waitUntil: "domcontentloaded",
      timeoutMs: 5_000,
    });
    expect(
      navigateArgsSchema.safeParse({ url: "http://example.com" }).success,
    ).toBe(true);
    expect(
      navigateArgsSchema.safeParse({ url: "javascript:alert(1)" }).success,
    ).toBe(false);
    expect(
      navigateArgsSchema.safeParse({ url: "file:///etc/passwd" }).success,
    ).toBe(false);

    expect(clickArgsSchema.safeParse({}).success).toBe(false);
    expect(clickArgsSchema.safeParse({ ref: "e12" }).success).toBe(true);
    expect(clickArgsSchema.safeParse({ ref: "[ref=e7]" }).success).toBe(true);
    expect(clickArgsSchema.safeParse({ ref: "bad-ref" }).success).toBe(false);
    expect(clickArgsSchema.safeParse({ selector: "#submit" }).success).toBe(
      true,
    );

    expect(fillArgsSchema.safeParse({ value: "hello" }).success).toBe(false);
    expect(
      fillArgsSchema.safeParse({ ref: "e3", value: "hello", submit: true })
        .success,
    ).toBe(true);
    expect(
      fillArgsSchema.safeParse({ selector: "input[name=q]", value: "muse" })
        .success,
    ).toBe(true);

    expect(readArgsSchema.safeParse({}).success).toBe(true);
    expect(snapshotArgsSchema.safeParse({}).success).toBe(true);
    expect(listCredentialsArgsSchema.safeParse({}).success).toBe(true);
    expect(backArgsSchema.safeParse({ timeoutMs: 1_000 }).success).toBe(true);
    expect(tabsArgsSchema.parse({})).toEqual({ action: "list" });
    expect(
      tabsArgsSchema.safeParse({ action: "switch", targetRunId: "run-2" })
        .success,
    ).toBe(true);
    expect(scrollArgsSchema.safeParse({ deltaY: 500 }).success).toBe(true);
    expect(scrollArgsSchema.safeParse({ deltaY: 60_000 }).success).toBe(false);
    expect(waitArgsSchema.safeParse({ ms: 1_500 }).success).toBe(true);
    expect(waitArgsSchema.safeParse({ ms: 60_001 }).success).toBe(false);
    expect(keyboardArgsSchema.safeParse({ key: "Enter" }).success).toBe(true);
    expect(
      fillCredentialArgsSchema.safeParse({
        credentialId: "cred-1",
        usernameSelector: "#email",
        passwordSelector: "#password",
        submit: true,
      }).success,
    ).toBe(true);
    expect(
      fillCredentialArgsSchema.safeParse({
        credentialId: "",
        usernameSelector: "#email",
        passwordSelector: "#password",
      }).success,
    ).toBe(false);
    expect(
      screenshotArgsSchema.safeParse({ path: "screenshots/page.png" }).success,
    ).toBe(true);
  });
});

describe("Ticket 03 v19 MCP protocol facade", () => {
  it("parses, normalizes, classifies, and unwraps JSON-RPC 2.0 messages and server requests", () => {
    expect(MCP_PROTOCOL_VERSION).toBe("2025-03-26");
    expect(MCP_CLIENT_INFO.name).toBe("muse-local");
    expect(parseJsonRpcMessage("   ")).toBeNull();
    expect(parseJsonRpcMessage("{bad json")).toBeNull();
    expect(parseJsonRpcMessage(JSON.stringify({ jsonrpc: "1.0", id: 1 }))).toBeNull();
    expect(parseJsonRpcMessage(JSON.stringify([{ jsonrpc: "2.0" }]))).toBeNull();
    expect(normalizeJsonRpcMessage({ jsonrpc: "2.0", id: 1 })).toBeNull();

    const request = parseJsonRpcMessage(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 7,
        method: "ping",
        params: { ok: true },
      }),
    );
    expect(request).toEqual({
      jsonrpc: "2.0",
      id: 7,
      method: "ping",
      params: { ok: true },
    });
    expect(request && isJsonRpcRequest(request)).toBe(true);
    expect(request && isJsonRpcResponse(request)).toBe(false);
    expect(buildServerRequestResponse(request as JsonRpcRequestMessage)).toEqual(
      { jsonrpc: "2.0", id: 7, result: {} },
    );
    expect(
      buildServerRequestResponse({
        jsonrpc: "2.0",
        id: "u1",
        method: "unknown/op",
      }),
    ).toEqual({
      jsonrpc: "2.0",
      id: "u1",
      error: { code: -32601, message: "Method not found: unknown/op" },
    });
    expect(() => unwrapJsonRpcResponse(request!)).toThrowError(
      McpTransportError,
    );

    const notification = parseJsonRpcMessage(
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    );
    expect(notification).toEqual({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });
    expect(notification && isJsonRpcRequest(notification)).toBe(false);
    expect(notification && isJsonRpcResponse(notification)).toBe(false);

    const okResponse = parseJsonRpcMessage(
      JSON.stringify({ jsonrpc: "2.0", id: 7, result: { tools: [] } }),
    );
    expect(okResponse && isJsonRpcResponse(okResponse)).toBe(true);
    expect(unwrapJsonRpcResponse(okResponse!)).toEqual({ tools: [] });

    const errorResponse = normalizeJsonRpcMessage({
      jsonrpc: "2.0",
      id: 8,
      error: { code: -32001, message: "Boom", data: { retry: false } },
    }) as JsonRpcMessage;
    let caught: unknown;
    try {
      unwrapJsonRpcResponse(errorResponse);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(McpProtocolError);
    expect(caught).toMatchObject({
      rpcCode: -32001,
      message: "Boom",
      data: { retry: false },
    });

    const abortErr = createAbortError();
    expect(isAbortError(abortErr)).toBe(true);
    expect(isAbortError(Object.assign(new Error("aborted"), { code: "ABORT_ERR" }))).toBe(true);
    expect(isAbortError(new Error("other"))).toBe(false);
  });

  it("tracks pending requests across settle, error, timeout, abort, send failure, and failAll", async () => {
    const tracker = new RequestTracker({ timeoutMs: 500 });
    let capturedId: string | number | undefined;
    const okPromise = tracker.request("tools/list", { cursor: "a" }, undefined, (msg) => {
      capturedId = msg.id;
    });
    await Promise.resolve();
    expect(tracker.size).toBe(1);
    expect(
      tracker.settle({ jsonrpc: "2.0", id: capturedId!, result: { count: 2 } }),
    ).toBe(true);
    await expect(okPromise).resolves.toEqual({ count: 2 });
    expect(tracker.size).toBe(0);

    let errId: string | number | undefined;
    const errPromise = tracker.request("tools/call", undefined, undefined, (msg) => {
      errId = msg.id;
    });
    await Promise.resolve();
    expect(
      tracker.settle({
        jsonrpc: "2.0",
        id: errId!,
        error: { code: -32602, message: "Bad params" },
      }),
    ).toBe(true);
    await expect(errPromise).rejects.toBeInstanceOf(McpProtocolError);

    const timeoutPromise = tracker.request("slow/op", undefined, { timeoutMs: 20 }, () => undefined);
    await expect(timeoutPromise).rejects.toMatchObject({
      code: "MCP_REQUEST_TIMEOUT",
    });

    const preAborted = new AbortController();
    preAborted.abort();
    await expect(
      tracker.request("aborted/op", undefined, { signal: preAborted.signal }, () => undefined),
    ).rejects.toMatchObject({ name: "AbortError" });

    const midAbort = new AbortController();
    const midPromise = tracker.request("mid/op", undefined, { signal: midAbort.signal }, () => undefined);
    midAbort.abort();
    await expect(midPromise).rejects.toMatchObject({ name: "AbortError" });

    await expect(
      tracker.request("fail/send", undefined, undefined, () => {
        throw "socket closed";
      }),
    ).rejects.toMatchObject({ code: "MCP_SEND_FAILED", message: "socket closed" });

    const p1 = tracker.request("bulk/1", undefined, undefined, () => undefined);
    const p2 = tracker.request("bulk/2", undefined, undefined, () => undefined);
    expect(tracker.size).toBe(2);
    tracker.failAll(new McpTransportError("MCP_CLOSED", "closed"));
    expect(tracker.size).toBe(0);
    await expect(p1).rejects.toMatchObject({ code: "MCP_CLOSED" });
    await expect(p2).rejects.toMatchObject({ code: "MCP_CLOSED" });
  });

  it("frames fragmented SSE streams and cancels underlying stream on early consumer break", async () => {
    expect(parseSseEventBlock(": heartbeat comment")).toBeNull();
    expect(
      parseSseEventBlock("event: message\r\nid: 42\r\ndata: line1\r\ndata: line2"),
    ).toEqual({
      event: "message",
      id: "42",
      data: "line1\nline2",
    });

    const split = splitSseBuffer(
      ": comment\r\n\r\nevent: endpoint\ndata: /rpc\n\ndata: partial",
    );
    expect(split.events).toEqual([{ event: "endpoint", data: "/rpc" }]);
    expect(split.rest).toBe("data: partial");

    const encoder = new TextEncoder();
    const streamed = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("event: msg\ndata: part-"));
        controller.enqueue(encoder.encode("one\n\ndata: trailing"));
        controller.close();
      },
    });
    const collected = [];
    for await (const evt of readSseEvents(streamed)) {
      collected.push(evt);
    }
    expect(collected).toEqual([
      { event: "msg", data: "part-one" },
      { event: "message", data: "trailing" },
    ]);

    let cancelled = false;
    const cancellable = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("data: first\n\ndata: second\n\n"));
      },
      cancel() {
        cancelled = true;
      },
    });
    for await (const evt of readSseEvents(cancellable)) {
      expect(evt.data).toBe("first");
      break;
    }
    expect(cancelled).toBe(true);
  });
});

describe("Ticket 03 v19 sandbox-routes facade", () => {
  function createSandboxRouteApp(overrides?: {
    sandboxClient?: Partial<SandboxClientLike>;
    systemFiles?: Partial<SystemFilesService>;
    browserSession?: Partial<BrowserSessionService>;
    chat?: Partial<ChatOrchestrator>;
  }) {
    const sandboxClient = {
      isConfigured: vi.fn(() => true),
      health: vi.fn(async () => ({
        ok: true as const,
        health: { status: "ok" as const, service: "muse-sandbox" as const, version: "1.0.0" },
        latencyMs: 12,
      })),
      listDirectory: vi.fn(async (dirPath: string) => ({
        path: dirPath,
        entries: [],
      })),
      readFileRaw: vi.fn(async (filePath: string) => ({
        path: filePath,
        contentBase64: Buffer.from("hello world", "utf8").toString("base64"),
        size: 11,
        truncated: false,
      })),
      writeFile: vi.fn(async (filePath: string, content: string) => ({
        path: filePath,
        bytesWritten: Buffer.byteLength(content, "utf8"),
      })),
      deleteFile: vi.fn(async (filePath: string) => ({
        path: filePath,
        deleted: true,
      })),
      resetWorkspace: vi.fn(async (opts?: { clearBrowserProfile?: boolean }) => ({
        cleared: true,
        browserProfileCleared: Boolean(opts?.clearBrowserProfile),
      })),
      browserClearCookies: vi.fn(async () => ({ cleared: true })),
      browserThumbnail: vi.fn(async () => ({
        mimeType: "image/png",
        base64: Buffer.from([137, 80, 78, 71]).toString("base64"),
        url: "https://example.com/page",
      })),
      ...overrides?.sandboxClient,
    } as unknown as SandboxClientLike;

    const systemFiles = {
      list: vi.fn(async () => ({ files: [] })),
      getContent: vi.fn(async (filePath: string) => ({
        path: filePath,
        content: "# SOUL",
        size: 6,
      })),
      saveContent: vi.fn(async (filePath: string, content: string) => ({
        path: filePath,
        content,
        size: content.length,
      })),
      ...overrides?.systemFiles,
    } as unknown as SystemFilesService;

    const browserSession = {
      getState: vi.fn(async () => ({ active: false, tabs: [] })),
      clearCookies: vi.fn(async () => undefined),
      thumbnail: vi.fn(async () => ({
        mimeType: "image/png",
        base64: Buffer.from([137, 80, 78, 71]).toString("base64"),
        url: "https://example.com/tab",
      })),
      ...overrides?.browserSession,
    } as unknown as BrowserSessionService;

    const chat = {
      startBrowserTakeover: vi.fn(async () => ({ active: true })),
      endBrowserTakeover: vi.fn(async () => ({ active: false })),
      ...overrides?.chat,
    } as unknown as ChatOrchestrator;

    const app = new Hono<MuseAppEnv>();
    registerSandboxRoutes(app, { sandboxClient, systemFiles, browserSession, chat });
    return { app, sandboxClient, systemFiles, browserSession, chat };
  }

  it("handles health, file CRUD, raw downloads, and error mappings consistently", async () => {
    const notConfigured = createSandboxRouteApp({
      sandboxClient: { isConfigured: () => false },
    });
    expect((await notConfigured.app.request("/api/sandbox/health")).status).toBe(503);
    await expect(
      (await notConfigured.app.request("/api/sandbox/health")).json(),
    ).resolves.toEqual({ status: "not_configured" });
    expect((await notConfigured.app.request("/api/sandbox/files")).status).toBe(503);

    const unreachable = createSandboxRouteApp({
      sandboxClient: {
        health: async () => ({ ok: false as const, detail: "down" }),
      },
    });
    expect((await unreachable.app.request("/api/sandbox/health")).status).toBe(503);
    await expect(
      (await unreachable.app.request("/api/sandbox/health")).json(),
    ).resolves.toEqual({ status: "unreachable", detail: "down" });

    const { app, sandboxClient } = createSandboxRouteApp();
    const healthRes = await app.request("/api/sandbox/health");
    expect(healthRes.status).toBe(200);
    await expect(healthRes.json()).resolves.toEqual({
      status: "ok",
      service: "muse-sandbox",
      version: "1.0.0",
      latencyMs: 12,
    });

    const listRes = await app.request("/api/sandbox/files");
    expect(listRes.status).toBe(200);
    expect(sandboxClient.listDirectory).toHaveBeenCalledWith(".");

    expect(
      (await app.request("/api/sandbox/files/content")).status,
    ).toBe(400);
    const textContent = await app.request("/api/sandbox/files/content?path=notes.txt");
    expect(textContent.status).toBe(200);
    await expect(textContent.json()).resolves.toMatchObject({
      path: "notes.txt",
      isBinary: false,
      content: "hello world",
    });

    const binaryApp = createSandboxRouteApp({
      sandboxClient: {
        readFileRaw: async (filePath: string) => ({
          path: filePath,
          contentBase64: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1]).toString("base64"),
          size: 10,
          truncated: false,
        }),
      },
    });
    const binJson = await (
      await binaryApp.app.request("/api/sandbox/files/content?path=img.png")
    ).json();
    expect(binJson.isBinary).toBe(true);
    expect("content" in binJson).toBe(false);

    const inlineRaw = await app.request("/api/sandbox/files/raw?path=notes.txt");
    expect(inlineRaw.status).toBe(200);
    expect(inlineRaw.headers.get("cache-control")).toBe("no-store");
    expect(inlineRaw.headers.get("x-content-type-options")).toBe("nosniff");
    expect(inlineRaw.headers.get("content-security-policy")).toBe(
      "sandbox; default-src 'none'",
    );
    expect(inlineRaw.headers.get("content-disposition")).toContain("inline;");

    // Untrusted HTML/SVG files must force attachment + sandbox CSP to prevent same-origin XSS.
    const htmlRaw = await app.request("/api/sandbox/files/raw?path=untrusted.html");
    expect(htmlRaw.status).toBe(200);
    expect(htmlRaw.headers.get("content-disposition")).toContain("attachment;");
    expect(htmlRaw.headers.get("x-content-type-options")).toBe("nosniff");
    expect(htmlRaw.headers.get("content-security-policy")).toBe(
      "sandbox; default-src 'none'",
    );

    const downloadRaw = await app.request(
      `/api/sandbox/files/raw?path=${encodeURIComponent("报告 1.txt")}&download=1`,
    );
    expect(downloadRaw.status).toBe(200);
    expect(downloadRaw.headers.get("content-disposition")).toContain("attachment;");
    expect(downloadRaw.headers.get("content-disposition")).toContain(
      `filename*=UTF-8''${encodeURIComponent("报告 1.txt")}`,
    );

    const badPut = await app.request("/api/sandbox/files/content", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: "" }),
    });
    expect(badPut.status).toBe(400);
    const okPut = await app.request("/api/sandbox/files/content", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: "a.txt", content: "hi" }),
    });
    expect(okPut.status).toBe(200);
    await expect(okPut.json()).resolves.toEqual({ path: "a.txt", bytesWritten: 2 });

    expect((await app.request("/api/sandbox/files?path=a.txt", { method: "DELETE" })).status).toBe(204);
    const noDelete = createSandboxRouteApp({
      sandboxClient: { deleteFile: undefined },
    });
    const noDeleteRes = await noDelete.app.request("/api/sandbox/files?path=a.txt", {
      method: "DELETE",
    });
    expect(noDeleteRes.status).toBe(503);
    await expect(noDeleteRes.json()).resolves.toMatchObject({
      error: { code: "SANDBOX_DELETE_UNSUPPORTED" },
    });

    const errApp = createSandboxRouteApp({
      sandboxClient: {
        listDirectory: vi
          .fn()
          .mockRejectedValueOnce(new SandboxRpcError("NOT_FOUND", "missing", 404))
          .mockRejectedValueOnce(new SandboxRpcError("TOO_BIG", "large", 413))
          .mockRejectedValueOnce(new SandboxRpcError("WEIRD", "weird", 418))
          .mockRejectedValueOnce(new AppError(403, "FORBIDDEN", "denied"))
          .mockRejectedValueOnce(new Error("boom")),
      },
    });
    expect((await errApp.app.request("/api/sandbox/files")).status).toBe(404);
    expect((await errApp.app.request("/api/sandbox/files")).status).toBe(413);
    expect((await errApp.app.request("/api/sandbox/files")).status).toBe(503);
    expect((await errApp.app.request("/api/sandbox/files")).status).toBe(403);
    expect((await errApp.app.request("/api/sandbox/files")).status).toBe(503);
  });

  it("handles system files, workspace reset, and browser control routes", async () => {
    const { app, sandboxClient, systemFiles } = createSandboxRouteApp();
    expect((await app.request("/api/system-files")).status).toBe(200);
    expect((await app.request("/api/system-files/content")).status).toBe(400);
    expect(
      (await app.request("/api/system-files/content?path=SOUL.md")).status,
    ).toBe(200);
    const saveSys = await app.request("/api/system-files/content", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: "SOUL.md", content: "# Updated" }),
    });
    expect(saveSys.status).toBe(200);
    expect(systemFiles.saveContent).toHaveBeenCalledWith("SOUL.md", "# Updated");

    const sysErrApp = createSandboxRouteApp({
      systemFiles: {
        list: vi
          .fn()
          .mockRejectedValueOnce(new SandboxRpcError("OFFLINE", "down", 503))
          .mockRejectedValueOnce(new Error("unexpected")),
      },
    });
    expect((await sysErrApp.app.request("/api/system-files")).status).toBe(503);
    await expect(sysErrApp.app.request("/api/system-files")).resolves.toMatchObject({
      status: 500,
    });

    const resetEmpty = await app.request("/api/sandbox/reset", { method: "POST" });
    expect(resetEmpty.status).toBe(200);
    await expect(resetEmpty.json()).resolves.toEqual({
      cleared: true,
      browserProfileCleared: false,
      artifactsPreserved: true,
    });
    const resetClear = await app.request("/api/sandbox/reset", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ clearBrowserProfile: true }),
    });
    expect(resetClear.status).toBe(200);
    await expect(resetClear.json()).resolves.toEqual({
      cleared: true,
      browserProfileCleared: true,
      artifactsPreserved: true,
    });
    vi.mocked(sandboxClient.resetWorkspace).mockRejectedValueOnce(
      new SandboxRpcError("BUSY", "busy", 409),
    );
    expect((await app.request("/api/sandbox/reset", { method: "POST" })).status).toBe(409);

    expect((await app.request("/api/browser/state")).status).toBe(200);
    expect((await app.request("/api/browser/takeover", { method: "POST" })).status).toBe(200);
    expect((await app.request("/api/browser/release", { method: "POST" })).status).toBe(200);
    expect(
      (await app.request("/api/browser/clear-cookies", { method: "POST" })).status,
    ).toBe(200);

    const thumbRes = await app.request("/api/browser/thumbnail?runId=r1");
    expect(thumbRes.status).toBe(200);
    expect(thumbRes.headers.get("content-type")).toBe("image/png");
    expect(thumbRes.headers.get("cache-control")).toBe("no-store");
    expect(thumbRes.headers.get("x-browser-url")).toBe("https://example.com/tab");

    const noBrowser = createSandboxRouteApp({
      sandboxClient: {
        browserClearCookies: undefined,
        browserThumbnail: undefined,
      },
    });
    expect(
      (await noBrowser.app.request("/api/browser/clear-cookies", { method: "POST" })).status,
    ).toBe(503);
    expect((await noBrowser.app.request("/api/browser/thumbnail")).status).toBe(503);

    const failingBrowser = createSandboxRouteApp({
      browserSession: {
        clearCookies: vi.fn().mockRejectedValueOnce(new Error("clear failed")),
        thumbnail: vi.fn().mockRejectedValueOnce(new Error("missing tab")),
      },
    });
    expect(
      (await failingBrowser.app.request("/api/browser/clear-cookies", { method: "POST" })).status,
    ).toBe(502);
    expect((await failingBrowser.app.request("/api/browser/thumbnail")).status).toBe(404);
  });
});

describe("Ticket 03 v19 @muse/shared sandbox-rpc facade", () => {
  it("keeps all 32 RPC methods and key schema exports accessible through sandbox-rpc.js", () => {
    expect(SANDBOX_RPC_METHODS).toHaveLength(32);
    expect(
      sandboxRpcRequestSchema.safeParse({
        method: "fs.write",
        path: "a.txt",
        content: "hello",
      }).success,
    ).toBe(true);
    expect(browserRefSchema.safeParse("e9").success).toBe(true);
    expect(
      sandboxFileWriteRequestSchema.safeParse({ path: "a.txt", content: "hi" })
        .success,
    ).toBe(true);
    expect(
      sandboxResetRequestSchema.safeParse({ clearBrowserProfile: true })
        .success,
    ).toBe(true);
    expect(
      sandboxRpcFailureSchema.safeParse({
        ok: false,
        error: { code: "ERR", message: "boom" },
      }).success,
    ).toBe(true);
  });
});

describe("Ticket 03 v19 web tools facade", () => {
  const baseContext = {
    runId: "run-web-1",
    threadId: "thread-web-1",
    toolCallId: "call-web-1",
    signal: new AbortController().signal,
  };

  function createWebToolsFixture(options?: {
    previewAction?: SearchSettingsService["previewAction"];
    search?: SearchSettingsService["search"];
    evaluate?: SentinelService["evaluate"];
    fetchImpl?: typeof fetch;
  }) {
    const appendAudit = vi.fn();
    const searchSettings = {
      previewAction:
        options?.previewAction ??
        vi.fn(() => ({
          host: "html.duckduckgo.com",
          method: "GET" as const,
          path: "/html/?q=muse",
        })),
      search:
        options?.search ??
        vi.fn(async () => ({
          provider: "duckduckgo" as const,
          results: [
            { title: "Muse Docs", url: "https://93.184.216.34/docs", snippet: "Guide" },
            { title: "Sentinel", url: "https://1.1.1.1/sentinel", snippet: "Boundary" },
          ],
        })),
    } as unknown as SearchSettingsService;

    const sentinel = {
      evaluate:
        options?.evaluate ??
        vi.fn(() => ({ effect: "allow", reason: "Allowed by policy" })),
      audit: { append: appendAudit },
    } as unknown as SentinelService;

    const tools = createWebAgentTools({
      searchSettings,
      sentinel,
      ...(options?.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    });
    const webSearch = tools.find((tool) => tool.name === WEB_TOOL_NAMES.search)!;
    const webFetch = tools.find((tool) => tool.name === WEB_TOOL_NAMES.fetch)!;
    return { webSearch, webFetch, searchSettings, sentinel, appendAudit };
  }

  it("handles web_search buildAction fallback, describeStep, results formatting, and errors", async () => {
    const { webSearch } = createWebToolsFixture();
    expect(
      webSearch.buildAction({ query: "muse", maxResults: 3 }),
    ).toEqual({
      kind: "http",
      target: "html.duckduckgo.com",
      method: "GET",
      path: "/html/?q=muse",
      params: {
        query: "muse",
        provider: undefined,
        maxResults: 3,
        operation: "web_search",
      },
      access: "read",
    });

    const result = await webSearch.execute({ query: "muse" }, baseContext);
    expect(result).toMatchObject({
      query: "muse",
      provider: "duckduckgo",
      count: 2,
      summary: "找到 2 个网页结果：Muse Docs、Sentinel",
    });
    expect(webSearch.describeStep?.({ query: "muse" }, result)).toBe(
      "找到 2 个网页结果：Muse Docs、Sentinel",
    );
    expect(webSearch.describeStep?.({ query: "muse" })).toBe(
      "搜索网页：“muse”",
    );
    await expect(
      webSearch.execute({ query: "   " }, baseContext),
    ).rejects.toThrowError("INVALID_ARGUMENTS: query is required");

    const failing = createWebToolsFixture({
      previewAction: () => {
        throw new Error("missing key");
      },
      search: async () => {
        throw new SearchProviderError("RATE_LIMITED", "slow down");
      },
    });
    expect(failing.webSearch.buildAction({ query: "x" })).toMatchObject({
      target: "search.invalid",
      method: "GET",
      path: null,
    });
    await expect(
      failing.webSearch.execute({ query: "x" }, baseContext),
    ).rejects.toThrowError("RATE_LIMITED: slow down");
  });

  it("enforces SSRF protection, Sentinel redirect auditing, HTML/text extraction, and bounded reads in web_fetch", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const { webFetch, sentinel, appendAudit } = createWebToolsFixture({
      fetchImpl,
    });

    expect(webFetch.buildAction({ url: "https://93.184.216.34/a?b=1" })).toEqual({
      kind: "http",
      target: "93.184.216.34",
      method: "GET",
      path: "/a?b=1",
      params: { url: "https://93.184.216.34/a?b=1", operation: "web_fetch" },
      access: "read",
    });
    expect(
      webFetch.describeStep?.({ url: "https://93.184.216.34/a" }, { title: "Hello Page" }),
    ).toBe("读取网页：Hello Page");
    expect(
      webFetch.describeStep?.({ url: "https://93.184.216.34/a" }),
    ).toBe("读取网页：https://93.184.216.34/a");

    await expect(
      webFetch.execute({ url: "http://127.0.0.1/secret" }, baseContext),
    ).rejects.toThrowError(/SSRF_BLOCKED/);
    await expect(
      webFetch.execute(
        { url: "http://169.254.169.254/latest/meta-data/" },
        baseContext,
      ),
    ).rejects.toThrowError(/SSRF_BLOCKED/);
    expect(fetchImpl).not.toHaveBeenCalled();

    fetchImpl.mockResolvedValueOnce(
      new Response("<html><head><title>Article</title></head><body><p>Body text</p></body></html>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
    );
    const htmlRes = await webFetch.execute(
      { url: "https://93.184.216.34/article" },
      baseContext,
    );
    expect(htmlRes).toMatchObject({
      url: "https://93.184.216.34/article",
      finalUrl: "https://93.184.216.34/article",
      title: "Article",
      contentType: "text/html",
      status: 200,
      summary: "读取网页：Article",
    });
    expect((htmlRes as { markdown: string }).markdown).toContain("Body text");

    fetchImpl.mockResolvedValueOnce(
      new Response("  plain body  ", {
        status: 200,
        headers: { "content-type": "text/plain" },
      }),
    );
    const plainRes = await webFetch.execute(
      { url: "https://93.184.216.34/readme.txt" },
      baseContext,
    );
    expect(plainRes).toMatchObject({
      title: null,
      text: "plain body",
      markdown: "plain body",
      contentType: "text/plain",
      summary: "读取网页：https://93.184.216.34/readme.txt",
    });

    fetchImpl
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "https://1.1.1.1/next" },
        }),
      )
      .mockResolvedValueOnce(
        new Response("final text", {
          status: 200,
          headers: { "content-type": "text/plain" },
        }),
      );
    const redirected = await webFetch.execute(
      { url: "https://93.184.216.34/start" },
      baseContext,
    );
    expect(redirected).toMatchObject({
      url: "https://93.184.216.34/start",
      finalUrl: "https://1.1.1.1/next",
      text: "final text",
    });
    expect(sentinel.evaluate).toHaveBeenCalledTimes(1);
    expect(appendAudit).toHaveBeenCalledTimes(1);

    const denied = createWebToolsFixture({
      evaluate: vi.fn(() => ({ effect: "deny", reason: "Policy blocked" })),
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response(null, {
          status: 301,
          headers: { location: "https://1.1.1.1/blocked" },
        }),
      ),
    });
    await expect(
      denied.webFetch.execute(
        { url: "https://93.184.216.34/redirect-deny" },
        baseContext,
      ),
    ).rejects.toThrowError("WEB_FETCH_REDIRECT_BLOCKED: Policy blocked");
    expect(denied.appendAudit).toHaveBeenCalledTimes(1);

    fetchImpl.mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: "http://127.0.0.1/internal" },
      }),
    );
    await expect(
      webFetch.execute({ url: "https://93.184.216.34/to-loopback" }, baseContext),
    ).rejects.toThrowError(/SSRF_BLOCKED/);

    fetchImpl.mockResolvedValueOnce(
      new Response("bad gateway", { status: 502 }),
    );
    await expect(
      webFetch.execute({ url: "https://93.184.216.34/fail" }, baseContext),
    ).rejects.toThrowError("WEB_FETCH_FAILED: HTTP 502 from 93.184.216.34");

    let cancelled = false;
    let emitted = 0;
    const hugeStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (emitted >= 5) {
          controller.close();
          return;
        }
        emitted += 1;
        controller.enqueue(new Uint8Array(600_000).fill(65));
      },
      cancel() {
        cancelled = true;
      },
    });
    fetchImpl.mockResolvedValueOnce(
      new Response(hugeStream, {
        status: 200,
        headers: { "content-type": "text/plain" },
      }),
    );
    const bounded = await webFetch.execute(
      { url: "https://93.184.216.34/huge.txt" },
      baseContext,
    );
    expect((bounded as { text: string }).text.length).toBe(2_000_000);
    expect(cancelled).toBe(true);

    // Exhausting maxRedirects must fail with Too many redirects without auditing an un-fetched hop.
    const exhaustedFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: "https://1.1.1.1/hop" },
      }),
    );
    const exhausted = createWebToolsFixture({ fetchImpl: exhaustedFetch });
    await expect(
      exhausted.webFetch.execute(
        { url: "https://93.184.216.34/loop" },
        baseContext,
      ),
    ).rejects.toThrowError(/Too many redirects/);
    expect(exhaustedFetch).toHaveBeenCalledTimes(6);
    expect(exhausted.sentinel.evaluate).toHaveBeenCalledTimes(5);
    expect(exhausted.appendAudit).toHaveBeenCalledTimes(5);
  });
});
