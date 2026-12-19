import { chromium } from "playwright-core";
import fs from "node:fs";
const session = JSON.parse(fs.readFileSync(new URL("./session.json", import.meta.url), "utf8"));
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.HOME + "/Library/Caches/ms-playwright/chromium-1259/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  args: ["--no-sandbox"],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 710 }, locale: "zh-CN" });
await ctx.addCookies([{ name: "muse_session", value: session.token, domain: "127.0.0.1", path: "/", httpOnly: true, sameSite: "Lax" }]);
const page = await ctx.newPage();
page.on("console", m => { if (m.type()==="error") console.log("CONSOLE_ERR", m.text()); });
await page.goto("http://127.0.0.1:8787/", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
console.log("TITLE", await page.title());
console.log("URL", page.url());
console.log("BODY", (await page.locator("body").innerText()).slice(0, 2000));
await page.screenshot({ path: ".scratch/local-qa-v2/screenshots/probe-main.png" });
const rail = await page.locator('[data-testid="icon-rail"]').innerText().catch(()=> "NO RAIL");
console.log("RAIL", rail);
// list rail buttons
const buttons = await page.locator('[data-testid="icon-rail"] button').evaluateAll(els => els.map(e => ({id:e.getAttribute("data-testid"), label:e.getAttribute("aria-label")})));
console.log("RAIL_BUTTONS", JSON.stringify(buttons));
console.log("BODY_HTML_LEN", (await page.content()).length);
await browser.close();
