import { mkdir, readdir } from "node:fs/promises";
import http, { IncomingMessage } from "node:http";
import net, { Socket } from "node:net";
import path from "node:path";
import { SandboxWorkspace } from "@muse/sandbox";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AttachmentService } from "../src/chat/attachment-service.js";
import { openDatabase, type DatabaseHandle } from "../src/db/client.js";
import { messages, threads } from "../src/db/schema.js";
import type {
  SandboxClientLike,
  SandboxHealthOutcome,
} from "../src/sandbox/client.js";
import {
  BodyTooLargeError,
  buildAuditParams,
  isPayloadTooLarge,
  readRequestBody,
  sanitizeHeadersForAudit,
  sanitizeUrlForAudit,
  sendJsonResponse,
  sendRawSocketResponse,
} from "../src/sentinel/proxy-headers.js";
import {
  ProxyApprovalGate,
  buildProxyApprovalParams,
  resolveEditedProxyRequest,
} from "../src/sentinel/proxy-approval.js";
import type { SentinelAction } from "../src/sentinel/policy.js";
import { SentinelService } from "../src/sentinel/service.js";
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

describe("Ticket 01 v25 Sentinel proxy audit header redaction", () => {
  it("normalizes header names case-insensitively and redacts expanded and pattern-matched sensitive headers", () => {
    const sanitized = sanitizeHeadersForAudit(
      {
        Authorization: "Bearer super-secret-auth",
        "Proxy-Authorization": "Basic c2VjcmV0OnBhc3M=",
        Cookie: "session=secret-cookie",
        "Set-Cookie": "sid=secret-set-cookie; HttpOnly",
        "X-Api-Key": "sk-live-secret-api-key",
        "Api-Key": "api-secret-key",
        "X-Auth-Token": "auth-token-secret",
        "X-CSRF-Token": "csrf-secret",
        "X-XSRF-Token": "xsrf-secret",
        "X-Session-Token": "session-token-secret",
        "X-Access-Token": "access-token-secret",
        "X-Muse-Session": "muse-session-secret",
        "X-Webhook-Secret": "webhook-secret",
        "X-Refresh-Token": "refresh-token-secret",
        "X-Private-Key": "private-key-secret",
        "Secret-Password": "password-secret",
        "X-Trace-Id": "trace-123",
      },
      [],
    );

    const expectedRedactedKeys = [
      "authorization",
      "proxy-authorization",
      "cookie",
      "set-cookie",
      "x-api-key",
      "api-key",
      "x-auth-token",
      "x-csrf-token",
      "x-xsrf-token",
      "x-session-token",
      "x-access-token",
      "x-muse-session",
      "x-webhook-secret",
      "x-refresh-token",
      "x-private-key",
      "secret-password",
    ];
    for (const key of expectedRedactedKeys) {
      expect(sanitized[key]).toBe("[redacted]");
    }
    expect(sanitized["x-trace-id"]).toBe("trace-123");
    expect(Object.keys(sanitized)).toEqual(
      Object.keys(sanitized).map((key) => key.toLowerCase()),
    );
    const valuesSerialized = JSON.stringify(Object.values(sanitized));
    expect(valuesSerialized).not.toContain("secret");
    expect(valuesSerialized).not.toContain("c2VjcmV0OnBhc3M=");
  });

  it("collapses mixed stand-in token and real credentials in sensitive headers without leaking adjacent secrets", () => {
    const token = `muse_st_${"a".repeat(24)}`;
    const sanitized = sanitizeHeadersForAudit(
      {
        Cookie: `session=REAL_COOKIE_SECRET; tok=${token}`,
        Authorization: `Bearer ${token} REAL_TAIL_SECRET`,
        "Proxy-Authorization": `Basic REAL_PREFIX ${token}`,
        "X-Api-Key": `${token}:REAL_KEY_SUFFIX`,
        "X-CSRF-Token": `csrf_real_${token}`,
      },
      [token],
    );

    expect(sanitized.cookie).toBe("[stand-in-token] [redacted]");
    expect(sanitized.authorization).toBe("[stand-in-token] [redacted]");
    expect(sanitized["proxy-authorization"]).toBe("[stand-in-token] [redacted]");
    expect(sanitized["x-api-key"]).toBe("[stand-in-token] [redacted]");
    expect(sanitized["x-csrf-token"]).toBe("[stand-in-token] [redacted]");
    const serialized = JSON.stringify(sanitized);
    expect(serialized).not.toContain(token);
    expect(serialized).not.toContain("REAL_");
    expect(serialized).not.toContain("csrf_real_");
  });

  it("preserves safe stand-in placeholders for pure stand-in sensitive headers and non-sensitive headers", () => {
    const token = `muse_st_${"b".repeat(24)}`;
    const sanitized = sanitizeHeadersForAudit(
      {
        "X-Api-Key": `  ${token}  `,
        Authorization: `Bearer ${token}`,
        "Proxy-Authorization": `Basic ${token}`,
        "X-Custom": `hello ${token} world`,
      },
      [token],
    );

    expect(sanitized["x-api-key"]).toBe("[stand-in-token]");
    expect(sanitized.authorization).toBe("Bearer [stand-in-token]");
    expect(sanitized["proxy-authorization"]).toBe("Basic [stand-in-token]");
    expect(sanitized["x-custom"]).toBe("hello [stand-in-token] world");
  });

  it("redacts stand-in token patterns in headers even when explicit tokens list is empty", () => {
    const token = `muse_st_${"f".repeat(24)}`;
    const sanitized = sanitizeHeadersForAudit(
      {
        Authorization: `Bearer ${token}`,
        Cookie: `sid=REAL_COOKIE; tok=${token}`,
        "X-Custom": `prefix ${token} suffix`,
      },
      [],
    );

    expect(sanitized.authorization).toBe("Bearer [stand-in-token]");
    expect(sanitized.cookie).toBe("[stand-in-token] [redacted]");
    expect(sanitized["x-custom"]).toBe("prefix [stand-in-token] suffix");
    expect(JSON.stringify(sanitized)).not.toContain(token);
    expect(JSON.stringify(sanitized)).not.toContain("REAL_COOKIE");
  });
});

