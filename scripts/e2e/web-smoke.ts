import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import net, { type AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type BrowserContext } from "playwright-core";
import {
  startMcpTestServer,
  type McpTestServer,
} from "../../packages/control-plane/test/mcp-fixtures.ts";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const TEST_MASTER_KEY_B64 = Buffer.from("0123456789abcdef0123456789abcdef", "utf8").toString(
  "base64",
);
const OWNER_PASSWORD = "correct-horse-battery-staple";
const E2E_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nS8AAAAASUVORK5CYII=",
  "base64",
);

function log(message: string): void {
  console.log(`[e2e] ${message}`);
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

interface E2eWebhookRequest {
  method: string;
  path: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

interface E2eWebhookReceiver {
  url: string;
  requests: E2eWebhookRequest[];
  close: () => Promise<void>;
}

async function startWebhookReceiver(): Promise<E2eWebhookReceiver> {
  const requests: E2eWebhookRequest[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const url = req.url ?? "/";
      const body = Buffer.concat(chunks).toString("utf8");
      requests.push({
        method: req.method ?? "",
        path: url,
        headers: req.headers,
        body,
      });
      if (url.startsWith("/fail")) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "simulated failure" }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  const port = await new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Webhook receiver has no port"));
        return;
      }
      resolve(address.port);
    });
  });
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

interface E2eFakeModelProvider {
  url: string;
  modelRequests: Array<{
    path: string;
    authorization: string | undefined;
    apiKey: string | undefined;
  }>;
  close: () => Promise<void>;
}

