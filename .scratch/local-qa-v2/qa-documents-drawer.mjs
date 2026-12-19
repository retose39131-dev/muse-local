import { launch, newPage, gotoMain, closeSettings, shot, makeRecorder, api } from "./lib.mjs";

const browser = await launch();
const rec = makeRecorder();
const { page } = await newPage(browser, { width: 1440, height: 710 });
try {
  await gotoMain(page);
  // Library -> System Files
  await page.locator('[data-testid="rail-library"]').click();
  await page.waitForTimeout(800);
  const preGeom = await page.evaluate(() => {
    const sb = document.querySelector('[data-testid="sidebar"]').getBoundingClientRect();
    const rail = document.querySelector('[data-testid="icon-rail"]').getBoundingClientRect();
    return { sidebarW: sb.width, railW: rail.width };
  });
  rec.check("28-library-sidebar-280", "资源库侧栏 280px / 左轨 72px", Math.abs(preGeom.sidebarW - 280) <= 1 && Math.abs(preGeom.railW - 72) <= 1, JSON.stringify(preGeom));
  await page.locator('[data-testid="library-system-files"]').click();
  await page.waitForSelector('[data-testid="system-files-browser"]');
  await page.waitForSelector('[data-testid="system-file-row"]');
  await shot(page, "28-system-files.png");

  // Open HEARTBEAT.md
  await page.locator('[data-testid="system-file-row"][data-path="HEARTBEAT.md"]').click();
  await page.waitForSelector('[data-testid="document-editor"]');
  await page.waitForTimeout(700);
  const editorGeom = await page.evaluate(() => {
    const sb = document.querySelector('[data-testid="sidebar"]');
    const rail = document.querySelector('[data-testid="icon-rail"]').getBoundingClientRect();
    const col = document.querySelector('[data-testid="document-column"]')?.getBoundingClientRect();
    const content = document.querySelector('[data-testid="document-editor-content"]');
    const cr = content?.getBoundingClientRect();
    return {
      sidebarCollapsed: sb.getAttribute("data-collapsed"),
      sidebarW: sb.getBoundingClientRect().width,
      railW: rail.width,
      title: document.querySelector('[data-testid="document-title"]')?.textContent,
      columnW: col?.width,
      contentW: cr?.width,
      url: location.search,
      contentEditable: content?.getAttribute("contenteditable"),
      printHiddenHeader: document.querySelector('[data-testid="document-editor-header"]')?.hasAttribute("data-print-hidden"),
      printHiddenSidebar: sb.hasAttribute("data-print-hidden"),
      printSurface: document.querySelector('[data-testid="main-scroll"]')?.parentElement?.hasAttribute("data-print-surface"),
    };
  });
  await shot(page, "28-document-editor-heartbeat-fullscreen.png");
  rec.check("28-fullscreen-sidebar-hidden", "打开 HEARTBEAT.md 后 280px 侧栏隐藏，保留 72px 左轨", editorGeom.sidebarCollapsed === "true" && editorGeom.sidebarW <= 1 && Math.abs(editorGeom.railW - 72) <= 1 && editorGeom.title === "HEARTBEAT.md", JSON.stringify(editorGeom));
  rec.check("28-fullscreen-column-720", "文档正文列 720px 且可编辑", Math.abs(editorGeom.contentW - 720) <= 1.5 && editorGeom.contentEditable === "true" && editorGeom.url.includes("file=HEARTBEAT.md"), JSON.stringify({ contentW: editorGeom.contentW, columnW: editorGeom.columnW, ce: editorGeom.contentEditable, url: editorGeom.url }));

  // Source mode toggle
  await page.locator('[data-testid="document-more-menu"]').click();
  await page.waitForSelector('[data-testid="document-menu-source"]');
  await shot(page, "28-document-more-menu.png");
  await page.locator('[data-testid="document-menu-source"]').click();
  await page.waitForSelector('[data-testid="document-source"]');
  const sourceState = await page.evaluate(() => {
    const ta = document.querySelector('[data-testid="document-source"]');
    return { tag: ta.tagName, readOnly: ta.readOnly, disabled: ta.disabled, len: ta.value.length, font: getComputedStyle(ta).fontFamily };
  });
  await shot(page, "28-document-source-mode.png");
  rec.check("28-source-toggle", "编辑器可切换到可编辑源代码模式", sourceState.tag === "TEXTAREA" && !sourceState.readOnly && !sourceState.disabled, JSON.stringify(sourceState));
  // toggle back
  await page.locator('[data-testid="document-more-menu"]').click();
  await page.waitForSelector('[data-testid="document-menu-source"]');
  await page.locator('[data-testid="document-menu-source"]').click();
  await page.waitForSelector('[data-testid="document-editor-content"]');
  rec.check("28-source-toggle-back", "可切回可视化编辑模式", await page.locator('[data-testid="document-editor-content"]').count() === 1, "");

  // Print CSS
  const printRules = await page.evaluate(() => {
    const rules = [];
    for (const sheet of [...document.styleSheets]) {
      let list;
      try { list = sheet.cssRules; } catch { continue; }
      for (const rule of [...list]) {
        if (rule instanceof CSSMediaRule && rule.conditionText.includes("print")) {
          for (const inner of [...rule.cssRules]) rules.push(inner.cssText);
        }
      }
    }
    return rules.join("\n");
  });
  await page.emulateMedia({ media: "print" });
  await page.waitForTimeout(200);
  const printState = await page.evaluate(() => {
    const disp = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).display : null; };
    return {
      header: disp('[data-testid="document-editor-header"]'),
      rail: disp('[data-testid="icon-rail"]'),
      sidebar: disp('[data-testid="sidebar"]'),
      drawer: disp('[data-testid="assistant-drawer"]'),
      docDisplay: disp('[data-testid="document-editor"]'),
    };
  });
  await shot(page, "28-document-print-medium.png");
  await page.emulateMedia({ media: "screen" });
  const printHasAttrs = ["[data-print-hidden]", "[data-print-surface]", "[data-print-document]", "[data-print-column]"].every((s) => printRules.includes(s));
  rec.check("28-print-css", "打印样式隐藏应用外壳/抽屉/工具栏并保留文档", printHasRules(printRules) && printState.header === "none" && printState.rail === "none" && printState.sidebar === "none" && printState.drawer === "none", JSON.stringify(printState));
  rec.check("28-print-attrs", "打印样式包含所有打印数据属性规则", printHasAttrs && editorGeom.printHiddenHeader && editorGeom.printHiddenSidebar && editorGeom.printSurface, "");

  // Back and drawer
  await page.locator('[data-testid="document-back"]').click();
  await page.waitForSelector('[data-testid="system-files-browser"]');
  await page.waitForTimeout(500);
  const reverted = await page.locator('[data-testid="sidebar"]').getAttribute("data-collapsed");
  rec.check("28-back-restores-sidebar", "返回系统文件后侧栏恢复", reverted === "false", reverted);

  await page.locator('[data-testid="rail-chat"]').click();
  await page.waitForTimeout(700);
  await page.locator('[data-testid="floating-assistant-avatar"]').click();
  await page.waitForSelector('[data-testid="assistant-drawer"][data-open="true"]');
  await page.waitForTimeout(600);
  const drawerGeom = await page.evaluate(() => {
    const header = document.querySelector('[data-testid="assistant-drawer-header"]').getBoundingClientRect();
    const avatar = document.querySelector('[data-testid="assistant-avatar-edit"]').getBoundingClientRect();
    const drawer = document.querySelector('[data-testid="assistant-drawer"]').getBoundingClientRect();
    return { headerH: header.height, drawerW: drawer.width, avatarW: avatar.width, avatarH: avatar.height, avatarTop: avatar.top, name: document.querySelector('[data-testid="assistant-name"]').textContent };
  });
  await shot(page, "28-drawer-activity-tab.png");
  rec.check("28-drawer-header-302", "右侧抽屉 302px 头部与 128px 头像", Math.abs(drawerGeom.headerH - 302) <= 1 && Math.abs(drawerGeom.avatarW - 128) <= 1 && Math.abs(drawerGeom.avatarH - 128) <= 1 && Math.abs(drawerGeom.avatarTop - 70) <= 1, JSON.stringify(drawerGeom));

  // Identity tab
  await page.locator('[data-testid="assistant-tab-2"]').click();
  await page.waitForSelector('[data-testid="identity-soul-card"]');
  await page.waitForTimeout(400);
  const identity = await page.evaluate(() => {
    const soul = document.querySelector('[data-testid="identity-soul-card"]').getBoundingClientRect();
    const memory = document.querySelector('[data-testid="identity-memory-card"]').getBoundingClientRect();
    return {
      soul: { w: soul.width, h: soul.height, text: document.querySelector('[data-testid="identity-soul-card"]').innerText },
      memory: { w: memory.width, h: memory.height, text: document.querySelector('[data-testid="identity-memory-card"]').innerText },
    };
  });
  await shot(page, "28-drawer-identity-cards.png");
  rec.check("28-identity-cards-square", "SOUL/MEMORY 身份卡为正方形且显示真实时间戳", Math.abs(identity.soul.w - identity.soul.h) <= 1 && Math.abs(identity.memory.w - identity.memory.h) <= 1 && !identity.soul.text.includes("—") && !identity.memory.text.includes("—"), JSON.stringify(identity).slice(0, 400));

  // Click SOUL card -> fullscreen editor
  await page.locator('[data-testid="identity-soul-card"]').click();
  await page.waitForSelector('[data-testid="document-editor"]');
  await page.waitForTimeout(700);
  const soulOpen = await page.evaluate(() => ({
    title: document.querySelector('[data-testid="document-title"]')?.textContent,
    sidebarCollapsed: document.querySelector('[data-testid="sidebar"]')?.getAttribute("data-collapsed"),
    drawerOpen: document.querySelector('[data-testid="assistant-drawer"]')?.getAttribute("data-open"),
    url: location.search,
  }));
  await shot(page, "28-drawer-soul-fullscreen.png");
  rec.check("28-identity-card-opens-editor", "点击 SOUL 身份卡打开全屏 DocumentEditor", soulOpen.title === "SOUL.md" && soulOpen.sidebarCollapsed === "true" && soulOpen.url.includes("file=SOUL.md") && soulOpen.drawerOpen === "false", JSON.stringify(soulOpen));

  // Return main, open drawer, Email tab
  await page.locator('[data-testid="rail-chat"]').click();
  await page.waitForTimeout(700);
  await page.locator('[data-testid="floating-assistant-avatar"]').click();
  await page.waitForSelector('[data-testid="assistant-drawer"][data-open="true"]');
  await page.waitForTimeout(300);
  await page.locator('[data-testid="assistant-tab-3"]').click();
  await page.waitForSelector('[data-testid="assistant-email-panel"]');
  // wait until not loading: either disconnected or items
  await page.waitForFunction(() => {
    const p = document.querySelector('[data-testid="assistant-email-panel"]');
    if (!p) return false;
    return Boolean(p.querySelector('[data-testid="email-inbox-disconnected"],[data-testid="email-inbox-item"],[data-testid="email-inbox-empty"]'));
  }, { timeout: 12000 }).catch(() => {});
  await page.waitForTimeout(500);
  const emailState = await page.evaluate(() => {
    const p = document.querySelector('[data-testid="assistant-email-panel"]');
    const skeletons = p.querySelectorAll('[class*="animate-pulse"], .animate-pulse').length;
    return {
      text: p.innerText,
      disconnected: Boolean(p.querySelector('[data-testid="email-inbox-disconnected"]')),
      connectBtn: Boolean(p.querySelector('[data-testid="email-inbox-connect"]')),
      items: p.querySelectorAll('[data-testid="email-inbox-item"]').length,
      skeletonCount: skeletons,
    };
  });
  await shot(page, "28-drawer-email-tab.png");
  rec.check("28-email-tab-no-infinite-skeleton", "邮箱 Tab 不再卡在无限骨架屏（显示未连接 CTA 或邮件列表）", (emailState.disconnected && emailState.connectBtn && emailState.text.includes("尚未连接 Gmail 收件箱")) || emailState.items > 0, JSON.stringify({ disconnected: emailState.disconnected, connectBtn: emailState.connectBtn, items: emailState.items, skeleton: emailState.skeletonCount, text: emailState.text.slice(0, 120) }));

  // connect CTA opens settings connectors
  if (emailState.connectBtn) {
    await page.locator('[data-testid="email-inbox-connect"]').click();
    await page.waitForSelector('[data-testid="settings-modal"]');
    await page.waitForTimeout(500);
    const connTab = await page.locator('[data-testid="settings-nav-connectors"][aria-current="page"], [data-testid="settings-nav-connectors"][data-active="true"]').count();
    const heading = await page.locator('[data-testid="settings-modal"]').innerText();
    await shot(page, "28-email-connect-opens-connectors.png");
    rec.check("28-email-connect-cta", "尚未连接 Gmail 收件箱的 CTA 可跳转到连接器设置", heading.includes("连接器") && heading.includes("Google Workspace"), "");
    await page.locator('[data-testid="settings-close"]').click();
  }
} catch (e) {
  console.error("SCRIPT ERROR", e);
  rec.check("script-error", "脚本异常", false, e.message);
} finally {
  rec.save("results-documents-drawer.json");
  await browser.close();
}

function printHasRules(text) {
  return ["[data-print-hidden]", "[data-print-surface]", "[data-print-document]", "[data-print-column]"].every((s) => text.includes(s));
}
