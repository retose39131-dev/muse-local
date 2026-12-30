import { mkdir, readdir } from "node:fs/promises";
import http, { IncomingMessage } from "node:http";
import net, { Socket } from "node:net";
import path from "node:path";
import { SandboxWorkspace } from "@muse/sandbox";
import {
  DEFAULT_FEED_GUIDANCE,
  MAIN_THREAD_ID,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_NAME_LENGTH,
  MAX_FEED_POST_TAGS,
  RUN_STATUSES,
  type ActivityDto,
  type AttachmentDto,
  type RealtimeServerEvent,
  type RunStatus,
} from "@muse/shared";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthService } from "../src/auth/service.js";
import {
  groupActivitiesByDay as helperGroupActivitiesByDay,
  toActiveRunSummary,
} from "../src/chat/activity-grouping.js";
import {
  ActivityProjector,
  groupActivitiesByDay,
} from "../src/chat/activity-projector.js";
import { RunStepLedger } from "../src/chat/run-step-ledger.js";
import { ThreadStore } from "../src/chat/thread-store.js";
import {
  decodeUtf8OrNull,
  formatAttachmentManifest as helperFormatAttachmentManifest,
  normalizeAttachmentMimeType,
  sanitizeDisplayName,
  sanitizeWorkspaceSegment,
  toAttachmentDto,
} from "../src/chat/attachment-helpers.js";
import {
  AttachmentService,
  formatAttachmentManifest,
} from "../src/chat/attachment-service.js";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import {
  feedSettings,
  goals,
  messages,
  routines,
  runs,
  threads,
} from "../src/db/schema.js";
import { AppError } from "../src/errors.js";
import {
  buildFeedProvenance,
  normalizeFeedTags,
  normalizeNullable,
  parseFeedTags,
  toFeedPostDto,
} from "../src/feed/feed-helpers.js";
import { FeedService } from "../src/feed/service.js";
import { RealtimeHub } from "../src/realtime/hub.js";
import type {
  SandboxClientLike,
  SandboxHealthOutcome,
} from "../src/sandbox/client.js";
import {
  buildAuditParams as helperBuildAuditParams,
  sanitizeBodyForAudit as helperSanitizeBodyForAudit,
  sanitizeHeadersForAudit as helperSanitizeHeadersForAudit,
  sanitizeUrlForAudit as helperSanitizeUrlForAudit,
} from "../src/sentinel/proxy-audit-sanitize.js";
import {
  BodyTooLargeError,
  DEFAULT_MAX_BODY_BYTES,
  HOP_BY_HOP_HEADERS,
  RUN_ID_HEADER,
  buildAuditParams,
  detectClient,
  extractHeaderValue,
  filterResponseHeaders,
  formatHostForUrl,
  isBrowserRequest,
  isPayloadTooLarge,
  normalizeOutgoingHeaders,
  parseAuthority,
  readRequestBody,
  sanitizeBodyForAudit,
  sanitizeHeadersForAudit,
  sanitizeUrlForAudit,
  sendJsonResponse,
  sendRawSocketResponse,
  stripControlHeaders,
  toHeaderMapIncoming,
  toHeaderMapRecord,
} from "../src/sentinel/proxy-headers.js";
import {
  BodyTooLargeError as WireBodyTooLargeError,
  formatHostForUrl as wireFormatHostForUrl,
  isPayloadTooLarge as wireIsPayloadTooLarge,
  parseAuthority as wireParseAuthority,
  readRequestBody as wireReadRequestBody,
  sendJsonResponse as wireSendJsonResponse,
  sendRawSocketResponse as wireSendRawSocketResponse,
} from "../src/sentinel/proxy-http-wire.js";
import { PROXY_AUTHORIZATION_HEADER } from "../src/sentinel/proxy-run-auth.js";
import { createTempDir, type TempDir } from "./helpers.js";

class TrackableIncomingMessage extends IncomingMessage {
  resumed = false;

  override resume(): this {
    this.resumed = true;
    return super.resume();
  }
}

function getPort(address: string | net.AddressInfo | null): number {
  if (!address || typeof address === "string") {
    throw new Error("Expected TCP server address with numeric port");
  }
  return address.port;
}