async function startFakeModelProvider(): Promise<E2eFakeModelProvider> {
  const modelRequests: E2eFakeModelProvider["modelRequests"] = [];
  const server = http.createServer((req, res) => {
    const url = req.url ?? "/";
    if (req.method === "GET" && url === "/v1/models") {
      modelRequests.push({
        path: url,
        authorization: req.headers.authorization,
        apiKey: typeof req.headers["x-api-key"] === "string" ? req.headers["x-api-key"] : undefined,
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          object: "list",
          data: [{ id: "custom-fast" }, { id: "custom-pro" }],
        }),
      );
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { message: "Unknown fake provider route" } }));
  });
  const port = await new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Fake model provider has no port"));
        return;
      }
      resolve(address.port);
    });
  });
  return {
    url: `http://127.0.0.1:${port}`,
    modelRequests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

interface E2eFakeGoogle {
  url: string;
  tokenRequests: URLSearchParams[];
  revokeTokens: string[];
  draftRawMessages: string[];
  calendarCreateBodies: Array<Record<string, unknown>>;
  gmailListRequests: number;
  calendarListRequests: number;
  close: () => Promise<void>;
}

function decodeBase64Url(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
  return Buffer.from(padded, "base64").toString("utf8");
}

async function startFakeGoogle(): Promise<E2eFakeGoogle> {
  const tokenRequests: URLSearchParams[] = [];
  const revokeTokens: string[] = [];
  const draftRawMessages: string[] = [];
  const calendarCreateBodies: Array<Record<string, unknown>> = [];
  let gmailListRequests = 0;
  let calendarListRequests = 0;
  let issuedAccessTokens = new Set<string>();
  let accessCounter = 0;

  const json = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(body));
  };

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const path = url.pathname;
      const method = req.method ?? "GET";
      const body = Buffer.concat(chunks).toString("utf8");

      if (method === "GET" && path === "/oauth/authorize") {
        const redirectUri = url.searchParams.get("redirect_uri");
        const state = url.searchParams.get("state") ?? "";
        if (!redirectUri) {
          json(res, 400, { error: "missing redirect_uri" });
          return;
        }
        const target = new URL(redirectUri);
        target.searchParams.set("code", "e2e-google-code");
        target.searchParams.set("state", state);
        res.writeHead(302, { location: target.toString() });
        res.end();
        return;
      }

      if (method === "POST" && path === "/oauth/token") {
        const params = new URLSearchParams(body);
        tokenRequests.push(params);
        if (params.get("grant_type") === "authorization_code") {
          accessCounter += 1;
          const token = `e2e-access-token-${accessCounter}`;
          issuedAccessTokens.add(token);
          json(res, 200, {
            access_token: token,
            refresh_token: "e2e-refresh-token-1",
            expires_in: 3600,
            token_type: "Bearer",
            scope:
              "openid email https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/calendar",
          });
          return;
        }
        if (params.get("grant_type") === "refresh_token") {
          accessCounter += 1;
          const token = `e2e-access-token-${accessCounter}`;
          issuedAccessTokens.add(token);
          json(res, 200, {
            access_token: token,
            expires_in: 3600,
            token_type: "Bearer",
          });
          return;
        }
        json(res, 400, { error: "unsupported_grant_type" });
        return;
      }

      if (method === "POST" && path === "/oauth/revoke") {
        revokeTokens.push(new URLSearchParams(body).get("token") ?? "");
        json(res, 200, {});
        return;
      }

      if (method === "GET" && path === "/oauth/userinfo") {
        json(res, 200, { email: "owner@example.com" });
        return;
      }

      if (path.startsWith("/gmail/v1/users/me") || path.startsWith("/calendar/v3")) {
        const auth = req.headers.authorization ?? "";
        const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        if (!issuedAccessTokens.has(token)) {
          json(res, 401, { error: { code: 401, message: "Invalid Credentials" } });
          return;
        }
      }

      if (method === "GET" && path === "/gmail/v1/users/me/messages") {
        gmailListRequests += 1;
        json(res, 200, {
          messages: [
            { id: "msg-1", threadId: "thread-1" },
            { id: "msg-2", threadId: "thread-2" },
          ],
        });
        return;
      }

      const gmailMessageMatch = path.match(/^\/gmail\/v1\/users\/me\/messages\/([^/]+)$/);
      if (method === "GET" && gmailMessageMatch?.[1]) {
        const id = decodeURIComponent(gmailMessageMatch[1]);
        json(res, 200, {
          id,
          threadId: `thread-${id}`,
          labelIds: ["INBOX"],
          snippet: `Snippet for ${id}`,
          payload: {
            mimeType: "text/plain",
            headers: [
              { name: "From", value: "Alice <alice@example.com>" },
              { name: "Subject", value: "Welcome to Gmail" },
              { name: "Date", value: "Wed, 1 Apr 2026 08:00:00 +0000" },
            ],
            body: {
              data: Buffer.from("Hello from fake Gmail").toString("base64url"),
            },
          },
        });
        return;
      }

      if (method === "POST" && path === "/gmail/v1/users/me/drafts") {
        const parsed = JSON.parse(body || "{}") as { message?: { raw?: string } };
        draftRawMessages.push(decodeBase64Url(parsed.message?.raw ?? ""));
        json(res, 200, {
          id: "draft-1",
          message: { id: "msg-draft-1", threadId: "thread-draft-1" },
        });
        return;
      }

      if (method === "POST" && path === "/gmail/v1/users/me/messages/send") {
        json(res, 200, { id: "sent-1", threadId: "thread-sent-1", labelIds: ["SENT"] });
        return;
      }

      if (method === "GET" && path === "/calendar/v3/calendars/primary/events") {
        calendarListRequests += 1;
        json(res, 200, {
          items: [
            {
              id: "evt-1",
              summary: "Team sync",
              status: "confirmed",
              start: { dateTime: "2026-05-01T09:00:00.000Z" },
              end: { dateTime: "2026-05-01T10:00:00.000Z" },
            },
          ],
        });
        return;
      }

      if (method === "POST" && path === "/calendar/v3/freeBusy") {
        json(res, 200, {
          calendars: {
            primary: {
              busy: [
                {
                  start: "2026-05-01T09:00:00.000Z",
                  end: "2026-05-01T10:00:00.000Z",
                },
              ],
            },
          },
        });
        return;
      }

      if (method === "POST" && path === "/calendar/v3/calendars/primary/events") {
        const parsed = JSON.parse(body || "{}") as Record<string, unknown>;
        calendarCreateBodies.push(parsed);
        json(res, 200, {
          id: "evt-created-1",
          status: "confirmed",
          ...parsed,
        });
        return;
      }

      json(res, 404, { error: { message: "Unknown fake Google route" } });
    });
  });
  const port = await new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      resolve(address.port);
    });
  });
  return {
    url: `http://127.0.0.1:${port}`,
    tokenRequests,
    revokeTokens,
    draftRawMessages,
    calendarCreateBodies,
    get gmailListRequests() {
      return gmailListRequests;
    },
    get calendarListRequests() {
      return calendarListRequests;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

async function waitForCondition<T>(
  check: () => T | null | undefined | false,
  timeoutMs = 8_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("Timed out waiting for condition");
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Unable to allocate a free port"));
        return;
      }
      const { port } = address;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

interface ManagedProcess {
  child: ChildProcess;
  output: () => string;
}

function startNodeProcess(
  scriptPath: string,
  env: Record<string, string>,
  label: string,
  options: { tsx?: boolean; cwd?: string } = {},
): ManagedProcess {
  let buffer = "";
  const args = options.tsx ? ["--import", "tsx", scriptPath] : [scriptPath];
  const child = spawn(process.execPath, args, {
    cwd: options.cwd ?? REPO_ROOT,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const collect = (chunk: Buffer) => {
    buffer += chunk.toString("utf8");
    if (process.env.MUSE_E2E_VERBOSE === "1") {
      process.stdout.write(`[${label}] ${chunk.toString("utf8")}`);
    }
  };
  child.stdout?.on("data", collect);
  child.stderr?.on("data", collect);
  return { child, output: () => buffer };
}

async function waitForHttp(
  url: string,
  managed: ManagedProcess,
  label: string,
  timeoutMs = 15_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    if (managed.child.exitCode !== null) {
      throw new Error(
        `${label} exited early with code ${managed.child.exitCode}:\n${managed.output()}`,
      );
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (response.ok) return;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(
    `${label} did not become ready at ${url} (${String(lastError)}):\n${managed.output()}`,
  );
}

async function stopProcess(managed: ManagedProcess | null): Promise<void> {
  if (!managed) return;
  const { child } = managed;
  if (child.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    child.once("exit", finish);
    child.kill("SIGTERM");
    setTimeout(() => {
      if (!settled) {
        child.kill("SIGKILL");
        finish();
      }
    }, 3_000).unref();
  });
}

function findChromiumExecutable(): string {
  const candidates: string[] = [];
  if (process.env.MUSE_CHROMIUM_BIN) {
    candidates.push(process.env.MUSE_CHROMIUM_BIN);
  }

  const playwrightCache = path.join(os.homedir(), ".cache", "ms-playwright");
  if (existsSync(playwrightCache)) {
    const dirs = readdirSync(playwrightCache)
      .filter((name) => name.startsWith("chromium-"))
      .sort()
      .reverse();
    for (const dir of dirs) {
      candidates.push(
        path.join(playwrightCache, dir, "chrome-linux64", "chrome"),
        path.join(playwrightCache, dir, "chrome-linux", "chrome"),
        path.join(
          playwrightCache,
          dir,
          "chrome-mac-arm64",
          "Chromium.app",
          "Contents",
          "MacOS",
          "Chromium",
        ),
        path.join(
          playwrightCache,
          dir,
          "chrome-mac",
          "Chromium.app",
          "Contents",
          "MacOS",
          "Chromium",
        ),
      );
    }
  }

  candidates.push(
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  );

  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error(
      "No Chromium executable found. Set MUSE_CHROMIUM_BIN or install Playwright Chromium.",
    );
  }
  return found;
}

interface BrowserTargetSite {
  url: string;
  requests: string[];
  slowRequested: Promise<void>;
  releaseSlow: () => void;
  close: () => Promise<void>;
}

async function startBrowserTargetSite(): Promise<BrowserTargetSite> {
  const requests: string[] = [];
  let resolveSlowRequested!: () => void;
  const slowRequested = new Promise<void>((resolve) => {
    resolveSlowRequested = resolve;
  });
  let releaseSlow!: () => void;
  const slowResponseGate = new Promise<void>((resolve) => {
    releaseSlow = resolve;
  });
  const server = http.createServer((req, res) => {
    const url = req.url ?? "/";
    if (url === "/favicon.ico") {
      res.writeHead(204);
      res.end();
      return;
    }
    requests.push(url);
    if (url === "/slow") {
      resolveSlowRequested();
      void slowResponseGate.then(() => {
        const html =
          "<!doctype html><html><head><title>Slow Page</title></head><body>slow done</body></html>";
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(html);
      });
      return;
    }
    if (url === "/page") {
      const html = [
        "<!doctype html><html><head><title>Target Live Page</title></head><body>",
        "<h1>Live browser target</h1>",
        '<a id="slow" href="/slow">Open slow page</a>',
        "</body></html>",
      ].join("");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  });
  server.listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    slowRequested,
    releaseSlow,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

async function main(): Promise<void> {
  const cacheRoot = path.join(REPO_ROOT, ".cache");
  mkdirSync(cacheRoot, { recursive: true });
  const screenshotsDir = path.join(cacheRoot, "screenshots");
  mkdirSync(screenshotsDir, { recursive: true });
  const tempDir = mkdtempSync(path.join(cacheRoot, "e2e-"));

  let sandboxProcess: ManagedProcess | null = null;
  let controlProcess: ManagedProcess | null = null;
  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  let webhookReceiver: E2eWebhookReceiver | null = null;
  let fakeGoogle: E2eFakeGoogle | null = null;
  let fakeModelProvider: E2eFakeModelProvider | null = null;
  let mcpServer: McpTestServer | null = null;

  let browserTarget: BrowserTargetSite | null = null;
  try {
    const sandboxPort = await getFreePort();
    const controlPort = await getFreePort();
    const sentinelProxyPort = await getFreePort();
    const baseUrl = `http://localhost:${controlPort}`;
    const executablePath = findChromiumExecutable();
    browserTarget = await startBrowserTargetSite();
    fakeGoogle = await startFakeGoogle();
    fakeModelProvider = await startFakeModelProvider();
    mcpServer = await startMcpTestServer({
      transport: "http",
      expectedAuth: "Bearer e2e-mcp-secret-token",
    });

    log(`starting sandbox on ${sandboxPort}`);
    const sandboxWorkspace = path.join(tempDir, "sandbox-workspace");
    sandboxProcess = startNodeProcess(
      path.join(REPO_ROOT, "packages/sandbox/dist/index.js"),
      {
        MUSE_SANDBOX_HOST: "127.0.0.1",
        MUSE_SANDBOX_PORT: String(sandboxPort),
        MUSE_SANDBOX_WORKSPACE_ROOT: sandboxWorkspace,
        MUSE_SANDBOX_BROWSER_PROFILE: path.join(tempDir, "browser-profile"),
        MUSE_SANDBOX_BROWSER_HEADLESS: "1",
        MUSE_CHROMIUM_BIN: executablePath,
        MUSE_BROWSER_IGNORE_HTTPS_ERRORS: "1",
        MUSE_BROWSER_PROXY_BYPASS: "<-loopback>",
        MUSE_BROWSER_DEFAULT_TIMEOUT_MS: "20000",
        HTTP_PROXY: `http://127.0.0.1:${sentinelProxyPort}`,
        HTTPS_PROXY: `http://127.0.0.1:${sentinelProxyPort}`,
        http_proxy: `http://127.0.0.1:${sentinelProxyPort}`,
        https_proxy: `http://127.0.0.1:${sentinelProxyPort}`,
      },
      "sandbox",
    );
    await waitForHttp(`http://127.0.0.1:${sandboxPort}/health`, sandboxProcess, "sandbox");

    const sandboxUrlFile = path.join(tempDir, "sandbox.url");
    log(`starting control plane with deterministic LlmGateway stub on ${controlPort}`);
    controlProcess = startNodeProcess(
      path.join(REPO_ROOT, "packages/control-plane/scripts/e2e-control-plane.ts"),
      {
        MUSE_HOST: "127.0.0.1",
        PORT: String(controlPort),
        MUSE_DATA_DIR: tempDir,
        MUSE_DB_PATH: path.join(tempDir, "muse.sqlite3"),
        MUSE_MASTER_KEY: TEST_MASTER_KEY_B64,
        MUSE_WEB_DIST: path.join(REPO_ROOT, "packages/web/dist"),
        MUSE_SANDBOX_URL_FILE: sandboxUrlFile,
        MUSE_SENTINEL_PROXY_PORT: String(sentinelProxyPort),
        MUSE_E2E_BROWSER_TARGET_URL: browserTarget.url,
        MUSE_E2E_GOOGLE_BASE_URL: fakeGoogle.url,
      },
      "control",
      { tsx: true },
    );
    await waitForHttp(`${baseUrl}/api/health`, controlProcess, "control plane");
    // Mirror up.sh: the Control Plane starts first and discovers the Sandbox
    // address dynamically once /data/sandbox.url is written.
    writeFileSync(sandboxUrlFile, `http://127.0.0.1:${sandboxPort}\n`, "utf8");

    log(`launching Chromium at ${executablePath}`);
    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    context = await browser.newContext({
      viewport: { width: 1440, height: Number(process.env.MUSE_E2E_VIEWPORT_HEIGHT ?? 900) },
      colorScheme: "light",
    });
    const page = await context.newPage();
    const webauthnSession = await context.newCDPSession(page);
    await webauthnSession.send("WebAuthn.enable");
    await webauthnSession.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    log("attached a Chromium virtual WebAuthn authenticator for Passkey flows");

    const verifyDir = "/tmp/muse-v12-verify";
    mkdirSync(verifyDir, { recursive: true });
    const verifyDirV13 = "/tmp/muse-v13-verify";
    mkdirSync(verifyDirV13, { recursive: true });
    const isMobileViewport = async () =>
      page.evaluate(() => window.matchMedia("(max-width: 767px)").matches);
    const openSidebar = async () => {
      if (await isMobileViewport()) {
        if ((await page.getByTestId("sidebar").getAttribute("data-collapsed")) === "true") {
          await page.getByTestId("sidebar-toggle").click();
          await page.waitForFunction(
            () =>
              document.querySelector('[data-testid="sidebar"]')?.getAttribute("data-collapsed") ===
              "false",
          );
        }
        return;
      }
      const sidebarEl = page.getByTestId("sidebar");
      if ((await sidebarEl.getAttribute("data-collapsed")) === "true") {
        await page.getByTestId("sidebar-toggle").click();
        await page.waitForFunction(
          () =>
            document.querySelector('[data-testid="sidebar"]')?.getAttribute("data-collapsed") ===
            "false",
        );
      }
    };
    const closeSettingsIfOpen = async () => {
      if ((await page.getByTestId("memory-manager-dialog").count()) > 0) {
        await page.getByTestId("memory-manager-close").click();
        await page.waitForFunction(
          () => !document.querySelector('[data-testid="memory-manager-dialog"]'),
        );
      }
      if ((await page.getByTestId("settings-modal").count()) > 0) {
        await page.getByTestId("settings-close").click();
        await page.waitForFunction(() => !document.querySelector('[data-testid="settings-modal"]'));
      }
    };
    const openSettings = async (
      tab:
        | "general"
        | "models"
        | "browser"
        | "connectors"
        | "vault"
        | "permissions"
        | "notifications"
        | "data"
        | "wallet"
        | "devices"
        | "help"
        | "legal" = "general",
    ) => {
      if ((await page.getByTestId("memory-manager-dialog").count()) > 0) {
        await page.getByTestId("memory-manager-close").click();
        await page.waitForFunction(
          () => !document.querySelector('[data-testid="memory-manager-dialog"]'),
        );
      }
      if ((await page.getByTestId("settings-modal").count()) === 0) {
        if (await isMobileViewport()) {
          if ((await page.getByTestId("mobile-menu-popover").count()) === 0) {
            await page.getByTestId("mobile-more-button").click();
          }
          await page.getByTestId("mobile-settings-button").click();
        } else {
          await page.getByTestId("rail-menu").click();
          await page.getByTestId("rail-menu-settings").click();
        }
        await page.getByTestId("settings-modal").waitFor();
      }
      if (await isMobileViewport()) {
        await page.getByTestId(`settings-mobile-tab-${tab}`).click();
      } else {
        await page.getByTestId(`settings-nav-${tab}`).click();
      }
      await page.waitForTimeout(200);
    };
    const navTo = async (testId: string) => {
      if (testId === "nav-memory") {
        await openSettings("data");
        await page.getByTestId("memory-manage-open").click();
        await page.getByTestId("memory-create-form").waitFor();
        return;
      }
      const settingsTab =
        testId === "nav-settings" || testId === "nav-usage"
          ? "general"
          : testId === "nav-routines"
            ? "notifications"
            : testId === "nav-connectors"
              ? "connectors"
              : testId === "nav-sentinel"
                ? "permissions"
                : null;
      if (settingsTab) {
        await openSettings(settingsTab as Parameters<typeof openSettings>[0]);
        return;
      }
      if (testId === "nav-main" || testId === "nav-library") {
        await closeSettingsIfOpen();
        const mobile = await isMobileViewport();
        const target =
          testId === "nav-main"
            ? mobile
              ? "mobile-nav-chat"
              : "rail-chat"
            : mobile
              ? "mobile-nav-library"
              : "rail-library";
        await page.getByTestId(target).click();
        await page.waitForTimeout(380);
        return;
      }
      await openSidebar();
      await page.getByTestId(testId).click();
      await page.waitForTimeout(380);
    };
    const openAssistantTab = async (tab: number) => {
      await page.getByTestId("floating-assistant-avatar").click();
      await page.waitForFunction(
        () =>
          document.querySelector('[data-testid="assistant-drawer"]')?.getAttribute("data-open") ===
          "true",
      );
      await page.getByTestId(`assistant-tab-${tab}`).click();
    };
    const closeAssistant = async () => {
      await page.getByTestId("assistant-drawer-close").click();
      await page.waitForFunction(
        () =>
          document.querySelector('[data-testid="assistant-drawer"]')?.getAttribute("data-open") ===
          "false",
      );
    };
    const viewTitle = async () =>
      (await page.getByTestId("view-title").textContent())?.trim() ?? "";

    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "设置你的私人 Muse" }).waitFor();
    assert.equal(await page.locator("html").getAttribute("lang"), "zh-CN");
    assert.equal(
      await page.evaluate(() => document.documentElement.classList.contains("dark")),
      false,
      "default theme must be the clean Meta Muse light theme",
    );
    assert.equal(
      await page.evaluate(() => getComputedStyle(document.body).backgroundColor),
      "rgb(252, 252, 252)",
      "default canvas must be the live Meta Muse #fcfcfc light mode",
    );
    const setupText = await page.locator("body").innerText();
    assert.ok(!/invite code|upgrade your plan|billing portal/i.test(setupText));
    assert.match(setupText, /设置你的私人 Muse/);
    assert.match(setupText, /主人通行短语/);
    await page.waitForTimeout(650);
    await page.screenshot({
      path: path.join(screenshotsDir, "setup.png"),
      fullPage: true,
    });
    await page.screenshot({
      path: path.join(verifyDir, "01-setup-zh-light.png"),
      fullPage: true,
    });
    log("first-run setup renders in Simplified Chinese with default light theme and no billing UI");

    await page.getByLabel("主人通行短语", { exact: true }).fill(OWNER_PASSWORD);
    await page.getByLabel("确认通行短语", { exact: true }).fill(OWNER_PASSWORD);
    await page.getByRole("button", { name: /创建主人并进入/ }).click();
    await page.getByTestId("view-title").waitFor();
    assert.equal(await viewTitle(), "主聊天");
    await page.getByTestId("sidebar").waitFor();
    assert.equal(
      await page.getByTestId("sidebar").getAttribute("data-collapsed"),
      "false",
      "context sidebar starts expanded next to the 72px icon rail on desktop",
    );
    await page.getByTestId("floating-assistant-avatar").waitFor();
    const avatarPillText = await page.getByTestId("floating-assistant-avatar").innerText();
    assert.match(avatarPillText, /Phoenix/);
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="security-status"]');
      return el?.textContent?.includes("凭证库已解锁") && el.textContent.includes("沙箱在线");
    });
    const securityText = await page.getByTestId("security-status").textContent();
    assert.match(securityText ?? "", /凭证库已解锁/);
    assert.match(securityText ?? "", /沙箱在线/);
    await page.waitForFunction(() => {
      const form = document.querySelector('[data-testid="chat-composer-form"]');
      return form !== null;
    });
    await page.waitForTimeout(750);
    const avatarGeometry = await page.evaluate(() => {
      const avatar = document.querySelector('[data-testid="floating-assistant-avatar"]');
      const scroller = document.querySelector('[data-testid="main-scroll"]');
      const avatarRect = avatar?.getBoundingClientRect();
      const scrollerRect = scroller?.getBoundingClientRect();
      const drawer = document
        .querySelector('[data-testid="assistant-drawer"]')
        ?.getBoundingClientRect();
      return {
        avatarCenter: avatarRect ? avatarRect.left + avatarRect.width / 2 : null,
        stageCenter: scrollerRect ? scrollerRect.left + scrollerRect.width / 2 : null,
        top: avatarRect?.top ?? null,
        drawerWidth: drawer?.width ?? null,
      };
    });
    assert.ok(
      Math.abs((avatarGeometry.drawerWidth ?? 999) - 0) <= 1,
      `closed status drawer should collapse to width 0 in the desktop flex row, got ${avatarGeometry.drawerWidth}`,
    );
    assert.ok(avatarGeometry.avatarCenter !== null && avatarGeometry.stageCenter !== null);
    assert.ok(
      Math.abs(avatarGeometry.avatarCenter - avatarGeometry.stageCenter) <= 4,
      `floating Phoenix avatar should be centered at the top of the chat stage, got ${JSON.stringify(avatarGeometry)}`,
    );
    assert.ok((avatarGeometry.top ?? 999) < 30, "floating avatar sits near the top edge");
    assert.equal(await page.getByTestId("chat-top-fade").count(), 1);
    const pointerCursor = await page.evaluate(() => {
      const button = document.querySelector('[data-testid="floating-assistant-avatar"]');
      return button ? getComputedStyle(button).cursor : null;
    });
    assert.equal(pointerCursor, "pointer", "Tailwind v4 buttons must show a pointer cursor");
    await page.screenshot({
      path: path.join(verifyDirV13, "v13-avatar-closed.png"),
      fullPage: false,
    });
    await page.screenshot({
      path: path.join(screenshotsDir, "shell-light.png"),
      fullPage: true,
    });
    await page.screenshot({
      path: path.join(verifyDir, "02-main-chat-empty-zh-light.png"),
      fullPage: true,
    });
    log(
      "owner setup completes in Chinese light mode with floating avatar and Vault + Sandbox status",
    );

    const anonRequest = await context.request.get(`${baseUrl}/api/system/overview`, {
      headers: { cookie: "" },
    });
    assert.equal(anonRequest.status(), 401, "request without session must be rejected");
    const authRequest = await context.request.get(`${baseUrl}/api/system/overview`);
    assert.equal(authRequest.status(), 200);
    log("protected API rejects anonymous access and accepts session cookie");

    // Floating assistant avatar smoothly opens and closes the right Assistant Drawer
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="assistant-drawer"]')?.getAttribute("data-open") ===
        "false",
    );
    const drawerTransition = await page.evaluate(() => {
      const drawer = document.querySelector('[data-testid="assistant-drawer"]');
      const style = drawer ? getComputedStyle(drawer) : null;
      return {
        transitionProperty: style?.transitionProperty ?? "",
        transitionDuration: style?.transitionDuration ?? "",
        translate: style?.translate ?? "",
      };
    });
    assert.match(drawerTransition.transitionProperty, /translate/);
    assert.ok(drawerTransition.transitionDuration.includes("0.34s"));
    assert.notEqual(drawerTransition.translate, "none");
    await page.getByTestId("floating-assistant-avatar").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="assistant-drawer"]')?.getAttribute("data-open") ===
        "true",
    );
    await page.waitForTimeout(400);
    const openedTranslate = await page.evaluate(
      () => getComputedStyle(document.querySelector('[data-testid="assistant-drawer"]')!).translate,
    );
    assert.notEqual(openedTranslate, drawerTransition.translate);
    assert.ok(
      openedTranslate === "none" || openedTranslate.startsWith("0"),
      `drawer should slide to its resting position, got translate=${openedTranslate}`,
    );
    const reflow = await page.evaluate(() => {
      const drawer = document
        .querySelector('[data-testid="assistant-drawer"]')
        ?.getBoundingClientRect();
      const scroller = document
        .querySelector('[data-testid="main-scroll"]')
        ?.getBoundingClientRect();
      const avatarLayer = document.querySelector('[data-testid="floating-avatar-layer"]');
      return {
        drawerWidth: drawer?.width ?? 0,
        drawerLeft: drawer?.left ?? 0,
        scrollerRight: scroller?.right ?? 0,
        scrollerWidth: scroller?.width ?? 0,
        avatarOpacity: avatarLayer ? getComputedStyle(avatarLayer).opacity : null,
      };
    });
    assert.equal(
      reflow.avatarOpacity,
      "0",
      "floating Phoenix avatar fades out when the drawer opens",
    );
    assert.ok(
      Math.abs(reflow.drawerWidth - 360) <= 2,
      `right status drawer should take a 360px flex column, got ${reflow.drawerWidth}`,
    );
    assert.ok(
      reflow.scrollerRight <= reflow.drawerLeft + 1,
      `status drawer must reflow the chat as a flex sibling instead of overlaying it (${JSON.stringify(reflow)})`,
    );
    await page.screenshot({
      path: path.join(verifyDirV13, "v13-drawer-open-reflow.png"),
      fullPage: false,
    });
    const drawerText = await page.getByTestId("assistant-drawer").innerText();
    assert.match(drawerText, /Phoenix/);
    assert.match(drawerText, /已连接|正在预热|正在工作/);
    assert.match(drawerText, /预定任务/);
    assert.equal(await page.getByTestId("assistant-tab-0").count(), 1);
    assert.equal(await page.getByTestId("assistant-tab-3").count(), 1);
    await page.screenshot({
      path: path.join(verifyDir, "03-assistant-drawer-zh-light.png"),
      fullPage: false,
    });
    await page.getByTestId("assistant-avatar-edit").click();
    await page.getByTestId("assistant-name-input").fill("小凤凰");
    await page.waitForFunction(
      () =>
        (document.querySelector('[data-testid="assistant-name-input"]') as HTMLInputElement | null)
          ?.value === "小凤凰",
    );
    await page.getByTestId("assistant-profile-save").click();
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="assistant-name"]')?.textContent?.includes("小凤凰"),
    );
    await page.getByTestId("assistant-name-input").waitFor({ state: "detached" });
    await page.getByTestId("assistant-avatar-edit").click();
    await page.getByTestId("assistant-name-input").fill("Phoenix");
    await page.waitForFunction(
      () =>
        (document.querySelector('[data-testid="assistant-name-input"]') as HTMLInputElement | null)
          ?.value === "Phoenix",
    );
    await page.getByTestId("assistant-profile-save").click();
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="assistant-name"]')?.textContent?.includes("Phoenix"),
    );
    await page.getByTestId("assistant-name-input").waitFor({ state: "detached" });
    log("assistant profile name edits persist through the Assistant Profile API");
    await closeAssistant();
    await page.getByTestId("floating-assistant-avatar").waitFor({ state: "visible" });
    await page.waitForTimeout(380);
    assert.equal(
      await page.getByTestId("floating-assistant-avatar").getAttribute("data-open"),
      "false",
    );
    log(
      "floating avatar smoothly slides open the right Assistant Drawer and collapses back to the avatar pill",
    );

    // Slim collapsible left Side Chat drawer
    await openSidebar();
    const sideDrawerText = await page.getByTestId("sidebar").innerText();
    assert.match(sideDrawerText, /旁聊/);
    assert.match(sideDrawerText, /主聊天/);
    await page.getByTestId("sidebar-close").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="sidebar"]')?.getAttribute("data-collapsed") ===
        "true",
    );
    log("left edge slim Side Chat drawer opens and collapses cleanly");

    // Chinese Settings: custom cloud provider CRUD, custom model fetch + routing
    await openSettings("models");
    const anthropicCard = page.getByTestId("provider-card-anthropic");
    await anthropicCard.waitFor();
    const anthropicKey = "sk-ant-e2e-secret-key-7788";
    await page.getByLabel("Anthropic API 密钥", { exact: true }).fill(anthropicKey);
    await anthropicCard.getByRole("button", { name: /保存密钥/ }).click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="provider-mask-anthropic"]')
        ?.textContent?.includes("7788"),
    );
    assert.match(await anthropicCard.innerText(), /已配置/);
    assert.ok(!(await page.locator("body").innerText()).includes(anthropicKey));
    log("Chinese settings stores a masked built-in provider key in the Vault");

    const customKey = "e2e-custom-provider-key";
    await page.getByTestId("custom-provider-name").fill("E2E 自定义网关");
    await page.getByTestId("custom-provider-protocol").selectOption("openai-compatible");
    await page.getByTestId("custom-provider-base-url").fill(`${fakeModelProvider!.url}/v1`);
    await page.getByTestId("custom-provider-api-key").fill(customKey);
    await page.getByTestId("custom-provider-headers").fill("X-E2E-Test: yes");
    await page.getByTestId("custom-provider-submit").click();
    const customProviderCard = page
      .getByTestId("custom-provider-card")
      .filter({ hasText: "E2E 自定义网关" });
    await customProviderCard.waitFor({ timeout: 15_000 });
    const customProviderId = await customProviderCard.getAttribute("data-provider-id");
    assert.ok(customProviderId, "custom provider card should expose its id");
    assert.match(await page.getByTestId("settings-notice").innerText(), /已添加/);
    assert.ok(
      !(await page.locator("body").innerText()).includes(customKey),
      "custom provider API key must never be echoed back in plain text",
    );

    await customProviderCard.getByTestId("custom-provider-edit").click();
    await page.getByTestId("custom-provider-name").fill("E2E 自定义网关 Pro");
    await page.getByTestId("custom-provider-submit").click();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[data-testid="custom-provider-card"]')].some(
        (card) =>
          card.textContent?.includes("E2E 自定义网关 Pro") &&
          card.getAttribute("data-provider-id") !== null,
      ),
    );
    const updatedCustomCard = page
      .getByTestId("custom-provider-card")
      .filter({ hasText: "E2E 自定义网关 Pro" });
    await updatedCustomCard.getByTestId("custom-provider-test").click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="settings-notice"]')
        ?.textContent?.includes("连接测试成功"),
    );
    assert.ok(
      fakeModelProvider!.modelRequests.some(
        (request) => request.authorization === `Bearer ${customKey}`,
      ),
      "custom provider test must reach the configured Base URL with its Vault key",
    );
    await updatedCustomCard.getByTestId("custom-provider-fetch-models").click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="settings-notice"]')
        ?.textContent?.includes("拉取 2 个模型"),
    );
    await updatedCustomCard.getByTestId("custom-provider-model").first().waitFor();
    assert.match(await updatedCustomCard.innerText(), /custom-fast/);
    assert.match(await updatedCustomCard.innerText(), /custom-pro/);

    await updatedCustomCard.getByTestId("custom-provider-model-input").fill("custom-manual");
    await updatedCustomCard.getByTestId("custom-provider-model-add").click();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[data-testid="custom-provider-model"]')].some((chip) =>
        chip.textContent?.includes("custom-manual"),
      ),
    );
    const reasoningRoute = page.getByTestId("model-route-reasoning");
    await page.getByLabel("推理服务商", { exact: true }).selectOption(customProviderId!);
    await page.getByLabel("推理模型", { exact: true }).selectOption("custom-fast");
    await reasoningRoute.getByRole("button", { name: /^保存$/ }).click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="settings-notice"]')
        ?.textContent?.includes("推理模型路由已保存"),
    );
    await customProviderCard.scrollIntoViewIfNeeded();
    await page.waitForTimeout(350);
    await page.screenshot({
      path: path.join(verifyDir, "04-settings-custom-provider-zh-light.png"),
      fullPage: true,
    });
    log(
      "Chinese settings adds, edits, tests, fetches models and routes a custom OpenAI-compatible provider",
    );

    // Chinese views snapshots across every workspace area
    await navTo("nav-memory");
    await page.getByTestId("memory-create-form").waitFor();
    await page.screenshot({
      path: path.join(verifyDir, "05-memory-zh-light.png"),
      fullPage: true,
    });
    await navTo("nav-routines");
    await page.getByTestId("routines-view").waitFor();
    await page.screenshot({
      path: path.join(verifyDir, "06-routines-zh-light.png"),
      fullPage: true,
    });
    await navTo("nav-connectors");
    await page.getByTestId("connectors-view").waitFor();
    await page.screenshot({
      path: path.join(verifyDir, "07-connectors-zh-light.png"),
      fullPage: true,
    });
    await navTo("nav-library");
    await page.getByTestId("library-view").waitFor();
    await page.screenshot({
      path: path.join(verifyDir, "08-library-zh-light.png"),
      fullPage: true,
    });
    await navTo("nav-sentinel");
    await page.getByTestId("policy-list").waitFor();
    await page.screenshot({
      path: path.join(verifyDir, "09-sentinel-zh-light.png"),
      fullPage: true,
    });
    await navTo("nav-usage");
    await page.getByTestId("usage-dashboard").waitFor();
    await page.screenshot({
      path: path.join(verifyDir, "10-usage-zh-light.png"),
      fullPage: true,
    });
    log("all Chinese workspace views render in light mode and are captured");

    // Chinese chat flow (run in a temporary Side Chat so the fixed Main Chat stays clean for legacy tests)
    await navTo("nav-main");
    assert.equal(await viewTitle(), "主聊天");
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="connection-status"]')?.getAttribute("data-state") ===
        "online",
    );
    await openSidebar();
    await page.getByTestId("new-side-chat").click();
    await page.locator('[data-testid="side-chat-item"]').first().waitFor();
    await page.waitForTimeout(200);
    const chineseThreadId = await page
      .locator('[data-testid="side-chat-item"]')
      .first()
      .getAttribute("data-thread-id");
    assert.ok(chineseThreadId, "temporary Side Chat should expose its thread id");
    await page.getByTestId("chat-composer").fill("vps options");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        document.querySelectorAll('[data-testid="quick-option"]').length >= 3 &&
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("你选哪个？"),
      undefined,
      { timeout: 20_000 },
    );
    const quickOptionText = await page.locator('[data-testid="quick-option"]').first().innerText();
    assert.match(quickOptionText, /买 RackNerd/);
    const quickOptionStyle = await page
      .locator('[data-testid="quick-option"]')
      .first()
      .evaluate((el) => getComputedStyle(el).borderTopStyle);
    assert.equal(quickOptionStyle, "dashed");
    await page.screenshot({
      path: path.join(screenshotsDir, "main-chat.png"),
      fullPage: true,
    });
    await page.waitForTimeout(400);
    await page.screenshot({
      path: path.join(verifyDir, "11-chat-quick-options-zh-light.png"),
      fullPage: true,
    });

    await page.getByTestId("quick-option").filter({ hasText: "买 RackNerd" }).click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("Echo: 买 RackNerd $21.99/年 1核1G，帮我下单"),
      undefined,
      { timeout: 20_000 },
    );
    log("dashed quick-option buttons send their sendText immediately when clicked");

    await page.getByTestId("chat-composer").fill("research vps with subagent");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("已完成 VPS 调研，推荐 RackNerd"),
      undefined,
      { timeout: 30_000 },
    );
    log("agent spawns a Sub-agent Run and streams its grouped timeline");

    // Assistant Drawer activity cards -> light two-column Task Detail modal
    await page.getByTestId("floating-assistant-avatar").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="assistant-drawer"]')?.getAttribute("data-open") ===
        "true",
    );
    await page.getByTestId("assistant-tab-0").click();
    await page.getByTestId("activity-card").first().waitFor({ timeout: 15_000 });
    const activityCardCount = await page.getByTestId("activity-card").count();
    assert.ok(activityCardCount >= 3, `expected daily activity cards, got ${activityCardCount}`);
    await page.waitForTimeout(300);
    await page.screenshot({
      path: path.join(verifyDir, "12-assistant-activity-cards-zh-light.png"),
      fullPage: false,
    });
    await page.getByTestId("activity-card").first().click();
    await page.getByTestId("task-detail-modal").waitFor({ timeout: 15_000 });
    await page.getByTestId("task-subagent-group").first().waitFor({ timeout: 15_000 });
    const modalText = await page.getByTestId("task-detail-modal").innerText();
    assert.match(modalText, /已完成/);
    assert.match(modalText, /摘要/);
    assert.match(modalText, /子智能体 01/);
    assert.match(modalText, /实时浏览器|接管/);
    const subagentSteps = page
      .getByTestId("task-subagent-group")
      .first()
      .getByTestId("task-timeline-step");
    const subagentStepCount = await subagentSteps.count();
    assert.ok(subagentStepCount >= 2, "sub-agent timeline should contain grouped steps");
    let foundSubagentOutput = false;
    for (let index = 0; index < subagentStepCount; index += 1) {
      await subagentSteps.nth(index).click();
      const output = page.getByTestId("task-step-output");
      if ((await output.count()) > 0) {
        const text = await output.first().innerText();
        if (text.includes("vps-ok")) {
          foundSubagentOutput = true;
          break;
        }
      }
    }
    assert.ok(
      foundSubagentOutput,
      "clicking a sub-agent step should show its output in the right pane",
    );
    assert.match(await page.getByTestId("task-detail-pane").innerText(), /步骤输出/);
    await page.screenshot({
      path: path.join(screenshotsDir, "task-detail-modal.png"),
      fullPage: false,
    });
    await page.waitForTimeout(300);
    await page.screenshot({
      path: path.join(verifyDir, "13-task-detail-subagent-modal-zh-light.png"),
      fullPage: false,
    });
    await page.getByTestId("task-modal-close").click();
    await page.getByTestId("task-detail-modal").waitFor({ state: "detached" });
    await closeAssistant();
    log(
      "activity cards open the two-column Task Detail modal with Summary, Sub-agent 01 timeline and step output",
    );

    await openSidebar();
    const temporarySideChat = page.locator(
      `[data-testid="side-chat-item"][data-thread-id="${chineseThreadId}"]`,
    );
    await temporarySideChat.hover();
    await temporarySideChat.getByTestId("side-chat-more").click();
    await page.getByTestId("side-chat-menu-delete").click();
    await page.getByTestId("confirm-dialog-confirm").click();
    await page.waitForFunction(
      (id) => !document.querySelector(`[data-testid="side-chat-item"][data-thread-id="${id}"]`),
      chineseThreadId,
    );
    await page.getByTestId("sidebar-close").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="sidebar"]')?.getAttribute("data-collapsed") ===
        "true",
    );

    // Restore built-in route, delete custom provider and switch to English for legacy coverage
    await openSettings("models");
    await page.getByLabel("推理服务商", { exact: true }).selectOption("anthropic");
    await page.getByLabel("推理模型", { exact: true }).selectOption("claude-haiku-4-5");
    await page
      .getByTestId("model-route-reasoning")
      .getByRole("button", { name: /^保存$/ })
      .click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="settings-notice"]')
        ?.textContent?.includes("推理模型路由已保存"),
    );
    const customCardForDelete = page
      .getByTestId("custom-provider-card")
      .filter({ hasText: "E2E 自定义网关 Pro" });
    await customCardForDelete.getByTestId("custom-provider-delete").click();
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="custom-provider-card"]').length === 0,
    );
    assert.match(await page.getByTestId("settings-notice").innerText(), /已删除/);

    await openSettings("general");
    await page.getByTestId("settings-language-en").click();
    await page
      .getByTestId("settings-modal")
      .getByText("General", { exact: true })
      .first()
      .waitFor();
    await page.reload({ waitUntil: "networkidle" });
    await page.getByTestId("view-title").waitFor();
    assert.equal(await viewTitle(), "Main Chat");
    log("language toggle switches instantly to English and persists custom-provider delete");

    const sidebar = page.getByTestId("sidebar");
    assert.equal(await sidebar.getAttribute("data-collapsed"), "false");
    await page.getByTestId("sidebar-close").click();
    await page.waitForFunction(() => {
      return (
        document.querySelector('[data-testid="sidebar"]')?.getAttribute("data-collapsed") === "true"
      );
    });
    await page.getByTestId("sidebar-toggle").click();
    await page.waitForFunction(() => {
      return (
        document.querySelector('[data-testid="sidebar"]')?.getAttribute("data-collapsed") ===
        "false"
      );
    });
    await page.getByTestId("sidebar-close").click();
    await page.waitForFunction(() => {
      return (
        document.querySelector('[data-testid="sidebar"]')?.getAttribute("data-collapsed") === "true"
      );
    });
    log("slim Side Chat drawer expand and collapse work");

    const html = page.locator("html");
    await openSettings("general");
    await page.getByTestId("settings-theme-dark").click();
    await page.waitForFunction(() => document.documentElement.classList.contains("dark"));
    assert.ok((await html.getAttribute("class"))?.includes("dark"));
    await page.waitForTimeout(150);
    await page.screenshot({
      path: path.join(screenshotsDir, "shell-dark.png"),
      fullPage: true,
    });
    await page.reload({ waitUntil: "networkidle" });
    await page.getByTestId("view-title").waitFor();
    await page.waitForFunction(() => document.documentElement.classList.contains("dark"));
    log("theme toggle applies opt-in dark mode and persists across reload");

    await navTo("nav-memory");
    await page.getByTestId("memory-create-form").waitFor();
    await page.getByTestId("memory-create-content").fill("Owner prefers concise answers.");
    await page.getByTestId("memory-create-category").selectOption("preference");
    await page.getByTestId("memory-create-pinned").check();
    await page.getByTestId("memory-create-submit").click();
    const memoryCard = page.locator(
      '[data-testid="memory-card"][data-category="preference"][data-pinned="true"]',
    );
    await memoryCard.waitFor();
    assert.match(await memoryCard.innerText(), /concise answers/);
    await page.getByTestId("memory-search").fill("concise");
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="memory-card"]').length === 1,
    );
    await page.getByTestId("memory-search").fill("no-such-memory");
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="memory-card"]').length === 0,
    );
    await page.getByTestId("memory-search").fill("");
    await memoryCard.getByTestId("memory-edit").click();
    await page
      .getByTestId("memory-edit-content")
      .fill("Owner prefers concise answers with next steps.");
    await page.getByTestId("memory-edit-save").click();
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="memory-content"]')?.textContent?.includes("next steps"),
    );
    await page.getByTestId("memory-export").click();
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="memory-notice"]')?.textContent?.includes("exported"),
    );
    await memoryCard.getByTestId("memory-delete").click();
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="memory-card"]').length === 0,
    );
    log("Memory center creates, searches, edits, exports and permanently forgets entries");
    await navTo("nav-sentinel");
    await page.getByTestId("settings-permissions-panel").waitFor();
    await navTo("nav-library");
    assert.equal(await page.getByTestId("view-title").textContent(), "Library");
    await navTo("nav-main");
    assert.equal(await page.getByTestId("view-title").textContent(), "Main Chat");
    log("workspace navigation switches between Main Chat and control-center sections");

    await openSettings("general");
    await page.getByTestId("settings-theme-light").click();
    await page.waitForFunction(() => !document.documentElement.classList.contains("dark"));
    await closeSettingsIfOpen();
    await page.waitForTimeout(150);
    await page.screenshot({
      path: path.join(screenshotsDir, "shell-light.png"),
      fullPage: true,
    });
    log("light theme restored; screenshots saved to .cache/screenshots");

    await openSettings("models");
    await anthropicCard.waitFor();
    await page.getByLabel("Anthropic API key", { exact: true }).fill(anthropicKey);
    await anthropicCard.getByRole("button", { name: "Save key" }).click();
    await page.waitForFunction(() => {
      return document
        .querySelector('[data-testid="provider-mask-anthropic"]')
        ?.textContent?.includes("7788");
    });
    assert.match(await anthropicCard.innerText(), /Configured/);
    assert.ok(
      !(await page.locator("body").innerText()).includes(anthropicKey),
      "provider API key must never be echoed back in plain text",
    );

    await page.getByLabel("Reasoning model", { exact: true }).selectOption("claude-haiku-4-5");
    await page.getByTestId("model-route-reasoning").getByRole("button", { name: "Save" }).click();
    await page.waitForFunction(() => {
      return document
        .querySelector('[data-testid="settings-notice"]')
        ?.textContent?.includes("Reasoning model route saved");
    });
    log("settings page stores a masked Vault key and routes the reasoning model");

    await openSettings("data");
    await page.getByTestId("memory-manage-open").click();
    await page.getByTestId("memory-settings-panel").waitFor();
    await page.getByTestId("memory-auto-extract-toggle").click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="memory-auto-extract-value"]')
        ?.textContent?.includes("Disabled"),
    );
    await page.getByTestId("memory-auto-extract-toggle").click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="memory-auto-extract-value"]')
        ?.textContent?.includes("Enabled"),
    );
    log("settings page toggles automatic Memory extraction off and on");

    await openSettings("general");
    await page.getByTestId("passkey-settings-panel").waitFor();
    await page.getByTestId("passkey-empty").waitFor();
    await page.getByTestId("passkey-name-input").fill("E2E Platform Passkey");
    await page.getByTestId("passkey-register-submit").click();
    const passkeyCard = page.getByTestId("passkey-card").first();
    await passkeyCard.waitFor({ timeout: 20_000 });
    assert.match(await passkeyCard.innerText(), /E2E Platform Passkey/);
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="passkey-count"]')
        ?.textContent?.includes("1 registered"),
    );
    await passkeyCard.getByTestId("passkey-rename").click();
    await page.getByTestId("passkey-rename-input").fill("E2E Work Passkey");
    await passkeyCard.getByTestId("passkey-rename-save").click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="passkey-name"]')
        ?.textContent?.includes("E2E Work Passkey"),
    );
    await page.reload({ waitUntil: "networkidle" });
    await page.getByTestId("view-title").waitFor();
    await openSettings("general");
    await page.getByTestId("passkey-settings-panel").waitFor();
    const persistedPasskeyCard = page.getByTestId("passkey-card").first();
    await persistedPasskeyCard.waitFor();
    assert.match(await persistedPasskeyCard.innerText(), /E2E Work Passkey/);
    await page.getByTestId("passkey-settings-panel").scrollIntoViewIfNeeded();
    await page.waitForTimeout(100);
    await page.screenshot({
      path: path.join(screenshotsDir, "passkey-settings.png"),
      fullPage: false,
    });
    log("security settings register, rename and persist a real WebAuthn Passkey");

    await navTo("nav-main");
    assert.equal(await page.getByTestId("view-title").textContent(), "Main Chat");
    await page.waitForFunction(() => {
      return (
        document.querySelector('[data-testid="connection-status"]')?.getAttribute("data-state") ===
        "online"
      );
    });

    const composer = page.getByTestId("chat-composer");
    await composer.fill("Hello from Playwright");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(() => {
      return (
        document.querySelectorAll(
          '[data-testid="chat-message"][data-role="assistant"][data-status="complete"]',
        ).length === 1 && !document.querySelector('[data-testid="composer-stop-run"]')
      );
    });
    const firstAssistant = page
      .locator('[data-testid="chat-message"][data-role="assistant"]')
      .first();
    assert.match(await firstAssistant.innerText(), /Echo: Hello from Playwright/);
    log("Main Chat streams a Run over WebSocket and shows routed model activity");

    await composer.fill("slow stream about weekly plan");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(() => {
      return (
        document
          .querySelector('[data-testid="run-status-minimal"]')
          ?.getAttribute("data-status") === "running" && document.body.innerText.includes("Working")
      );
    });
    await page.getByTestId("main-active-run").waitFor();
    assert.equal(await page.getByTestId("topbar-active-runs").innerText(), "1 active Run");
    await page.screenshot({
      path: path.join(screenshotsDir, "active-run-layers.png"),
      fullPage: false,
    });
    await composer.fill("focus only on mornings");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () => {
        const assistants = document.querySelectorAll(
          '[data-testid="chat-message"][data-role="assistant"][data-status="complete"]',
        );
        return (
          assistants.length >= 3 &&
          !document.querySelector('[data-testid="composer-stop-run"]') &&
          document.body.innerText.includes("Echo: focus only on mornings")
        );
      },
      undefined,
      { timeout: 15_000 },
    );
    await page.waitForFunction(() => !document.querySelector('[data-testid="main-active-run"]'));
    const chatText = await page.locator("body").innerText();
    assert.ok(chatText.includes("Working through your weekly plan"));
    assert.ok(
      !chatText.includes("WorkingWorking"),
      "streamed first delta must not be duplicated in the browser transcript",
    );
    log("mid-Run steering reaches the next reasoning step without losing history");

    await composer.fill("Create a workspace report");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () => {
        return (
          !document.querySelector('[data-testid="composer-stop-run"]') &&
          document.body.innerText.includes("Workspace report saved and verified.")
        );
      },
      undefined,
      { timeout: 15_000 },
    );
    assert.match(
      readFileSync(path.join(sandboxWorkspace, "notes", "report.md"), "utf8"),
      /Muse Local weekly report/,
    );
    log("tool Run completes and persists Sandbox files");

    await composer.fill("cancel me mid-stream");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(() => {
      return (
        document.querySelector('[data-testid="composer-stop-run"]') !== null &&
        document
          .querySelector('[data-testid="run-status-minimal"]')
          ?.getAttribute("data-status") === "running"
      );
    });
    await page.getByTestId("composer-stop-run").click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="composer-stop-run"]'));
    log("Owner can stop an in-flight Run from the chat composer");

    const assistantCountBeforeReload = await page
      .locator('[data-testid="chat-message"][data-role="assistant"]')
      .count();
    await page.reload({ waitUntil: "networkidle" });
    await page.getByTestId("chat-messages").waitFor();
    await page.waitForFunction(() => {
      return (
        document.querySelector('[data-testid="connection-status"]')?.getAttribute("data-state") ===
        "online"
      );
    });
    assert.equal(
      await page.locator('[data-testid="chat-message"][data-role="assistant"]').count(),
      assistantCountBeforeReload,
    );
    assert.ok((await page.locator("body").innerText()).includes("Echo: Hello from Playwright"));

    await page.getByTestId("chat-composer").fill("After reload message");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("Echo: After reload message"),
      undefined,
      { timeout: 15_000 },
    );
    await page.screenshot({
      path: path.join(screenshotsDir, "main-chat.png"),
      fullPage: true,
    });
    log("reload restores full message history and live Run state; WebSocket reconnects");

    // --- Ticket 05: Sentinel approvals, inline cards, badge and Sentinel center ---
    const composer2 = page.getByTestId("chat-composer");
    const countAssistantWithDone = async (): Promise<number> =>
      page.evaluate(() => {
        return [
          ...document.querySelectorAll('[data-testid="chat-message"][data-role="assistant"]'),
        ].filter((el) => el.textContent?.includes("Done:")).length;
      });

    await composer2.fill("send email to boss");
    await page.getByTestId("send-message").click();
    const pendingCard = page.locator('[data-testid="approval-card"][data-status="pending"]');
    await pendingCard.waitFor({ timeout: 15_000 });
    const pendingText = await pendingCard.innerText();
    assert.match(pendingText, /gmail/);
    assert.match(pendingText, /connector:send_email/);
    assert.match(pendingText, /boss@example\.com/);
    await page.getByTestId("pending-approvals-badge").waitFor({ state: "attached" });
    assert.equal(await page.getByTestId("pending-approvals-badge").textContent(), "1");
    await page.getByTestId("topbar-pending-approvals").waitFor();
    log("Ask action suspends the Run with an inline Approval card and global badge");

    await composer2.fill("what is on my calendar");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        document.body.innerText.includes("Your calendar is clear.") &&
        !document.querySelector('[data-testid="composer-stop-run"]'),
      undefined,
      { timeout: 15_000 },
    );
    assert.equal(
      await page.locator('[data-testid="approval-card"][data-status="pending"]').count(),
      1,
      "a waiting Run must not block a new Run in the same Thread",
    );
    log("waiting_approval Run does not block new Runs in the same Thread");

    const doneBeforeApprove = await countAssistantWithDone();
    await pendingCard.getByTestId("approval-approve").click();
    await page.locator('[data-testid="approval-card"][data-status="approved"]').waitFor();
    await page.waitForFunction(
      (expected) =>
        [
          ...document.querySelectorAll('[data-testid="chat-message"][data-role="assistant"]'),
        ].filter((el) => el.textContent?.includes("Done:")).length >= expected,
      doneBeforeApprove + 1,
      { timeout: 15_000 },
    );
    await page.waitForFunction(
      () => !document.querySelector('[data-testid="pending-approvals-badge"]'),
    );
    assert.match(await page.locator("body").innerText(), /"to":"boss@example\.com"/);
    log("Owner approves the pending action and the suspended Run resumes to completion");

    await composer2.fill("send email to boss");
    await page.getByTestId("send-message").click();
    const editCard = page.locator('[data-testid="approval-card"][data-status="pending"]');
    await editCard.waitFor({ timeout: 15_000 });
    await editCard.getByTestId("approval-edit-toggle").click();
    await editCard.getByTestId("approval-edit-params").fill(
      JSON.stringify({
        to: "edited-e2e@example.com",
        subject: "Updated via e2e",
        body: "Edited body",
      }),
    );
    const doneBeforeEdit = await countAssistantWithDone();
    await editCard.getByTestId("approval-edit-submit").click();
    await page.locator('[data-testid="approval-card"][data-status="edited"]').waitFor();
    assert.match(
      await page.locator('[data-testid="approval-card"][data-status="edited"]').innerText(),
      /edited-e2e@example\.com/,
    );
    await page.waitForFunction(
      (expected) =>
        [
          ...document.querySelectorAll('[data-testid="chat-message"][data-role="assistant"]'),
        ].filter((el) => el.textContent?.includes("Done:")).length >= expected,
      doneBeforeEdit + 1,
      { timeout: 15_000 },
    );
    log("Edit & Approve validates and executes modified parameters");

    const doneBeforeAlways = await countAssistantWithDone();
    await composer2.fill("send another email");
    await page.getByTestId("send-message").click();
    const sensitiveCard = page.locator('[data-testid="approval-card"][data-status="pending"]');
    await sensitiveCard.waitFor({ timeout: 15_000 });
    await sensitiveCard.getByTestId("approval-always-disabled-note").waitFor();
    assert.equal(await sensitiveCard.getByTestId("approval-allow-always").count(), 0);
    await sensitiveCard.getByTestId("approval-allow-task").click();
    await page.waitForFunction(
      (expected) =>
        [
          ...document.querySelectorAll('[data-testid="chat-message"][data-role="assistant"]'),
        ].filter((el) => el.textContent?.includes("Done:")).length >= expected,
      doneBeforeAlways + 1,
      { timeout: 15_000 },
    );
    log("Sensitive Write approvals always require the Owner and never offer Always allow");

    await composer2.fill("delete the dentist calendar event");
    await page.getByTestId("send-message").click();
    const denyCard = page.locator('[data-testid="approval-card"][data-status="pending"]');
    await denyCard.waitFor({ timeout: 15_000 });
    await denyCard.getByTestId("approval-deny-toggle").click();
    await denyCard.getByTestId("approval-deny-feedback").fill("Not ready to send");
    const doneBeforeDeny = await countAssistantWithDone();
    await denyCard.getByTestId("approval-deny-submit").click();
    await page.locator('[data-testid="approval-card"][data-status="denied"]').waitFor();
    assert.match(
      await page.locator('[data-testid="approval-card"][data-status="denied"]').innerText(),
      /Not ready to send/,
    );
    await page.waitForFunction(
      (expected) =>
        [
          ...document.querySelectorAll('[data-testid="chat-message"][data-role="assistant"]'),
        ].filter(
          (el) => el.textContent?.includes("Done:") || el.textContent?.includes("Understood"),
        ).length >= expected,
      doneBeforeDeny + 1,
      { timeout: 15_000 },
    );
    assert.match(await page.locator("body").innerText(), /Not ready to send/);
    await page.waitForFunction(
      () => !document.querySelector('[data-testid="pending-approvals-badge"]'),
    );
    log("Deny with feedback returns the reason to the model and resumes reasoning");

    await navTo("nav-sentinel");
    await page.getByTestId("policy-list").waitFor();
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="audit-entry"]').length >= 4,
    );

    await page.getByTestId("policy-name-input").fill("E2E allow example");
    await page.getByTestId("policy-effect-select").selectOption("allow");
    await page.getByTestId("policy-host-input").fill("example.com");
    await page.getByTestId("policy-submit").click();
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="sentinel-notice"]')?.textContent?.includes("created"),
    );
    const createdPolicyCard = page
      .locator('[data-testid="policy-card"]')
      .filter({ hasText: "E2E allow example" });
    await createdPolicyCard.waitFor();
    assert.equal(await createdPolicyCard.getAttribute("data-effect"), "allow");

    await createdPolicyCard.getByTestId("policy-edit").click();
    await page.getByTestId("policy-effect-select").selectOption("deny");
    await page.getByTestId("policy-submit").click();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[data-testid="policy-card"]')].some(
        (card) =>
          card.textContent?.includes("E2E allow example") &&
          card.getAttribute("data-effect") === "deny",
      ),
    );

    await page.getByTestId("policy-name-input").fill("E2E ask api");
    await page.getByTestId("policy-effect-select").selectOption("ask");
    await page.getByTestId("policy-host-input").fill("example.com");
    await page.getByTestId("policy-method-input").fill("POST");
    await page.getByTestId("policy-path-input").fill("/api/*");
    await page.getByTestId("policy-submit").click();
    const askPolicyCard = page
      .locator('[data-testid="policy-card"]')
      .filter({ hasText: "E2E ask api" });
    await askPolicyCard.waitFor();
    await askPolicyCard.getByTestId("policy-move-up").click();
    await page.waitForFunction(() => {
      const cards = [...document.querySelectorAll('[data-testid="policy-card"]')].map(
        (card) => card.textContent ?? "",
      );
      const askIndex = cards.findIndex((text) => text.includes("E2E ask api"));
      const allowIndex = cards.findIndex((text) => text.includes("E2E allow example"));
      return askIndex >= 0 && allowIndex >= 0 && askIndex < allowIndex;
    });

    const denyExampleCard = page
      .locator('[data-testid="policy-card"]')
      .filter({ hasText: "E2E allow example" });
    await denyExampleCard.getByTestId("policy-delete").click();
    await page.waitForFunction(
      () =>
        ![...document.querySelectorAll('[data-testid="policy-card"]')].some((card) =>
          card.textContent?.includes("E2E allow example"),
        ),
    );
    log("Sentinel policy center supports create, edit, reorder and delete");

    await page.getByTestId("audit-filter-decision").selectOption("ask");
    await page.getByTestId("audit-apply-filters").click();
    await page.waitForFunction(() => {
      const entries = [...document.querySelectorAll('[data-testid="audit-entry"]')];
      return (
        entries.length >= 2 &&
        entries.every((entry) => entry.getAttribute("data-decision") === "ask")
      );
    });
    await page.getByTestId("audit-filter-decision").selectOption("");
    await page.getByTestId("audit-filter-target").fill("gmail");
    await page.getByTestId("audit-apply-filters").click();
    await page.waitForFunction(() => {
      const entries = [...document.querySelectorAll('[data-testid="audit-entry"]')];
      return (
        entries.length >= 3 &&
        entries.every((entry) => entry.getAttribute("data-target")?.includes("gmail"))
      );
    });
    assert.match(await page.locator("body").innerText(), /approved|edited|denied/);
    const firstRunId = await page
      .locator('[data-testid="audit-entry"]')
      .first()
      .getAttribute("data-run-id");
    assert.ok(firstRunId && firstRunId.length > 4);
    await page.getByTestId("audit-filter-target").fill("");
    await page.getByTestId("audit-filter-run").fill(firstRunId.slice(0, 8));
    await page.getByTestId("audit-apply-filters").click();
    await page.waitForFunction(
      (prefix) => {
        const entries = [...document.querySelectorAll('[data-testid="audit-entry"]')];
        return (
          entries.length >= 1 &&
          entries.every((entry) => entry.getAttribute("data-run-id")?.includes(prefix))
        );
      },
      firstRunId.slice(0, 8),
    );
    await page.screenshot({
      path: path.join(screenshotsDir, "sentinel-center.png"),
      fullPage: true,
    });
    log("Sentinel audit log filters by decision, target and source Run");

    await navTo("nav-main");
    assert.equal(await page.getByTestId("view-title").textContent(), "Main Chat");

    // --- Ticket 03: Side Chats, attachments and structured rich cards ---
    await openSidebar();
    await page.getByTestId("new-side-chat").click();
    await page.waitForTimeout(200);
    const sideItem = page.locator('[data-testid="side-chat-item"]').first();
    await sideItem.waitFor();
    const sideThreadId = await sideItem.getAttribute("data-thread-id");
    assert.ok(sideThreadId, "new Side Chat should expose a thread id");
    await page.waitForFunction(
      () => document.querySelector('[data-testid="view-title"]')?.textContent === "New side chat",
    );

    await sideItem.hover();
    await sideItem.getByTestId("side-chat-more").click();
    await page.getByTestId("side-chat-menu-rename").click();
    await page.getByTestId("side-chat-rename-input").fill("Tokyo trip");
    await page.getByTestId("side-chat-rename-save").click();
    await page.waitForFunction(
      (id) =>
        [...document.querySelectorAll('[data-testid="side-chat-item"]')].some(
          (item) =>
            item.getAttribute("data-thread-id") === id && item.textContent?.includes("Tokyo trip"),
        ),
      sideThreadId,
    );
    await page.waitForFunction(
      () => document.querySelector('[data-testid="view-title"]')?.textContent === "Tokyo trip",
    );

    await page.getByTestId("side-chat-search").fill("Tokyo");
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="side-chat-item"]').length === 1,
    );
    await page.getByTestId("side-chat-search").fill("no-such-side-chat");
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="side-chat-item"]').length === 0,
    );
    await page.getByTestId("side-chat-search").fill("");
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="side-chat-item"]').length === 1,
    );

    const sideItemById = (id: string) =>
      page.locator(`[data-testid="side-chat-item"][data-thread-id="${id}"]`);
    await sideItemById(sideThreadId!).click({ button: "right" });
    await page.getByTestId("floating-menu").waitFor();
    assert.match(await page.getByTestId("floating-menu").innerText(), /置顶/);
    assert.match(await page.getByTestId("floating-menu").innerText(), /重命名/);
    assert.match(await page.getByTestId("floating-menu").innerText(), /归档/);
    assert.match(await page.getByTestId("floating-menu").innerText(), /删除/);
    await page.keyboard.press("Escape");
    await page.getByTestId("floating-menu").waitFor({ state: "detached" });
    await sideItemById(sideThreadId!).hover();
    await sideItemById(sideThreadId!).getByTestId("side-chat-more").click();
    await page.getByTestId("side-chat-menu-pin").click();
    await page.waitForFunction(
      (id) =>
        document
          .querySelector(`[data-testid="side-chat-item"][data-thread-id="${id}"]`)
          ?.getAttribute("data-pinned") === "true",
      sideThreadId,
    );
    assert.equal(await sideItemById(sideThreadId!).getByTestId("side-chat-pinned-icon").count(), 1);
    assert.match(
      await sideItemById(sideThreadId!).getByTestId("side-chat-relative-time").innerText(),
      /\d+(分钟|小时|天|[mhd])/,
    );

    await page.getByTestId("sidebar-close").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="sidebar"]')?.getAttribute("data-collapsed") ===
        "true",
    );
    const sideComposer = page.getByTestId("chat-composer");
    await sideComposer.fill("Side chat hello");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("Echo: Side chat hello"),
      undefined,
      { timeout: 15_000 },
    );

    await navTo("nav-main");
    await page.waitForFunction(
      () => document.querySelector('[data-testid="view-title"]')?.textContent === "Main Chat",
    );
    await page.waitForFunction(() =>
      document.body.innerText.includes("Echo: After reload message"),
    );
    assert.ok(
      !(await page.locator("body").innerText()).includes("Echo: Side chat hello"),
      "Side Chat messages must stay isolated from Main Chat",
    );

    await openSidebar();
    await sideItemById(sideThreadId!).getByTestId("side-chat-select").click();
    await page.getByTestId("sidebar-close").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="sidebar"]')?.getAttribute("data-collapsed") ===
        "true",
    );
    await page.waitForFunction(() => document.body.innerText.includes("Echo: Side chat hello"));
    log("Side Chats create, rename, search, pin and keep parallel histories isolated");

    await page.getByTestId("attachment-input").setInputFiles({
      name: "itinerary.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Day 1: Asakusa\nDay 2: Kyoto\n", "utf8"),
    });
    const pendingAttachment = page
      .getByTestId("pending-attachment")
      .filter({ hasText: "itinerary.txt" });
    await pendingAttachment.waitFor({ timeout: 15_000 });
    await page.getByTestId("chat-composer").fill("Please inspect the attached itinerary");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("Attachment ready at attachments/"),
      undefined,
      { timeout: 15_000 },
    );
    const attachmentChip = page
      .locator('[data-testid="message-attachment"]')
      .filter({ hasText: "itinerary.txt" })
      .first();
    await attachmentChip.waitFor();
    const workspacePath = await attachmentChip.getAttribute("data-workspace-path");
    assert.ok(workspacePath?.startsWith("attachments/"));
    assert.equal(
      readFileSync(path.join(sandboxWorkspace, workspacePath!), "utf8"),
      "Day 1: Asakusa\nDay 2: Kyoto\n",
    );
    assert.equal(
      await page.getByTestId("pending-attachment").count(),
      0,
      "sent attachments clear from the composer",
    );

    await page.evaluate(() => {
      const form = document.querySelector('[data-testid="chat-composer-form"]');
      if (!form) throw new Error("Composer form missing");
      const transfer = new DataTransfer();
      transfer.items.add(new File(["packing list"], "packing-list.md", { type: "text/markdown" }));
      form.dispatchEvent(
        new DragEvent("dragover", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
      form.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
    });
    const droppedAttachment = page
      .getByTestId("pending-attachment")
      .filter({ hasText: "packing-list.md" });
    await droppedAttachment.waitFor({ timeout: 15_000 });
    await droppedAttachment.getByTestId("remove-attachment").click();
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="pending-attachment"]').length === 0,
    );
    log("composer uploads picked and dragged files into the Sandbox workspace and references them");

    await page.getByTestId("chat-composer").fill("Show rich cards for comparing flights");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.querySelectorAll('[data-testid="rich-card"]').length >= 3,
      undefined,
      { timeout: 15_000 },
    );
    const tableCard = page
      .locator('[data-testid="rich-card"][data-card-type="comparison_table"]')
      .first();
    await tableCard.waitFor();
    assert.match(await tableCard.innerText(), /Tokyo flights/);
    assert.match(await tableCard.innerText(), /ANA/);
    assert.match(await tableCard.innerText(), /\$790/);

    const checklistCard = page
      .locator('[data-testid="rich-card"][data-card-type="checklist"]')
      .last();
    await checklistCard.waitFor();
    assert.match(await checklistCard.innerText(), /Booking steps/);
    const checklistDetails = checklistCard.getByTestId("rich-card-checklist-details").first();
    await checklistDetails.locator("summary").click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="rich-card-checklist-details"]')
          ?.hasAttribute("open") === true,
    );
    assert.match(await checklistCard.innerText(), /Compare weekday fares/);

    const progressCard = page
      .locator('[data-testid="rich-card"][data-card-type="progress"]')
      .last();
    await progressCard.waitFor();
    assert.match(await progressCard.innerText(), /Trip readiness/);
    assert.equal(
      await progressCard.getByTestId("rich-card-progress").getAttribute("aria-valuenow"),
      "65",
    );

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    await tableCard.scrollIntoViewIfNeeded();
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    assert.ok(mobileOverflow <= 1, `rich cards overflowed mobile width by ${mobileOverflow}px`);
    await page.screenshot({
      path: path.join(screenshotsDir, "rich-cards-mobile.png"),
      fullPage: false,
    });
    await page.setViewportSize({
      width: 1440,
      height: Number(process.env.MUSE_E2E_VIEWPORT_HEIGHT ?? 900),
    });
    await page.waitForTimeout(100);
    await page.screenshot({
      path: path.join(screenshotsDir, "rich-cards.png"),
      fullPage: true,
    });
    log(
      "assistant rich cards render comparison tables, expandable checklists and progress cards responsively",
    );

    await openSidebar();
    await sideItemById(sideThreadId!).hover();
    await sideItemById(sideThreadId!).getByTestId("side-chat-more").click();
    await page.getByTestId("side-chat-menu-archive").click();
    await page.waitForFunction(
      (id) =>
        !document.querySelector(
          `[data-testid="side-chat-list"] [data-testid="side-chat-item"][data-thread-id="${id}"]`,
        ),
      sideThreadId,
    );
    await page.waitForFunction(
      () => document.querySelector('[data-testid="view-title"]')?.textContent === "Main Chat",
    );
    await page.getByTestId("toggle-archived-chats").click();
    await page
      .locator(
        `[data-testid="archived-side-chat-list"] [data-testid="side-chat-item"][data-thread-id="${sideThreadId}"]`,
      )
      .waitFor();
    await page
      .locator(
        `[data-testid="archived-side-chat-list"] [data-testid="side-chat-item"][data-thread-id="${sideThreadId}"]`,
      )
      .hover();
    await page
      .locator(
        `[data-testid="archived-side-chat-list"] [data-testid="side-chat-item"][data-thread-id="${sideThreadId}"]`,
      )
      .getByTestId("side-chat-more")
      .click();
    await page.getByTestId("side-chat-menu-archive").click();
    await page.waitForFunction(
      (id) =>
        document
          .querySelector(
            `[data-testid="side-chat-list"] [data-testid="side-chat-item"][data-thread-id="${id}"]`,
          )
          ?.getAttribute("data-archived") === "false",
      sideThreadId,
    );
    await sideItemById(sideThreadId!).hover();
    await sideItemById(sideThreadId!).getByTestId("side-chat-more").click();
    await page.getByTestId("side-chat-menu-delete").click();
    await page.getByTestId("confirm-dialog-confirm").click();
    await page.waitForFunction(
      (id) => !document.querySelector(`[data-testid="side-chat-item"][data-thread-id="${id}"]`),
      sideThreadId,
    );
    await page.getByTestId("sidebar-close").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="sidebar"]')?.getAttribute("data-collapsed") ===
        "true",
    );
    log("Side Chats archive, unarchive and delete without touching the fixed Main Chat");

    // --- Ticket 09: publish_artifact, Library multi-format preview and workspace reset ---
    await navTo("nav-main");
    await page.getByTestId("view-title").waitFor();
    await page.getByTestId("chat-composer").fill("Publish a Library demo artifact");
    await page.getByTestId("send-message").click();
    const chatArtifactCard = page.getByTestId("chat-artifact-card");
    await chatArtifactCard.waitFor({ timeout: 15_000 });
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("Published Library Demo Report to the Library."),
      undefined,
      { timeout: 15_000 },
    );
    assert.match(await chatArtifactCard.innerText(), /Library Demo Report/);
    const artifactId = await chatArtifactCard.getAttribute("data-artifact-id");
    assert.ok(artifactId, "chat Artifact card should expose its Artifact id");
    await chatArtifactCard.getByTestId("chat-artifact-card-open").click();
    await page.getByTestId("artifact-preview-modal").waitFor();
    const previewText = await page.getByTestId("artifact-preview-markdown").innerText();
    assert.match(previewText, /Library Demo Report/);
    assert.match(previewText, /Weekly summary ready for preview/);
    await page.getByTestId("artifact-preview-close").click();
    await page.getByTestId("artifact-preview-modal").waitFor({ state: "detached" });
    log(
      "agent publish_artifact publishes a durable Artifact and surfaces a clickable preview card in the chat stream",
    );

    await navTo("nav-library");
    await page.getByTestId("library-view").waitFor();
    await openSidebar();
    await page.getByTestId("library-filter-documents").click();
    const libraryCard = page.locator(
      `[data-testid="library-artifact-card"][data-artifact-id="${artifactId}"]`,
    );
    await libraryCard.waitFor();
    assert.equal(await page.getByTestId("library-artifact-card").count(), 1);
    await page.getByTestId("library-filter-images").click();
    await page.getByTestId("library-empty").waitFor();
    await page.getByTestId("library-filter-documents").click();
    await libraryCard.waitFor();
    await page.getByTestId("library-sidebar-search").fill("library demo");
    await libraryCard.waitFor();
    await page.getByTestId("library-sidebar-search").fill("no-such-artifact");
    await page.getByTestId("library-empty").waitFor();
    await page.getByTestId("library-sidebar-search").fill("");
    await libraryCard.waitFor();
    await page.screenshot({
      path: path.join(screenshotsDir, "library.png"),
      fullPage: true,
    });
    await libraryCard.getByTestId("library-artifact-card-open").click();
    await page.getByTestId("artifact-preview-modal").waitFor();
    const downloadLink = page.getByTestId("artifact-preview-download");
    assert.match(
      (await downloadLink.getAttribute("href")) ?? "",
      new RegExp(`/api/artifacts/${artifactId}/content\\?download=1`),
    );
    const downloaded = await page.request.get(
      `${baseUrl}/api/artifacts/${artifactId}/content?download=1`,
    );
    assert.equal(downloaded.status(), 200);
    assert.match(downloaded.headers()["content-disposition"] ?? "", /^attachment;/);
    assert.match(await downloaded.text(), /Weekly summary ready for preview/);
    await page.getByTestId("artifact-preview-close").click();
    await page.getByTestId("artifact-preview-modal").waitFor({ state: "detached" });
    log(
      "Library filters Artifacts by file type and keyword, previews Markdown and supports download",
    );

    const browserProfileDir = path.join(tempDir, "browser-profile");
    mkdirSync(path.join(browserProfileDir, "Default"), { recursive: true });
    writeFileSync(path.join(browserProfileDir, "Default", "Cookies"), "e2e-cookie", "utf8");
    writeFileSync(path.join(sandboxWorkspace, "reset-marker.txt"), "temp-marker", "utf8");
    await openSettings("data");
    await page.getByTestId("data-privacy-card").waitFor();
    await page.getByTestId("data-export-card").waitFor();
    await page.getByTestId("data-reset-card").waitFor();
    await page.getByTestId("sandbox-reset-toggle").click();
    await page.getByTestId("sandbox-reset-panel").waitFor();
    assert.equal(await page.getByTestId("sandbox-reset-clear-browser").isChecked(), false);
    await page.getByTestId("sandbox-reset-submit").click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="sandbox-reset-notice"]')
        ?.textContent?.includes("browser login state were preserved"),
    );
    assert.equal(
      existsSync(path.join(sandboxWorkspace, "reset-marker.txt")),
      false,
      "default reset clears the temporary workspace",
    );
    assert.equal(
      readFileSync(path.join(browserProfileDir, "Default", "Cookies"), "utf8"),
      "e2e-cookie",
    );
    let artifactResponse = await page.request.get(`${baseUrl}/api/artifacts/${artifactId}/content`);
    assert.equal(artifactResponse.status(), 200);
    assert.match(await artifactResponse.text(), /Library Demo Report/);

    writeFileSync(path.join(sandboxWorkspace, "reset-marker-2.txt"), "temp-marker-2", "utf8");
    await page.getByTestId("sandbox-reset-clear-browser").check();
    await page.getByTestId("sandbox-reset-submit").click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="sandbox-reset-notice"]')
        ?.textContent?.includes("browser login state cleared"),
    );
    assert.equal(existsSync(path.join(sandboxWorkspace, "reset-marker-2.txt")), false);
    assert.equal(
      existsSync(path.join(browserProfileDir, "Default", "Cookies")),
      false,
      "opted-in reset clears the persistent browser profile",
    );
    artifactResponse = await page.request.get(`${baseUrl}/api/artifacts/${artifactId}/content`);
    assert.equal(artifactResponse.status(), 200);
    log(
      "settings one-click Sandbox reset clears temp workspace and optional browser profile while preserving Artifacts",
    );

    await navTo("nav-library");
    await openSidebar();
    await page.getByTestId("library-filter-documents").click();
    const durableLibCard = page.locator(
      `[data-testid="library-artifact-card"][data-artifact-id="${artifactId}"]`,
    );
    await durableLibCard.waitFor();
    await durableLibCard.getByTestId("library-artifact-card-delete").click();
    await page.getByTestId("library-empty").waitFor();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="library-notice"]')
        ?.textContent?.includes("Deleted Library Demo Report"),
    );
    log("Library delete removes a published Artifact and its persistent file");

    // --- Ticket 10: Token usage dashboard, hard budget stop and relax-to-continue ---
    await navTo("nav-usage");
    await page.getByTestId("usage-dashboard").waitFor();
    await page.getByTestId("usage-by-model-row").first().waitFor();
    await page.getByTestId("usage-by-thread-row").first().waitFor();
    await page.getByTestId("usage-by-day-row").first().waitFor();
    const todayBudget = page.getByTestId("usage-budget-today");
    const monthBudget = page.getByTestId("usage-budget-month");
    await todayBudget.waitFor();
    await monthBudget.waitFor();
    assert.match(await todayBudget.innerText(), /Within budget/);
    assert.equal(await todayBudget.getAttribute("data-exceeded"), "false");
    assert.ok((await todayBudget.getByRole("progressbar").getAttribute("aria-valuenow")) !== null);
    assert.equal(await todayBudget.getByRole("progressbar").getAttribute("aria-valuemax"), "100");
    assert.ok((await page.getByTestId("usage-by-thread").innerText()).includes("Main Chat"));
    await page.screenshot({
      path: path.join(screenshotsDir, "usage-dashboard.png"),
      fullPage: true,
    });

    await page.getByTestId("budget-max-steps").fill("12");
    await page.getByTestId("budget-max-cost-run").fill("0");
    await page.getByTestId("budget-save").click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="usage-notice"]')
        ?.textContent?.includes("Budget thresholds saved"),
    );

    await navTo("nav-main");
    await page.getByTestId("view-title").waitFor();
    await page.getByTestId("chat-composer").fill("budget gate check");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(() => {
      return (
        document
          .querySelector('[data-testid="run-status-minimal"]')
          ?.getAttribute("data-status") === "budget_exceeded" &&
        document.querySelector('[data-testid="relax-budget"]') !== null
      );
    });
    await page.screenshot({
      path: path.join(screenshotsDir, "budget-exceeded.png"),
      fullPage: true,
    });
    await page.getByTestId("relax-budget").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("Echo: budget gate check"),
      undefined,
      { timeout: 15_000 },
    );
    log(
      "Usage dashboard shows token/cost breakdowns and Owner can update hard budgets and relax a budget_exceeded Run",
    );

    await navTo("nav-usage");
    await page.getByTestId("usage-dashboard").waitFor();
    await page.getByTestId("budget-max-steps").fill("16");
    await page.getByTestId("budget-max-cost-run").fill("5");
    await page.getByTestId("budget-save").click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="usage-notice"]')
        ?.textContent?.includes("Budget thresholds saved"),
    );

    // --- Ticket 07 + 21 + followup v3: browser task card, docked Live Browser, Takeover mutex and hand back ---
    await navTo("nav-main");
    await page.getByTestId("chat-composer").fill("提交抽奖搜索");
    await page.getByTestId("send-message").click();
    await page.getByTestId("browser-task-card").waitFor({ timeout: 20_000 });
    const cardText = await page.getByTestId("browser-task-card").innerText();
    assert.match(cardText, /浏览器/);
    assert.match(cardText, /正在工作/);
    assert.match(cardText, /打开浏览器/);
    await page.getByTestId("browser-task-card-thumbnail").waitFor();
    await page.getByTestId("browser-panel").waitFor({ timeout: 20_000 });
    assert.equal(
      await page.getByTestId("browser-panel").getAttribute("data-mode"),
      "docked",
      "the Live Browser docks beside the chat while a browser Run is active",
    );
    assert.equal(await page.getByTestId("browser-panel").count(), 1);
    assert.match(
      await page.getByTestId("browser-run-context").innerText(),
      /提交抽奖搜索/,
    );
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(verifyDirV13, "v13-browser-task-dock.png"),
      fullPage: false,
    });
    await page.getByTestId("floating-assistant-avatar").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="assistant-drawer"]')?.getAttribute("data-open") ===
        "true",
    );
    await page.getByTestId("assistant-live-task").waitFor();
    assert.match(await page.getByTestId("assistant-live-task").innerText(), /提交抽奖搜索/);
    await closeAssistant();
    await page.getByTestId("browser-task-card").waitFor();

    await page.getByTestId("browser-task-card-open").click();
    await page.getByTestId("browser-panel").waitFor({ timeout: 20_000 });
    assert.equal(await page.getByTestId("browser-panel").getAttribute("data-mode"), "docked");
    assert.equal(await page.getByTestId("browser-panel").count(), 1);
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="browser-page-url"]')
          ?.textContent?.includes("/page") ?? false,
      undefined,
      { timeout: 20_000 },
    );
    assert.match(
      (await page.getByTestId("browser-page-title").textContent()) ?? "",
      /Target Live Page/,
    );
    assert.match(await page.getByTestId("browser-run-subtitle").innerText(), /正在工作/);
    await page.getByTestId("browser-toggle-modal").click();
    await page.getByTestId("browser-panel").waitFor({ timeout: 10_000 });
    assert.equal(await page.getByTestId("browser-panel").getAttribute("data-mode"), "modal");
    await page.getByTestId("browser-panel-close").click();
    await page.getByTestId("browser-panel").waitFor({ timeout: 10_000 });
    assert.equal(await page.getByTestId("browser-panel").getAttribute("data-mode"), "docked");

    await Promise.race([
      browserTarget.slowRequested,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Browser click never reached /slow")), 15_000),
      ),
    ]);
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="run-status-minimal"]')
          ?.getAttribute("data-status") === "running",
      undefined,
      { timeout: 10_000 },
    );
    await page.getByTestId("browser-takeover").click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="run-status-minimal"]')
          ?.getAttribute("data-status") === "waiting_takeover",
      undefined,
      { timeout: 10_000 },
    );
    assert.match(await page.getByTestId("browser-run-subtitle").innerText(), /人工接管中/);
    await page.getByTestId("browser-ime-input").waitFor();
    await page.screenshot({
      path: path.join(screenshotsDir, "live-browser-takeover.png"),
      fullPage: false,
    });
    browserTarget.releaseSlow();
    await page.getByTestId("browser-release").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("Live page reviewed"),
      undefined,
      { timeout: 20_000 },
    );
    await page.waitForFunction(
      () => document.querySelector('[data-testid="browser-task-card"]') !== null,
      undefined,
      { timeout: 10_000 },
    );
    assert.equal(await page.getByTestId("browser-panel").getAttribute("data-mode"), "docked");
    assert.ok(browserTarget.requests.includes("/page") && browserTarget.requests.includes("/slow"));
    log(
      "Browser task card and docked Live Browser appear during the Run, card reopens the docked panel, Takeover locks and the idle session card remains until the Browser Session is destroyed",
    );

    // --- Ticket 14: Generic MCP Connector, tool policy matrix and stdio lifecycle ---
    const stdioPidFile = path.join(tempDir, "e2e-mcp-stdio.pid");
    const stdioFixture = path.join(
      REPO_ROOT,
      "packages/control-plane/test/fixtures/mcp-stdio-server.mjs",
    );
    await navTo("nav-connectors");
    await page.getByTestId("connectors-view").waitFor();
    await page.getByTestId("mcp-connector-panel").waitFor();

    await page.getByTestId("mcp-name-input").fill("E2E Remote MCP");
    await page.getByTestId("mcp-transport-select").selectOption("http");
    await page.getByTestId("mcp-url-input").fill(mcpServer!.url);
    await page.getByTestId("mcp-headers-input").fill("Authorization: Bearer e2e-mcp-secret-token");
    await page.getByTestId("mcp-submit").click();
    const remoteMcpCard = page
      .locator('[data-testid="mcp-server-card"]')
      .filter({ hasText: "E2E Remote MCP" });
    await remoteMcpCard.waitFor({ timeout: 15_000 });
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('[data-testid="mcp-server-card"]')].some(
          (card) =>
            card.textContent?.includes("E2E Remote MCP") &&
            card.getAttribute("data-status") === "connected",
        ),
      undefined,
      { timeout: 15_000 },
    );
    assert.ok(
      !(await page.locator("body").innerText()).includes("e2e-mcp-secret-token"),
      "MCP auth header values must never be echoed back in plain text",
    );
    assert.match(await remoteMcpCard.innerText(), /Vault headers: Authorization/);
    const remoteMatrixToggle = remoteMcpCard.getByTestId("mcp-tool-matrix-toggle");
    assert.equal(await remoteMatrixToggle.getAttribute("aria-expanded"), "false");
    await remoteMatrixToggle.click();
    await remoteMcpCard
      .locator('[data-testid="mcp-tool-row"][data-tool-name="lookup_weather"]')
      .waitFor();
    assert.equal(
      await remoteMcpCard
        .locator('[data-testid="mcp-tool-row"][data-tool-name="lookup_weather"]')
        .getAttribute("data-effect"),
      "allow",
    );
    assert.equal(
      await remoteMcpCard
        .locator('[data-testid="mcp-tool-row"][data-tool-name="save_note"]')
        .getAttribute("data-effect"),
      "ask",
    );
    const weatherRow = remoteMcpCard.locator(
      '[data-testid="mcp-tool-row"][data-tool-name="lookup_weather"]',
    );
    await weatherRow.locator("summary").click();
    assert.match(await weatherRow.getByTestId("mcp-tool-schema").innerText(), /"city"/);
    await remoteMcpCard.getByTestId("mcp-server-test").click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="mcp-notice"]')
        ?.textContent?.includes("Connection test succeeded"),
    );
    assert.ok(
      mcpServer!.requests.some(
        (request) => request.headers.authorization === "Bearer e2e-mcp-secret-token",
      ),
    );
    log("remote HTTP MCP server connects, discovers tools and injects Vault credentials");

    await page.getByTestId("mcp-name-input").fill("E2E Stdio MCP");
    await page.getByTestId("mcp-transport-select").selectOption("stdio");
    await page.getByTestId("mcp-command-input").fill(process.execPath);
    await page.getByTestId("mcp-args-input").fill(`${stdioFixture}\n--pid-file\n${stdioPidFile}`);
    await page.getByTestId("mcp-env-input").fill("MCP_TEST_TOKEN=e2e-stdio-secret");
    await page.getByTestId("mcp-submit").click();
    const stdioMcpCard = page
      .locator('[data-testid="mcp-server-card"]')
      .filter({ hasText: "E2E Stdio MCP" });
    await stdioMcpCard.waitFor({ timeout: 15_000 });
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('[data-testid="mcp-server-card"]')].some(
          (card) =>
            card.textContent?.includes("E2E Stdio MCP") &&
            card.getAttribute("data-status") === "connected",
        ),
      undefined,
      { timeout: 15_000 },
    );
    assert.ok(
      !(await page.locator("body").innerText()).includes("e2e-stdio-secret"),
      "MCP stdio env secrets must never be echoed back in plain text",
    );
    assert.match(await stdioMcpCard.innerText(), /Vault env: MCP_TEST_TOKEN/);
    await stdioMcpCard.getByTestId("mcp-tool-matrix-toggle").click();
    await stdioMcpCard.locator('[data-testid="mcp-tool-row"][data-tool-name="add_note"]').waitFor();
    assert.equal(
      await stdioMcpCard
        .locator('[data-testid="mcp-tool-row"][data-tool-name="add_note"]')
        .getAttribute("data-effect"),
      "ask",
    );
    await waitForCondition(() => existsSync(stdioPidFile));
    const firstStdioPid = Number(readFileSync(stdioPidFile, "utf8").trim());
    assert.ok(isProcessAlive(firstStdioPid));
    log("Control Plane-hosted local stdio MCP process starts and discovers tools");

    const addNoteRow = stdioMcpCard.locator(
      '[data-testid="mcp-tool-row"][data-tool-name="add_note"]',
    );
    await addNoteRow.getByTestId("mcp-tool-policy").selectOption("allow");
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="mcp-tool-row"][data-tool-name="add_note"]')
          ?.getAttribute("data-effect") === "allow",
    );
    await page.screenshot({
      path: path.join(screenshotsDir, "connectors-mcp.png"),
      fullPage: true,
    });
    log("Connector tool policy matrix overrides a discovered MCP tool to Allow");

    await navTo("nav-main");
    await page.getByTestId("view-title").waitFor();
    const mcpComposer = page.getByTestId("chat-composer");
    await mcpComposer.fill("check mcp weather");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("Done: Weather in Tokyo: sunny 22C"),
      undefined,
      { timeout: 15_000 },
    );
    assert.equal(
      await page.locator('[data-testid="approval-card"][data-status="pending"]').count(),
      0,
      "read-only MCP tool defaults to Allow without an Approval card",
    );
    assert.ok(
      mcpServer!.calls.some((call) => call.name === "lookup_weather" && call.args.city === "Tokyo"),
    );

    await mcpComposer.fill("mcp save note");
    await page.getByTestId("send-message").click();
    const mcpPendingCard = page.locator('[data-testid="approval-card"][data-status="pending"]');
    await mcpPendingCard.waitFor({ timeout: 15_000 });
    const mcpPendingText = await mcpPendingCard.innerText();
    assert.match(mcpPendingText, /mcp:/);
    assert.match(mcpPendingText, /save_note/);
    assert.match(mcpPendingText, /E2E Note/);
    await mcpPendingCard.getByTestId("approval-allow-always").click();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[data-testid="approval-card"]')].some(
        (card) =>
          card.getAttribute("data-status") === "approved" &&
          card.getAttribute("data-target")?.startsWith("mcp:"),
      ),
    );
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("Done: Saved note: E2E Note — Saved via MCP"),
      undefined,
      { timeout: 15_000 },
    );
    assert.ok(
      mcpServer!.calls.some((call) => call.name === "save_note" && call.args.title === "E2E Note"),
    );
    log("Ask MCP tool suspends the Run for inline Approval and executes after approval");

    await mcpComposer.fill("mcp add note");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("Done: Added note: Stdio E2E note"),
      undefined,
      { timeout: 15_000 },
    );
    assert.equal(
      await page.locator('[data-testid="approval-card"][data-status="pending"]').count(),
      0,
      "overridden Allow policy skips Approval for the MCP stdio tool",
    );
    await mcpComposer.fill("mcp read notes");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("Done: Notes: Stdio E2E note"),
      undefined,
      { timeout: 15_000 },
    );
    log("Agent calls discovered MCP tools end-to-end across remote HTTP and local stdio");

    await navTo("nav-connectors");
    await page.getByTestId("connectors-view").waitFor();
    const remoteCardAgain = page
      .locator('[data-testid="mcp-server-card"]')
      .filter({ hasText: "E2E Remote MCP" });
    await remoteCardAgain.getByTestId("mcp-tool-matrix-toggle").click();
    const saveNoteRow = remoteCardAgain.locator(
      '[data-testid="mcp-tool-row"][data-tool-name="save_note"]',
    );
    await saveNoteRow.getByTestId("mcp-tool-policy").selectOption("deny");
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="mcp-tool-row"][data-tool-name="save_note"]')
          ?.getAttribute("data-effect") === "deny",
    );
    const saveCallsBeforeDeny = mcpServer!.calls.filter((call) => call.name === "save_note").length;
    await navTo("nav-main");
    await page.getByTestId("view-title").waitFor();
    await mcpComposer.fill("mcp save note again");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("Sentinel denied"),
      undefined,
      { timeout: 15_000 },
    );
    assert.equal(
      mcpServer!.calls.filter((call) => call.name === "save_note").length,
      saveCallsBeforeDeny,
      "Deny policy must block MCP tool execution",
    );

    await navTo("nav-sentinel");
    await page.getByTestId("audit-filter-target").fill("mcp:");
    await page.getByTestId("audit-apply-filters").click();
    await page.waitForFunction(() => {
      const entries = [...document.querySelectorAll('[data-testid="audit-entry"]')];
      return (
        entries.length >= 4 &&
        entries.every((entry) => entry.getAttribute("data-target")?.startsWith("mcp:"))
      );
    });
    const mcpDecisions = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="audit-entry"]')].map((entry) =>
        entry.getAttribute("data-decision"),
      ),
    );
    assert.ok(mcpDecisions.includes("allow"));
    assert.ok(mcpDecisions.includes("ask"));
    assert.ok(mcpDecisions.includes("deny"));
    log("Sentinel audit log records MCP tool Allow, Ask/Approved and Deny decisions");

    await navTo("nav-connectors");
    await page.getByTestId("connectors-view").waitFor();
    const remoteCardForLifecycle = page
      .locator('[data-testid="mcp-server-card"]')
      .filter({ hasText: "E2E Remote MCP" });
    await remoteCardForLifecycle.getByTestId("mcp-server-toggle").click();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[data-testid="mcp-server-card"]')].some(
        (card) =>
          card.textContent?.includes("E2E Remote MCP") &&
          card.getAttribute("data-status") === "disconnected",
      ),
    );
    await remoteCardForLifecycle.getByTestId("mcp-server-toggle").click();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[data-testid="mcp-server-card"]')].some(
        (card) =>
          card.textContent?.includes("E2E Remote MCP") &&
          card.getAttribute("data-status") === "connected",
      ),
    );
    const stdioCardForDelete = page
      .locator('[data-testid="mcp-server-card"]')
      .filter({ hasText: "E2E Stdio MCP" });
    await stdioCardForDelete.getByTestId("mcp-server-delete").click();
    await page.waitForFunction(
      () =>
        ![...document.querySelectorAll('[data-testid="mcp-server-card"]')].some((card) =>
          card.textContent?.includes("E2E Stdio MCP"),
        ),
    );
    await waitForCondition(() => !isProcessAlive(firstStdioPid));
    const remoteCardForDelete = page
      .locator('[data-testid="mcp-server-card"]')
      .filter({ hasText: "E2E Remote MCP" });
    await remoteCardForDelete.getByTestId("mcp-server-delete").click();
    await page.waitForFunction(
      () =>
        ![...document.querySelectorAll('[data-testid="mcp-server-card"]')].some((card) =>
          card.textContent?.includes("E2E Remote MCP"),
        ),
    );
    log("MCP servers disable, re-enable, remove and cleanly reclaim stdio child processes");

    // --- Ticket 11: Web Push settings and generic Webhook notifications ---
    webhookReceiver = await startWebhookReceiver();
    await navTo("nav-routines");
    await page.getByTestId("notifications-panel").waitFor();
    await page.getByTestId("web-push-status").waitFor();
    await page.getByTestId("web-push-toggle").waitFor();
    assert.match(await page.getByTestId("notifications-panel").innerText(), /Browser Web Push/i);

    await page.getByTestId("webhook-name-input").fill("E2E receiver");
    await page.getByTestId("webhook-url-input").fill(`${webhookReceiver.url}/events`);
    await page.getByTestId("webhook-headers-input").fill("Authorization: Bearer e2e-secret-token");
    await page.getByTestId("webhook-submit").click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="notifications-notice"]')
        ?.textContent?.includes("Webhook created"),
    );
    const webhookCard = page
      .locator('[data-testid="webhook-card"]')
      .filter({ hasText: "E2E receiver" });
    await webhookCard.waitFor();
    assert.ok(
      !(await page.locator("body").innerText()).includes("e2e-secret-token"),
      "webhook auth headers must never be echoed back in plain text",
    );
    await webhookCard.getByTestId("webhook-test").click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="notifications-notice"]')
        ?.textContent?.includes("Test notification delivered"),
    );
    const testHook = await waitForCondition(() =>
      webhookReceiver!.requests.find((request) => request.path === "/events"),
    );
    assert.equal(testHook.method, "POST");
    assert.equal(testHook.headers.authorization, "Bearer e2e-secret-token");
    const testHookPayload = JSON.parse(testHook.body) as Record<string, unknown>;
    assert.equal(testHookPayload.event, "test");
    assert.equal(testHookPayload.deepLink, "/threads/main");
    assert.equal(testHookPayload.url, "/threads/main");
    log("Settings panel creates a Vault-encrypted webhook and verifies a real test delivery");

    // A failing receiver records a visible error log without breaking the page.
    await page.getByTestId("webhook-name-input").fill("Broken receiver");
    await page.getByTestId("webhook-url-input").fill(`${webhookReceiver.url}/fail`);
    await page.getByTestId("webhook-submit").click();
    const brokenCard = page
      .locator('[data-testid="webhook-card"]')
      .filter({ hasText: "Broken receiver" });
    await brokenCard.waitFor();
    await brokenCard.getByTestId("webhook-test").click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="notifications-notice"]')
        ?.textContent?.includes("Test webhook failed"),
    );
    await page.locator('[data-testid="notification-log"][data-status="failed"]').first().waitFor();
    log("failing webhook delivery is logged as an error without blocking the UI");

    // Trigger a real Run completion notification and follow its deep link.
    await navTo("nav-main");
    await page.getByTestId("chat-composer").fill("notification deep link check");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("Echo: notification deep link check"),
      undefined,
      { timeout: 15_000 },
    );
    const completionHook = await waitForCondition(() =>
      webhookReceiver!.requests.find((request) => {
        if (request.path !== "/events") return false;
        try {
          const payload = JSON.parse(request.body) as Record<string, unknown>;
          return (
            payload.event === "run_completed" &&
            typeof payload.deepLink === "string" &&
            String(payload.body).includes("Echo: notification deep link check")
          );
        } catch {
          return false;
        }
      }),
    );
    const completionPayload = JSON.parse(completionHook.body) as Record<string, unknown>;
    assert.equal(completionPayload.event, "run_completed");
    assert.match(String(completionPayload.deepLink), /^\/threads\/main\?run=/);
    assert.ok(String(completionPayload.body).includes("Echo: notification deep link check"));
    await page.goto(`${baseUrl}${String(completionPayload.deepLink)}`, {
      waitUntil: "networkidle",
    });
    await page.getByTestId("view-title").waitFor();
    assert.equal(await page.getByTestId("view-title").textContent(), "Main Chat");
    await page.waitForFunction(() =>
      document.body.innerText.includes("Echo: notification deep link check"),
    );
    await page.screenshot({
      path: path.join(screenshotsDir, "notifications-settings.png"),
      fullPage: true,
    });
    log("Run completion notification carries a deep link that restores the Thread");

    // --- Ticket 13: Google Workspace BYO OAuth Connector ---
    await navTo("nav-connectors");
    await page.getByTestId("connectors-view").waitFor();
    await page.getByTestId("google-oauth-guide").waitFor();
    const guideText = await page.getByTestId("google-oauth-guide").innerText();
    assert.match(guideText, /Gmail API/i);
    assert.match(guideText, /Google Calendar API/i);
    assert.match(await page.getByTestId("google-testing-mode-warning").innerText(), /7 days/i);
    assert.match(
      await page.getByTestId("google-redirect-uri-display").innerText(),
      /\/api\/connectors\/google\/callback/,
    );
    const e2eGoogleSecret = "e2e-google-client-secret";
    await page
      .getByLabel("Google OAuth Client ID", { exact: true })
      .fill("e2e-google-client-id.apps.googleusercontent.com");
    await page.getByLabel("Google OAuth Client Secret", { exact: true }).fill(e2eGoogleSecret);
    await page.getByTestId("google-save-credentials").click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="connector-notice"]')
        ?.textContent?.includes("encrypted into the Vault"),
    );
    assert.ok(
      !(await page.locator("body").innerText()).includes(e2eGoogleSecret),
      "Google client secret must never be echoed back in plain text",
    );
    assert.match(await page.getByTestId("google-connector-card").innerText(), /••••|Configured/);
    await page.getByTestId("google-connect").click();
    await page.waitForURL(/view=connectors/);
    await page.getByTestId("connectors-view").waitFor();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="google-connector-card"]')
          ?.getAttribute("data-status") === "connected",
      undefined,
      { timeout: 15_000 },
    );
    assert.match(await page.getByTestId("google-account-email").innerText(), /owner@example\.com/);
    assert.match(await page.getByTestId("connector-notice").innerText(), /connected/i);
    log(
      "Connector page saves BYO Google OAuth credentials into the Vault and completes the real OAuth callback",
    );

    await page.getByTestId("connector-permission-gmail-read").selectOption("ask");
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="connector-notice"]')
        ?.textContent?.includes("Gmail read actions now use Ask"),
    );
    await page.getByTestId("connector-permission-gmail-read").selectOption("allow");
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="connector-notice"]')
        ?.textContent?.includes("Gmail read actions now use Allow"),
    );
    log("Connector page tunes fine-grained Gmail read/write Sentinel permissions");

    await navTo("nav-main");
    await page.getByTestId("view-title").waitFor();
    await page.getByTestId("chat-composer").fill("list my gmail inbox");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("Welcome to Gmail"),
      undefined,
      { timeout: 15_000 },
    );
    assert.ok(
      fakeGoogle && fakeGoogle.gmailListRequests >= 1,
      "gmail_list_messages must call the fake Gmail HTTP API",
    );

    await page.getByTestId("chat-composer").fill("draft an email for my trip");
    await page.getByTestId("send-message").click();
    const connectorApprovalCard = page.locator(
      '[data-testid="approval-card"][data-status="pending"]',
    );
    await connectorApprovalCard.waitFor({ timeout: 15_000 });
    assert.match(await connectorApprovalCard.innerText(), /gmail/);
    assert.match(await connectorApprovalCard.innerText(), /create_draft/);
    const connectorApprovalId = await connectorApprovalCard.getAttribute("data-approval-id");
    assert.ok(connectorApprovalId, "pending approval card should expose its id");
    await connectorApprovalCard.getByTestId("approval-edit-toggle").click();
    await connectorApprovalCard
      .getByTestId("approval-edit-email-body")
      .fill("Edited draft body from the Owner E2E flow.");
    await connectorApprovalCard.getByTestId("approval-edit-submit").click();
    await page
      .locator(
        `[data-testid="approval-card"][data-approval-id="${connectorApprovalId}"][data-status="edited"]`,
      )
      .waitFor();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("msg-draft-1"),
      undefined,
      { timeout: 15_000 },
    );
    const draftRequest = await waitForCondition(() =>
      fakeGoogle?.draftRawMessages.find((message) =>
        message.includes("Edited draft body from the Owner E2E flow."),
      ),
    );
    assert.ok(draftRequest);
    log(
      "inline Approval card edits the Gmail draft body before approving the real Connector write",
    );

    await page.getByTestId("chat-composer").fill("create a lunch event");
    await page.getByTestId("send-message").click();
    const calendarApprovalCard = page.locator(
      '[data-testid="approval-card"][data-status="pending"]',
    );
    await calendarApprovalCard.waitFor({ timeout: 15_000 });
    assert.match(await calendarApprovalCard.innerText(), /calendar/);
    assert.match(await calendarApprovalCard.innerText(), /create_event/);
    const calendarApprovalId = await calendarApprovalCard.getAttribute("data-approval-id");
    assert.ok(calendarApprovalId);
    await calendarApprovalCard.getByTestId("approval-edit-toggle").click();
    await calendarApprovalCard.getByTestId("approval-edit-calendar-summary").fill("Late lunch");
    await calendarApprovalCard.getByTestId("approval-edit-calendar-start").fill("2026-05-02T14:00");
    await calendarApprovalCard.getByTestId("approval-edit-calendar-end").fill("2026-05-02T15:00");
    await calendarApprovalCard.getByTestId("approval-edit-submit").click();
    await page
      .locator(
        `[data-testid="approval-card"][data-approval-id="${calendarApprovalId}"][data-status="edited"]`,
      )
      .waitFor();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("evt-created-1"),
      undefined,
      { timeout: 15_000 },
    );
    const calendarCreateRequest = await waitForCondition(() =>
      fakeGoogle?.calendarCreateBodies.find((body) => body.summary === "Late lunch"),
    );
    assert.notEqual(
      (calendarCreateRequest.start as { dateTime?: string }).dateTime,
      "2026-05-02T12:00:00.000Z",
      "Owner-edited calendar start time must be sent to Google Calendar",
    );
    log(
      "inline Approval card edits Google Calendar timing before approving the real Connector write",
    );

    await page.getByTestId("chat-composer").fill("list my calendar events");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("Team sync"),
      undefined,
      { timeout: 15_000 },
    );
    assert.ok(fakeGoogle && fakeGoogle.calendarListRequests >= 1);

    await navTo("nav-connectors");
    await page.getByTestId("connectors-view").waitFor();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="google-connector-card"]')
          ?.getAttribute("data-status") === "connected",
    );
    await page.getByTestId("google-disconnect").click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="google-connector-card"]')
          ?.getAttribute("data-status") === "disconnected",
    );
    await waitForCondition(() => fakeGoogle?.revokeTokens.includes("e2e-refresh-token-1"));
    await page.screenshot({
      path: path.join(screenshotsDir, "connectors.png"),
      fullPage: true,
    });
    log(
      "Connector page lists Gmail/Calendar reads, edits approvals and revokes Google tokens on disconnect",
    );

    await openSettings("general");
    await page.getByTestId("settings-sign-out").click();
    await page.getByRole("heading", { name: "Welcome back" }).waitFor();
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Welcome back" }).waitFor();
    log("sign out revokes the session and lands on login");

    const passkeyLoginButton = page.getByTestId("passkey-login-button");
    await passkeyLoginButton.waitFor({ timeout: 10_000 });
    await page.screenshot({
      path: path.join(screenshotsDir, "login-passkey.png"),
      fullPage: true,
    });
    await passkeyLoginButton.click();
    await page.getByTestId("view-title").waitFor({ timeout: 15_000 });
    assert.equal(await page.getByTestId("view-title").textContent(), "Main Chat");
    const passkeySession = await context.request.get(`${baseUrl}/api/auth/me`);
    assert.equal(passkeySession.status(), 200);
    log("Owner signs in passwordlessly with the registered Passkey via the virtual authenticator");

    await openSettings("general");
    await page.getByTestId("settings-sign-out").click();
    await page.getByRole("heading", { name: "Welcome back" }).waitFor();
    await page.getByLabel("Owner passphrase", { exact: true }).fill("wrong-passphrase");
    await page.getByRole("button", { name: "Unlock Muse" }).click();
    await page.getByRole("alert").waitFor();
    assert.match(await page.getByRole("alert").innerText(), /Incorrect passphrase/i);

    await page.getByLabel("Owner passphrase", { exact: true }).fill(OWNER_PASSWORD);
    await page.getByRole("button", { name: "Unlock Muse" }).click();
    await page.getByTestId("view-title").waitFor();
    assert.equal(await page.getByTestId("view-title").textContent(), "Main Chat");
    log("passphrase fallback still rejects a wrong passphrase and unlocks with the right one");

    const manifestInfo = await page.evaluate(async () => {
      const response = await fetch("/manifest.webmanifest");
      return { status: response.status, manifest: await response.json() };
    });
    assert.equal(manifestInfo.status, 200);
    assert.equal(manifestInfo.manifest.display, "standalone");
    const iconSizes = manifestInfo.manifest.icons as Array<{ sizes: string; purpose?: string }>;
    assert.ok(iconSizes.some((icon) => icon.sizes === "192x192"));
    assert.ok(iconSizes.some((icon) => icon.sizes === "512x512"));
    assert.ok(iconSizes.some((icon) => icon.purpose === "maskable"));
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, {
      timeout: 10_000,
    });
    const shellCaches = await page.evaluate(() => caches.keys());
    assert.ok(
      shellCaches.some((key) => key.startsWith("muse-shell-")),
      "service worker must cache the PWA app shell",
    );
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Cannot reach Control Plane" }).waitFor({
      timeout: 10_000,
    });
    assert.match(await page.locator("body").innerText(), /Cannot reach Control Plane/);
    await page.screenshot({
      path: path.join(screenshotsDir, "offline-shell.png"),
      fullPage: true,
    });
    await context.setOffline(false);
    await page.reload({ waitUntil: "networkidle" });
    await page.getByTestId("view-title").waitFor();
    assert.equal(await page.getByTestId("view-title").textContent(), "Main Chat");
    log("PWA manifest, install icons and offline cached app shell are available");

    if ((await page.getByTestId("browser-panel").count()) > 0) {
      await page.getByTestId("browser-panel-close").click();
      await page.getByTestId("browser-panel").waitFor({ state: "detached" });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    const assertNoOverflow = async (label: string) => {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      assert.ok(overflow <= 1, `${label} overflowed mobile width by ${overflow}px`);
    };
    await assertNoOverflow("mobile Main Chat");
    await page.screenshot({
      path: path.join(screenshotsDir, "mobile-main.png"),
      fullPage: false,
    });
    await page.getByTestId("mobile-bottom-nav").waitFor();
    assert.ok(
      (await page.getByTestId("mobile-bottom-nav").locator("button").count()) >= 5,
      "mobile bottom navigation exposes five icon tabs",
    );
    await page.getByTestId("mobile-nav-feed").click();
    await page.getByTestId("feed-view").waitFor();
    await page.waitForTimeout(180);
    await assertNoOverflow("mobile Feed");
    await page.screenshot({
      path: path.join(screenshotsDir, "mobile-feed.png"),
      fullPage: false,
    });
    await page.getByTestId("mobile-nav-ideas").click();
    await page.getByTestId("ideas-view").waitFor();
    await assertNoOverflow("mobile Ideas");
    await page.getByTestId("mobile-nav-goals").click();
    await page.getByTestId("goals-view").waitFor();
    await assertNoOverflow("mobile Goals");
    await page.getByTestId("mobile-nav-chat").click();
    await page.getByTestId("chat-messages").waitFor();
    await openSettings("general");
    await page.getByTestId("passkey-settings-panel").waitFor();
    await page.waitForTimeout(150);
    await assertNoOverflow("mobile Settings");
    await page.screenshot({
      path: path.join(screenshotsDir, "mobile-settings.png"),
      fullPage: false,
    });
    await openSettings("data");
    await page.getByTestId("data-privacy-card").waitFor();
    await page.getByTestId("memory-manage-open").click();
    await page.getByTestId("memory-create-form").waitFor();
    await page.waitForTimeout(150);
    await assertNoOverflow("mobile Memory");
    await closeSettingsIfOpen();
    await page.getByTestId("mobile-bottom-nav").waitFor();
    await page.setViewportSize({
      width: 1440,
      height: Number(process.env.MUSE_E2E_VIEWPORT_HEIGHT ?? 900),
    });
    log(
      "mobile viewport bottom capsule navigation, settings and core views stay responsive without horizontal overflow",
    );

    await navTo("nav-settings");
    await page.getByTestId("passkey-settings-panel").waitFor();
    const cardToDelete = page.getByTestId("passkey-card").first();
    await cardToDelete.waitFor();
    await cardToDelete.getByTestId("passkey-delete").click();
    await page.getByTestId("passkey-empty").waitFor();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="passkey-count"]')
        ?.textContent?.includes("0 registered"),
    );
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="passkey-notice"]')?.textContent?.includes("removed"),
    );
    const availabilityAfterDelete = await context.request.get(
      `${baseUrl}/api/auth/passkeys/availability`,
    );
    assert.deepEqual(await availabilityAfterDelete.json(), {
      available: false,
      count: 0,
    });
    log("security settings removes the Passkey while keeping passphrase fallback intact");

    // --- Ticket 19: Meta Muse 4-pane shell, settings modal, SOUL/Goals/Feed/Ideas/Library, Cmd+K and shortcuts ---
    await closeSettingsIfOpen();
    await page.getByTestId("icon-rail").waitFor();
    assert.equal((await page.getByTestId("icon-rail").locator("button").count()) >= 8, true);
    await page.getByTestId("rail-menu").click();
    await page.getByTestId("rail-menu-popover").waitFor();
    assert.equal(await page.getByTestId("rail-menu-settings").isVisible(), true);
    await page.keyboard.press("Escape");
    await page.getByTestId("rail-menu-popover").waitFor({ state: "detached" });
    await page.screenshot({
      path: path.join(verifyDir, "v12-desktop-4pane-light.png"),
      fullPage: false,
    });

    await openSettings("general");
    await page.getByTestId("settings-general-panel").waitFor();
    for (const tab of [
      "general",
      "models",
      "browser",
      "connectors",
      "vault",
      "permissions",
      "notifications",
      "data",
    ]) {
      await page.getByTestId(`settings-nav-${tab}`).waitFor();
    }
    await page.getByTestId("settings-theme-system").click();
    await page.waitForFunction(
      () => document.documentElement.getAttribute("data-theme-mode") === "system",
    );
    await page.getByTestId("settings-theme-light").click();
    await page.getByTestId("accent-rose").click();
    await page.waitForFunction(
      () => document.documentElement.getAttribute("data-accent") === "rose",
    );
    await page.screenshot({
      path: path.join(verifyDir, "v12-settings-general.png"),
      fullPage: false,
    });
    await page.getByTestId("accent-blue").click();
    await page.waitForFunction(
      () => document.documentElement.getAttribute("data-accent") === "blue",
    );
    assert.equal(await page.locator('[data-testid^="accent-"]').count(), 8);

    await openSettings("browser");
    await page.getByTestId("settings-browser-panel").waitFor();
    for (const permission of ["visit", "form", "download", "upload", "credentials"]) {
      await page.getByTestId(`browser-permission-${permission}`).waitFor();
    }
    await openSettings("connectors");
    await page.getByTestId("connector-search").waitFor();
    await page.getByTestId("connectors-tab-available").waitFor();
    await page.getByTestId("connector-featured-gmail").waitFor();
    await page.getByTestId("connector-featured-calendar").waitFor();
    await page.getByTestId("connector-featured-mcp").waitFor();
    await page.screenshot({
      path: path.join(verifyDir, "v12-settings-connectors.png"),
      fullPage: false,
    });
    await openSettings("vault");
    await page.getByTestId("standin-token-form").waitFor();
    await openSettings("permissions");
    await page.getByTestId("connector-default-partial").waitFor();
    await page.getByTestId("network-default-always").waitFor();
    await page.getByTestId("advanced-network-toggle").click();
    await page.getByTestId("advanced-network-panel").waitFor();
    await page.screenshot({
      path: path.join(verifyDir, "v12-settings-permissions.png"),
      fullPage: false,
    });
    await openSettings("notifications");
    await page.getByTestId("notifications-panel").waitFor();
    await page.getByTestId("routines-view").waitFor();
    await openSettings("data");
    await page.getByTestId("data-privacy-card").waitFor();
    await page.getByTestId("data-memory-card").waitFor();
    await page.getByTestId("data-export-card").waitFor();
    await page.getByTestId("data-reset-card").waitFor();
    await page.getByTestId("sandbox-reset-toggle").click();
    await page.getByTestId("sandbox-reset-panel").waitFor();
    await closeSettingsIfOpen();
    log(
      "Ticket 19 settings modal exposes all eight sections, 3-state theme, eight accents and the 5-item browser matrix",
    );

    await openAssistantTab(2);
    await page.getByTestId("identity-soul-card").waitFor();
    await page.getByTestId("identity-memory-card").waitFor();
    assert.match(
      (await page.getByTestId("identity-soul-card").getAttribute("class")) ?? "",
      /aspect-square/,
    );
    assert.match(
      (await page.getByTestId("identity-memory-card").getAttribute("class")) ?? "",
      /aspect-square/,
    );
    const identityLayout = await page.evaluate(() => {
      const grid = document
        .querySelector('[data-testid="identity-gradient-grid"]')
        ?.getBoundingClientRect();
      const soul = document
        .querySelector('[data-testid="identity-soul-card"]')
        ?.getBoundingClientRect();
      const memory = document
        .querySelector('[data-testid="identity-memory-card"]')
        ?.getBoundingClientRect();
      const drawer = document
        .querySelector('[data-testid="assistant-drawer"]')
        ?.getBoundingClientRect();
      return { grid, soul, memory, drawer };
    });
    assert.ok(
      identityLayout.grid && identityLayout.soul && identityLayout.memory && identityLayout.drawer,
    );
    assert.ok(
      Math.abs(identityLayout.drawer.width - 360) <= 2,
      `right status drawer should be 360px wide, got ${identityLayout.drawer.width}`,
    );
    assert.ok(identityLayout.soul.left >= identityLayout.grid.left - 0.5);
    assert.ok(identityLayout.memory.right <= identityLayout.grid.right + 0.5);
    assert.ok(Math.abs(identityLayout.soul.width - identityLayout.memory.width) <= 1);
    await page.screenshot({
      path: path.join(verifyDir, "v12-drawer-identity.png"),
      fullPage: false,
    });
    await page.getByTestId("identity-soul-card").click();
    await page.getByTestId("document-editor").waitFor();
    assert.equal(await page.getByTestId("document-title").innerText(), "SOUL.md");
    const soulContent = page.getByTestId("document-editor-content");
    await soulContent.click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type("# E2E SOUL\nBe concise and kind.");
    await page.getByTestId("document-save-button").click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="document-save-status"]')
          ?.textContent?.includes("已保存"),
      undefined,
      { timeout: 10_000 },
    );
    const soulResponse = await page.request.get(`${baseUrl}/api/assistant/soul`);
    assert.equal(soulResponse.status(), 200);
    assert.match(await soulResponse.text(), /E2E SOUL/);
    await page.getByTestId("document-close").click();
    log(
      "Identity tab renders SOUL and Memory gradient cards and persists SOUL markdown to the Control Plane",
    );

    await page.getByTestId("rail-goals").click();
    await page.getByTestId("goals-view").waitFor();
    await page.waitForTimeout(350);
    await page.getByTestId("goals-tracking-section").waitFor();
    await page.getByTestId("goals-long-section").waitFor();
    assert.equal(
      await page.locator('[data-testid^="goal-category-"]').count(),
      7,
      "Goals exposes seven life-area quick categories",
    );
    await page.screenshot({
      path: path.join(verifyDir, "v12-goals.png"),
      fullPage: false,
    });
    await page.getByTestId("goal-new").click();
    await page.getByTestId("goal-create-form").waitFor();
    await page.getByTestId("goal-title-input").fill("E2E Running");
    await page.getByTestId("goal-description-input").fill("Run three times a week");
    await page.getByTestId("goal-kind-select").selectOption("tracking");
    await page.getByTestId("goal-category-select").selectOption("health");
    await page.getByTestId("goal-checkin-input").fill("0 9 * * 1");
    await page.getByTestId("goal-submit").click();
    const createdGoal = page
      .locator('[data-testid="goal-item"]')
      .filter({ hasText: "E2E Running" });
    await createdGoal.waitFor();
    assert.equal(await createdGoal.getAttribute("data-kind"), "tracking");
    assert.equal(
      await page
        .getByTestId("goals-tracking-section")
        .locator('[data-testid="goal-item"]')
        .filter({ hasText: "E2E Running" })
        .count(),
      1,
    );
    const goalsResponse = await page.request.get(`${baseUrl}/api/goals`);
    assert.equal(goalsResponse.status(), 200);
    assert.match(await goalsResponse.text(), /E2E Running/);
    await createdGoal.getByTestId("goal-more").click();
    await page.getByTestId("goal-menu-delete").click();
    await createdGoal.waitFor({ state: "detached" });
    await page.getByTestId("goal-category-finance").click();
    await page.getByTestId("goal-quick-start-dialog").waitFor();
    await page.getByTestId("goal-quick-title-input").waitFor();
    await page.getByTestId("goal-quick-advanced-toggle").click();
    await page.getByTestId("goal-quick-cron-input").waitFor();
    await page.getByTestId("goal-quick-cancel").click();
    await page.getByTestId("goal-quick-start-dialog").waitFor({ state: "detached" });
    log(
      "Goals creates a Tracking item with check-in cron, lists it in Tracking and deletes it; quick categories open the quick-start dialog",
    );

    await page.getByTestId("rail-ideas").click();
    await page.getByTestId("ideas-view").waitFor();
    await page.waitForTimeout(350);
    assert.ok((await page.getByTestId("idea-card").count()) >= 7);
    await page.screenshot({
      path: path.join(verifyDir, "v12-ideas.png"),
      fullPage: false,
    });
    await page.getByTestId("rail-feed").click();
    await page.getByTestId("feed-view").waitFor();
    await page.waitForTimeout(350);
    await page.getByTestId("feed-guidance-open").click();
    await page.getByTestId("feed-guidance-dialog").waitFor();
    await page
      .getByTestId("feed-prompt-input")
      .fill("Highlight my goals and schedule each morning.");
    await page.getByTestId("feed-prompt-save").click();
    await page.getByTestId("feed-guidance-dialog").waitFor({ state: "detached" });
    const feedSettingsResponse = await page.request.get(`${baseUrl}/api/feed/settings`);
    assert.match(await feedSettingsResponse.text(), /Highlight my goals/);
    await page.screenshot({
      path: path.join(verifyDir, "v12-feed.png"),
      fullPage: false,
    });
    log(
      "Ideas renders grouped one-click cards and Feed edits and persists its prompt instructions",
    );

    await page.getByTestId("rail-library").click();
    await page.getByTestId("library-view").waitFor();
    await page.waitForTimeout(350);
    await page.getByTestId("library-filter-web").click();
    await page.getByTestId("library-filter-all").click();
    await page.getByTestId("library-system-files").click();
    await page.getByTestId("system-files-browser").waitFor();
    await page.screenshot({
      path: path.join(verifyDir, "v12-library.png"),
      fullPage: false,
    });
    await page.getByTestId("rail-chat").click();
    await page.getByTestId("chat-messages").waitFor();

    // --- Ticket 21: top-center avatar, flex drawer, approval history, System Files editor, context menus, inline artifacts, reasoning detail ---
    await openSettings("general");
    await page.getByTestId("settings-language-zh").click();
    await page.waitForFunction(() => document.documentElement.lang === "zh-CN");
    await closeSettingsIfOpen();
    await page.keyboard.press("Control+j");
    await page.waitForFunction(
      () => document.querySelector('[data-testid="view-title"]')?.textContent === "主聊天",
    );
    await page.getByTestId("chat-messages").waitFor();

    // Approval history in the Shield tab of the right Status Drawer
    await openAssistantTab(1);
    await page.getByTestId("approval-history-item").first().waitFor({ timeout: 15_000 });
    assert.match(await page.getByTestId("assistant-sentinel-panel").innerText(), /批准记录/);
    const alwaysApproval = page.locator(
      '[data-testid="approval-history-item"][data-decision="approved_always"]',
    );
    await alwaysApproval.first().waitFor();
    const alwaysApprovalId = await alwaysApproval.first().getAttribute("data-approval-id");
    assert.ok(alwaysApprovalId, "always-allow history item exposes its approval id");
    const historyText = await alwaysApproval.first().innerText();
    assert.match(historyText, /始终允许网站/);
    assert.match(historyText, /(\d+(分钟前|小时前|天前)|刚刚)/);
    await alwaysApproval.first().getByTestId("approval-history-toggle").click();
    await page.waitForFunction(
      (id) =>
        document
          .querySelector(
            `[data-testid="approval-history-item"][data-approval-id="${id}"] [data-testid="approval-history-details"]`,
          )
          ?.textContent && /save_note|mcp:/.test(
            document.querySelector(
              `[data-testid="approval-history-item"][data-approval-id="${id}"] [data-testid="approval-history-details"]`,
            )?.textContent ?? "",
          ),
      alwaysApprovalId,
    );
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(verifyDirV13, "v13-approvals-history.png"),
      fullPage: false,
    });
    await alwaysApproval.first().getByTestId("approval-history-revoke").click();
    await page.waitForFunction(
      (id) =>
        document
          .querySelector(`[data-testid="approval-history-item"][data-approval-id="${id}"]`)
          ?.textContent?.includes("已撤销") ?? false,
      alwaysApprovalId,
      { timeout: 10_000 },
    );
    const approvalsAfterRevoke = await page.request.get(
      `${baseUrl}/api/approvals?status=approved_always`,
    );
    const revokedPayload = (await approvalsAfterRevoke.json()) as {
      approvals: Array<{ id: string; policyRevoked: boolean }>;
    };
    const revokedItem = revokedPayload.approvals.find((item) => item.id === alwaysApprovalId);
    assert.equal(revokedItem?.policyRevoked, true, "Revoke removes the persistent allow Policy");
    log("Shield drawer lists 批准记录 history with expandable details and one-click 撤销");
    await closeAssistant();

    // Side Chat auto-title, relative time, right-click and hover ... context menus
    await openSidebar();
    const existingThreadIds = await page
      .locator('[data-testid="side-chat-item"]')
      .evaluateAll((items) => items.map((item) => item.getAttribute("data-thread-id") ?? ""));
    await page.getByTestId("new-side-chat").click();
    await page.waitForFunction(
      (ids) =>
        [...document.querySelectorAll('[data-testid="side-chat-item"]')].some(
          (item) => !ids.includes(item.getAttribute("data-thread-id") ?? ""),
        ),
      existingThreadIds,
    );
    const autoTitleThreadId = await page.evaluate((ids) => {
      const item = [...document.querySelectorAll('[data-testid="side-chat-item"]')].find(
        (candidate) => !ids.includes(candidate.getAttribute("data-thread-id") ?? ""),
      );
      return item?.getAttribute("data-thread-id") ?? null;
    }, existingThreadIds);
    assert.ok(autoTitleThreadId, "new Side Chat exposes its id");
    await page.getByTestId("chat-composer").fill("东京五日游行程怎么安排");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("Echo: 东京五日游行程怎么安排"),
      undefined,
      { timeout: 15_000 },
    );
    await page.waitForFunction(
      (id) =>
        document
          .querySelector(`[data-testid="side-chat-item"][data-thread-id="${id}"]`)
          ?.textContent?.includes("东京行程") ?? false,
      autoTitleThreadId,
      { timeout: 15_000 },
    );
    const autoTitleItem = page.locator(
      `[data-testid="side-chat-item"][data-thread-id="${autoTitleThreadId}"]`,
    );
    assert.match(
      await autoTitleItem.getByTestId("side-chat-relative-time").innerText(),
      /\d+(分钟|小时|天|[mhd])/,
    );
    await autoTitleItem.click({ button: "right" });
    await page.getByTestId("floating-menu").waitFor();
    assert.match(await page.getByTestId("floating-menu").innerText(), /置顶/);
    assert.match(await page.getByTestId("floating-menu").innerText(), /重命名/);
    assert.match(await page.getByTestId("floating-menu").innerText(), /归档/);
    assert.match(await page.getByTestId("floating-menu").innerText(), /删除/);
    await page.waitForTimeout(150);
    await page.screenshot({
      path: path.join(verifyDirV13, "v13-sidechat-context-menu.png"),
      fullPage: false,
    });
    await page.getByTestId("side-chat-menu-pin").click();
    await page.waitForFunction(
      (id) =>
        document
          .querySelector(`[data-testid="side-chat-item"][data-thread-id="${id}"]`)
          ?.getAttribute("data-pinned") === "true",
      autoTitleThreadId,
    );
    assert.equal(await autoTitleItem.getByTestId("side-chat-pinned-icon").count(), 1);
    await autoTitleItem.hover();
    await autoTitleItem.getByTestId("side-chat-more").click();
    await page.getByTestId("side-chat-menu-delete").click();
    await page.getByTestId("confirm-dialog-confirm").click();
    await page.waitForFunction(
      (id) => !document.querySelector(`[data-testid="side-chat-item"][data-thread-id="${id}"]`),
      autoTitleThreadId,
    );
    // Leave one readable Side Chat in the sidebar for the final visual captures
    await page.getByTestId("new-side-chat").click();
    await page.waitForFunction(
      (ids) =>
        [...document.querySelectorAll('[data-testid="side-chat-item"]')].some(
          (item) => !ids.includes(item.getAttribute("data-thread-id") ?? ""),
        ),
      [...existingThreadIds, autoTitleThreadId],
    );
    const persistentSideId = await page.evaluate(
      (ids) => {
        const item = [...document.querySelectorAll('[data-testid="side-chat-item"]')].find(
          (candidate) => !ids.includes(candidate.getAttribute("data-thread-id") ?? ""),
        );
        return item?.getAttribute("data-thread-id") ?? null;
      },
      [...existingThreadIds, autoTitleThreadId],
    );
    assert.ok(persistentSideId);
    const persistentSideItem = page.locator(
      `[data-testid="side-chat-item"][data-thread-id="${persistentSideId}"]`,
    );
    await persistentSideItem.click({ button: "right" });
    await page.getByTestId("side-chat-menu-rename").click();
    await page.getByTestId("side-chat-rename-input").fill("NodeSeek 每日签到");
    await page.getByTestId("side-chat-rename-save").click();
    await page.waitForFunction(
      (id) =>
        document
          .querySelector(`[data-testid="side-chat-item"][data-thread-id="${id}"]`)
          ?.textContent?.includes("NodeSeek 每日签到") ?? false,
      persistentSideId,
    );
    log(
      "Side Chats auto-name from the first message, show relative time and expose right-click / hover context menus",
    );
    await page.keyboard.press("Control+j");
    await page.waitForTimeout(200);

    // System Files full-width table, inline Markdown editor, images and binaries
    for (const dir of [
      "config",
      "data",
      "docs",
      "dreams",
      "hooks",
      "memory",
      "subscriptions",
      "user",
      "workspace",
    ]) {
      mkdirSync(path.join(sandboxWorkspace, dir), { recursive: true });
    }
    writeFileSync(path.join(sandboxWorkspace, "baidu_home.png"), E2E_PNG_BYTES);
    writeFileSync(
      path.join(sandboxWorkspace, "archive.bin"),
      Buffer.from([0, 0, 1, 2, 3, 255, 254, 0, 64]),
    );
    const seedHeartbeat = await page.request.put(`${baseUrl}/api/system-files/content`, {
      data: {
        path: "HEARTBEAT.md",
        content:
          "# HEARTBEAT.md\n\nRecurring checks for your heartbeat worker. Add one per line, and the next tick picks them up.\n",
      },
    });
    assert.equal(seedHeartbeat.status(), 200);
    await page.getByTestId("rail-library").click();
    await page.getByTestId("library-view").waitFor();
    await openSidebar();
    await page.getByTestId("library-system-files").click();
    await page.getByTestId("system-files-browser").waitFor();
    await page
      .locator('[data-testid="system-file-row"][data-path="HEARTBEAT.md"]')
      .waitFor({ timeout: 15_000 });
    await page.locator('[data-testid="system-file-row"][data-path="baidu_home.png"]').waitFor();
    assert.equal(
      (await page.locator('[data-testid="system-file-row"][data-kind="directory"]').count()) >= 5,
      true,
      "System Files table lists workspace folders",
    );
    assert.equal(
      await page.locator('[data-testid="system-file-row"]').first().getAttribute("data-kind"),
      "directory",
      "folders sort before files in the System Files table",
    );
    const systemFilesText = await page.getByTestId("system-files-browser").innerText();
    assert.match(systemFilesText, /AGENTS\.md/);
    assert.match(systemFilesText, /HEARTBEAT\.md/);
    assert.match(systemFilesText, /文件夹/);
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(verifyDirV13, "v13-system-files-table.png"),
      fullPage: false,
    });

    // Context menu on a System File row (Delete disabled for core files)
    await page
      .locator('[data-testid="system-file-row"][data-path="AGENTS.md"]')
      .click({ button: "right" });
    await page.getByTestId("floating-menu").waitFor();
    assert.equal(
      await page.getByTestId("system-file-menu-delete").isDisabled(),
      true,
      "core System Files cannot be deleted from the row menu",
    );
    await page.keyboard.press("Escape");
    await page.getByTestId("floating-menu").waitFor({ state: "detached" });

    await page.getByTestId("sidebar-close").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="sidebar"]')?.getAttribute("data-collapsed") ===
        "true",
    );
    await page.locator('[data-testid="system-file-row"][data-path="HEARTBEAT.md"]').click();
    await page.getByTestId("document-editor").waitFor();
    await page.getByTestId("document-editor-content").waitFor();
    const editorText = await page.getByTestId("document-editor").innerText();
    assert.match(editorText, /关于此文件/);
    assert.match(editorText, /HEARTBEAT\.md/);
    for (const toolbar of [
      "document-toolbar-bold",
      "document-toolbar-italic",
      "document-toolbar-h1",
      "document-toolbar-h2",
      "document-toolbar-h3",
      "document-toolbar-ul",
      "document-toolbar-ol",
    ]) {
      await page.getByTestId(toolbar).waitFor({ state: "attached" });
    }
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(verifyDirV13, "v13-system-file-editor.png"),
      fullPage: false,
    });
    const editorContent = page.getByTestId("document-editor-content");
    await editorContent.click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type("E2E updated heartbeat checklist");
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="document-save-status"]')
        ?.textContent?.includes("未保存"),
    );
    await page.keyboard.press("Control+s");
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="document-save-status"]')
          ?.textContent?.includes("已保存"),
      undefined,
      { timeout: 10_000 },
    );
    const savedHeartbeat = await page.request.get(
      `${baseUrl}/api/system-files/content?path=HEARTBEAT.md`,
    );
    assert.match(await savedHeartbeat.text(), /E2E updated heartbeat checklist/);
    await page.getByTestId("document-back").click();
    await page.getByTestId("system-files-browser").waitFor();

    await page.locator('[data-testid="system-file-row"][data-path="baidu_home.png"]').click();
    await page.getByTestId("system-file-image").waitFor();
    const imageInfo = await page.getByTestId("system-file-image").evaluate((img) => {
      const element = img as HTMLImageElement;
      return {
        src: element.getAttribute("src") ?? "",
        complete: element.complete,
        naturalWidth: element.naturalWidth,
      };
    });
    assert.match(imageInfo.src, /\/api\/sandbox\/files\/raw/);
    await page.waitForFunction(
      () => {
        const img = document.querySelector(
          '[data-testid="system-file-image"]',
        ) as HTMLImageElement | null;
        return Boolean(img && img.complete && img.naturalWidth > 0);
      },
      undefined,
      { timeout: 10_000 },
    );
    await page.getByTestId("system-file-binary-back").click();
    await page.getByTestId("system-files-browser").waitFor();

    await page.locator('[data-testid="system-file-row"][data-path="archive.bin"]').click();
    await page.getByTestId("system-file-binary").waitFor();
    const binaryText = await page.getByTestId("system-file-binary").innerText();
    assert.match(binaryText, /application\/octet-stream/);
    assert.ok(!binaryText.includes("\uFFFD"), "binary preview must not render garbled UTF-8");
    await page.getByTestId("system-file-binary-download").waitFor();
    await page.getByTestId("system-file-binary-back").click();
    await page.getByTestId("system-files-browser").waitFor();
    log(
      "Library System Files shows a full-width table, inline Markdown editor with ⌘S save, crisp raw images and binary metadata",
    );
    await page.keyboard.press("Control+j");
    await page.waitForTimeout(250);

    // Artifacts render inline under the owning assistant message with context menus
    await page.getByTestId("chat-messages").waitFor();
    const artifactsBefore = await page.locator('[data-testid="chat-artifact-card"]').count();
    await page.getByTestId("chat-composer").fill("Publish a Library demo artifact");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      (before) => document.querySelectorAll('[data-testid="chat-artifact-card"]').length > before,
      artifactsBefore,
      { timeout: 20_000 },
    );
    assert.equal(
      await page.getByTestId("chat-artifacts").count(),
      0,
      "artifacts are no longer pinned at the bottom",
    );
    assert.ok(
      (await page
        .locator(
          '[data-testid="chat-message"] [data-testid="message-artifacts"] [data-testid="chat-artifact-card"]',
        )
        .count()) >= 1,
      "Artifact cards render inline beneath their owning assistant message",
    );
    const inlineArtifact = page
      .locator(
        '[data-testid="chat-message"] [data-testid="message-artifacts"] [data-testid="chat-artifact-card"]',
      )
      .last();
    await inlineArtifact.click({ button: "right" });
    await page.getByTestId("floating-menu").waitFor();
    assert.match(await page.getByTestId("floating-menu").innerText(), /预览/);
    assert.match(await page.getByTestId("floating-menu").innerText(), /下载/);
    assert.match(await page.getByTestId("floating-menu").innerText(), /删除/);
    await page.waitForTimeout(150);
    await page.screenshot({
      path: path.join(verifyDirV13, "v13-artifact-inline.png"),
      fullPage: false,
    });
    await page.keyboard.press("Escape");
    await page.getByTestId("floating-menu").waitFor({ state: "detached" });
    log(
      "Artifacts are grouped by runId beneath the producing assistant message with preview/download/delete context menus",
    );

    // Task Detail modal shows real reasoning / decision output and hides empty model turns by default
    await page.getByTestId("chat-composer").fill("reasoning detail check");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("已核对：等待开奖结果。"),
      undefined,
      { timeout: 15_000 },
    );
    await openAssistantTab(0);
    await page
      .getByTestId("activity-card")
      .filter({ hasText: "reasoning detail check" })
      .first()
      .click();
    await page.getByTestId("task-detail-modal").waitFor({ timeout: 15_000 });
    await page.getByTestId("task-timeline-step").first().click();
    await page.getByTestId("task-step-reasoning").waitFor({ timeout: 10_000 });
    assert.match(
      await page.getByTestId("task-step-reasoning").innerText(),
      /先核对 Nodeseek 签到状态/,
    );
    assert.match(await page.getByTestId("task-step-summary").innerText(), /已核对：等待开奖结果/);
    assert.ok(
      !(await page.getByTestId("task-detail-pane").innerText()).includes("此步骤暂无输出。"),
      "model steps show real reasoning instead of an empty output placeholder",
    );
    await page.getByTestId("task-toggle-model-turns").waitFor();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(verifyDirV13, "v13-reasoning-detail.png"),
      fullPage: false,
    });
    await page.getByTestId("task-modal-close").click();
    await page.getByTestId("task-detail-modal").waitFor({ state: "detached" });
    await closeAssistant();

    await page.getByTestId("chat-composer").fill("empty model turn");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('[data-testid="chat-message"][data-role="owner"]')].some(
          (message) => message.textContent?.includes("empty model turn"),
        ) && !document.querySelector('[data-testid="composer-stop-run"]'),
      undefined,
      { timeout: 15_000 },
    );
    await openAssistantTab(0);
    await page.getByTestId("activity-card").filter({ hasText: "empty model turn" }).first().click();
    await page.getByTestId("task-detail-modal").waitFor({ timeout: 15_000 });
    await page.getByTestId("task-toggle-model-turns").waitFor();
    assert.equal(
      await page.getByTestId("task-timeline-step").count(),
      0,
      "empty internal model turns are hidden by default",
    );
    await page.getByTestId("task-toggle-model-turns").click();
    await page.getByTestId("task-timeline-step").first().waitFor();
    await page.getByTestId("task-timeline-step").first().click();
    await page.getByTestId("task-step-empty").waitFor();
    assert.match(
      await page.getByTestId("task-step-empty").innerText(),
      /该轮为内部调度，无可见输出/,
    );
    await page.getByTestId("task-modal-close").click();
    await page.getByTestId("task-detail-modal").waitFor({ state: "detached" });
    await closeAssistant();
    log(
      "Task Detail modal renders reasoning and decision output, hiding empty internal model turns behind a toggle",
    );

    // Final ticket 21 visual captures with populated chat, drawer closed/open reflow
    await page.keyboard.press("Control+j");
    await openSidebar();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="connection-status"]')?.getAttribute("data-state") ===
        "online",
    );
    await page.evaluate(() => {
      const scroller = document.querySelector('[data-testid="main-scroll"]');
      if (scroller) scroller.scrollTop = scroller.scrollHeight;
    });
    await page.waitForTimeout(350);
    await page.screenshot({
      path: path.join(verifyDirV13, "v13-08-avatar-closed.png"),
      fullPage: false,
    });
    await openAssistantTab(0);
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      const scroller = document.querySelector('[data-testid="main-scroll"]');
      if (scroller) scroller.scrollTop = scroller.scrollHeight;
    });
    await page.waitForTimeout(150);
    await page.screenshot({
      path: path.join(verifyDirV13, "v13-09-drawer-open.png"),
      fullPage: false,
    });
    await closeAssistant();

    // --- Ticket 25: GFM markdown, white-on-blue button contrast, Chinese settings/search, Space preview and realtime built-ins ---
    await page.keyboard.press("Control+j");
    await page.waitForFunction(
      () => document.querySelector('[data-testid="view-title"]')?.textContent === "主聊天",
    );
    await page.getByTestId("chat-messages").waitFor();
    await page.getByTestId("chat-composer").fill("E2E GFM markdown table");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        [...document.querySelectorAll('[data-testid="chat-message"][data-role="assistant"]')].some(
          (node) =>
            node.querySelector('[data-testid="markdown-table"]') &&
            node.textContent?.includes("以后都用中文回复你。"),
        ),
      undefined,
      { timeout: 20_000 },
    );
    const gfmBubble = page
      .locator('[data-testid="chat-message"][data-role="assistant"]')
      .filter({ has: page.locator('[data-testid="markdown-table"]') })
      .last();
    assert.equal(
      await gfmBubble.locator('table[data-testid="markdown-table"] tbody tr').count(),
      2,
    );
    const strongTexts = await gfmBubble.locator("strong").allInnerTexts();
    assert.ok(strongTexts.includes("以后都用中文回复你。"));
    assert.ok(strongTexts.includes("Routine (定时任务)"));
    await page.screenshot({
      path: path.join(verifyDirV13, "v13-10-gfm-markdown.png"),
      fullPage: false,
    });
    log("Ticket 25: chat renders GFM tables and CJK bold markdown");

    // Create a Space artifact through the built-in create_space tool and verify sandboxed iframe previews
    await page.getByTestId("chat-composer").fill("E2E space artifact");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        document.body.innerText.includes("已创建 E2E Space 空间并发布到产物库。"),
      undefined,
      { timeout: 20_000 },
    );
    await page.getByTestId("rail-library").click();
    await page.getByTestId("library-view").waitFor();
    await openSidebar();
    await page.getByTestId("library-filter-web").click();
    const spaceCard = page
      .locator('[data-testid="library-artifact-card"]')
      .filter({ hasText: "E2E Space" })
      .first();
    await spaceCard.waitFor({ timeout: 15_000 });
    const cardFrame = spaceCard.getByTestId("library-artifact-card-iframe");
    await cardFrame.waitFor();
    assert.equal(await cardFrame.getAttribute("sandbox"), "allow-scripts");
    await page.waitForFunction(
      () => {
        const card = [...document.querySelectorAll('[data-testid="library-artifact-card"]')].find(
          (candidate) => candidate.textContent?.includes("E2E Space"),
        );
        return (
          card
            ?.querySelector('[data-testid="library-artifact-card-iframe"]')
            ?.getAttribute("srcdoc")
            ?.includes("E2E Space") ?? false
        );
      },
      undefined,
      { timeout: 10_000 },
    );
    await spaceCard.getByTestId("library-artifact-card-open").click();
    await page.getByTestId("artifact-preview-modal").waitFor();
    const previewFrame = page.getByTestId("artifact-preview-html");
    await previewFrame.waitFor();
    assert.equal(await previewFrame.getAttribute("sandbox"), "allow-scripts");
    assert.match((await previewFrame.getAttribute("srcdoc")) ?? "", /E2E Space/);
    await page.screenshot({
      path: path.join(verifyDirV13, "v13-11-space-preview.png"),
      fullPage: false,
    });
    await page.getByTestId("artifact-preview-close").click();
    await page.getByTestId("artifact-preview-modal").waitFor({ state: "detached" });
    log("Ticket 25: Space artifacts publish with sandboxed iframe previews in Library and modal");

    // Settings: white-on-blue sm primary button, live search config, Chinese tabs without English leftovers
    await openSettings("general");
    await page.getByTestId("search-settings-card").waitFor();
    const searchButtonStyle = await page.getByTestId("search-settings-save").evaluate((el) => {
      const style = getComputedStyle(el);
      return { color: style.color, backgroundColor: style.backgroundColor };
    });
    assert.equal(searchButtonStyle.color, "rgb(255, 255, 255)");
    assert.equal(searchButtonStyle.backgroundColor, "rgb(0, 90, 191)");
    await page.getByTestId("search-provider").selectOption("tavily");
    await page.getByTestId("search-api-key").fill("tvly-e2e-secret-1234");
    await page.getByTestId("search-settings-save").click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="search-settings-notice"]')
          ?.textContent?.includes("搜索设置已保存") ?? false,
      undefined,
      { timeout: 10_000 },
    );
    const searchSettingsResponse = await page.request.get(`${baseUrl}/api/settings/search`);
    const searchSettingsJson = (await searchSettingsResponse.json()) as {
      provider: string;
      keys: { tavily: { configured: boolean } };
    };
    assert.equal(searchSettingsJson.provider, "tavily");
    assert.equal(searchSettingsJson.keys.tavily.configured, true);
    await page.getByTestId("search-provider").selectOption("duckduckgo");
    await page.getByTestId("search-settings-save").click();
    await page.waitForTimeout(200);
    for (const [tab, expected, forbidden] of [
      ["devices", "当前已登录此自托管", "Devices currently signed in"],
      ["wallet", "无需支付方式", "Payment methods are not required"],
      ["help", "用于运行和排查", "Resources for running"],
      ["legal", "回复由 AI 生成", "Replies are generated by AI"],
    ] as const) {
      await page.getByTestId(`settings-nav-${tab}`).click();
      await page.waitForFunction(
        (text) =>
          document.querySelector('[data-testid="settings-modal"]')?.textContent?.includes(text) ??
          false,
        expected,
      );
      const modalText = await page.getByTestId("settings-modal").innerText();
      assert.ok(modalText.includes(expected), `${tab} tab should be Chinese`);
      assert.ok(!modalText.includes(forbidden), `${tab} tab must not contain English leftovers`);
    }
    await page.screenshot({
      path: path.join(verifyDirV13, "v13-12-settings-legal-zh.png"),
      fullPage: false,
    });
    await closeSettingsIfOpen();
    log(
      "Ticket 25: search settings save, sm primary buttons keep white-on-blue contrast and Chinese settings tabs have zero English leftovers",
    );

    // Realtime WebSocket refreshes without page reload for thread.created, memory.updated, goal.* and feed.*
    await page.keyboard.press("Control+j");
    await page.waitForFunction(
      () => document.querySelector('[data-testid="view-title"]')?.textContent === "主聊天",
    );
    await openSidebar();
    await page.getByTestId("chat-composer").fill("请执行内置工具实时检查 E2E-SIDE");
    await page.getByTestId("send-message").click();
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-testid="composer-stop-run"]') &&
        [...document.querySelectorAll('[data-testid="side-chat-item"]')].some((item) =>
          item.textContent?.includes("E2E-SIDE"),
        ),
      undefined,
      { timeout: 20_000 },
    );

    await openSettings("data");
    await page.getByTestId("memory-manage-open").click();
    await page.getByTestId("memory-create-form").waitFor();
    const memoryRun = await page.request.post(`${baseUrl}/api/threads/main/messages`, {
      data: { content: "请执行内置工具实时检查 E2E-MEM" },
    });
    assert.ok(memoryRun.ok(), `memory realtime run failed: ${memoryRun.status()}`);
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('[data-testid="memory-card"]')].some((card) =>
          card.textContent?.includes("E2E-MEM"),
        ),
      undefined,
      { timeout: 20_000 },
    );
    await page.waitForFunction(
      async (tag) => {
        const response = await fetch("/api/threads/main", {
          credentials: "same-origin",
        });
        if (!response.ok) return false;
        const data = (await response.json()) as {
          messages?: Array<{ role?: string; content?: string }>;
        };
        return (
          data.messages?.some(
            (message) =>
              message.role === "assistant" &&
              message.content?.includes(`已完成内置工具实时检查 ${tag}`),
          ) ?? false
        );
      },
      "E2E-MEM",
      { timeout: 20_000 },
    );
    await closeSettingsIfOpen();

    await page.getByTestId("rail-goals").click();
    await page.getByTestId("goals-view").waitFor();
    await page.getByTestId("goals-tracking-section").waitFor();
    const goalRun = await page.request.post(`${baseUrl}/api/threads/main/messages`, {
      data: { content: "请执行内置工具实时检查 E2E-GOAL" },
    });
    assert.ok(goalRun.ok(), `goal realtime run failed: ${goalRun.status()}`);
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('[data-testid="goal-item"]')].some((item) =>
          item.textContent?.includes("E2E-GOAL"),
        ),
      undefined,
      { timeout: 20_000 },
    );
    await page.waitForFunction(
      async (tag) => {
        const response = await fetch("/api/threads/main", {
          credentials: "same-origin",
        });
        if (!response.ok) return false;
        const data = (await response.json()) as {
          messages?: Array<{ role?: string; content?: string }>;
        };
        return (
          data.messages?.some(
            (message) =>
              message.role === "assistant" &&
              message.content?.includes(`已完成内置工具实时检查 ${tag}`),
          ) ?? false
        );
      },
      "E2E-GOAL",
      { timeout: 20_000 },
    );

    await page.getByTestId("rail-feed").click();
    await page.getByTestId("feed-view").waitFor();
    const feedRun = await page.request.post(`${baseUrl}/api/threads/main/messages`, {
      data: { content: "请执行内置工具实时检查 E2E-FEED" },
    });
    assert.ok(feedRun.ok(), `feed realtime run failed: ${feedRun.status()}`);
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('[data-testid="feed-card"]')].some((card) =>
          card.textContent?.includes("E2E-FEED"),
        ) && document.querySelectorAll('[data-testid="feed-empty-post"]').length === 0,
      undefined,
      { timeout: 20_000 },
    );
    await page.waitForFunction(
      async (tag) => {
        const response = await fetch("/api/threads/main", {
          credentials: "same-origin",
        });
        if (!response.ok) return false;
        const data = (await response.json()) as {
          messages?: Array<{ role?: string; content?: string }>;
        };
        return (
          data.messages?.some(
            (message) =>
              message.role === "assistant" &&
              message.content?.includes(`已完成内置工具实时检查 ${tag}`),
          ) ?? false
        );
      },
      "E2E-FEED",
      { timeout: 20_000 },
    );
    await page.screenshot({
      path: path.join(verifyDirV13, "v13-13-realtime-feed.png"),
      fullPage: false,
    });
    log(
      "Ticket 25: thread.created, memory.updated, goal.* and feed.* refresh the UI in realtime over WebSocket",
    );

    await page.keyboard.press("Control+j");
    await page.waitForFunction(
      () => document.querySelector('[data-testid="view-title"]')?.textContent === "主聊天",
    );
    await openSettings("general");
    await page.getByTestId("settings-language-en").click();
    await page.waitForFunction(() => document.documentElement.lang === "en");
    await closeSettingsIfOpen();

    await page.keyboard.press("Control+k");
    await page.getByTestId("command-palette").waitFor();
    await page.locator('[data-testid="command-palette-result"]').first().waitFor();
    assert.ok(
      (await page.locator('[data-testid="command-palette-result"]').count()) >= 1,
      "empty palette query should list recent chats",
    );
    const paletteInput = page.getByTestId("command-palette-input");
    await paletteInput.fill("E2E");
    await page.waitForTimeout(150);
    await page.screenshot({
      path: path.join(verifyDir, "v12-command-palette.png"),
      fullPage: false,
    });
    await paletteInput.fill("HEARTBEAT");
    const heartbeatResult = page
      .locator('[data-testid="command-palette-result"][data-kind="system_file"]')
      .first();
    await heartbeatResult.waitFor();
    await page.keyboard.press("End");
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    await page.getByTestId("command-palette").waitFor({ state: "detached" });
    await page.getByTestId("document-editor").waitFor();
    assert.equal(await page.getByTestId("document-title").innerText(), "HEARTBEAT.md");
    await page.getByTestId("document-back").click();
    await page.getByTestId("system-files-browser").waitFor();
    await page.keyboard.press("Control+k");
    await page.getByTestId("command-palette").waitFor();
    await page.getByTestId("command-palette-input").fill("no-such-result-xyz");
    await page.getByTestId("command-palette-empty").waitFor();
    await page.keyboard.press("Enter");
    await page.getByTestId("command-palette").waitFor();
    await page.keyboard.press("Escape");
    await page.getByTestId("command-palette").waitFor({ state: "detached" });
    await page.keyboard.press("Control+/");
    await page.getByTestId("shortcuts-modal").waitFor();
    const shortcutsText = await page.getByTestId("shortcuts-modal").innerText();
    assert.match(shortcutsText, /⌘B/);
    assert.ok(!/Media|Space|⌘A/.test(shortcutsText), "shortcuts modal must only list real shortcuts");
    await page.getByTestId("shortcuts-close").click();
    await page.getByTestId("shortcuts-modal").waitFor({ state: "detached" });
    const sidebarBeforeShortcut = await page
      .getByTestId("sidebar")
      .getAttribute("data-collapsed");
    await page.keyboard.press("Control+b");
    await page.waitForFunction(
      (previous) =>
        document.querySelector('[data-testid="sidebar"]')?.getAttribute("data-collapsed") !==
        previous,
      sidebarBeforeShortcut,
    );
    await page.keyboard.press("Control+b");
    await page.waitForFunction(
      (previous) =>
        document.querySelector('[data-testid="sidebar"]')?.getAttribute("data-collapsed") ===
        previous,
      sidebarBeforeShortcut,
    );
    await page.keyboard.press("Control+j");
    await page.waitForFunction(
      () => document.querySelector('[data-testid="view-title"]')?.textContent === "Main Chat",
    );
    await page.keyboard.press("Shift+Escape");
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("data-testid") === "chat-composer",
    );
    log("Cmd+K command palette, shortcuts modal, Cmd+B, Cmd+J and Shift+Esc work globally");

    const paletteGoal = await page.request.post(`${baseUrl}/api/goals`, {
      data: { title: "E2E Palette Goal", description: "Palette routing goal", kind: "goal" },
    });
    assert.ok(paletteGoal.ok(), `palette goal seed failed: ${paletteGoal.status()}`);
    const paletteMemory = await page.request.post(`${baseUrl}/api/memories`, {
      data: { content: "E2E Palette Memory", category: "fact" },
    });
    assert.ok(paletteMemory.ok(), `palette memory seed failed: ${paletteMemory.status()}`);
    await page.keyboard.press("Control+k");
    await page.getByTestId("command-palette").waitFor();
    const paletteInputGoal = page.getByTestId("command-palette-input");
    await paletteInputGoal.fill("E2E Palette Goal");
    await page
      .locator('[data-testid="command-palette-result"][data-kind="goal"]')
      .first()
      .waitFor();
    await page.keyboard.press("Enter");
    await page.getByTestId("command-palette").waitFor({ state: "detached" });
    await page.getByTestId("goals-view").waitFor();
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('[data-testid="goal-item"]')].some((item) =>
          item.textContent?.includes("E2E Palette Goal"),
        ),
      undefined,
      { timeout: 10_000 },
    );
    await page.keyboard.press("Control+k");
    await page.getByTestId("command-palette").waitFor();
    const paletteInputMemory = page.getByTestId("command-palette-input");
    await paletteInputMemory.fill("E2E Palette Memory");
    await page
      .locator('[data-testid="command-palette-result"][data-kind="memory"]')
      .first()
      .waitFor();
    await page.keyboard.press("Enter");
    await page.getByTestId("command-palette").waitFor({ state: "detached" });
    await page.getByTestId("memory-manager-dialog").waitFor();
    await page.getByTestId("memory-create-form").waitFor();
    await page.getByTestId("memory-manager-close").click();
    await page.getByTestId("memory-manager-dialog").waitFor({ state: "detached" });
    await closeSettingsIfOpen();
    log("Ticket 34 command palette routes Goals and Memory directly to their live views");

    await page.getByTestId("rail-ideas").click();
    await page.getByTestId("ideas-view").waitFor();
    await page.getByTestId("idea-card").first().click();
    await page.getByTestId("chat-messages").waitFor();
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('[data-testid="chat-message"][data-role="owner"]')].some(
          (message) => message.textContent?.includes("帮我把本周的账单"),
        ),
      undefined,
      { timeout: 15_000 },
    );
    log("Ideas one-click card sends its prompt into Main Chat and renders the Owner message");

    // --- Ticket 34: unified Connectors catalog, real Devices/Help/Legal/Wallet, full export and Reset Muse ---
    for (const name of ["E2E Catalog MCP A", "E2E Catalog MCP B"]) {
      const catalogMcp = await page.request.post(`${baseUrl}/api/connectors/mcp`, {
        data: {
          name,
          transport: "http",
          url: mcpServer!.url,
          headers: { Authorization: "Bearer e2e-mcp-secret-token" },
        },
      });
      assert.ok(catalogMcp.ok(), `catalog MCP seed failed: ${catalogMcp.status()}`);
    }
    await openSettings("connectors");
    await page.getByTestId("connector-search").waitFor();
    await page.getByTestId("connectors-tab-connected").click();
    const viewAll = page.getByTestId("connector-view-all");
    await viewAll.waitFor();
    assert.equal(await viewAll.getAttribute("aria-expanded"), "false");
    await viewAll.click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="connector-view-all"]')?.getAttribute("aria-expanded") ===
        "true",
    );
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="connector-catalog-row"]').length >= 2,
    );
    await page.getByTestId("mcp-server-form").waitFor();
    await page.getByTestId("mcp-name-input").waitFor();
    log("Ticket 34 unified Connectors catalog exposes search, tabs, View all and real MCP management");

    const secondLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "E2E Second Device",
      },
      body: JSON.stringify({ password: OWNER_PASSWORD }),
    });
    assert.equal(secondLogin.status, 200);
    const secondCookie = (secondLogin.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    assert.ok(secondCookie.startsWith("muse_session="), "second login should set a session cookie");
    await openSettings("devices");
    await page.getByTestId("settings-devices-panel").waitFor();
    const otherSessionRow = page.locator(
      '[data-testid="session-row"][data-current="false"]',
    );
    await otherSessionRow.first().waitFor();
    assert.match(await otherSessionRow.first().innerText(), /E2E Second Device/);
    await otherSessionRow.first().getByTestId("session-revoke").click();
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="session-row"][data-current="false"]').length === 0,
    );
    const secondMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { cookie: secondCookie },
    });
    assert.equal(secondMe.status, 401, "revoked device session must be rejected");

    await openSettings("wallet");
    await page.getByTestId("wallet-month-spend").waitFor();
    await page.getByTestId("wallet-open-usage").click();
    await page.getByTestId("usage-dashboard").waitFor();
    assert.match(await page.getByTestId("settings-general-panel").innerText(), /Usage & budget/);

    await openSettings("help");
    await page.getByTestId("settings-help-panel").waitFor();
    await page.getByTestId("help-security-architecture").click();
    await page.getByTestId("settings-info-modal").waitFor();
    await page.keyboard.press("Escape");
    await page.getByTestId("settings-info-modal").waitFor({ state: "detached" });
    await page.getByTestId("settings-modal").waitFor();
    const docsLink = page.getByTestId("help-docs-link");
    assert.equal(await docsLink.getAttribute("target"), "_blank");
    assert.match((await docsLink.getAttribute("href")) ?? "", /github\.com/);

    await openSettings("legal");
    await page.getByTestId("settings-legal-panel").waitFor();
    await page.getByTestId("legal-row-terms").click();
    await page.getByTestId("settings-info-modal").waitFor();
    await page.keyboard.press("Escape");
    await page.getByTestId("settings-info-modal").waitFor({ state: "detached" });
    assert.equal(await page.getByTestId("legal-docs-link").getAttribute("target"), "_blank");
    log(
      "Ticket 34 Devices revokes real sessions, Wallet jumps to Usage & Budget, and Help/Legal rows are interactive",
    );

    await openSettings("data");
    const exportDownloadPromise = page.waitForEvent("download");
    await page.getByTestId("data-export-all").click();
    const exportDownload = await exportDownloadPromise;
    const exportPath = await exportDownload.path();
    assert.ok(exportPath, "Export all data should download a JSON bundle");
    const exportedBundle = JSON.parse(readFileSync(exportPath, "utf8")) as {
      schemaVersion: number;
      threads: unknown[];
      messages: unknown[];
      systemFiles: Array<{ path: string }>;
    };
    assert.equal(exportedBundle.schemaVersion, 1);
    assert.ok(exportedBundle.threads.length >= 1);
    assert.ok(exportedBundle.messages.length >= 1);
    assert.ok(
      exportedBundle.systemFiles.some((file) => file.path === "HEARTBEAT.md"),
      "export should include System Files",
    );
    const serializedExport = JSON.stringify(exportedBundle);
    for (const secret of [
      "sk-ant-e2e-secret-key-7788",
      "e2e-mcp-secret-token",
      "e2e-stdio-secret",
      "e2e-google-client-secret",
      "tvly-e2e-secret-1234",
      OWNER_PASSWORD,
    ]) {
      assert.ok(!serializedExport.includes(secret), `export must not leak secret ${secret}`);
    }
    await page.getByTestId("data-controls-notice").waitFor();
    const resetButton = page.getByTestId("data-reset-submit");
    assert.equal(await resetButton.isDisabled(), true);
    await page.getByTestId("data-reset-confirmation").fill("nope");
    assert.equal(await resetButton.isDisabled(), true);
    await page.getByTestId("data-reset-confirmation").fill("RESET");
    assert.equal(await resetButton.isDisabled(), false);
    await resetButton.click();
    await page.getByTestId("settings-modal").waitFor({ state: "detached" });
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="view-title"]')?.textContent === "Main Chat",
    );
    const afterResetResponse = await page.request.get(`${baseUrl}/api/data/export`);
    assert.equal(afterResetResponse.status(), 200);
    const afterReset = (await afterResetResponse.json()) as {
      threads: Array<{ id: string }>;
      messages: unknown[];
      memories: unknown[];
      goals: unknown[];
      ideas: unknown[];
      feed: unknown[];
      routines: unknown[];
      artifacts: unknown[];
      systemFiles: unknown[];
    };
    assert.deepEqual(afterReset.threads.map((thread) => thread.id), ["main"]);
    for (const key of [
      "messages",
      "memories",
      "goals",
      "ideas",
      "feed",
      "routines",
      "artifacts",
      "systemFiles",
    ] as const) {
      assert.equal(afterReset[key].length, 0, `${key} should be cleared by Reset Muse`);
    }
    const meAfterReset = await page.request.get(`${baseUrl}/api/auth/me`);
    assert.equal(meAfterReset.status(), 200, "Owner session must survive Reset Muse");
    log(
      "Ticket 34 exports all data as secret-free JSON and Reset Muse wipes user data while preserving Owner login",
    );

    log("E2E smoke test passed.");
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    await webhookReceiver?.close().catch(() => undefined);
    await stopProcess(controlProcess);
    await stopProcess(sandboxProcess);
    await browserTarget?.close();
    await fakeGoogle?.close();
    await fakeModelProvider?.close().catch(() => undefined);
    await mcpServer?.close().catch(() => undefined);
    rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error("[e2e] FAILED:", error);
  process.exitCode = 1;
});
