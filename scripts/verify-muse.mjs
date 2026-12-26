#!/usr/bin/env node
/**
 * Muse Local Live Verification & Visual Parity Probe
 * Traceable to:
 *   - .agents/skills/create-verification-skill/SKILL.md
 *   - .agents/skills/poteto-mode/playbooks/visual-parity.md
 *   - .agents/skills/principle-prove-it-works/SKILL.md
 *
 * Launches an isolated Control Plane instance against a disposable data directory,
 * runs doctor checks, drives real user journeys in Playwright Chromium (Desktop 1440x710
 * Light/Dark + Mobile 390x844), captures screenshots + computed-style telemetry, and
 * tears down ONLY the process it spawned while keeping proof artifacts intact.
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("Failed to allocate local port")));
        return;
      }
      const { port } = addr;
      server.close(() => resolve(port));
    });
  });
}

function findChromiumExecutable() {
  if (process.env.MUSE_CHROMIUM_BIN && existsSync(process.env.MUSE_CHROMIUM_BIN)) {
    return process.env.MUSE_CHROMIUM_BIN;
  }
  const cacheRoots = [
    path.join(os.homedir(), "Library/Caches/ms-playwright"),
    path.join(os.homedir(), ".cache/ms-playwright"),
  ];
  for (const root of cacheRoots) {
    if (!existsSync(root)) continue;
    const entries = readdirSync(root)
      .filter((name) => name.startsWith("chromium-"))
      .sort()
      .reverse();
    for (const entry of entries) {
      const candidates = [
        path.join(root, entry, "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"),
        path.join(root, entry, "chrome-mac/Chromium.app/Contents/MacOS/Chromium"),
        path.join(root, entry, "chrome-linux/chrome"),
        path.join(root, entry, "chrome-linux64/chrome"),
      ];
      for (const candidate of candidates) {
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  const systemCandidates = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ];
  for (const candidate of systemCandidates) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

async function waitForHealth(baseUrl, healthPath, child, expectedService, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`${expectedService} exited prematurely with code ${child.exitCode}`);
    }
    try {
      const res = await fetch(`${baseUrl}${healthPath}`);
      if (res.ok) {
        const body = await res.json();
        if (body?.status === "ok" && body?.service === expectedService) return body;
      }
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${baseUrl}${healthPath}`);
}

function startFixtureSite() {
  const server = http.createServer((req, res) => {
    if (req.url === "/login") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(`<!doctype html>
<html>
  <head><title>Muse Verify A11y Login</title></head>
  <body>
    <h1>Owner sign in</h1>
    <label for="email">Email</label>
    <input id="email" type="email" value="owner@example.com" />
    <label for="pw">Password</label>
    <input id="pw" type="password" value="hunter2-secret" />
    <label for="otp">One-time code</label>
    <input id="otp" autocomplete="one-time-code" value="777111" />
    <button id="signin" type="button">Sign in</button>
  </body>
</html>`);
      return;
    }
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("not found");
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Fixture site has no numeric port"));
        return;
      }
      resolve({
        url: `http://127.0.0.1:${address.port}`,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections?.();
            server.close(() => done());
          }),
      });
    });
  });
}

async function callSandboxRpc(sandboxUrl, payload) {
  const res = await fetch(`${sandboxUrl}/rpc`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

function flattenNodes(nodes) {
  const out = [];
  for (const node of nodes ?? []) {
    out.push(node);
    if (Array.isArray(node.children)) out.push(...flattenNodes(node.children));
  }
  return out;
}

function sendHttpViaProxy(proxyPort, targetUrl) {
  const target = new URL(targetUrl);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: proxyPort,
        method: "GET",
        path: targetUrl,
        headers: { host: target.host },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

async function main() {
  const controlEntry = path.join(REPO_ROOT, "packages/control-plane/dist/index.js");
  const sandboxEntry = path.join(REPO_ROOT, "packages/sandbox/dist/index.js");
  const webDist = path.join(REPO_ROOT, "packages/web/dist");
  if (!existsSync(controlEntry) || !existsSync(sandboxEntry) || !existsSync(webDist)) {
    throw new Error("Build artifacts missing. Run `pnpm build` before `pnpm run verify:muse`.");
  }

  const runId = `run-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const artifactDir = path.join(REPO_ROOT, ".cache/verify-muse", runId);
  const screenshotsDir = path.join(artifactDir, "screenshots");
  const disposableDataDir = path.join(artifactDir, "_disposable-data");
  mkdirSync(screenshotsDir, { recursive: true });
  mkdirSync(disposableDataDir, { recursive: true });

  const port = await getFreePort();
  const sentinelPort = await getFreePort();
  const sandboxPort = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const sandboxUrl = `http://127.0.0.1:${sandboxPort}`;
  const masterKey = crypto.randomBytes(32).toString("base64");
  const ownerPassword = "muse-verify-password-2026!";
  const executablePath = findChromiumExecutable();

  const sandboxLogs = [];
  const sandboxChild = spawn(process.execPath, [sandboxEntry], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      MUSE_SANDBOX_HOST: "127.0.0.1",
      MUSE_SANDBOX_PORT: String(sandboxPort),
      MUSE_SANDBOX_WORKSPACE_ROOT: path.join(disposableDataDir, "sandbox-workspace"),
      MUSE_SANDBOX_ARTIFACTS_ROOT: path.join(disposableDataDir, "sandbox-artifacts"),
      MUSE_SANDBOX_BROWSER_PROFILE: path.join(disposableDataDir, "sandbox-browser-profile"),
      MUSE_SANDBOX_BROWSER_HEADLESS: "1",
      ...(executablePath ? { MUSE_CHROMIUM_BIN: executablePath } : {}),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  sandboxChild.stdout.on("data", (chunk) => sandboxLogs.push(String(chunk)));
  sandboxChild.stderr.on("data", (chunk) => sandboxLogs.push(String(chunk)));

  const serverLogs = [];
  const child = spawn(process.execPath, [controlEntry], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      MUSE_HOST: "127.0.0.1",
      PORT: String(port),
      MUSE_DATA_DIR: disposableDataDir,
      MUSE_DB_PATH: path.join(disposableDataDir, "muse.sqlite3"),
      MUSE_MASTER_KEY: masterKey,
      MUSE_WEB_DIST: webDist,
      MUSE_SENTINEL_PROXY_PORT: String(sentinelPort),
      MUSE_SANDBOX_URL: sandboxUrl,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  child.stdout.on("data", (chunk) => serverLogs.push(String(chunk)));
  child.stderr.on("data", (chunk) => serverLogs.push(String(chunk)));

  let browser;
  let fixtureSite = null;
  const checks = [];
  const pageErrors = [];
  const consoleErrors = [];
  const computedStyles = {};
  const evidence = {};

  const record = (id, pass, detail) => {
    checks.push({ id, pass, detail });
    const icon = pass ? "PASS" : "FAIL";
    console.log(`[verify-muse] ${icon} ${id}: ${detail}`);
  };

  const waitForSidebarWidth = async (page, width) => {
    await page.waitForFunction(
      (expected) => {
        const el = document.querySelector('[data-testid="sidebar"]');
        if (!el) return expected === 0;
        return Math.round(el.getBoundingClientRect().width) === expected;
      },
      width,
      { timeout: 5000 },
    );
  };

  const readTokens = async (page) =>
    page.evaluate(() => {
      const names = [
        "--bg-primary",
        "--bg-secondary",
        "--fill-blur-thick",
        "--fill-divider",
        "--text-primary",
        "--text-secondary",
        "--chat-agent-bubble",
        "--chat-user-bubble",
        "--accent",
        "--fill-code-block",
      ];
      const body = getComputedStyle(document.body);
      return Object.fromEntries(
        names.map((name) => [name, body.getPropertyValue(name).trim()]),
      );
    });

  try {
    // 1. Doctor check
    const health = await waitForHealth(baseUrl, "/api/health", child, "muse-control");
    const sandboxHealth = await waitForHealth(
      sandboxUrl,
      "/health",
      sandboxChild,
      "muse-sandbox",
    );
    fixtureSite = await startFixtureSite();
    const authStatus = await fetch(`${baseUrl}/api/auth/status`).then((r) => r.json());
    record(
      "doctor.health_and_fresh_auth",
      health.status === "ok" && authStatus.setupRequired === true && authStatus.authenticated === false,
      `service=${health.service}, setupRequired=${authStatus.setupRequired}, authenticated=${authStatus.authenticated}, pid=${child.pid}`,
    );
    record(
      "doctor.sandbox_running",
      sandboxHealth.status === "ok" && sandboxHealth.service === "muse-sandbox",
      `service=${sandboxHealth.service}, version=${sandboxHealth.version}, sandbox=${sandboxUrl}, pid=${sandboxChild.pid}`,
    );

    // 2. Launch real Chromium
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 710 },
      colorScheme: "light",
      locale: "zh-CN",
    });
    const page = await context.newPage();
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.screenshot({ path: path.join(screenshotsDir, "01-auth-setup.png") });

    // 3. Complete Owner setup through the real UI form
    const passwordInputs = page.locator('input[type="password"]');
    const pwCount = await passwordInputs.count();
    for (let i = 0; i < pwCount; i++) {
      await passwordInputs.nth(i).fill(ownerPassword);
    }
    const submitBtn = page.locator('button[type="submit"]').first();
    await submitBtn.click();
    await page.waitForSelector('[data-testid="chat-composer"], textarea', { timeout: 15_000 });
    await page.waitForTimeout(300);

    await page.screenshot({ path: path.join(screenshotsDir, "02-main-chat-light.png") });

    const cpSandboxHealth = await page.evaluate(async () => {
      const res = await fetch("/api/sandbox/health");
      return { status: res.status, body: await res.json() };
    });
    record(
      "feature.sandbox_health",
      cpSandboxHealth.status === 200 &&
        cpSandboxHealth.body?.status === "ok" &&
        cpSandboxHealth.body?.service === "muse-sandbox",
      JSON.stringify(cpSandboxHealth),
    );

    // 4. Measure Main Chat & Shell parity metrics (1440x710)
    const lightTokens = await readTokens(page);
    computedStyles.tokens = { light: lightTokens };
    const mainMetrics = await page.evaluate(() => {
      const docOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
      const bodyStyle = getComputedStyle(document.body);
      const rail = document.querySelector('[data-testid="app-rail"], [data-testid="icon-rail"], nav');
      const railRect = rail ? rail.getBoundingClientRect() : null;
      const composer = document.querySelector('[data-testid="chat-composer-form"], [data-testid="chat-composer"]');
      const composerRect = composer ? composer.getBoundingClientRect() : null;
      const composerStyle = composer ? getComputedStyle(composer) : null;
      const mainStage = document.querySelector('[data-testid="main-scroll"]');
      const mainRect = mainStage ? mainStage.getBoundingClientRect() : null;
      return {
        docOverflow,
        bodyBg: bodyStyle.backgroundColor,
        railWidth: railRect ? Math.round(railRect.width) : null,
        mainWidth: mainRect ? Math.round(mainRect.width) : null,
        composerWidth: composerRect ? Math.round(composerRect.width) : null,
        composerHeight: composerRect ? Math.round(composerRect.height) : null,
        composerRadius: composerStyle ? composerStyle.borderTopLeftRadius : null,
        composerBg: composerStyle ? composerStyle.backgroundColor : null,
        composerBackdrop: composerStyle ? composerStyle.backdropFilter : null,
        composerShadow: composerStyle ? composerStyle.boxShadow : null,
      };
    });
    computedStyles.surfaces = { mainChatLight: mainMetrics };
    record(
      "parity.main_chat_desktop",
      !mainMetrics.docOverflow &&
        mainMetrics.bodyBg === "rgb(252, 252, 252)" &&
        mainMetrics.railWidth === 72 &&
        Math.abs((mainMetrics.composerWidth ?? 0) - 768) <= 1 &&
        mainMetrics.composerHeight === 58 &&
        mainMetrics.composerRadius === "32px" &&
        mainMetrics.composerBg === "rgba(255, 255, 255, 0.76)" &&
        String(mainMetrics.composerBackdrop).includes("blur(36px)") &&
        mainMetrics.composerShadow !== "none",
      JSON.stringify(mainMetrics),
    );

    // 5. Open Right Status Drawer and measure flex sibling width (target ~360px)
    const mainWidthBeforeDrawer = mainMetrics.mainWidth;
    const avatarTrigger = page.locator('[data-testid="floating-assistant-avatar"], [aria-label*="Muse"]').first();
    if (await avatarTrigger.count()) {
      await avatarTrigger.click();
      await page.waitForFunction(() => {
        const drawer = document.querySelector('[data-testid="assistant-drawer"]');
        if (!drawer) return false;
        return Math.round(drawer.getBoundingClientRect().width) === 360;
      }, null, { timeout: 5000 });
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(screenshotsDir, "03-right-drawer-light.png") });
      const drawerMetrics = await page.evaluate(() => {
        const drawer = document.querySelector('[data-testid="assistant-drawer"]');
        if (!drawer) return null;
        const rect = drawer.getBoundingClientRect();
        const style = getComputedStyle(drawer);
        const header = document.querySelector('[data-testid="assistant-drawer-header"]');
        const headerRect = header ? header.getBoundingClientRect() : null;
        const avatar = document.querySelector('[data-testid="assistant-avatar-edit"]');
        const avatarRect = avatar ? avatar.getBoundingClientRect() : null;
        const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
        const tabWidths = tabs.map((tab) => Math.round(tab.getBoundingClientRect().width * 10) / 10);
        const tabHeight = tabs[0] ? Math.round(tabs[0].getBoundingClientRect().height) : null;
        const indicator = document.querySelector('[data-testid="status-drawer-tab-indicator"]');
        const indicatorRect = indicator ? indicator.getBoundingClientRect() : null;
        const mainStage = document.querySelector('[data-testid="main-scroll"]');
        const mainRect = mainStage ? mainStage.getBoundingClientRect() : null;
        return {
          width: Math.round(rect.width),
          position: style.position,
          left: Math.round(rect.left),
          headerHeight: headerRect ? Math.round(headerRect.height) : null,
          avatarSize: avatarRect ? Math.round(avatarRect.width) : null,
          tabCount: tabs.length,
          tabWidths,
          tabHeight,
          indicatorWidth: indicatorRect ? Math.round(indicatorRect.width * 10) / 10 : null,
          indicatorHeight: indicatorRect ? Math.round(indicatorRect.height) : null,
          mainWidth: mainRect ? Math.round(mainRect.width) : null,
          mainRight: mainRect ? Math.round(mainRect.right) : null,
        };
      });
      computedStyles.surfaces.rightDrawer = drawerMetrics;
      const tabsEqual =
        Boolean(drawerMetrics) &&
        drawerMetrics.tabCount === 4 &&
        drawerMetrics.tabWidths.every(
          (width) => Math.abs(width - drawerMetrics.tabWidths[0]) <= 1,
        );
      record(
        "parity.right_drawer_geometry",
        Boolean(
          drawerMetrics &&
            Math.abs(drawerMetrics.width - 360) <= 1 &&
            drawerMetrics.position === "static" &&
            drawerMetrics.headerHeight === 302 &&
            drawerMetrics.avatarSize === 128 &&
            tabsEqual &&
            drawerMetrics.tabHeight === 28 &&
            Math.abs(drawerMetrics.indicatorWidth - drawerMetrics.tabWidths[0]) <= 1 &&
            Math.abs((mainWidthBeforeDrawer ?? 0) - drawerMetrics.mainWidth) >= 358 &&
            Math.abs(drawerMetrics.left - drawerMetrics.mainRight) <= 1,
        ),
        JSON.stringify(drawerMetrics),
      );

      // Identity tab -> square gradient cards -> SOUL full-screen editor
      await page.locator('[data-testid="assistant-tab-2"]').click();
      await page.waitForSelector('[data-testid="identity-soul-card"]', { timeout: 5000 });
      await page.screenshot({ path: path.join(screenshotsDir, "10-drawer-identity.png") });
      const identityMetrics = await page.evaluate(() => {
        const soul = document.querySelector('[data-testid="identity-soul-card"]');
        const memory = document.querySelector('[data-testid="identity-memory-card"]');
        const read = (el) => {
          if (!el) return null;
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return {
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            backgroundImage: style.backgroundImage,
            radius: style.borderTopLeftRadius,
          };
        };
        return { soul: read(soul), memory: read(memory) };
      });
      computedStyles.surfaces.identityCards = identityMetrics;
      await page.locator('[data-testid="identity-soul-card"]').click();
      await page.waitForSelector('[data-testid="document-editor"]', { timeout: 8000 });
      const editorTitle = await page.locator('[data-testid="document-title"]').textContent();
      await page.screenshot({ path: path.join(screenshotsDir, "11-soul-editor.png") });
      record(
        "parity.identity_card_to_editor",
        Boolean(
          identityMetrics.soul &&
            identityMetrics.memory &&
            Math.abs(identityMetrics.soul.width - identityMetrics.soul.height) <= 1 &&
            Math.abs(identityMetrics.memory.width - identityMetrics.memory.height) <= 1 &&
            identityMetrics.soul.backgroundImage !== "none" &&
            identityMetrics.memory.backgroundImage !== "none" &&
            editorTitle === "SOUL.md",
        ),
        JSON.stringify({ identityMetrics, editorTitle }),
      );

      // Return to Main Chat after full-screen editor proof.
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await page.waitForSelector('[data-testid="chat-composer"]', { timeout: 10_000 });
      await page.waitForTimeout(250);
    }

    // 6. Verify Cmd+K Command Palette recent chat title (checks TODO F2)
    await page.keyboard.press("Meta+k");
    await page.waitForTimeout(250);
    const paletteVisible = await page.locator('[data-testid="command-palette-input"]').isVisible().catch(() => false);
    if (!paletteVisible) {
      await page.keyboard.press("Control+k");
      await page.waitForTimeout(250);
    }
    const paletteCheck = await page.evaluate(() => {
      const dialog = document.querySelector('[data-testid="command-palette-dialog"], [role="dialog"]');
      const text = dialog?.textContent ?? "";
      return {
        open: Boolean(dialog),
        hasZhMainChat: text.includes("主聊天"),
        hasRawEnMainChat: /\bMain Chat\b/.test(text),
      };
    });
    await page.screenshot({ path: path.join(screenshotsDir, "04-command-palette.png") });
    record(
      "feature.cmdk_zh_main_chat",
      paletteCheck.open && paletteCheck.hasZhMainChat && !paletteCheck.hasRawEnMainChat,
      JSON.stringify(paletteCheck),
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);

    // 7. Seed workspace fixtures through authenticated Control Plane APIs so
    // Feed/Ideas/Goals discussion flows can be driven like a real Owner.
    const seedResults = await page.evaluate(async () => {
      const post = async (url, body) => {
        const res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        return { url, status: res.status, body: await res.text() };
      };
      return [
        await post("/api/feed", {
          title: "本周 AI 工具观察",
          content: "本地优先与自动化正在重新定义个人代理体验。",
          summary: "本地优先与自动化正在重新定义个人代理体验。",
          source: "每日简报",
          category: "人工智能",
          tags: ["本地优先"],
        }),
        await post("/api/ideas", {
          title: "把收件箱整理成每日行动清单",
          description: "每天早上整理收件箱，提炼出当天的行动项。",
          prompt: "每天早上帮我整理收件箱。",
          category: "效率提升",
        }),
        await post("/api/goals", {
          title: "每周跑步三次",
          description: "循序渐进，先建立稳定习惯。",
          kind: "tracking",
          category: "health",
          checkInCron: "0 9 * * 1",
        }),
      ];
    });
    record(
      "seed.workspace_fixtures",
      seedResults.every((result) => result.status === 201),
      JSON.stringify(seedResults.map((r) => ({ url: r.url, status: r.status }))),
    );

    // 8. Docked discussion pane across Feed, Ideas and Goals (378px flex sibling reflow)
    const dockingScenarios = [
      {
        id: "feed",
        rail: "rail-feed",
        waitFor: "feed-card",
        button: "feed-discuss",
        content: "feed-content",
        expectedTitle: "本周 AI 工具观察",
      },
      {
        id: "ideas",
        rail: "rail-ideas",
        waitFor: "idea-discuss",
        button: "idea-discuss",
        content: "ideas-view",
        expectedTitle: "把收件箱整理成每日行动清单",
      },
      {
        id: "goals",
        rail: "rail-goals",
        waitFor: "goal-discuss",
        button: "goal-discuss",
        content: "goals-view",
        expectedTitle: "每周跑步三次",
      },
    ];
    for (const scenario of dockingScenarios) {
      await page.locator(`[data-testid="${scenario.rail}"]`).click();
      await page.waitForSelector(`[data-testid="${scenario.waitFor}"]`, { timeout: 8000 });
      await waitForSidebarWidth(page, 0);
      await page.waitForTimeout(120);
      const beforeRect = await page.evaluate((contentTestId) => {
        const el = document.querySelector(`[data-testid="${contentTestId}"]`);
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        return { left: rect.left, width: rect.width, right: rect.right };
      }, scenario.content);
      await page.locator(`[data-testid="${scenario.button}"]`).first().click();
      await page.waitForSelector('[data-testid="chat-dock-pane"]', { timeout: 8000 });
      await page.waitForFunction(() => {
        const pane = document.querySelector('[data-testid="chat-dock-pane"]');
        return Boolean(pane && Math.round(pane.getBoundingClientRect().width) === 378);
      }, null, { timeout: 5000 });
      await page.waitForTimeout(120);
      await page.screenshot({ path: path.join(screenshotsDir, `0${dockingScenarios.indexOf(scenario) + 7}-${scenario.id}-dock.png`) });
      const dockMetrics = await page.evaluate(({ contentTestId, expectedTitle }) => {
        const pane = document.querySelector('[data-testid="chat-dock-pane"]');
        const content = document.querySelector(`[data-testid="${contentTestId}"]`);
        if (!pane || !content) return null;
        const paneRect = pane.getBoundingClientRect();
        const contentRect = content.getBoundingClientRect();
        const reply = pane.querySelector('[data-testid="dock-reply-context"]');
        const quoteTitle = pane.querySelector('[data-testid="dock-quote-title"]');
        const ignore = pane.querySelector('[data-testid="dock-ignore-quote"]');
        return {
          paneWidth: Math.round(paneRect.width),
          paneLeft: Math.round(paneRect.left),
          paneRight: Math.round(paneRect.right),
          panePosition: getComputedStyle(pane).position,
          contentLeft: Math.round(contentRect.left),
          replyText: reply?.textContent ?? "",
          quoteTitle: quoteTitle?.textContent ?? "",
          quoteMatches: (quoteTitle?.textContent ?? "").includes(expectedTitle),
          ignoreVisible: Boolean(ignore && ignore.getBoundingClientRect().width > 0),
        };
      }, { contentTestId: scenario.content, expectedTitle: scenario.expectedTitle });
      computedStyles.surfaces[`dock_${scenario.id}`] = {
        before: beforeRect,
        after: dockMetrics,
      };
      const shifted =
        Boolean(beforeRect && dockMetrics) &&
        dockMetrics.contentLeft > beforeRect.left + 50 &&
        dockMetrics.paneRight <= dockMetrics.contentLeft + 1;
      await page.locator('[data-testid="dock-ignore-quote"]').click();
      await page.waitForSelector('[data-testid="dock-reply-context"]', { state: "detached", timeout: 5000 });
      const paneStayedOpenAfterIgnore = await page.evaluate(() => {
        const pane = document.querySelector('[data-testid="chat-dock-pane"]');
        return Boolean(pane && pane.getAttribute("data-open") === "true" && Math.round(pane.getBoundingClientRect().width) === 378);
      });
      await page.locator('[data-testid="dock-close"]').click();
      await page.waitForFunction(() => {
        const pane = document.querySelector('[data-testid="chat-dock-pane"]');
        return !pane || pane.getAttribute("data-open") === "false" || Math.round(pane.getBoundingClientRect().width) === 0;
      }, null, { timeout: 5000 });
      await page.waitForTimeout(260);
      const restoredRect = await page.evaluate((contentTestId) => {
        const el = document.querySelector(`[data-testid="${contentTestId}"]`);
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        return { left: rect.left, width: rect.width, right: rect.right };
      }, scenario.content);
      const restored =
        Boolean(beforeRect && restoredRect) &&
        Math.abs(restoredRect.left - beforeRect.left) <= 1 &&
        Math.abs(restoredRect.width - beforeRect.width) <= 1;
      record(
        `parity.dock_${scenario.id}`,
        Boolean(
          dockMetrics &&
            dockMetrics.paneWidth === 378 &&
            !["fixed", "absolute"].includes(dockMetrics.panePosition) &&
            dockMetrics.replyText.includes("正在回复 Muse") &&
            dockMetrics.quoteMatches &&
            dockMetrics.ignoreVisible &&
            paneStayedOpenAfterIgnore &&
            shifted &&
            restored,
        ),
        JSON.stringify({ beforeRect, dockMetrics, paneStayedOpenAfterIgnore, restoredRect, shifted, restored }),
      );
    }

    // 9. Mobile viewport (390x844) overflow checks across core views
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await page.waitForSelector('[data-testid="mobile-bottom-nav"]', { timeout: 5000 });
    const mobileOverflows = {};
    const mobileNav = [
      ["mobile-nav-chat", "chat-composer"],
      ["mobile-nav-feed", "feed-card"],
      ["mobile-nav-ideas", "idea-discuss"],
      ["mobile-nav-goals", "goal-discuss"],
    ];
    for (const [navId, targetTestId] of mobileNav) {
      await page.locator(`[data-testid="${navId}"]`).click();
      await page.waitForSelector(`[data-testid="${targetTestId}"]`, { timeout: 8000 });
      await page.waitForTimeout(120);
      mobileOverflows[navId] = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      if (navId === "mobile-nav-chat") {
        await page.screenshot({ path: path.join(screenshotsDir, "05-mobile-main-390x844.png") });
      }
    }
    computedStyles.mobile = { overflows: mobileOverflows };
    const maxMobileOverflow = Math.max(...Object.values(mobileOverflows));
    record(
      "parity.mobile_no_horizontal_overflow",
      maxMobileOverflow <= 1,
      `maxOverflowPx=${maxMobileOverflow} ${JSON.stringify(mobileOverflows)}`,
    );

    // 10. Dark mode check (1440x710)
    await page.setViewportSize({ width: 1440, height: 710 });
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.waitForSelector('[data-testid="chat-composer"]', { timeout: 10_000 });
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(screenshotsDir, "06-main-chat-dark.png") });
    const darkMetrics = await page.evaluate(() => {
      const bodyStyle = getComputedStyle(document.body);
      const composer = document.querySelector('[data-testid="chat-composer-form"], [data-testid="chat-composer"]');
      const composerStyle = composer ? getComputedStyle(composer) : null;
      return {
        bodyBg: bodyStyle.backgroundColor,
        composerBg: composerStyle ? composerStyle.backgroundColor : null,
      };
    });
    const darkTokens = await readTokens(page);
    computedStyles.tokens.dark = darkTokens;
    computedStyles.surfaces.mainChatDark = darkMetrics;
    record(
      "parity.dark_mode_surface",
      darkMetrics.bodyBg === "rgb(17, 17, 18)" &&
        darkMetrics.composerBg === "rgba(28, 28, 30, 0.76)" &&
        darkTokens["--chat-agent-bubble"].toLowerCase() === "#222325" &&
        darkTokens["--chat-user-bubble"].toLowerCase() === "#1f4b73",
      JSON.stringify({ darkMetrics, darkTokens }),
    );

    // 11. Live Sandbox A11y snapshot + ref interaction + sensitive input masking
    const a11ySiteUrl = `${fixtureSite.url}/login`;
    const navigateResponse = await callSandboxRpc(sandboxUrl, {
      method: "browser.navigate",
      runId: "verify-a11y",
      url: a11ySiteUrl,
    });
    const snapshotResponse = await callSandboxRpc(sandboxUrl, {
      method: "browser.snapshot",
      runId: "verify-a11y",
    });
    const snapshotResult = snapshotResponse.body?.result ?? {};
    const snapshotNodes = flattenNodes(snapshotResult.accessibility?.nodes);
    const emailNode = snapshotNodes.find(
      (node) => node.role === "textbox" && node.name === "Email",
    );
    const passwordNode = snapshotNodes.find(
      (node) => node.role === "textbox" && node.name === "Password",
    );
    const otpNode = snapshotNodes.find(
      (node) => node.role === "textbox" && node.name === "One-time code",
    );
    const snapshotJson = JSON.stringify(snapshotResult);
    const hasStableRefs =
      snapshotNodes.some((node) => /^e\d+$/.test(String(node.ref ?? ""))) &&
      String(snapshotResult.accessibility?.text ?? "").includes("[ref=e");
    const masksSensitiveValues =
      snapshotJson.includes("[redacted]") &&
      !snapshotJson.includes("hunter2-secret") &&
      !snapshotJson.includes("777111") &&
      passwordNode?.value === "[redacted]" &&
      otpNode?.value === "[redacted]";
    let refFillOk = false;
    if (typeof emailNode?.ref === "string") {
      const fillResponse = await callSandboxRpc(sandboxUrl, {
        method: "browser.fill",
        runId: "verify-a11y",
        ref: emailNode.ref,
        value: "verify@example.com",
      });
      const fillJson = JSON.stringify(fillResponse.body?.result ?? {});
      refFillOk =
        fillResponse.status === 200 &&
        fillResponse.body?.ok === true &&
        fillJson.includes("verify@example.com") &&
        !fillJson.includes("hunter2-secret") &&
        !fillJson.includes("777111");
    }
    evidence.sandboxA11y = {
      url: a11ySiteUrl,
      title: snapshotResult.title ?? null,
      nodeCount: snapshotNodes.length,
      emailRef: emailNode?.ref ?? null,
      passwordMasked: passwordNode?.value === "[redacted]",
      otpMasked: otpNode?.value === "[redacted]",
      snapshotResponseStatus: snapshotResponse.status,
    };
    record(
      "feature.sandbox_a11y_snapshot",
      navigateResponse.status === 200 &&
        navigateResponse.body?.ok === true &&
        snapshotResponse.status === 200 &&
        snapshotResponse.body?.ok === true &&
        hasStableRefs &&
        masksSensitiveValues &&
        refFillOk,
      JSON.stringify({
        navigateStatus: navigateResponse.status,
        snapshotStatus: snapshotResponse.status,
        hasStableRefs,
        masksSensitiveValues,
        refFillOk,
        emailRef: emailNode?.ref ?? null,
        passwordNode,
        otpNode,
      }),
    );

    // 12. Sentinel Chinese audit reason rendered from a live denied proxy request
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.waitForSelector('[data-testid="chat-composer"]', { timeout: 10_000 });
    const auditPolicyName = "验证审计拒绝策略";
    const auditTarget = "audit-verify.example";
    const policyCreate = await page.evaluate(
      async ({ name, target }) => {
        const res = await fetch("/api/sentinel/policies", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name, effect: "deny", target }),
        });
        return { status: res.status, body: await res.json() };
      },
      { name: auditPolicyName, target: auditTarget },
    );
    const deniedProxy = await sendHttpViaProxy(
      sentinelPort,
      `http://${auditTarget}/verify-audit`,
    );
    const auditApi = await page.evaluate(async (target) => {
      const res = await fetch(`/api/sentinel/audit?target=${encodeURIComponent(target)}`);
      return { status: res.status, body: await res.json() };
    }, auditTarget);
    const auditEntry = (auditApi.body?.entries ?? []).find(
      (entry) => entry.target === auditTarget,
    );
    await page.locator('[data-testid="rail-menu"]').click();
    await page.waitForSelector('[data-testid="rail-menu-settings"]', { timeout: 5000 });
    await page.locator('[data-testid="rail-menu-settings"]').click();
    await page.waitForSelector('[data-testid="settings-modal"]', { timeout: 5000 });
    await page.locator('[data-testid="settings-nav-permissions"]').click();
    await page.waitForSelector('[data-testid="permissions-group-connectors"]', {
      timeout: 5000,
    });
    await page.locator('[data-testid="permissions-group-connectors"]').click();
    await page.waitForSelector('[data-testid="permissions-new-tool-policy"]', {
      timeout: 5000,
    });
    await page.locator('[data-testid="permissions-new-tool-policy"]').click();
    const auditEntryLocator = page.locator(
      `[data-testid="audit-entry"][data-target="${auditTarget}"]`,
    );
    await auditEntryLocator.first().waitFor({ timeout: 8000 });
    await auditEntryLocator.first().scrollIntoViewIfNeeded();
    const auditUiText = (await auditEntryLocator.first().textContent()) ?? "";
    await page.screenshot({
      path: path.join(screenshotsDir, "12-sentinel-audit-zh.png"),
    });
    evidence.sentinelZhAudit = {
      policyName: auditPolicyName,
      target: auditTarget,
      proxyStatus: deniedProxy.status,
      auditReasonCode: auditEntry?.reasonCode ?? null,
      auditReasonText: auditUiText.replace(/\s+/g, " ").trim(),
    };
    record(
      "feature.sentinel_zh_audit",
      policyCreate.status === 201 &&
        deniedProxy.status === 403 &&
        auditApi.status === 200 &&
        auditEntry?.decision === "deny" &&
        auditEntry?.reasonCode === "rule_deny_matched" &&
        auditEntry?.reasonParams?.policyName === auditPolicyName &&
        auditUiText.includes(auditPolicyName) &&
        /拒绝规则/.test(auditUiText) &&
        !/Deny rule|Default:/.test(auditUiText),
      JSON.stringify({
        policyStatus: policyCreate.status,
        deniedProxyStatus: deniedProxy.status,
        auditEntry: auditEntry
          ? {
              decision: auditEntry.decision,
              reasonCode: auditEntry.reasonCode,
              reasonParams: auditEntry.reasonParams,
            }
          : null,
        auditUiReason: auditUiText.replace(/\s+/g, " ").trim(),
      }),
    );
    await page.locator('[data-testid="settings-close"]').click();

    record(
      "runtime.no_page_errors",
      pageErrors.length === 0,
      `pageErrors=${pageErrors.length}, consoleErrors=${consoleErrors.length}`,
    );

    const report = {
      runId,
      baseUrl,
      timestamp: new Date().toISOString(),
      checks,
      computedStyles,
      evidence,
      pageErrors,
      consoleErrors,
      screenshotsDir: path.relative(REPO_ROOT, screenshotsDir),
    };
    writeFileSync(path.join(artifactDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log(`[verify-muse] Proof report saved to ${path.relative(REPO_ROOT, artifactDir)}/report.json`);

    const failed = checks.filter((c) => !c.pass);
    if (failed.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (sandboxChild.exitCode === null) {
      sandboxChild.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 400));
      if (sandboxChild.exitCode === null) sandboxChild.kill("SIGKILL");
    }
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 400));
      if (child.exitCode === null) child.kill("SIGKILL");
    }
    if (fixtureSite) await fixtureSite.close().catch(() => {});
    writeFileSync(path.join(artifactDir, "control-plane.log"), serverLogs.join(""), "utf8");
    writeFileSync(path.join(artifactDir, "sandbox.log"), sandboxLogs.join(""), "utf8");
    // Cleanup disposable DB while preserving proof artifacts (screenshots + report.json + logs).
    rmSync(disposableDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("[verify-muse] FATAL:", err);
  process.exit(1);
});
