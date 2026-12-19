import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { launch, newPage, gotoMain, openSettings, closeSettings, shot, makeRecorder, api } from "./lib.mjs";

function db(sql) {
  const code = `const Database=require("/app/packages/control-plane/node_modules/better-sqlite3");const db=new Database("/data/muse.sqlite3",{readonly:true});console.log(JSON.stringify(db.prepare(${JSON.stringify(sql)}).all()));`;
  const out = execFileSync("container", ["exec", "muse-control", "node", "-e", code], { encoding: "utf8" }).trim();
  return JSON.parse(out);
}

const browser = await launch();
const rec = makeRecorder();
const { page } = await newPage(browser, { width: 1440, height: 710 });
try {
  await gotoMain(page);
  const preCreds = await api("/api/credentials");
  const preBrowser = await api("/api/settings/browser-permissions");
  const prePresets = await api("/api/settings/permission-presets");
  const preCounts = {
    website_credentials: db("select count(*) c from website_credentials")[0].c,
    browser_permission_settings: db("select count(*) c from browser_permission_settings")[0].c,
    permission_preset_settings: db("select count(*) c from permission_preset_settings")[0].c,
  };
  fs.writeFileSync(".scratch/local-qa-v2/pre-security.json", JSON.stringify({ preCreds: preCreds.body, preBrowser: preBrowser.body, prePresets: prePresets.body, preCounts }, null, 2));

  // ---- #27 Secure credential storage ----
  await openSettings(page, "vault");
  await page.waitForSelector('[data-testid="secure-credential-storage"]');
  const vaultText = await page.locator('[data-testid="vault-panel"]').innerText();
  rec.check("27-form-labels", "安全凭证表单匹配 网址/名称/账号/密码", ["网址","名称","账号","密码"].every((s) => vaultText.includes(s)), "");
  await shot(page, "27-vault-empty-1440x710");

  const pw = page.locator('[data-testid="website-credential-password"]');
  rec.check("27-password-toggle", "密码默认隐藏，点击眼睛显示", (await pw.getAttribute("type")) === "password", "");
  await page.locator('[data-testid="website-credential-password-toggle"]').click();
  const typeShown = await pw.getAttribute("type");
  rec.check("27-password-toggle-show", "点击眼睛后变为 text", typeShown === "text", typeShown);
  await page.locator('[data-testid="website-credential-password-toggle"]').click();

  await page.locator('[data-testid="website-credential-url"]').fill("https://example.com");
  await page.locator('[data-testid="website-credential-name"]').fill("QA 测试凭证");
  await page.locator('[data-testid="website-credential-username"]').fill("qa-user");
  await pw.fill("qa-secret-123");
  await page.locator('[data-testid="website-credential-submit"]').click();
  await page.waitForSelector('[data-testid="website-credential-row"]');
  await page.waitForTimeout(400);
  const createdRow = await page.locator('[data-testid="website-credential-row"]').innerText();
  const listText = await page.locator('[data-testid="website-credential-list"]').innerText();
  const noticeText = await page.locator('[data-testid="website-credential-notice"]').innerText().catch(() => "");
  rec.check("27-save-no-plaintext", "保存凭证后列表不泄露明文密码", createdRow.includes("QA 测试凭证") && createdRow.includes("example.com") && createdRow.includes("qa-user") && !listText.includes("qa-secret-123"), `row=${createdRow} notice=${noticeText}`);
  await shot(page, "27-vault-saved-1440x710");

  const apiCreds = await api("/api/credentials");
  rec.check("27-api-no-password", "GET /api/credentials 不返回密码字段", apiCreds.status === 200 && !JSON.stringify(apiCreds.body).includes("qa-secret-123") && apiCreds.body.credentials.length === preCreds.body.credentials.length + 1, JSON.stringify(apiCreds.body).slice(0, 300));
  const dbRows = db("select * from website_credentials");
  const dbStr = JSON.stringify(dbRows);
  rec.check("27-db-encrypted", "SQLite 仅存加密密文，不含明文密码", dbRows.length === preCounts.website_credentials + 1 && !dbStr.includes("qa-secret-123"), `columns=${dbRows.length ? Object.keys(dbRows[0]).join(",") : ""} len=${dbStr.length}`);

  // Export bundle must not contain password
  const exportRes = await api("/api/data/export");
  const exportStr = JSON.stringify(exportRes.body);
  let exportKeys = [];
  try { exportKeys = Object.keys(exportRes.body || {}); } catch {}
  const exportSafe = exportRes.status === 200 && exportStr.length > 100 && !exportStr.includes("qa-secret-123") && !exportStr.includes("wrappedKey") && !exportStr.includes("ciphertext");
  rec.check("34-export-no-secret", "GET /api/data/export 为有效 JSON 且不含明文密码/密钥", exportSafe, `status=${exportRes.status} keys=${exportKeys.join(",")} bytes=${exportStr.length}`);
  fs.writeFileSync(".scratch/local-qa-v2/export-summary.json", JSON.stringify({ status: exportRes.status, keys: exportKeys, exportedAt: exportRes.body?.exportedAt, counts: Object.fromEntries(Object.entries(exportRes.body || {}).filter(([,v]) => Array.isArray(v)).map(([k,v]) => [k, v.length])) }, null, 2));

  // Reveal then hide
  await page.locator('[data-testid="website-credential-reveal"]').click();
  await page.waitForSelector('[data-testid="website-credential-revealed-password"]');
  const revealed = await page.locator('[data-testid="website-credential-revealed-password"]').innerText();
  rec.check("27-reveal", "显示密码按钮可揭示真实密码", revealed === "qa-secret-123", revealed);
  await shot(page, "27-vault-revealed-1440x710");
  // Delete temp credential
  await page.locator('[data-testid="website-credential-delete"]').click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="website-credential-row"]'));
  await page.waitForTimeout(300);
  const afterDel = await api("/api/credentials");
  rec.check("27-delete-cleanup", "删除测试凭证后列表清空", afterDel.body.credentials.length === preCreds.body.credentials.length && db("select count(*) c from website_credentials")[0].c === preCounts.website_credentials, JSON.stringify(afterDel.body));

  // ---- #27 Browser permissions persisted server-side ----
  await page.locator('[data-testid="settings-nav-browser"]').click();
  await page.waitForSelector('[data-testid="browser-permission-form"]');
  await page.waitForTimeout(300);
  const origForm = await page.locator('[data-testid="browser-permission-form"]').inputValue();
  const origVisit = await page.locator('[data-testid="browser-permission-visit"]').inputValue();
  log("browser originals", { origForm, origVisit });
  const respPromise = page.waitForResponse((r) => r.url().includes("/api/settings/browser-permissions") && r.request().method() === "PUT");
  await page.locator('[data-testid="browser-permission-form"]').selectOption("allow");
  await respPromise;
  await page.waitForTimeout(300);
  const dbBrowser1 = db("select * from browser_permission_settings");
  rec.check("27-browser-save-backend", "切换浏览器权限写入 SQLite 后端", dbBrowser1.length >= 1 && JSON.stringify(dbBrowser1).includes("form") && JSON.stringify(dbBrowser1).includes("allow"), JSON.stringify(dbBrowser1).slice(0, 300));
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="main-scroll"]');
  await page.waitForTimeout(600);
  await openSettings(page, "browser");
  await page.waitForSelector('[data-testid="browser-permission-form"]');
  await page.waitForTimeout(600);
  const reloadedForm = await page.locator('[data-testid="browser-permission-form"]').inputValue();
  rec.check("27-browser-reload-persist", "页面 reload 后权限仍为 allow（SQLite 持久化）", reloadedForm === "allow", `reloaded=${reloadedForm}`);
  await shot(page, "27-browser-settings-persisted-1440x710");

  // Clear cookies button + confirm bar (cancel, don't actually execute)
  await page.locator('[data-testid="browser-clear-cookies"]').click();
  await page.waitForSelector('[data-testid="browser-clear-cookies-confirm"]');
  const confirmText = await page.locator('[data-testid="browser-clear-cookies-confirm"]').innerText();
  await shot(page, "27-browser-clear-cookies-confirm-1440x710");
  rec.check("27-clear-cookies-ui", "清除浏览器 Cookie 按钮弹出确认条", confirmText.includes("清除全部浏览器 Cookie 与站点存储"), confirmText.replace(/\n/g, " | "));
  await page.locator('[data-testid="browser-clear-cookies-confirm"] button').first().click();
  await page.waitForTimeout(200);

  // Restore form permission to original via API to ensure state restored
  await api("/api/settings/browser-permissions", { method: "PUT", body: JSON.stringify({ form: origForm }) });

  // ---- Permission preset persistence + Manage Permissions groups ----
  await page.locator('[data-testid="settings-nav-permissions"]').click();
  await page.waitForSelector('[data-testid="permissions-overview"]');
  await page.waitForTimeout(600);
  const groupIds = await page.locator('[data-testid^="permissions-group-"]').evaluateAll((els) => els.map((e) => e.dataset.testid));
  rec.check("27-permission-groups", "管理权限显示 5 个真实分组", groupIds.length === 5 && ["connectors","websites","spaces","routines","direct_network"].every((g) => groupIds.includes(`permissions-group-${g}`)), groupIds.join(","));
  const origPresetEl = page.locator('[data-testid="connector-default-partial"]');
  const origPresetSelected = await origPresetEl.getAttribute("aria-checked").catch(() => null) ?? await origPresetEl.getAttribute("data-state");
  const presetResp = page.waitForResponse((r) => r.url().includes("/api/settings/permission-presets") && r.request().method() === "PUT");
  await page.locator('[data-testid="connector-default-always"]').click();
  await presetResp;
  await page.waitForTimeout(400);
  const dbPresets = db("select * from permission_preset_settings");
  rec.check("27-preset-backend", "切换权限预设写入 SQLite 后端", dbPresets.length >= 1 && JSON.stringify(dbPresets).includes("always"), JSON.stringify(dbPresets).slice(0, 300));
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="main-scroll"]');
  await page.waitForTimeout(600);
  await openSettings(page, "permissions");
  await page.waitForSelector('[data-testid="permissions-overview"]');
  await page.waitForTimeout(600);
  const persistedResp = await api("/api/settings/permission-presets");
  const alwaysChecked = await page.locator('[data-testid="connector-default-always"]').getAttribute("aria-checked").catch(() => null);
  rec.check("27-preset-reload-persist", "reload 后权限预设仍为 always", persistedResp.body.presets.connectorDefault === "always", `api=${JSON.stringify(persistedResp.body)} aria=${alwaysChecked}`);
  await shot(page, "27-permissions-presets-persisted-1440x710");

  // Restore partial preset
  const restoreResp = page.waitForResponse((r) => r.url().includes("/api/settings/permission-presets") && r.request().method() === "PUT");
  await page.locator('[data-testid="connector-default-partial"]').click();
  await restoreResp;
  await page.waitForTimeout(300);
  const restoredPreset = await api("/api/settings/permission-presets");
  rec.check("27-preset-restore", "权限预设恢复 partial", restoredPreset.body.presets.connectorDefault === "partial", JSON.stringify(restoredPreset.body));

  await closeSettings(page);
} catch (e) {
  console.error("SCRIPT ERROR", e);
  rec.check("script-error", "脚本异常", false, e.message);
} finally {
  rec.save("results-security.json");
  await browser.close();
}

function log(...a) { console.log(...a); }
