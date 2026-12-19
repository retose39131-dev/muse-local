import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(".scratch/local-qa-v2");
export const SHOTS = path.join(ROOT, "screenshots");
export const session = JSON.parse(fs.readFileSync(path.join(ROOT, "session.json"), "utf8"));
export const BASE = "http://127.0.0.1:8787";
export const EXECUTABLE = process.env.HOME + "/Library/Caches/ms-playwright/chromium-1259/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";

export async function launch() {
  return chromium.launch({ headless: true, executablePath: EXECUTABLE, args: ["--no-sandbox"] });
}

export async function newPage(browser, { width = 1440, height = 710, locale = "zh-CN", colorScheme = "light" } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    locale,
    colorScheme,
    deviceScaleFactor: 1,
  });
  await context.addCookies([{
    name: "muse_session",
    value: session.token,
    domain: "127.0.0.1",
    path: "/",
    httpOnly: true,
    sameSite: "Lax",
  }]);
  const page = await context.newPage();
  page.on("console", (msg) => {
    if (msg.type() === "error") console.log("[console.error]", msg.text());
  });
  page.on("pageerror", (err) => console.log("[pageerror]", err.message));
  return { context, page };
}

export async function shot(page, name, opts = {}) {
  const p = path.join(SHOTS, name.endsWith(".png") ? name : name + ".png");
  await page.screenshot({ path: p, ...opts });
  return p;
}

export function makeRecorder() {
  const results = [];
  function check(id, name, pass, detail) {
    results.push({ id, name, pass: Boolean(pass), detail: detail ?? "" });
    console.log(`${pass ? "PASS" : "FAIL"} [${id}] ${name}${detail ? " — " + detail : ""}`);
  }
  function save(file = "results.json") {
    fs.writeFileSync(path.join(ROOT, file), JSON.stringify(results, null, 2));
  }
  return { results, check, save };
}

export async function gotoMain(page) {
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="main-scroll"]', { state: "attached", timeout: 15000 });
  await page.waitForTimeout(900);
}

export async function openSettings(page, tab = "general") {
  await page.getByRole("button", { name: "菜单" }).click();
  await page.waitForSelector('[data-testid="rail-menu-popover"]');
  await page.getByTestId("rail-menu-settings").click();
  await page.waitForSelector('[data-testid="settings-modal"]');
  const nav = page.locator(`[data-testid="settings-nav-${tab}"]`);
  if (await nav.count()) {
    await nav.click();
  }
  await page.waitForTimeout(400);
}

export async function closeSettings(page) {
  const close = page.locator('[data-testid="settings-close"]');
  if (await close.count()) await close.click();
  await page.waitForTimeout(200);
}

export async function openDrawer(page) {
  const floating = page.locator('[data-testid="floating-assistant-avatar"]');
  if (await floating.isVisible().catch(() => false)) {
    await floating.click();
  } else {
    await page.locator('[data-testid="rail-assistant-avatar"]').click();
  }
  await page.waitForSelector('[data-testid="assistant-drawer"][data-open="true"]');
  await page.waitForTimeout(500);
}

export async function textOf(page, selector) {
  return (await page.locator(selector).innerText()).trim();
}

export async function api(pathname, init = {}) {
  const res = await fetch(BASE + pathname, {
    ...init,
    headers: {
      Cookie: `muse_session=${session.token}`,
      "content-type": "application/json",
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let body;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: res.status, body };
}
