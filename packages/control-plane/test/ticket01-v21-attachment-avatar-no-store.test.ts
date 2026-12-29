import { mkdir } from "node:fs/promises";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SandboxWorkspace } from "@muse/sandbox";
import type { AttachmentResponse, SystemFilesListResponse } from "@muse/shared";
import { createControlPlane, type ControlPlane } from "../src/app.js";
import type { MuseAppEnv } from "../src/http/context.js";
import { registerAssistantSettingsRoutes } from "../src/http/routes/assistant-settings-routes.js";
import type {
  SandboxClientLike,
  SandboxHealthOutcome,
} from "../src/sandbox/client.js";
import {
  createTempDir,
  readJson,
  sessionCookieFrom,
  startHttpServer,
  TEST_MASTER_KEY,
  TEST_OWNER_PASSWORD,
  type RunningServer,
  type TempDir,
} from "./helpers.js";

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03,
]);
const PDF_BYTES = Buffer.from("%PDF-1.4\n% muse test\n", "utf8");

class LocalTempSandboxClient implements SandboxClientLike {
  constructor(private readonly workspace: SandboxWorkspace) {}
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
    bytes: Uint8Array,
    options?: { signal?: AbortSignal },
  ) {
    return this.workspace.writeFile(
      filePath,
      Buffer.from(bytes).toString("base64"),
      { encoding: "base64", signal: options?.signal },
    );
  }
  deleteFile(filePath: string, options?: { signal?: AbortSignal }) {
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

interface Harness {
  cp: ControlPlane;
  server: RunningServer;
  cookie: string;
  sandbox: LocalTempSandboxClient;
}

async function createHarness(temp: TempDir): Promise<Harness> {
  const workspaceRoot = path.join(temp.dir, "workspace");
  const artifactsRoot = path.join(temp.dir, "artifacts");
  const browserProfileRoot = path.join(temp.dir, "browser-profile");
  await mkdir(workspaceRoot, { recursive: true });
  await mkdir(artifactsRoot, { recursive: true });
  await mkdir(browserProfileRoot, { recursive: true });
  const sandbox = new LocalTempSandboxClient(
    new SandboxWorkspace({
      root: workspaceRoot,
      artifactsRoot,
      browserProfileRoot,
    }),
  );
  const cp = createControlPlane({
    dataDir: temp.dir,
    masterKey: TEST_MASTER_KEY,
    sandboxUrl: null,
    sandboxClient: sandbox,
    approvalSweepIntervalMs: 0,
    routineSweepIntervalMs: 0,
    heartbeatSweepIntervalMs: 0,
  });
  const server = await startHttpServer(cp.app);
  const setup = await fetch(`${server.url}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: TEST_OWNER_PASSWORD }),
  });
  expect(setup.status).toBe(201);
  return { cp, server, cookie: sessionCookieFrom(setup), sandbox };
}

function expectSafeSandboxHeaders(
  headers: Headers,
  expectedDisposition: "attachment" | "inline",
  label: string,
): void {
  expect(headers.get("x-content-type-options"), label).toBe("nosniff");
  expect(headers.get("content-security-policy"), label).toBe(
    "sandbox; default-src 'none'",
  );
  expect(headers.get("cache-control"), label).toBe("no-store");
  expect(headers.get("content-disposition") ?? "", label).toMatch(
    new RegExp(`^${expectedDisposition};`),
  );
}

async function uploadAttachment(
  harness: Harness,
  name: string,
  mimeType: string,
  bytes: Buffer,
) {
  const res = await fetch(
    `${harness.server.url}/api/threads/main/attachments`,
    {
      method: "POST",
      headers: {
        cookie: harness.cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name,
        mimeType,
        contentBase64: bytes.toString("base64"),
      }),
    },
  );
  expect(res.status, `upload ${name}`).toBe(201);
  return (await readJson<AttachmentResponse>(res)).attachment;
}

describe("Slice 1: Safe download sandbox headers on chat attachments", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v21-attachments");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("enforces nosniff, sandbox CSP, no-store, RFC 5987 filename encoding, and strict inlineSafe disposition", async () => {
    harness = await createHarness(temp);

    const png = await uploadAttachment(
      harness,
      "photo.png",
      "image/png",
      PNG_BYTES,
    );
    const pngRes = await fetch(
      `${harness.server.url}/api/attachments/${png.id}/raw`,
      { headers: { cookie: harness.cookie } },
    );
    expect(pngRes.status).toBe(200);
    expect(pngRes.headers.get("content-type")).toBe("image/png");
    expectSafeSandboxHeaders(pngRes.headers, "inline", "photo.png inline");

    const pngDlRes = await fetch(
      `${harness.server.url}/api/attachments/${png.id}/raw?download=1`,
      { headers: { cookie: harness.cookie } },
    );
    expect(pngDlRes.status).toBe(200);
    expectSafeSandboxHeaders(pngDlRes.headers, "attachment", "photo.png download");

    const pdf = await uploadAttachment(
      harness,
      "报告 (draft).pdf",
      "application/pdf",
      PDF_BYTES,
    );
    const pdfRes = await fetch(
      `${harness.server.url}/api/attachments/${pdf.id}/raw`,
      { headers: { cookie: harness.cookie } },
    );
    expect(pdfRes.status).toBe(200);
    expectSafeSandboxHeaders(pdfRes.headers, "inline", "pdf inline");
    expect(pdfRes.headers.get("content-disposition")).toContain(
      "filename*=UTF-8''%E6%8A%A5%E5%91%8A%20%28draft%29.pdf",
    );

    const pdfDlRes = await fetch(
      `${harness.server.url}/api/attachments/${pdf.id}/raw?download=1`,
      { headers: { cookie: harness.cookie } },
    );
    expect(pdfDlRes.status).toBe(200);
    expectSafeSandboxHeaders(pdfDlRes.headers, "attachment", "pdf download");

    const activeFixtures = [
      {
        name: "evil.html",
        mimeType: "text/html",
        bytes: Buffer.from("<script>alert(1)</script>", "utf8"),
        expectUtf8: true,
      },
      {
        name: "vector.svg",
        mimeType: "image/svg+xml",
        bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', "utf8"),
        expectUtf8: true,
      },
      {
        name: "notes.txt",
        mimeType: "text/plain",
        bytes: Buffer.from("plain text", "utf8"),
        expectUtf8: true,
      },
      {
        name: "spoofed.html",
        mimeType: "image/png",
        bytes: PNG_BYTES,
        expectUtf8: false,
      },
    ];

    for (const fixture of activeFixtures) {
      const att = await uploadAttachment(
        harness,
        fixture.name,
        fixture.mimeType,
        fixture.bytes,
      );
      const res = await fetch(
        `${harness.server.url}/api/attachments/${att.id}/raw`,
        { headers: { cookie: harness.cookie } },
      );
      expect(res.status, fixture.name).toBe(200);
      expectSafeSandboxHeaders(res.headers, "attachment", fixture.name);
      if (fixture.expectUtf8) {
        expect(res.headers.get("content-type"), fixture.name).toContain(
          "charset=utf-8",
        );
      }
    }
  });
});

describe("Slice 2: Safe download sandbox headers on assistant avatar", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v21-avatar");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("sets no-store on 404 AVATAR_NOT_FOUND and full sandbox headers on uploaded PNG avatar", async () => {
    harness = await createHarness(temp);

    const missingRes = await fetch(`${harness.server.url}/api/assistant/avatar`, {
      headers: { cookie: harness.cookie },
    });
    expect(missingRes.status).toBe(404);
    expect(missingRes.headers.get("cache-control")).toBe("no-store");

    const uploadRes = await fetch(
      `${harness.server.url}/api/settings/assistant`,
      {
        method: "PUT",
        headers: {
          cookie: harness.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          avatarDataUrl: `data:image/png;base64,${PNG_BYTES.toString("base64")}`,
        }),
      },
    );
    expect(uploadRes.status).toBe(200);

    const avatarRes = await fetch(`${harness.server.url}/api/assistant/avatar`, {
      headers: { cookie: harness.cookie },
    });
    expect(avatarRes.status).toBe(200);
    expect(avatarRes.headers.get("content-type")).toBe("image/png");
    expectSafeSandboxHeaders(avatarRes.headers, "inline", "PNG avatar");
  });

  it("forces attachment disposition and sandbox CSP if an active MIME avatar is returned", async () => {
    for (const activeMime of ["image/svg+xml", "text/html"]) {
      const app = new Hono<MuseAppEnv>();
      registerAssistantSettingsRoutes(app, {
        assistant: {
          getAvatar: () => ({
            bytes: Buffer.from("<svg/>", "utf8"),
            mimeType: activeMime,
          }),
        } as unknown as Parameters<
          typeof registerAssistantSettingsRoutes
        >[1]["assistant"],
        systemFiles: {} as Parameters<
          typeof registerAssistantSettingsRoutes
        >[1]["systemFiles"],
        chat: {} as Parameters<
          typeof registerAssistantSettingsRoutes
        >[1]["chat"],
        sentinel: {} as Parameters<
          typeof registerAssistantSettingsRoutes
        >[1]["sentinel"],
      });

      const res = await app.request("/api/assistant/avatar");
      expect(res.status, activeMime).toBe(200);
      expectSafeSandboxHeaders(res.headers, "attachment", `avatar ${activeMime}`);
      expect(res.headers.get("content-type"), activeMime).toContain(
        "charset=utf-8",
      );
    }
  });
});

describe("Slice 3: Unauthenticated 401 and remaining sensitive API Cache-Control: no-store", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v21-no-store");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("sets Cache-Control: no-store on unauthenticated 401 responses from registerAuthGuard", async () => {
    harness = await createHarness(temp);
    const routes = [
      "/api/settings/models",
      "/api/connectors/mcp",
      "/api/approvals",
      "/api/sentinel/policies",
      "/api/sentinel/audit",
      "/api/memories",
      "/api/credentials",
      "/api/sentinel/standin-tokens",
    ];
    for (const route of routes) {
      const res = await fetch(`${harness.server.url}${route}`);
      expect(res.status, `unauth ${route}`).toBe(401);
      const body = await readJson<{ error: { code: string } }>(res);
      expect(body.error.code, `unauth ${route}`).toBe("UNAUTHENTICATED");
      expect(res.headers.get("cache-control") ?? "", `unauth ${route}`).toMatch(
        /\bno-store\b/i,
      );
    }
  });

  it("sets Cache-Control: no-store on standin-tokens, credentials, approvals, policies, audit, simulate, and memories including errors", async () => {
    harness = await createHarness(temp);
    const authHeaders = { cookie: harness.cookie };
    const jsonHeaders = {
      cookie: harness.cookie,
      "content-type": "application/json",
    };

    const cases: Array<{
      label: string;
      method: string;
      path: string;
      body?: unknown;
      expectedStatus: number;
    }> = [
      { label: "standin list", method: "GET", path: "/api/sentinel/standin-tokens", expectedStatus: 200 },
      { label: "standin invalid", method: "POST", path: "/api/sentinel/standin-tokens", body: { label: "   ", vaultScope: "scope", vaultName: "name" }, expectedStatus: 400 },
      { label: "standin missing", method: "DELETE", path: "/api/sentinel/standin-tokens/missing", expectedStatus: 404 },
      { label: "credentials list", method: "GET", path: "/api/credentials", expectedStatus: 200 },
      { label: "credentials reveal missing", method: "POST", path: "/api/credentials/missing/reveal", expectedStatus: 404 },
      { label: "approvals list", method: "GET", path: "/api/approvals", expectedStatus: 200 },
      { label: "approvals bad status", method: "GET", path: "/api/approvals?status=invalid", expectedStatus: 400 },
      { label: "approvals missing", method: "GET", path: "/api/approvals/missing", expectedStatus: 404 },
      { label: "policies list", method: "GET", path: "/api/sentinel/policies", expectedStatus: 200 },
      { label: "policies invalid", method: "POST", path: "/api/sentinel/policies", body: {}, expectedStatus: 400 },
      { label: "policies missing", method: "DELETE", path: "/api/sentinel/policies/missing", expectedStatus: 404 },
      { label: "audit list", method: "GET", path: "/api/sentinel/audit", expectedStatus: 200 },
      { label: "audit bad decision", method: "GET", path: "/api/sentinel/audit?decision=bogus", expectedStatus: 400 },
      { label: "audit export json", method: "GET", path: "/api/sentinel/audit/export", expectedStatus: 200 },
      { label: "audit export bad format", method: "GET", path: "/api/sentinel/audit/export?format=xml", expectedStatus: 400 },
      {
        label: "simulate valid",
        method: "POST",
        path: "/api/sentinel/simulate",
        body: { actionKind: "http", target: "example.com", method: "GET" },
        expectedStatus: 200,
      },
      { label: "simulate invalid", method: "POST", path: "/api/sentinel/simulate", body: {}, expectedStatus: 400 },
      { label: "memories list", method: "GET", path: "/api/memories", expectedStatus: 200 },
      { label: "memories invalid", method: "POST", path: "/api/memories", body: {}, expectedStatus: 400 },
      { label: "memories bad id", method: "PUT", path: "/api/memories/not-an-id", body: { content: "x" }, expectedStatus: 400 },
      { label: "memories missing", method: "DELETE", path: "/api/memories/999999", expectedStatus: 404 },
      { label: "memories export", method: "GET", path: "/api/memories/export", expectedStatus: 200 },
    ];

    for (const c of cases) {
      const res = await fetch(`${harness.server.url}${c.path}`, {
        method: c.method,
        headers: c.body !== undefined ? jsonHeaders : authHeaders,
        body: c.body !== undefined ? JSON.stringify(c.body) : undefined,
      });
      expect(res.status, c.label).toBe(c.expectedStatus);
      expect(res.headers.get("cache-control") ?? "", c.label).toMatch(
        /\bno-store\b/i,
      );
    }

    const missingAttachment = await fetch(
      `${harness.server.url}/api/attachments/missing-v21-attachment/raw`,
      { headers: authHeaders },
    );
    expect(missingAttachment.status).toBe(404);
    expect(missingAttachment.headers.get("cache-control") ?? "").toMatch(
      /\bno-store\b/i,
    );
  });
});

describe("Slice 4: Locale-neutral System Files workspace directory description", () => {
  let temp: TempDir;
  let harness: Harness | null = null;

  beforeEach(async () => {
    temp = await createTempDir("ticket01-v21-system-files");
  });

  afterEach(async () => {
    await harness?.server.close();
    harness?.cp.close();
    harness = null;
    await temp.cleanup();
  });

  it("emits English locale-neutral Sandbox workspace directory description with zero CJK", async () => {
    harness = await createHarness(temp);
    await mkdir(path.join(temp.dir, "workspace", "reports"), { recursive: true });

    const res = await fetch(`${harness.server.url}/api/system-files`, {
      headers: { cookie: harness.cookie },
    });
    expect(res.status).toBe(200);
    const body = await readJson<SystemFilesListResponse>(res);
    const reportsDir = body.files.find(
      (entry) => entry.name === "reports" && entry.kind === "directory",
    );
    expect(reportsDir).toBeDefined();
    expect(reportsDir?.description).toBe("Sandbox workspace directory");
    expect(reportsDir?.description ?? "").not.toMatch(/[\u4e00-\u9fff]/);
  });
});
