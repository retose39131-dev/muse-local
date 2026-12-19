import { launch, newPage, gotoMain, openSettings, shot, BASE } from "./lib.mjs";

const browser = await launch();
const { page } = await newPage(browser);
await gotoMain(page);
await shot(page, "probe-main-1440x710");
// measure baseline styles on main: any button
const mainMeasure = await page.evaluate(() => {
  const b = document.querySelector('button[data-testid="rail-menu"]');
  const send = document.querySelector('[data-testid="send-message"]');
  return {
    railMenu: b ? { fs: getComputedStyle(b).fontSize, lh: getComputedStyle(b).lineHeight, fw: getComputedStyle(b).fontWeight } : null,
    sendDisabled: send ? send.disabled : null,
    micCount: document.querySelectorAll('[aria-label*="语音"],[aria-label*="microphone" i]').length,
    bodyText: document.body.innerText.slice(0, 300),
  };
});
console.log("MAIN", mainMeasure);
// open settings general
await openSettings(page, "general");
await page.waitForTimeout(800);
const gen = await page.evaluate(() => {
  const modal = document.querySelector('[data-testid="settings-modal"]');
  const btns = [...modal.querySelectorAll("button")].slice(0, 8).map(b => ({ text: b.innerText.trim().slice(0,20), fs: getComputedStyle(b).fontSize, lh: getComputedStyle(b).lineHeight, fw: getComputedStyle(b).fontWeight }));
  const swatches = [...document.querySelectorAll('[data-testid^="accent-"]')].map(e => e.getAttribute("data-testid"));
  const passkey = document.querySelector('[data-testid="passkey-settings-panel"]')?.innerText.slice(0, 200);
  return { modalText: modal.innerText.slice(0, 1200), btns, swatches, passkey, accent: getComputedStyle(document.documentElement).getPropertyValue("--color-accent") };
});
console.log("GENERAL", JSON.stringify(gen, null, 2).slice(0, 3000));
await shot(page, "probe-settings-general");
await page.locator('[data-testid="settings-nav-vault"]').click();
await page.waitForTimeout(600);
console.log("VAULT", (await page.locator('[data-testid="settings-modal"]').innerText()).slice(0, 1500));
await shot(page, "probe-settings-vault");
await page.locator('[data-testid="settings-nav-browser"]').click();
await page.waitForTimeout(500);
console.log("BROWSER", (await page.locator('[data-testid="settings-modal"]').innerText()).slice(0, 1500));
await page.locator('[data-testid="settings-nav-permissions"]').click();
await page.waitForTimeout(600);
console.log("PERMS", (await page.locator('[data-testid="settings-modal"]').innerText()).slice(0, 1500));
await page.locator('[data-testid="settings-nav-connectors"]').click();
await page.waitForTimeout(800);
console.log("CONNECTORS", (await page.locator('[data-testid="settings-modal"]').innerText()).slice(0, 1200));
console.log("VIEWALL", await page.locator('[data-testid="connector-view-all"]').count());
await page.locator('[data-testid="settings-nav-data"]').click();
await page.waitForTimeout(500);
console.log("DATA", (await page.locator('[data-testid="settings-modal"]').innerText()).slice(0, 1200));
await shot(page, "probe-settings-data");
await browser.close();
