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

async function waitForHealth(baseUrl, child, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Control Plane exited prematurely with code ${child.exitCode}`);
    }
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) {
        const body = await res.json();
        if (body?.status === "ok") return body;
      }
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/api/health`);
}

async function main() {
  const controlEntry = path.join(REPO_ROOT, "packages/control-plane/dist/index.js");
  const webDist = path.join(REPO_ROOT, "packages/web/dist");
  if (!existsSync(controlEntry) || !existsSync(webDist)) {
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
  const baseUrl = `http://127.0.0.1:${port}`;
  const masterKey = crypto.randomBytes(32).toString("base64");
  const ownerPassword = "muse-verify-password-2026!";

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
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  child.stdout.on("data", (chunk) => serverLogs.push(String(chunk)));
  child.stderr.on("data", (chunk) => serverLogs.push(String(chunk)));

  let browser;
  const checks = [];
  const pageErrors = [];
  const consoleErrors = [];

  const record = (id, pass, detail) => {
    checks.push({ id, pass, detail });
    const icon = pass ? "PASS" : "FAIL";
    console.log(`[verify-muse] ${icon} ${id}: ${detail}`);
  };

  try {
    // 1. Doctor check
    const health = await waitForHealth(baseUrl, child);
    const authStatus = await fetch(`${baseUrl}/api/auth/status`).then((r) => r.json());
    record(
      "doctor.health_and_fresh_auth",
      health.status === "ok" && authStatus.setupRequired === true && authStatus.authenticated === false,
      `service=${health.service}, setupRequired=${authStatus.setupRequired}, authenticated=${authStatus.authenticated}, pid=${child.pid}`,
    );

    // 2. Launch real Chromium
    const executablePath = findChromiumExecutable();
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

    // 4. Measure Main Chat & Shell parity metrics (1440x710)
    const mainMetrics = await page.evaluate(() => {
      const docOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
      const bodyStyle = getComputedStyle(document.body);
      const rail = document.querySelector('[data-testid="app-rail"], nav');
      const railRect = rail ? rail.getBoundingClientRect() : null;
      const composer = document.querySelector('[data-testid="chat-composer"]');
      const composerRect = composer ? composer.getBoundingClientRect() : null;
      return {
        docOverflow,
        bodyBg: bodyStyle.backgroundColor,
        railWidth: railRect ? Math.round(railRect.width) : null,
        composerWidth: composerRect ? Math.round(composerRect.width) : null,
      };
    });
    record(
      "parity.main_chat_desktop",
      !mainMetrics.docOverflow && (mainMetrics.railWidth === null || mainMetrics.railWidth <= 80),
      JSON.stringify(mainMetrics),
    );

    // 5. Open Right Status Drawer and measure flex sibling width (target ~360px)
    const avatarTrigger = page.locator('[data-testid="floating-assistant-avatar"], [aria-label*="Muse"]').first();
    if (await avatarTrigger.count()) {
      await avatarTrigger.click();
      await page.waitForTimeout(350);
      await page.screenshot({ path: path.join(screenshotsDir, "03-right-drawer-light.png") });
      const drawerMetrics = await page.evaluate(() => {
        const drawer = document.querySelector('[data-testid="assistant-drawer"]');
        if (!drawer) return null;
        const rect = drawer.getBoundingClientRect();
        const style = getComputedStyle(drawer);
        return {
          width: Math.round(rect.width),
          position: style.position,
        };
      });
      record(
        "parity.right_drawer_geometry",
        Boolean(drawerMetrics && Math.abs(drawerMetrics.width - 360) <= 24),
        JSON.stringify(drawerMetrics),
      );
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

    // 7. Mobile viewport (390x844) overflow check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(screenshotsDir, "05-mobile-main-390x844.png") });
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    record("parity.mobile_no_horizontal_overflow", mobileOverflow <= 1, `overflowPx=${mobileOverflow}`);

    // 8. Dark mode check
    await page.setViewportSize({ width: 1440, height: 710 });
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(screenshotsDir, "06-main-chat-dark.png") });
    const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    record("parity.dark_mode_surface", darkBg === "rgb(17, 17, 18)", `bodyBg=${darkBg}`);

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
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 400));
      if (child.exitCode === null) child.kill("SIGKILL");
    }
    writeFileSync(path.join(artifactDir, "control-plane.log"), serverLogs.join(""), "utf8");
    // Cleanup disposable DB while preserving proof artifacts (screenshots + report.json + logs).
    rmSync(disposableDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("[verify-muse] FATAL:", err);
  process.exit(1);
});