describe("Ticket 03 v25 Sentinel proxy-http-wire and proxy-headers seams", () => {
  it("re-exports wire and audit helpers identically from proxy-headers", () => {
    expect(BodyTooLargeError).toBe(WireBodyTooLargeError);
    expect(isPayloadTooLarge).toBe(wireIsPayloadTooLarge);
    expect(formatHostForUrl).toBe(wireFormatHostForUrl);
    expect(parseAuthority).toBe(wireParseAuthority);
    expect(readRequestBody).toBe(wireReadRequestBody);
    expect(sendJsonResponse).toBe(wireSendJsonResponse);
    expect(sendRawSocketResponse).toBe(wireSendRawSocketResponse);

    expect(buildAuditParams).toBe(helperBuildAuditParams);
    expect(sanitizeBodyForAudit).toBe(helperSanitizeBodyForAudit);
    expect(sanitizeHeadersForAudit).toBe(helperSanitizeHeadersForAudit);
    expect(sanitizeUrlForAudit).toBe(helperSanitizeUrlForAudit);
    expect(DEFAULT_MAX_BODY_BYTES).toBe(1_048_576);
  });

  it("formats hosts for URLs and parses valid/invalid authority strings", () => {
    expect(formatHostForUrl("127.0.0.1")).toBe("127.0.0.1");
    expect(formatHostForUrl("API.Example.COM.")).toBe("api.example.com");
    expect(formatHostForUrl("::1")).toBe("[::1]");

    expect(parseAuthority("Example.COM.")).toEqual({
      host: "example.com",
      port: 443,
    });
    expect(parseAuthority("127.0.0.1:8443")).toEqual({
      host: "127.0.0.1",
      port: 8443,
    });
    expect(parseAuthority("[::1]")).toEqual({ host: "::1", port: 443 });
    expect(parseAuthority("[2001:db8::1]:9443")).toEqual({
      host: "2001:db8::1",
      port: 9443,
    });

    for (const invalid of [
      undefined,
      "",
      "   ",
      "[::1",
      "[::1]extra",
      "example.com:0",
      "example.com:65536",
      "example.com:abc",
    ]) {
      expect(parseAuthority(invalid)).toBeNull();
    }
  });

  it("reads request bodies, cleans up listeners on overshoot, and propagates errors", async () => {
    const okSocket = new Socket();
    const okReq = new TrackableIncomingMessage(okSocket);
    try {
      const okPromise = readRequestBody(okReq, 32);
      okReq.emit("data", Buffer.from("muse-"));
      okReq.emit("data", "proxy");
      okReq.emit("end");
      await expect(okPromise).resolves.toEqual(Buffer.from("muse-proxy"));
      expect(okReq.listenerCount("data")).toBe(0);
      expect(okReq.listenerCount("end")).toBe(0);
      expect(okReq.listenerCount("error")).toBe(0);
    } finally {
      okSocket.destroy();
    }

    const largeSocket = new Socket();
    const largeReq = new TrackableIncomingMessage(largeSocket);
    try {
      const largePromise = readRequestBody(largeReq, 4);
      largeReq.emit("data", Buffer.alloc(5));
      const failure: unknown = await largePromise.catch((err: unknown) => err);
      expect(failure).toBeInstanceOf(BodyTooLargeError);
      expect(isPayloadTooLarge(failure)).toBe(true);
      expect(isPayloadTooLarge(new Error("other"))).toBe(false);
      expect(largeReq.resumed).toBe(true);
      expect(largeReq.listenerCount("data")).toBe(0);
      expect(largeReq.listenerCount("error")).toBe(1);
      expect(() => {
        largeReq.emit("error", new Error("drain reset"));
        largeReq.emit("end");
      }).not.toThrow();
      expect(largeReq.listenerCount("end")).toBe(0);
      expect(largeReq.listenerCount("error")).toBe(0);
      expect(largeReq.listenerCount("close")).toBe(0);
    } finally {
      largeSocket.destroy();
    }

    const errSocket = new Socket();
    const errReq = new TrackableIncomingMessage(errSocket);
    try {
      const errPromise = readRequestBody(errReq, 32);
      const boom = new Error("wire failure");
      errReq.emit("error", boom);
      await expect(errPromise).rejects.toBe(boom);
      expect(errReq.listenerCount("data")).toBe(0);
      expect(errReq.listenerCount("end")).toBe(0);
      expect(errReq.listenerCount("error")).toBe(0);
    } finally {
      errSocket.destroy();
    }
  });

  it("writes no-store JSON and raw socket responses and handles already-sent/destroyed states", async () => {
    const jsonServer = http.createServer((req, res) => {
      if (req.url === "/already-sent") {
        res.writeHead(204);
        sendJsonResponse(res, 500, { error: "ignored" });
        return;
      }
      sendJsonResponse(res, 403, { error: { code: "DENIED" } });
    });
    await new Promise<void>((resolve) => {
      jsonServer.listen(0, "127.0.0.1", () => resolve());
    });
    try {
      const port = getPort(jsonServer.address());
      const denied = await fetch(`http://127.0.0.1:${port}/denied`);
      expect(denied.status).toBe(403);
      expect(denied.headers.get("cache-control")).toBe("no-store");
      expect(denied.headers.get("content-type")).toBe(
        "application/json; charset=utf-8",
      );
      await expect(denied.json()).resolves.toEqual({
        error: { code: "DENIED" },
      });

      const sent = await fetch(`http://127.0.0.1:${port}/already-sent`);
      expect(sent.status).toBe(204);
    } finally {
      await new Promise<void>((resolve, reject) => {
        jsonServer.close((err) => (err ? reject(err) : resolve()));
      });
    }

    const rawServer = net.createServer((socket) => {
      sendRawSocketResponse(socket, 407, "Proxy Authentication Required", {
        ok: false,
      });
    });
    await new Promise<void>((resolve) => {
      rawServer.listen(0, "127.0.0.1", () => resolve());
    });
    try {
      const port = getPort(rawServer.address());
      const raw = await new Promise<string>((resolve, reject) => {
        const client = net.createConnection({ host: "127.0.0.1", port });
        const chunks: Buffer[] = [];
        client.on("data", (chunk) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        client.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        client.on("error", reject);
      });
      expect(raw).toContain("HTTP/1.1 407 Proxy Authentication Required\r\n");
      expect(raw).toContain("Cache-Control: no-store\r\n");
      expect(raw).toContain("Connection: close\r\n");
      expect(raw.endsWith('\r\n\r\n{"ok":false}')).toBe(true);
    } finally {
      await new Promise<void>((resolve, reject) => {
        rawServer.close((err) => (err ? reject(err) : resolve()));
      });
    }

    const destroyedSocket = new Socket();
    destroyedSocket.destroy();
    expect(() =>
      sendRawSocketResponse(destroyedSocket, 502, "Bad Gateway", { ok: false }),
    ).not.toThrow();
  });

  it("normalizes headers, strips control and hop-by-hop headers, and detects clients", () => {
    const incoming = toHeaderMapIncoming({
      "X-Test": ["a", "b"],
      "Content-Type": "text/plain",
      "X-Empty": undefined,
    });
    expect(incoming).toEqual({
      "x-test": "a, b",
      "content-type": "text/plain",
    });

    const record = toHeaderMapRecord({
      "X-Str": "ok",
      "X-Num": 123,
    });
    expect(record).toEqual({ "x-str": "ok" });
    expect(extractHeaderValue(record, "x-STR")).toBe("ok");

    const raw = {
      [RUN_ID_HEADER]: "run-1",
      [PROXY_AUTHORIZATION_HEADER]: "Basic abc",
      accept: "application/json",
    };
    const stripped = stripControlHeaders(raw);
    expect(stripped).toEqual({ accept: "application/json" });
    expect(raw[RUN_ID_HEADER]).toBe("run-1");
    expect(HOP_BY_HOP_HEADERS.has("proxy-authorization")).toBe(true);

    expect(
      isBrowserRequest({ "user-agent": "Mozilla/5.0 Chrome/120.0" }),
    ).toBe(true);
    expect(detectClient({ "sec-fetch-mode": "cors" })).toBe("browser");
    expect(detectClient({ "user-agent": "curl/8.5.0" })).toBe("script");

    const outgoing = normalizeOutgoingHeaders(
      {
        host: "proxy.local",
        connection: "keep-alive, x-custom-hop",
        "x-custom-hop": "drop-me",
        "proxy-authorization": "Basic drop",
        accept: "*/*",
      },
      "POST",
      12,
      new URL("https://api.example.com:8443/v1"),
    );
    expect(outgoing).toEqual({
      accept: "*/*",
      host: "api.example.com:8443",
      "content-length": "12",
    });

    const responseHeaders = filterResponseHeaders({
      connection: "close, x-internal-hop",
      "x-internal-hop": "drop",
      "transfer-encoding": "chunked",
      "x-keep": "yes",
      "x-missing": undefined,
    });
    expect(responseHeaders).toEqual({ "x-keep": "yes" });
  });
});

class AttachmentWorkspaceClient implements SandboxClientLike {
  readonly deletedPaths: string[] = [];

  constructor(
    protected readonly workspace: SandboxWorkspace,
    private readonly supportsBinary = true,
  ) {}

  isConfigured(): boolean {
    return true;
  }

  async health(): Promise<SandboxHealthOutcome> {
    return {
      ok: true,
      health: { status: "ok", service: "muse-sandbox", version: "test" },
      latencyMs: 0,
    };
  }

  readFile(filePath: string, options?: { signal?: AbortSignal }) {
    return this.workspace.readFile(filePath, { signal: options?.signal });
  }

  readFileRaw(filePath: string, options?: { signal?: AbortSignal }) {
    return this.workspace.readFileRaw(filePath, { signal: options?.signal });
  }

  writeFile(
    filePath: string,
    content: string,
    options?: { signal?: AbortSignal },
  ) {
    return this.workspace.writeFile(filePath, content, {
      signal: options?.signal,
    });
  }

  writeFileBytes(
    filePath: string,
    content: Uint8Array,
    options?: { signal?: AbortSignal },
  ) {
    if (!this.supportsBinary) {
      throw new Error("writeFileBytes should not be called");
    }
    return this.workspace.writeFile(
      filePath,
      Buffer.from(content).toString("base64"),
      { encoding: "base64", signal: options?.signal },
    );
  }

  deleteFile(filePath: string, options?: { signal?: AbortSignal }) {
    this.deletedPaths.push(filePath);
    return this.workspace.deleteFile(filePath, { signal: options?.signal });
  }

  listDirectory(dirPath = ".", options?: { signal?: AbortSignal }) {
    return this.workspace.listDirectory(dirPath, { signal: options?.signal });
  }

  runShell(
    command: string,
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ) {
    return this.workspace.runShell(command, options);
  }

  publishArtifact(
    artifactId: string,
    sourcePath: string,
    options?: { signal?: AbortSignal },
  ) {
    return this.workspace.publishArtifact(artifactId, sourcePath, {
      signal: options?.signal,
    });
  }

  readArtifact(artifactId: string, options?: { signal?: AbortSignal }) {
    return this.workspace.readArtifact(artifactId, { signal: options?.signal });
  }

  deleteArtifact(artifactId: string, options?: { signal?: AbortSignal }) {
    return this.workspace.deleteArtifact(artifactId, {
      signal: options?.signal,
    });
  }

  resetWorkspace(options?: {
    clearBrowserProfile?: boolean;
    signal?: AbortSignal;
  }) {
    return this.workspace.resetWorkspace(options);
  }
}

class TextOnlyAttachmentClient implements SandboxClientLike {
  constructor(private readonly delegate: AttachmentWorkspaceClient) {}

  isConfigured() {
    return this.delegate.isConfigured();
  }

  health() {
    return this.delegate.health();
  }

  readFile(filePath: string, options?: { signal?: AbortSignal }) {
    return this.delegate.readFile(filePath, options);
  }

  readFileRaw(filePath: string, options?: { signal?: AbortSignal }) {
    return this.delegate.readFileRaw(filePath, options);
  }

  writeFile(
    filePath: string,
    content: string,
    options?: { signal?: AbortSignal },
  ) {
    return this.delegate.writeFile(filePath, content, options);
  }

  listDirectory(dirPath?: string, options?: { signal?: AbortSignal }) {
    return this.delegate.listDirectory(dirPath, options);
  }

  runShell(
    command: string,
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ) {
    return this.delegate.runShell(command, options);
  }

  publishArtifact(
    artifactId: string,
    sourcePath: string,
    options?: { signal?: AbortSignal },
  ) {
    return this.delegate.publishArtifact(artifactId, sourcePath, options);
  }

  readArtifact(artifactId: string, options?: { signal?: AbortSignal }) {
    return this.delegate.readArtifact(artifactId, options);
  }

  deleteArtifact(artifactId: string, options?: { signal?: AbortSignal }) {
    return this.delegate.deleteArtifact(artifactId, options);
  }

  resetWorkspace(options?: {
    clearBrowserProfile?: boolean;
    signal?: AbortSignal;
  }) {
    return this.delegate.resetWorkspace(options);
  }
}

describe("Ticket 03 v25 attachment-helpers and AttachmentService seams", () => {
  let temp: TempDir;
  let handle: DatabaseHandle;
  let workspaceRoot: string;
  let workspace: SandboxWorkspace;
  const threadId = "thread-v25-t03-att";
  const otherThreadId = "thread-v25-t03-att-other";
  let msgAId: number;
  let msgBId: number;

  beforeEach(async () => {
    temp = await createTempDir("ticket03-v25-attachments");
    workspaceRoot = path.join(temp.dir, "workspace");
    const artifactsRoot = path.join(temp.dir, "artifacts");
    const browserProfileRoot = path.join(temp.dir, "browser-profile");
    await mkdir(workspaceRoot, { recursive: true });
    await mkdir(artifactsRoot, { recursive: true });
    await mkdir(browserProfileRoot, { recursive: true });
    workspace = new SandboxWorkspace({
      root: workspaceRoot,
      artifactsRoot,
      browserProfileRoot,
    });
    handle = openDatabase({ dbPath: ":memory:" });
    const now = Date.parse("2026-12-30T08:00:00.000Z");
    handle.db
      .insert(threads)
      .values([
        {
          id: threadId,
          kind: "side",
          title: "Primary thread",
          pinned: false,
          titleManuallySet: false,
          archived: false,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: otherThreadId,
          kind: "side",
          title: "Other thread",
          pinned: false,
          titleManuallySet: false,
          archived: false,
          createdAt: now,
          updatedAt: now,
        },
      ])
      .run();
    msgAId = handle.db
      .insert(messages)
      .values({
        threadId,
        role: "owner",
        content: "msg A",
        status: "complete",
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get().id;
    msgBId = handle.db
      .insert(messages)
      .values({
        threadId,
        role: "owner",
        content: "msg B",
        status: "complete",
        createdAt: now + 1,
        updatedAt: now + 1,
      })
      .returning()
      .get().id;
  });

  afterEach(async () => {
    handle.close();
    await temp.cleanup();
  });

  it("re-exports formatAttachmentManifest identically and normalizes helper inputs", () => {
    expect(formatAttachmentManifest).toBe(helperFormatAttachmentManifest);
    expect(formatAttachmentManifest([])).toBe("");

    const createdAt = Date.parse("2026-12-30T09:15:00.000Z");
    const dto = toAttachmentDto({
      id: "att-1",
      threadId,
      messageId: null,
      name: "summary.txt",
      workspacePath: "attachments/att-1-summary.txt",
      mimeType: "text/plain",
      size: 42,
      createdAt,
    });
    expect(dto).toEqual({
      id: "att-1",
      threadId,
      messageId: null,
      name: "summary.txt",
      workspacePath: "attachments/att-1-summary.txt",
      mimeType: "text/plain",
      size: 42,
      createdAt: "2026-12-30T09:15:00.000Z",
    });
    expect(formatAttachmentManifest([dto])).toBe(
      [
        "",
        "[Attachments in the Sandbox workspace — read with sandbox_read_file]",
        "- summary.txt: attachments/att-1-summary.txt (text/plain, 42 bytes)",
      ].join("\n"),
    );

    expect(sanitizeDisplayName("dir\\sub/file\u0000name.txt")).toBe("filename.txt");
    expect(sanitizeDisplayName("x".repeat(MAX_ATTACHMENT_NAME_LENGTH + 20))).toHaveLength(
      MAX_ATTACHMENT_NAME_LENGTH,
    );
    for (const bad of ["", "   ", ".", "..", "\u0007"]) {
      expect(() => sanitizeDisplayName(bad)).toThrow(AppError);
    }

    expect(sanitizeWorkspaceSegment("..my file (v1).txt")).toBe("my_file_v1_.txt");
    expect(sanitizeWorkspaceSegment("...")).toBe("file");
    expect(sanitizeWorkspaceSegment("a".repeat(150))).toHaveLength(120);

    expect(normalizeAttachmentMimeType("Text/Plain; charset=utf-8")).toBe(
      "text/plain",
    );
    expect(normalizeAttachmentMimeType(undefined)).toBe(
      "application/octet-stream",
    );
    expect(normalizeAttachmentMimeType("not-a-mime")).toBe(
      "application/octet-stream",
    );
    expect(normalizeAttachmentMimeType(`text/${"a".repeat(200)}`)).toBe(
      "application/octet-stream",
    );

    expect(decodeUtf8OrNull(Buffer.from("hello"))).toBe("hello");
    expect(decodeUtf8OrNull(new Uint8Array([0xff, 0xfe]))).toBeNull();
  });

  it("handles upload validation, binary fallback, readRaw, validateForLink, rollback, and atomic link", async () => {
    const client = new AttachmentWorkspaceClient(workspace);
    const fixedNow = new Date("2026-12-30T10:00:00.000Z");
    const service = new AttachmentService({
      db: handle.db,
      sandboxClient: client,
      clock: () => fixedNow,
    });

    await expect(
      service.upload("missing-thread", {
        name: "a.txt",
        bytes: Buffer.from("x"),
      }),
    ).rejects.toMatchObject({ code: "THREAD_NOT_FOUND" });
    await expect(
      service.upload(threadId, {
        name: "huge.bin",
        bytes: new Uint8Array(MAX_ATTACHMENT_BYTES + 1),
      }),
    ).rejects.toMatchObject({ code: "ATTACHMENT_TOO_LARGE" });

    const textOnlyService = new AttachmentService({
      db: handle.db,
      sandboxClient: new TextOnlyAttachmentClient(client),
      clock: () => fixedNow,
    });
    await expect(
      textOnlyService.upload(threadId, {
        name: "bad.bin",
        mimeType: "application/octet-stream",
        bytes: new Uint8Array([0xff, 0xfe]),
      }),
    ).rejects.toMatchObject({ code: "ATTACHMENT_BINARY_UNSUPPORTED" });
    const utf8ViaFallback = await textOnlyService.upload(threadId, {
      name: "note.txt",
      mimeType: "Text/Plain; charset=utf-8",
      bytes: Buffer.from("fallback ok"),
    });
    expect(utf8ViaFallback.mimeType).toBe("text/plain");

    const binary = await service.upload(threadId, {
      name: "data.bin",
      mimeType: "invalid",
      bytes: new Uint8Array([0, 1, 2, 255]),
    });
    expect(binary.mimeType).toBe("application/octet-stream");
    const raw = await service.readRaw(binary.id);
    expect([...raw.bytes]).toEqual([0, 1, 2, 255]);
    await expect(service.readRaw("missing-id")).rejects.toMatchObject({
      code: "ATTACHMENT_NOT_FOUND",
    });

    const other = await service.upload(otherThreadId, {
      name: "other.txt",
      bytes: Buffer.from("other"),
    });

    expect(
      service
        .validateForLink(threadId, [binary.id, utf8ViaFallback.id, binary.id])
        .map((item) => item.id),
    ).toEqual([binary.id, utf8ViaFallback.id]);
    expect(() => service.validateForLink(threadId, ["nope"])).toThrow(
      /do not exist/,
    );
    expect(() => service.validateForLink(threadId, [other.id])).toThrow(
      /same Thread/,
    );

    service.linkToMessage([binary.id, binary.id], msgAId);
    expect(() => service.validateForLink(threadId, [binary.id])).toThrow(
      /already been linked/,
    );
    service.linkToMessage([binary.id, utf8ViaFallback.id], msgBId);
    const linkedById = new Map(
      service.listForThread(threadId).map((a) => [a.id, a.messageId]),
    );
    expect(linkedById.get(binary.id)).toBe(msgAId);
    expect(linkedById.get(utf8ViaFallback.id)).toBe(msgBId);
    expect(service.listByMessageIds(threadId).get(msgAId)?.map((a) => a.id)).toEqual([
      binary.id,
    ]);
    expect(service.listByMessageIds(threadId).get(msgBId)?.map((a) => a.id)).toEqual([
      utf8ViaFallback.id,
    ]);

    handle.sqlite.exec(
      "CREATE TRIGGER fail_t03_insert BEFORE INSERT ON attachments BEGIN SELECT RAISE(ABORT, 'db insert boom'); END;",
    );
    await expect(
      service.upload(threadId, {
        name: "orphan.txt",
        bytes: Buffer.from("cleanup me"),
      }),
    ).rejects.toThrow("db insert boom");
    expect(client.deletedPaths).toHaveLength(1);
    const files = await readdir(path.join(workspaceRoot, "attachments"));
    expect(files).toHaveLength(3);
  });
});

describe("Ticket 03 v25 feed-helpers and FeedService seams", () => {
  let handle: DatabaseHandle;

  beforeEach(() => {
    handle = openDatabase({ dbPath: ":memory:" });
  });

  afterEach(() => {
    handle.close();
  });

  it("parses, normalizes, and converts Feed helper DTOs and provenance branches", () => {
    expect(parseFeedTags('["a","b",1,null]')).toEqual(["a", "b"]);
    expect(parseFeedTags(null)).toEqual([]);
    expect(parseFeedTags("")).toEqual([]);
    expect(parseFeedTags("{not-json")).toEqual([]);
    expect(parseFeedTags('{"a":1}')).toEqual([]);

    expect(normalizeFeedTags(undefined)).toEqual([]);
    expect(normalizeFeedTags(["  one ", "", "two"])).toEqual(["one", "two"]);
    expect(normalizeFeedTags("alpha, beta， gamma ")).toEqual([
      "alpha",
      "beta",
      "gamma",
    ]);
    const overLimit = Array.from(
      { length: MAX_FEED_POST_TAGS + 5 },
      (_, idx) => `t${idx}`,
    );
    expect(normalizeFeedTags(overLimit)).toHaveLength(MAX_FEED_POST_TAGS);

    expect(normalizeNullable(undefined)).toBeNull();
    expect(normalizeNullable(null)).toBeNull();
    expect(normalizeNullable("   ")).toBeNull();
    expect(normalizeNullable("  kept  ")).toBe("kept");

    const createdAt = Date.parse("2026-12-30T08:00:00.000Z");
    const safeDto = toFeedPostDto({
      id: "feed-safe",
      title: "Safe",
      content: "Body",
      summary: "Sum",
      url: "https://example.com/news",
      source: "RSS",
      category: "Tech",
      tags: '["ai"]',
      threadId: "t-1",
      runId: "r-1",
      liked: true,
      createdAt,
    });
    expect(safeDto).toEqual({
      id: "feed-safe",
      title: "Safe",
      content: "Body",
      summary: "Sum",
      url: "https://example.com/news",
      source: "RSS",
      category: "Tech",
      tags: ["ai"],
      threadId: "t-1",
      runId: "r-1",
      liked: true,
      createdAt: "2026-12-30T08:00:00.000Z",
    });

    for (const unsafeUrl of ["javascript:alert(1)", "data:text/html,<x>"]) {
      expect(
        toFeedPostDto({
          id: "feed-unsafe",
          title: "Unsafe",
          content: "Body",
          summary: null,
          url: unsafeUrl,
          source: null,
          category: null,
          tags: "[]",
          threadId: null,
          runId: null,
          liked: false,
          createdAt,
        }).url,
      ).toBeNull();
    }

    const fromRoutine = buildFeedProvenance({
      post: safeDto,
      run: {
        id: "r-1",
        threadId: "t-1",
        routineId: "rt-1",
        title: "Run 1",
        status: "completed",
      },
      routine: { id: "rt-1", name: "晨间简报" },
      goal: { id: "g-1", title: "跟踪行业" },
      thread: { id: "t-1", title: "讨论" },
    });
    expect(fromRoutine.explanation).toBe(
      "由常规任务「晨间简报」自动生成并发布；关联目标「跟踪行业」；分类：Tech。",
    );
    expect(fromRoutine.explanation).not.toContain("例程");

    const fromRun = buildFeedProvenance({
      post: { ...safeDto, category: null },
      run: {
        id: "r-2",
        threadId: "t-2",
        routineId: null,
        title: "即时调研",
        status: "completed",
      },
    });
    expect(fromRun.explanation).toBe("由任务「即时调研」生成并发布。");
    expect(fromRun.threadId).toBe("t-1");

    const fromSource = buildFeedProvenance({
      post: { ...safeDto, category: null, source: "GitHub Trending" },
    });
    expect(fromSource.explanation).toBe("来源：GitHub Trending。");

    const fromDefault = buildFeedProvenance({
      post: { ...safeDto, category: null, source: null },
    });
    expect(fromDefault.explanation).toBe(
      "由 Muse 依据你的动态版块说明主动整理并发布。",
    );
  });

  it("supports FeedService CRUD, broadcasts, atomic settings upsert, and provenance", () => {
    const realtime = new RealtimeHub(new AuthService(handle.db));
    const events: RealtimeServerEvent[] = [];
    vi.spyOn(realtime, "broadcast").mockImplementation((event) => {
      events.push(event);
    });
    let nowMs = Date.parse("2026-12-30T08:00:00.000Z");
    const service = new FeedService({
      db: handle.db,
      realtime,
      clock: () => new Date(nowMs),
    });

    expect(() => service.create({ title: "   " })).toThrow(AppError);
    expect(() =>
      service.create({ title: "Bad", url: "javascript:alert(1)" }),
    ).toThrow(/http:\/\/ or https:\/\//);

    const p1 = service.create({
      title: "First",
      body: "Body text",
      url: "https://example.com/1",
      tags: "news, security",
    });
    nowMs += 1_000;
    const p2 = service.create({ title: "Second" });
    expect(p1.content).toBe("Body text");
    expect(p1.tags).toEqual(["news", "security"]);
    expect(p2.content).toBe("Second");
    expect(events.map((e) => e.type)).toEqual([
      "feed.created",
      "feed.updated",
      "feed.created",
      "feed.updated",
    ]);

    expect(service.list(0).map((p) => p.id)).toEqual([p2.id]);
    expect(service.list(999).map((p) => p.id)).toEqual([p2.id, p1.id]);
    expect(() => service.get("missing")).toThrow(/not found/i);

    const liked = service.setLiked(p1.id);
    expect(liked.liked).toBe(true);
    const updated = service.update(p1.id, { liked: false, threadId: "  " });
    expect(updated.liked).toBe(false);
    expect(updated.threadId).toBeNull();

    service.delete(p2.id);
    expect(events.at(-1)).toEqual({ type: "feed.deleted", postId: p2.id });

    expect(service.getSettings()).toEqual({
      guidance: DEFAULT_FEED_GUIDANCE,
      updatedAt: null,
    });
    const s1 = service.updateSettings({ guidance: "  聚焦安全  " });
    expect(s1.guidance).toBe("聚焦安全");
    nowMs += 1_000;
    const s2 = service.updateSettings({ guidance: "  聚焦架构  " });
    expect(s2.guidance).toBe("聚焦架构");
    expect(handle.db.select().from(feedSettings).all()).toHaveLength(1);

    const createdAt = nowMs;
    handle.db
      .insert(threads)
      .values({
        id: "t-feed-end2end",
        kind: "side",
        title: "简报会话",
        createdAt,
        updatedAt: createdAt,
      })
      .run();
    handle.db
      .insert(routines)
      .values({
        id: "rt-feed-end2end",
        name: "每日雷达",
        cronExpression: "0 9 * * *",
        instruction: "汇总动态",
        threadId: "t-feed-end2end",
        createdAt,
        updatedAt: createdAt,
      })
      .run();
    handle.db
      .insert(goals)
      .values({
        id: "g-feed-end2end",
        title: "持续关注",
        routineId: "rt-feed-end2end",
        createdAt,
        updatedAt: createdAt,
      })
      .run();
    handle.db
      .insert(runs)
      .values({
        id: "run-feed-end2end",
        threadId: "t-feed-end2end",
        routineId: "rt-feed-end2end",
        title: "执行雷达",
        status: "completed",
        createdAt,
      })
      .run();

    const p3 = service.create({
      title: "Radar digest",
      threadId: "t-feed-end2end",
      runId: "run-feed-end2end",
      category: "工程",
    });
    const prov = service.provenance(p3.id);
    expect(prov.explanation).toBe(
      "由常规任务「每日雷达」自动生成并发布；关联目标「持续关注」；分类：工程。",
    );
    expect(prov.threadTitle).toBe("简报会话");
    expect(prov.runStatus).toBe("completed");
  });
});

function toRunStatus(value: string): RunStatus {
  for (const status of RUN_STATUSES) {
    if (status === value) return status;
  }
  return "queued";
}

function makeActivityDto(
  row: typeof runs.$inferSelect,
  threadTitle: string | null,
): ActivityDto {
  return {
    runId: row.id,
    threadId: row.threadId,
    threadTitle,
    title: row.title ?? row.id,
    activitySummary: null,
    statusPhrase: row.statusPhrase ?? null,
    summary: row.summary ?? null,
    status: toRunStatus(row.status),
    routineId: row.routineId,
    runKind: row.routineId ? "routine" : "chat",
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    createdAt: new Date(row.createdAt).toISOString(),
    startedAt:
      row.startedAt !== null ? new Date(row.startedAt).toISOString() : null,
    completedAt:
      row.completedAt !== null
        ? new Date(row.completedAt).toISOString()
        : null,
  };
}

describe("Ticket 03 v25 activity-grouping and ActivityProjector seams", () => {
  let handle: DatabaseHandle;

  beforeEach(() => {
    handle = openDatabase({ dbPath: ":memory:" });
  });

  afterEach(() => {
    handle.close();
  });

  it("re-exports groupActivitiesByDay identically and buckets runs by descending UTC day", () => {
    expect(groupActivitiesByDay).toBe(helperGroupActivitiesByDay);

    const day1 = Date.parse("2026-12-28T09:00:00.000Z");
    const day2Early = Date.parse("2026-12-29T08:00:00.000Z");
    const day2Late = Date.parse("2026-12-29T18:00:00.000Z");

    expect(
      toActiveRunSummary({
        threadId: MAIN_THREAD_ID,
        runId: "run-active-1",
        status: "running",
        statusPhrase: "Thinking",
        createdAt: day2Late,
      }),
    ).toEqual({
      threadId: MAIN_THREAD_ID,
      runId: "run-active-1",
      status: "running",
      statusPhrase: "Thinking",
      createdAt: "2026-12-29T18:00:00.000Z",
    });

    handle.db
      .insert(threads)
      .values([
        {
          id: MAIN_THREAD_ID,
          kind: "main",
          title: "Main Chat",
          createdAt: day1,
          updatedAt: day1,
        },
        {
          id: "side-1",
          kind: "side",
          title: "Side Thread",
          createdAt: day1,
          updatedAt: day1,
        },
      ])
      .run();

    handle.db
      .insert(runs)
      .values([
        {
          id: "run-1",
          threadId: MAIN_THREAD_ID,
          title: "Day 1 Run",
          status: "completed",
          createdAt: day1,
        },
        {
          id: "run-2",
          threadId: "side-1",
          title: "Day 2 Early",
          status: "running",
          createdAt: day2Early,
        },
        {
          id: "run-3",
          threadId: MAIN_THREAD_ID,
          title: "Day 2 Late",
          status: "queued",
          createdAt: day2Late,
        },
      ])
      .run();

    const all = groupActivitiesByDay({
      db: handle.db,
      activityDto: makeActivityDto,
    });
    expect(all.groups.map((g) => g.date)).toEqual(["2026-12-29", "2026-12-28"]);
    expect(all.groups[0]?.activities.map((a) => a.runId)).toEqual([
      "run-3",
      "run-2",
    ]);
    expect(all.groups[0]?.activities[1]?.threadTitle).toBe("Side Thread");
    expect(all.groups[1]?.activities[0]?.runId).toBe("run-1");

    const filtered = groupActivitiesByDay({
      db: handle.db,
      activityDto: makeActivityDto,
      filter: { threadId: "side-1" },
    });
    expect(filtered.groups).toHaveLength(1);
    expect(filtered.groups[0]?.activities.map((a) => a.runId)).toEqual([
      "run-2",
    ]);

    const limited = groupActivitiesByDay({
      db: handle.db,
      activityDto: makeActivityDto,
      filter: { limit: 0 },
    });
    expect(limited.groups).toHaveLength(1);
    expect(limited.groups[0]?.activities.map((a) => a.runId)).toEqual([
      "run-3",
    ]);
  });

  it("projects Run DTOs, thread state, active summaries, and realtime events via ActivityProjector", () => {
    const realtime = new RealtimeHub(new AuthService(handle.db));
    const events: RealtimeServerEvent[] = [];
    vi.spyOn(realtime, "broadcast").mockImplementation((event) => {
      events.push(event);
    });
    const now = Date.parse("2026-12-30T10:00:00.000Z");
    const clock = () => new Date(now);
    const threadStore = new ThreadStore({ db: handle.db, clock, realtime });
    const getRunRow = (runId: string) =>
      handle.db.select().from(runs).where(eq(runs.id, runId)).get();
    const runSteps = new RunStepLedger({ db: handle.db, realtime, getRunRow });

    handle.db
      .insert(threads)
      .values({
        id: MAIN_THREAD_ID,
        kind: "main",
        title: "Main Chat",
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const msg = handle.db
      .insert(messages)
      .values({
        threadId: MAIN_THREAD_ID,
        role: "owner",
        content: "Hello Muse",
        status: "complete",
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();

    handle.db
      .insert(runs)
      .values([
        {
          id: "run-done",
          threadId: MAIN_THREAD_ID,
          title: "Completed run",
          status: "completed",
          createdAt: now,
          startedAt: now,
          completedAt: now + 100,
        },
        {
          id: "run-live",
          threadId: MAIN_THREAD_ID,
          title: "Running now",
          status: "running",
          statusPhrase: "Working",
          createdAt: now + 200,
          startedAt: now + 200,
        },
      ])
      .run();
    runSteps.insert({
      runId: "run-live",
      kind: "model",
      status: "completed",
      provider: "anthropic",
      model: "claude",
      detail: "step detail",
      startedAt: now + 200,
      completedAt: now + 250,
    });

    const sampleAttachment: AttachmentDto = {
      id: "att-proj-1",
      threadId: MAIN_THREAD_ID,
      messageId: msg.id,
      name: "doc.txt",
      workspacePath: "attachments/att-proj-1-doc.txt",
      mimeType: "text/plain",
      size: 5,
      createdAt: new Date(now).toISOString(),
    };
    let ensuredCount = 0;
    const projector = new ActivityProjector({
      db: handle.db,
      realtime,
      activitySummarizer: {
        activityDto: makeActivityDto,
        activitySummaryForRun: (_row, title) => `summary:${title}`,
        latestAssistantSummary: () => null,
        summaryForRun: (row) => row.summary,
        titleForRun: (row) => row.title ?? row.id,
      },
      runSteps,
      threadStore,
      sentinel: { listApprovals: () => [] },
      attachments: {
        listByMessageIds: () => new Map([[msg.id, [sampleAttachment]]]),
      },
      artifacts: { list: () => [] },
      getRunRow,
      ensureMainThread: () => {
        ensuredCount += 1;
      },
    });

    expect(() => projector.getRunDto("missing")).toThrow(/was not found/);
    const dto = projector.getRunDto("run-live");
    expect(dto.activitySummary).toBe("summary:Running now");
    expect(dto.steps).toHaveLength(1);
    expect(projector.hasActiveRun(MAIN_THREAD_ID)).toBe(true);
    expect(projector.listActiveRunSummaries()).toEqual([
      {
        threadId: MAIN_THREAD_ID,
        runId: "run-live",
        status: "running",
        statusPhrase: "Working",
        createdAt: new Date(now + 200).toISOString(),
      },
    ]);

    const mainState = projector.getMainChatState();
    expect(mainState.activeRun?.id).toBe("run-live");
    expect(mainState.latestRun?.id).toBe("run-live");
    expect(mainState.messages[0]?.attachments).toEqual([sampleAttachment]);

    const activities = projector.listActivities({ limit: 10 });
    expect(activities.groups[0]?.activities.map((a) => a.runId)).toEqual([
      "run-live",
      "run-done",
    ]);

    events.length = 0;
    projector.emitRunUpdated("missing");
    projector.emitActivityUpdated("missing");
    expect(events).toEqual([]);

    projector.emitRunUpdated("run-live");
    projector.emitActivityUpdated("run-live");
    expect(events.map((e) => e.type)).toEqual([
      "run.updated",
      "activity.updated",
    ]);
    expect(ensuredCount).toBeGreaterThan(0);
  });
});