describe("Ticket 01 v25 Sentinel proxy URL and body audit sanitization", () => {
  it("strips URL userinfo and replaces raw, percent-encoded, and pattern stand-in tokens fail-closed", () => {
    const specialToken = "tok+slash/eq=secret1234";
    const encodedUpper = encodeURIComponent(specialToken);
    const encodedLower = encodedUpper.replace(/%[0-9A-F]{2}/g, (match) =>
      match.toLowerCase(),
    );
    const rawStandIn = `muse_st_${"c".repeat(24)}`;

    const stripped = sanitizeUrlForAudit(
      "https://alice:top-secret@api.example.com/v1/items?page=2#top",
      [],
    );
    expect(stripped).toBe("https://api.example.com/v1/items?page=2#top");
    expect(stripped).not.toContain("alice");
    expect(stripped).not.toContain("top-secret");

    const encodedReplaced = sanitizeUrlForAudit(
      `https://u:p@api.example.com/v1?a=${specialToken}&b=${encodedUpper}&c=${encodedLower}&d=${rawStandIn}#frag`,
      [specialToken],
    );
    expect(encodedReplaced).toBe(
      "https://api.example.com/v1?a=[stand-in-token]&b=[stand-in-token]&c=[stand-in-token]&d=[stand-in-token]#frag",
    );
    expect(encodedReplaced).not.toContain("u:p@");
    expect(encodedReplaced).not.toContain(specialToken);
    expect(encodedReplaced).not.toContain(encodedUpper);
    expect(encodedReplaced).not.toContain(encodedLower);
    expect(encodedReplaced).not.toContain(rawStandIn);

    expect(
      sanitizeUrlForAudit("https://alice:top-secret@bad host/v1", []),
    ).toBe("[redacted]");
    expect(sanitizeUrlForAudit("user:pass@not-a-url", [])).toBe("[redacted]");

    const unreservedPercentToken = `muse%5Fst%5F${"e".repeat(24)}`;
    const mixedCaseEncoded = "tok%2bslash%2Feq%3dsecret1234";
    const decodedSanitized = sanitizeUrlForAudit(
      `https://api.example.com/v1?p=${unreservedPercentToken}&m=${mixedCaseEncoded}&keep=hello%20world`,
      [specialToken],
    );
    expect(decodedSanitized).toBe(
      "https://api.example.com/v1?p=[stand-in-token]&m=[stand-in-token]&keep=hello%20world",
    );
    expect(decodedSanitized).not.toContain("muse%5Fst%5F");
    expect(decodedSanitized).not.toContain("secret1234");
  });

  it("sanitizes url, mixed headers, and body stand-in tokens before 512-char truncation in buildAuditParams", () => {
    const token = `muse_st_${"d".repeat(24)}`;
    const bodyWithBoundaryToken = `${"a".repeat(504)}${token}tail`;
    const params = buildAuditParams(
      {
        url: `https://alice:pw@api.example.com/v1/submit?token=${encodeURIComponent(token)}`,
        method: "POST",
        client: "script",
        headers: {
          "X-Api-Key": `${token}:REAL_SUFFIX`,
          Cookie: `session=REAL_COOKIE; tok=${token}`,
        },
        body: bodyWithBoundaryToken,
        passthrough: true,
      },
      [token],
    );

    expect(params.url).toBe(
      "https://api.example.com/v1/submit?token=[stand-in-token]",
    );
    expect(params.headers).toEqual({
      "x-api-key": "[stand-in-token] [redacted]",
      cookie: "[stand-in-token] [redacted]",
    });
    expect(typeof params.body).toBe("string");
    const body = String(params.body);
    expect(body).not.toContain(token);
    expect(body).not.toContain("muse_st_");
    expect(body).toBe(`${"a".repeat(504)}[stand-i…`);

    const longPlainParams = buildAuditParams(
      {
        url: "https://api.example.com/plain",
        method: "POST",
        headers: {},
        body: "b".repeat(600),
      },
      [],
    );
    expect(longPlainParams.body).toBe(`${"b".repeat(512)}…`);
  });
});

