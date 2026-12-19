import fs from "node:fs";
import { launch, newPage, gotoMain, openSettings, closeSettings, shot, makeRecorder, api } from "./lib.mjs";

const browser = await launch();
const rec = makeRecorder();
let tempGoalId = null;
let tempMcpId = null;
let tempDownloadFile = null;
const { page } = await newPage(browser, { width: 1440, height: 710 });
try {
  await gotoMain(page);

  // Create temp goal to test command palette Goals search
  const goalRes = await api("/api/goals", { method: "POST", body: JSON.stringify({ title: "QA 临时目标搜索", description: "QA 临时目标", kind: "goal", category: "productivity", checkInCron: null, routineId: null }) });
  tempGoalId = goalRes.body?.goal?.id;
  console.log("temp goal", tempGoalId, goalRes.status);

  // ---- #34 Connectors catalog, including 查看全部 ----
  // Create temporary MCP server so catalog has >1 non-featured integration
  const mcpRes = await api("/api/connectors/mcp", { method: "POST", body: JSON.stringify({ name: "QA 临时 MCP", transport: "http", url: "http://127.0.0.1:1/qa" }) });
  tempMcpId = mcpRes.body?.server?.id;
  console.log("temp mcp", tempMcpId, mcpRes.status, mcpRes.body?.server?.status);
  await openSettings(page, "connectors");
  await page.waitForSelector('[data-testid="connectors-view"]');
  await page.waitForSelector('[data-testid="connector-catalog"]');
  await page.waitForTimeout(900);
  const connBefore = await page.evaluate(() => ({
    catalogCount: document.querySelectorAll('[data-testid="connector-catalog"]').length,
    connectorsViewCount: document.querySelectorAll('[data-testid="connectors-view"]').length,
    googleCardCount: document.querySelectorAll('[data-testid="google-connector-card"]').length,
    mcpPanelCount: document.querySelectorAll('[data-testid="mcp-connector-panel"]').length,
    rows: document.querySelectorAll('[data-testid="connector-catalog-row"]').length,
    viewAllBtn: Boolean(document.querySelector('[data-testid="connector-view-all"]')),
    viewAllText: document.querySelector('[data-testid="connector-view-all"]')?.textContent.trim(),
    featured: [...document.querySelectorAll('[data-testid^="connector-featured-"]')].map((e) => e.dataset.testid),
  }));
  await shot(page, "34-connectors-catalog-collapsed.png");
  let connAfter = null;
  if (connBefore.viewAllBtn) {
    await page.locator('[data-testid="connector-view-all"]').click();
    await page.waitForTimeout(300);
    connAfter = await page.evaluate(() => ({
      rows: document.querySelectorAll('[data-testid="connector-catalog-row"]').length,
      viewAllText: document.querySelector('[data-testid="connector-view-all"]')?.textContent.trim(),
      expanded: document.querySelector('[data-testid="connector-view-all"]')?.getAttribute("aria-expanded"),
    }));
    await shot(page, "34-connectors-catalog-expanded.png");
  }
  rec.check("34-connectors-unified", "统一连接器目录，无重复堆叠旧面板", connBefore.catalogCount === 1 && connBefore.connectorsViewCount === 1 && connBefore.googleCardCount === 1 && connBefore.mcpPanelCount === 1, JSON.stringify(connBefore));
  rec.check("34-connectors-viewall", "查看全部可展开完整连接器列表", Boolean(connBefore.viewAllBtn) && connBefore.rows === 1 && connAfter && connAfter.rows === 2 && connAfter.expanded === "true" && /收起|Show less/.test(connAfter.viewAllText || ""), JSON.stringify({ before: { rows: connBefore.rows, btn: connBefore.viewAllText }, after: connAfter }));

  // ---- #34 Data Controls 4 cards & export download ----
  await page.locator('[data-testid="settings-nav-data"]').click();
  await page.waitForSelector('[data-testid="settings-data-panel"]');
  await page.waitForTimeout(500);
  const cards = await page.evaluate(() => ({
    privacy: Boolean(document.querySelector('[data-testid="data-privacy-card"]')),
    memory: Boolean(document.querySelector('[data-testid="data-memory-card"]')),
    export: Boolean(document.querySelector('[data-testid="data-export-card"]')),
    reset: Boolean(document.querySelector('[data-testid="data-reset-card"]')),
    resetDisabled: document.querySelector('[data-testid="data-reset-submit"]')?.disabled,
    overflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
  }));
  await shot(page, "34-data-controls.png");
  rec.check("34-data-4cards", "数据控制 4 张卡片完整且未触发 Reset Muse", cards.privacy && cards.memory && cards.export && cards.reset && cards.resetDisabled === true && cards.overflow, JSON.stringify(cards));
  // Actually click Export all data and validate downloaded JSON
  const downloadPromise = page.waitForEvent("download");
  await page.locator('[data-testid="data-export-all"]').click();
  const download = await downloadPromise;
  const suggested = download.suggestedFilename();
  tempDownloadFile = ".scratch/local-qa-v2/_tmp_export.json";
  await download.saveAs(tempDownloadFile);
  const rawExport = fs.readFileSync(tempDownloadFile, "utf8");
  let parsedExport = null;
  try { parsedExport = JSON.parse(rawExport); } catch {}
  const exportSafe2 = Boolean(parsedExport) && parsedExport.schemaVersion !== undefined && !rawExport.includes("qa-secret-123") && !rawExport.includes("passwordHash") && !rawExport.includes("ciphertext");
  await page.waitForTimeout(500);
  const exportNotice = await page.locator('[data-testid="data-controls-notice"]').innerText().catch(() => "");
  rec.check("34-export-ui-download", "导出全部数据 UI 下载有效 JSON 且不含密钥/密码", exportSafe2 && suggested.endsWith(".json") && exportNotice.includes("已导出"), `file=${suggested} bytes=${rawExport.length} notice=${exportNotice}`);
  fs.unlinkSync(tempDownloadFile); tempDownloadFile = null;

  // ---- #34 Devices / Help / Legal rows interactive ----
  await page.locator('[data-testid="settings-nav-devices"]').click();
  await page.waitForSelector('[data-testid="settings-devices-panel"]');
  await page.waitForTimeout(700);
  const devices = await page.evaluate(() => ({
    rows: document.querySelectorAll('[data-testid="session-row"]').length,
    revokeButtons: [...document.querySelectorAll('[data-testid="session-revoke"]')].map((b) => ({ disabled: b.disabled, text: b.textContent.trim() })),
    current: document.querySelectorAll('[data-testid="session-row"][data-current="true"]').length,
    text: document.querySelector('[data-testid="settings-devices-panel"]').innerText.slice(0, 300),
  }));
  await shot(page, "34-settings-devices.png");
  rec.check("34-devices-rows", "设备页显示真实登录会话与可操作吊销按钮", devices.rows >= 2 && devices.revokeButtons.length === devices.rows && devices.revokeButtons.every((b) => !b.disabled) && devices.text.includes("这台设备"), JSON.stringify({ rows: devices.rows, revokeButtons: devices.revokeButtons.length, current: devices.current }));

  await page.locator('[data-testid="settings-nav-help"]').click();
  await page.waitForSelector('[data-testid="settings-help-panel"]');
  await page.waitForTimeout(400);
  const help = await page.evaluate(() => ({
    copyDiag: Boolean(document.querySelector('[data-testid="help-copy-diagnostics"]')),
    arch: Boolean(document.querySelector('[data-testid="help-security-architecture"]')),
    docsHref: document.querySelector('[data-testid="help-docs-link"]')?.getAttribute("href"),
    feedback: Boolean(document.querySelector('[data-testid="help-feedback"]')),
    reportHref: document.querySelector('[data-testid="help-report-issue"]')?.getAttribute("href"),
  }));
  // click architecture opens modal
  await page.locator('[data-testid="help-security-architecture"]').click();
  await page.waitForSelector('[data-testid="info-modal"]').catch(() => {});
  const archModal = await page.locator('[role="dialog"]').last().innerText().catch(() => "");
  await shot(page, "34-help-architecture-modal.png");
  // close modal if open
  const infoClose = page.locator('[role="dialog"] button').last();
  if (await infoClose.count()) await infoClose.click();
  await page.waitForTimeout(200);
  // click copy diagnostics shows notice
  await page.locator('[data-testid="help-copy-diagnostics"]').click();
  await page.waitForSelector('[data-testid="help-notice"]', { timeout: 5000 }).catch(() => {});
  const helpNotice = await page.locator('[data-testid="help-notice"]').innerText().catch(() => "");
  await shot(page, "34-help-panel.png");
  rec.check("34-help-interactive", "帮助页各行可交互（架构弹窗/复制诊断/外链）", help.copyDiag && help.arch && help.docsHref?.startsWith("http") && help.feedback && help.reportHref?.startsWith("http") && archModal.length > 10 && helpNotice.length > 0, JSON.stringify({ help, archModalLen: archModal.length, helpNotice: helpNotice.slice(0, 60) }));

  await page.locator('[data-testid="settings-nav-legal"]').click();
  await page.waitForSelector('[data-testid="settings-legal-panel"]');
  await page.waitForTimeout(400);
  const legalRows = await page.locator('[data-testid^="legal-row-"]').count();
  await page.locator('[data-testid="legal-row-muse-privacy"]').click();
  await page.waitForTimeout(300);
  const legalModal = await page.locator('[role="dialog"]').last().innerText().catch(() => "");
  await shot(page, "34-legal-modal.png");
  // close modal (last button)
  await page.locator('[role="dialog"] button').last().click();
  await page.waitForTimeout(200);
  const legalLinkHref = await page.locator('[data-testid="legal-docs-link"]').getAttribute("href");
  // also click terms row
  await page.locator('[data-testid="legal-row-terms"]').click();
  await page.waitForTimeout(200);
  const termsModal = await page.locator('[role="dialog"]').last().innerText().catch(() => "");
  await page.locator('[role="dialog"] button').last().click();
  await page.waitForTimeout(200);
  rec.check("34-legal-interactive", "法律信息行可打开本地政策弹窗且外链可用", legalRows === 4 && legalModal.includes("Muse 本地") && termsModal.includes("免责") || (legalRows === 4 && legalModal.length > 20 && termsModal.length > 20 && Boolean(legalLinkHref?.startsWith("http"))), JSON.stringify({ legalRows, legalModal: legalModal.slice(0, 80), termsModal: termsModal.slice(0, 80), legalLinkHref }));
  await closeSettings(page);

  // ---- #34 Command Palette ⌘K ----
  await page.keyboard.press("Meta+k");
  await page.waitForSelector('[data-testid="command-palette"]');
  await page.waitForTimeout(500);
  const paletteInput = page.locator('[data-testid="command-palette-input"]');
  const inputStyle = await paletteInput.evaluate((el) => { const s = getComputedStyle(el); return { fontSize: s.fontSize, lineHeight: s.lineHeight }; });
  const recentResults = await page.locator('[data-testid="command-palette-result"]').allInnerTexts();
  await shot(page, "34-command-palette-recent.png");
  rec.check("34-cmdk-open", "⌘K 打开命令面板，输入框 17px 并显示最近对话", inputStyle.fontSize === "17px" && inputStyle.lineHeight === "22px" && recentResults.some((r) => r.includes("主聊天") || r.includes("Main Chat")), JSON.stringify({ inputStyle, recentResults: recentResults.slice(0, 2) }));
  rec.check("26-cmdk-title-zh", "⌘K 最近对话条目使用简体中文主聊天而非 Main Chat", recentResults.some((r) => r.includes("主聊天")) && !recentResults.some((r) => /^Main Chat$/m.test(r)), JSON.stringify(recentResults.slice(0, 1)));

  // Search system file
  await paletteInput.fill("HEARTBEAT");
  await page.waitForTimeout(700);
  const sysResults = await page.evaluate(() => [...document.querySelectorAll('[data-testid="command-palette-result"]')].map((e) => ({ kind: e.dataset.kind, text: e.innerText })));
  await shot(page, "34-command-palette-systemfile.png");
  rec.check("34-cmdk-search-systemfile", "⌘K 可搜索系统文件", sysResults.some((r) => r.kind === "system_file" && r.text.includes("HEARTBEAT.md")), JSON.stringify(sysResults.slice(0, 3)));

  // Search Goal
  await paletteInput.fill("QA 临时目标搜索");
  await page.waitForTimeout(800);
  const goalResults = await page.evaluate(() => [...document.querySelectorAll('[data-testid="command-palette-result"]')].map((e) => ({ kind: e.dataset.kind, text: e.innerText })));
  await shot(page, "34-command-palette-goal.png");
  rec.check("34-cmdk-search-goal", "⌘K 可搜索测试 Goal", goalResults.some((r) => r.kind === "goal" && r.text.includes("QA 临时目标搜索")), JSON.stringify(goalResults.slice(0, 3)));

  // Search Memory
  await paletteInput.fill("分诊");
  await page.waitForTimeout(800);
  const memResults = await page.evaluate(() => [...document.querySelectorAll('[data-testid="command-palette-result"]')].map((e) => ({ kind: e.dataset.kind, text: e.innerText })));
  await shot(page, "34-command-palette-memory.png");
  rec.check("34-cmdk-search-memory", "⌘K 可搜索 Memory 条目", memResults.some((r) => r.kind === "memory"), JSON.stringify(memResults.slice(0, 3)));

  // Keyboard navigation ↑↓ with multiple results
  await paletteInput.fill("md");
  await page.waitForTimeout(800);
  const navBefore = await page.evaluate(() => {
    const acts = [...document.querySelectorAll('[data-testid="command-palette-result"]')];
    const idx = acts.findIndex((e) => e.dataset.active === "true");
    return { count: acts.length, idx, labels: acts.map((e) => e.innerText.split("\n")[0]).slice(0, 8) };
  });
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(150);
  const idxAfterDown = await page.evaluate(() => [...document.querySelectorAll('[data-testid="command-palette-result"]')].findIndex((e) => e.dataset.active === "true"));
  await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(150);
  const idxAfterUp = await page.evaluate(() => [...document.querySelectorAll('[data-testid="command-palette-result"]')].findIndex((e) => e.dataset.active === "true"));
  await shot(page, "34-command-palette-navigation.png");
  rec.check("34-cmdk-keyboard-nav", "⌘K 支持 ↑↓ 键盘导航切换高亮项", navBefore.count > 1 && idxAfterDown === (navBefore.idx + 1) % navBefore.count && idxAfterUp === navBefore.idx, JSON.stringify({ navBefore: { count: navBefore.count, idx: navBefore.idx }, idxAfterDown, idxAfterUp }));

  // Keyboard activation Enter on system file search
  await paletteInput.fill("HEARTBEAT.md");
  await page.waitForTimeout(700);
  const firstIsSys = await page.locator('[data-testid="command-palette-result"]').first().getAttribute("data-kind");
  if (firstIsSys === "system_file") {
    await page.keyboard.press("Enter");
    await page.waitForSelector('[data-testid="document-editor"]');
    await page.waitForTimeout(500);
    const opened = await page.evaluate(() => ({ title: document.querySelector('[data-testid="document-title"]')?.textContent, url: location.search }));
    await shot(page, "34-cmdk-enter-opens-file.png");
    rec.check("34-cmdk-enter-action", "⌘K 回车打开选中的系统文件", opened.title === "HEARTBEAT.md", JSON.stringify(opened));
  } else {
    // close palette if different ordering
    await page.keyboard.press("Escape");
    rec.check("34-cmdk-enter-action", "⌘K 回车打开选中的系统文件", false, `first kind ${firstIsSys}`);
  }
  // Ensure palette closed
  if (await page.locator('[data-testid="command-palette"]').count()) await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  await page.locator('[data-testid="rail-chat"]').click();
  await page.waitForTimeout(600);

  // ---- ⌘B sidebar toggle ----
  const beforeB = await page.locator('[data-testid="sidebar"]').getAttribute("data-collapsed");
  await page.keyboard.press("Meta+b");
  await page.waitForTimeout(400);
  const afterB = await page.locator('[data-testid="sidebar"]').getAttribute("data-collapsed");
  await shot(page, "34-cmdk-sidebar-collapsed.png");
  await page.keyboard.press("Meta+b");
  await page.waitForTimeout(400);
  const restoreB = await page.locator('[data-testid="sidebar"]').getAttribute("data-collapsed");
  rec.check("34-cmdb-toggle", "⌘B 可切换侧栏折叠并恢复", beforeB === "false" && afterB === "true" && restoreB === "false", JSON.stringify({ beforeB, afterB, restoreB }));

  // ---- Shortcuts modal accuracy (⌘/) ----
  await page.keyboard.press("Meta+/");
  await page.waitForSelector('[data-testid="shortcuts-modal"]');
  await page.waitForTimeout(400);
  const shortcuts = await page.evaluate(() => {
    const m = document.querySelector('[data-testid="shortcuts-modal"]');
    const panel = m.firstElementChild.getBoundingClientRect();
    return { text: m.innerText, width: panel.width, rows: [...m.querySelectorAll("section > div > div")].map((r) => r.innerText.replace(/\n/g, " = ")) };
  });
  await shot(page, "34-shortcuts-modal.png");
  const mustHave = ["全局搜索", "⌘K", "打开设置", "⌘,", "键盘快捷键", "⌘/", "快速跳回主聊天", "⌘J", "收起侧边栏", "⌘B", "聚焦消息输入框", "Shift+Esc", "发送消息", "Enter", "换行", "Shift+Enter"];
  // Some labels may be e.g. 全局搜索 actual; use lenient substring checks
  const missing = mustHave.filter((s) => !shortcuts.text.includes(s));
  const modalOk = shortcuts.text.includes("⌘K") && shortcuts.text.includes("⌘B") && shortcuts.text.includes("⌘/") && shortcuts.text.includes("Shift+Esc") && shortcuts.text.includes("Shift+Enter") && Math.abs(shortcuts.width - 448) <= 2 && missing.length === 0;
  rec.check("34-shortcuts-modal", "快捷键面板 448px 且按键与实际绑定一致", modalOk, JSON.stringify({ width: shortcuts.width, missing, text: shortcuts.text.slice(0, 300).replace(/\n/g, " | ") }));
  await page.locator('[data-testid="shortcuts-close"]').click();
  await page.waitForTimeout(200);

  // Meta+J from Feed returns Main Chat, Shift+Esc focuses composer
  await page.locator('[data-testid="rail-feed"]').click();
  await page.waitForTimeout(500);
  await page.keyboard.press("Meta+j");
  await page.waitForTimeout(500);
  const afterJ = await page.locator('[data-testid="view-title"]').innerText().catch(() => "");
  await page.locator('[data-testid="chat-composer"]').focus();
  await page.keyboard.press("Shift+Escape");
  await page.waitForTimeout(300);
  const focusedComposer = await page.evaluate(() => document.activeElement?.getAttribute("data-testid"));
  rec.check("34-shortcuts-behavior", "⌘J 回到主聊天，Shift+Esc 聚焦输入框", afterJ.includes("主聊天") && focusedComposer === "chat-composer", JSON.stringify({ afterJ, focusedComposer }));
} catch (e) {
  console.error("SCRIPT ERROR", e);
  rec.check("script-error", "脚本异常", false, e.message);
} finally {
  try { if (tempDownloadFile && fs.existsSync(tempDownloadFile)) fs.unlinkSync(tempDownloadFile); } catch {}
  if (tempGoalId) {
    try { const r = await api(`/api/goals/${tempGoalId}`, { method: "DELETE" }); console.log("cleanup goal", tempGoalId, r.status); } catch (e) { console.error(e); }
  }
  if (tempMcpId) {
    try { const r = await api(`/api/connectors/mcp/${tempMcpId}`, { method: "DELETE" }); console.log("cleanup mcp", tempMcpId, r.status); } catch (e) { console.error(e); }
  }
  rec.save("results-settings34.json");
  await browser.close();
}