describe("Ticket 01 v25 Sentinel proxy body limit cleanup and no-store responses", () => {
  it("detaches listeners and concatenates chunks when readRequestBody succeeds", async () => {
    const socket = new Socket();
    const req = new TrackableIncomingMessage(socket);
    try {
      const pending = readRequestBody(req, 64);
      req.emit("data", Buffer.from("hello "));
      req.emit("data", Buffer.from("world"));
      req.emit("end");

      await expect(pending).resolves.toEqual(Buffer.from("hello world"));
      expect(req.listenerCount("data")).toBe(0);
      expect(req.listenerCount("end")).toBe(0);
      expect(req.listenerCount("error")).toBe(0);
    } finally {
      socket.destroy();
    }
  });

  it("detaches listeners, resumes stream, swallows drain errors, and rejects with BodyTooLargeError on overshoot", async () => {
    const socket = new Socket();
    const req = new TrackableIncomingMessage(socket);
    try {
      const pending = readRequestBody(req, 10);
      req.emit("data", Buffer.alloc(6));
      req.emit("data", Buffer.alloc(6));

      const failure: unknown = await pending.catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(BodyTooLargeError);
      expect(isPayloadTooLarge(failure)).toBe(true);
      expect(req.listenerCount("data")).toBe(0);
      expect(req.listenerCount("error")).toBe(1);
      expect(req.resumed).toBe(true);

      expect(() => {
        req.emit("data", Buffer.alloc(100));
        req.emit("error", new Error("ECONNRESET during drain"));
        req.emit("end");
      }).not.toThrow();
      expect(req.listenerCount("end")).toBe(0);
      expect(req.listenerCount("error")).toBe(0);
      expect(req.listenerCount("close")).toBe(0);
    } finally {
      socket.destroy();
    }
  });

  it("persists sanitized approval params and restores redacted placeholders on edited proxy requests", async () => {
    const handle = openDatabase({ dbPath: ":memory:" });
    try {
      const sentinel = new SentinelService(handle.db);
      const token = `muse_st_${"9".repeat(24)}`;
      const rawUrl = new URL(
        `https://alice:url-secret@api.example.com/v1/submit?tok=${token}`,
      );
      const rawHeaders = {
        authorization: `Bearer ${token}`,
        cookie: `session=REAL_COOKIE_SECRET; tok=${token}`,
        "x-api-key": "sk-raw-secret",
        "content-type": "application/json",
      };
      const rawBody = Buffer.from(`{"tok":"${token}","note":"orig"}`, "utf8");
      const approvalParams = buildProxyApprovalParams({
        url: rawUrl,
        method: "POST",
        headers: rawHeaders,
        body: rawBody,
        client: "unknown",
      });
      const rawAction: SentinelAction = {
        kind: "http",
        target: "api.example.com",
        method: "POST",
        path: "/v1/submit",
        params: approvalParams,
        client: "unknown",
      };
      const auditAction: SentinelAction = {
        ...rawAction,
        params: buildAuditParams(approvalParams, [token]),
      };
      const gate = new ProxyApprovalGate({
        sentinel,
        clock: () => new Date("2026-12-30T00:00:00.000Z"),
        approvalTimeoutMs: 60_000,
        appendAudit: () => {},
      });
      const abort = new AbortController();
      const pendingDecision = gate.createAndWaitForApproval({
        action: rawAction,
        auditAction,
        decision: sentinel.evaluate(rawAction),
        signal: abort.signal,
        runId: null,
      });

      const created = sentinel.approvals.list({ status: "pending" })[0];
      if (!created) throw new Error("Expected pending proxy approval");

      const serializedParams = JSON.stringify(created.params);
      expect(serializedParams).not.toContain("url-secret");
      expect(serializedParams).not.toContain("REAL_COOKIE_SECRET");
      expect(serializedParams).not.toContain("sk-raw-secret");
      expect(serializedParams).not.toContain(token);
      expect(created.params.client).toBeUndefined();
      expect(created.params.headers).toEqual({
        authorization: "Bearer [stand-in-token]",
        cookie: "[stand-in-token] [redacted]",
        "x-api-key": "[redacted]",
        "content-type": "application/json",
      });

      const decided = sentinel.approvals.decide(created.id, {
        status: "edited",
        editedParams: {
          ...created.params,
          headers: {
            authorization: "Bearer [stand-in-token]",
            cookie: "[stand-in-token] [redacted]",
            "x-api-key": "sk-owner-replacement",
            "content-type": "application/json",
            "x-extra": "owner-added",
          },
          body: '{"note":"owner-edited"}',
        },
        decidedAt: Date.parse("2026-12-30T00:00:05.000Z"),
      });
      const awaited = await pendingDecision;
      expect(awaited?.id).toBe(decided.id);

      const resolved = resolveEditedProxyRequest(
        {
          url: rawUrl,
          method: "POST",
          headers: rawHeaders,
          body: rawBody,
          client: "unknown",
        },
        approvalParams,
        decided,
      );
      expect(resolved.ok).toBe(true);
      if (!resolved.ok) return;
      expect(resolved.request.url.toString()).toBe(rawUrl.toString());
      expect(resolved.request.headers.authorization).toBe(`Bearer ${token}`);
      expect(resolved.request.headers.cookie).toBe(
        `session=REAL_COOKIE_SECRET; tok=${token}`,
      );
      expect(resolved.request.headers["x-api-key"]).toBe("sk-owner-replacement");
      expect(resolved.request.headers["x-extra"]).toBe("owner-added");
      expect(resolved.request.body.toString("utf8")).toBe(
        '{"note":"owner-edited"}',
      );
    } finally {
      handle.close();
    }
  });

  it("detaches listeners and propagates stream errors in readRequestBody", async () => {
    const socket = new Socket();
    const req = new TrackableIncomingMessage(socket);
    try {
      const pending = readRequestBody(req, 64);
      const boom = new Error("stream boom");
      req.emit("error", boom);

      await expect(pending).rejects.toBe(boom);
      expect(req.listenerCount("data")).toBe(0);
      expect(req.listenerCount("end")).toBe(0);
      expect(req.listenerCount("error")).toBe(0);
    } finally {
      socket.destroy();
    }
  });

  it("sets Cache-Control: no-store on sendJsonResponse", async () => {
    const server = http.createServer((_req, res) => {
      sendJsonResponse(res, 403, { error: { code: "SENTINEL_DENIED" } });
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    try {
      const port = getPort(server.address());
      const response = await fetch(`http://127.0.0.1:${port}/blocked`);
      expect(response.status).toBe(403);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("content-type")).toBe(
        "application/json; charset=utf-8",
      );
      await expect(response.json()).resolves.toEqual({
        error: { code: "SENTINEL_DENIED" },
      });
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  it("sets Cache-Control: no-store on sendRawSocketResponse", async () => {
    const server = net.createServer((socket) => {
      sendRawSocketResponse(socket, 403, "Forbidden", {
        error: { code: "SENTINEL_DENIED" },
      });
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    try {
      const port = getPort(server.address());
      const raw = await new Promise<string>((resolve, reject) => {
        const client = net.createConnection({ host: "127.0.0.1", port });
        const chunks: Buffer[] = [];
        client.on("data", (chunk) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        client.on("end", () => {
          resolve(Buffer.concat(chunks).toString("utf8"));
        });
        client.on("error", reject);
      });
      const expectedBody = JSON.stringify({
        error: { code: "SENTINEL_DENIED" },
      });
      expect(raw).toContain("HTTP/1.1 403 Forbidden\r\n");
      expect(raw).toContain("Cache-Control: no-store\r\n");
      expect(raw).toContain("Content-Type: application/json; charset=utf-8\r\n");
      expect(raw).toContain("Connection: close\r\n");
      expect(raw.endsWith(`\r\n\r\n${expectedBody}`)).toBe(true);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });
});

class BaseWorkspaceSandboxClient implements SandboxClientLike {
  constructor(protected readonly workspace: SandboxWorkspace) {}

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

class RecordingSandboxClient extends BaseWorkspaceSandboxClient {
  readonly deletedPaths: string[] = [];

  constructor(
    workspace: SandboxWorkspace,
    private readonly deleteMode: "delegate" | "reject" | "throwSync" = "delegate",
  ) {
    super(workspace);
  }

  deleteFile(filePath: string, options?: { signal?: AbortSignal }) {
    this.deletedPaths.push(filePath);
    if (this.deleteMode === "throwSync") {
      throw new Error("sync cleanup failure");
    }
    if (this.deleteMode === "reject") {
      return Promise.reject(new Error("async cleanup failure"));
    }
    return this.workspace.deleteFile(filePath, { signal: options?.signal });
  }
}

async function listAttachmentFiles(workspaceRoot: string): Promise<string[]> {
  try {
    return await readdir(path.join(workspaceRoot, "attachments"));
  } catch {
    return [];
  }
}

describe("Ticket 01 v25 AttachmentService upload rollback and atomic linking", () => {
  let temp: TempDir;
  let handle: DatabaseHandle;
  let workspaceRoot: string;
  let workspace: SandboxWorkspace;
  const threadId = "thread-v25-att-1";
  let messageAId: number;
  let messageBId: number;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v25-attachments");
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
    const now = Date.now();
    handle.db
      .insert(threads)
      .values({
        id: threadId,
        kind: "side",
        title: "Attachment test thread",
        pinned: false,
        titleManuallySet: false,
        archived: false,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const msgA = handle.db
      .insert(messages)
      .values({
        threadId,
        role: "owner",
        content: "message A",
        status: "complete",
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    const msgB = handle.db
      .insert(messages)
      .values({
        threadId,
        role: "owner",
        content: "message B",
        status: "complete",
        createdAt: now + 1,
        updatedAt: now + 1,
      })
      .returning()
      .get();
    messageAId = msgA.id;
    messageBId = msgB.id;
  });

  afterEach(async () => {
    handle.close();
    await temp.cleanup();
  });

  it("rolls back the written Sandbox file when DB insert throws during upload", async () => {
    handle.sqlite.exec(
      "CREATE TRIGGER fail_attachment_insert BEFORE INSERT ON attachments BEGIN SELECT RAISE(ABORT, 'simulated attachment db failure'); END;",
    );
    const sandbox = new RecordingSandboxClient(workspace, "delegate");
    const service = new AttachmentService({
      db: handle.db,
      sandboxClient: sandbox,
    });

    await expect(
      service.upload(threadId, {
        name: "report.txt",
        mimeType: "text/plain",
        bytes: Buffer.from("important report"),
      }),
    ).rejects.toThrow("simulated attachment db failure");

    expect(sandbox.deletedPaths).toHaveLength(1);
    expect(sandbox.deletedPaths[0]).toMatch(/^attachments\/.*-report\.txt$/);
    await expect(listAttachmentFiles(workspaceRoot)).resolves.toEqual([]);
    expect(service.listForThread(threadId)).toEqual([]);
  });

  it("preserves the original DB error when deleteFile is missing, rejects, or throws synchronously", async () => {
    handle.sqlite.exec(
      "CREATE TRIGGER fail_attachment_insert BEFORE INSERT ON attachments BEGIN SELECT RAISE(ABORT, 'simulated attachment db failure'); END;",
    );

    const noDeleteService = new AttachmentService({
      db: handle.db,
      sandboxClient: new BaseWorkspaceSandboxClient(workspace),
    });
    await expect(
      noDeleteService.upload(threadId, {
        name: "no-delete.txt",
        mimeType: "text/plain",
        bytes: Buffer.from("payload"),
      }),
    ).rejects.toThrow("simulated attachment db failure");

    const rejectSandbox = new RecordingSandboxClient(workspace, "reject");
    const rejectService = new AttachmentService({
      db: handle.db,
      sandboxClient: rejectSandbox,
    });
    await expect(
      rejectService.upload(threadId, {
        name: "reject-delete.txt",
        mimeType: "text/plain",
        bytes: Buffer.from("payload"),
      }),
    ).rejects.toThrow("simulated attachment db failure");
    expect(rejectSandbox.deletedPaths).toHaveLength(1);

    const throwSandbox = new RecordingSandboxClient(workspace, "throwSync");
    const throwService = new AttachmentService({
      db: handle.db,
      sandboxClient: throwSandbox,
    });
    await expect(
      throwService.upload(threadId, {
        name: "throw-delete.txt",
        mimeType: "text/plain",
        bytes: Buffer.from("payload"),
      }),
    ).rejects.toThrow("simulated attachment db failure");
    expect(throwSandbox.deletedPaths).toHaveLength(1);
  });

  it("deduplicates ids and does not steal attachments already linked to another message", async () => {
    const sandbox = new RecordingSandboxClient(workspace, "delegate");
    const service = new AttachmentService({
      db: handle.db,
      sandboxClient: sandbox,
    });
    const att1 = await service.upload(threadId, {
      name: "first.txt",
      mimeType: "text/plain",
      bytes: Buffer.from("first"),
    });
    const att2 = await service.upload(threadId, {
      name: "second.txt",
      mimeType: "text/plain",
      bytes: Buffer.from("second"),
    });

    service.linkToMessage([att1.id, att1.id], messageAId);
    expect(service.listForMessage(messageAId).map((item) => item.id)).toEqual([
      att1.id,
    ]);

    service.linkToMessage([att1.id, att2.id], messageBId);
    expect(service.listForMessage(messageAId).map((item) => item.id)).toEqual([
      att1.id,
    ]);
    expect(service.listForMessage(messageBId).map((item) => item.id)).toEqual([
      att2.id,
    ]);

    service.linkToMessage([], messageBId);
    expect(service.listForMessage(messageBId).map((item) => item.id)).toEqual([
      att2.id,
    ]);
  });
});
