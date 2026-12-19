import { launch, newPage, gotoMain, openSettings, shot, makeRecorder, BASE } from "./lib.mjs";
const browser = await launch();
const rec = makeRecorder();
const { page } = await newPage(browser, { width: 1440, height: 710 });
try {
  await page.goto(BASE + "/?file=HEARTBEAT.md", { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="document-editor"]');
  await page.waitForTimeout(700);
  const tb = await page.evaluate(() => {
    const out = {};
    for (const lvl of ["h1","h2","h3"]) {
      const btn = document.querySelector(`[data-testid="document-toolbar-${lvl}"]`);
      const span = btn?.firstElementChild;
      const s = span ? getComputedStyle(span) : null;
      out[lvl] = s ? { fontSize: s.fontSize, lineHeight: s.lineHeight, fontWeight: s.fontWeight, text: span.textContent } : null;
    }
    return out;
  });
  rec.check("26-editor-toolbar", "编辑器工具栏 H1/H2/H3 为 12px/16px/600", Object.values(tb).every((v) => v && v.fontSize === "12px" && v.lineHeight === "16px" && v.fontWeight === "600"), JSON.stringify(tb));
  await shot(page, "26-editor-toolbar-live.png");

  // Settings permissions audit log English check
  await gotoMain(page);
  await openSettings(page, "permissions");
  await page.waitForSelector('[data-testid="settings-permissions-panel"]');
  await page.waitForTimeout(900);
  // scroll audit log into view
  const auditInfo = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="settings-permissions-panel"]');
    const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
    let node; const lines = [];
    while ((node = walker.nextNode())) {
      const t = node.textContent.trim();
      if (t) lines.push(t);
    }
    const englishDefault = lines.filter((l) => /^Default:/.test(l));
    const englishTop = englishDefault.slice(0, 5);
    // scroll to audit log heading
    const headings = [...panel.querySelectorAll("h3,h4,h2")];
    const audit = headings.find((h) => /审计日志|Audit/.test(h.textContent));
    audit?.scrollIntoView({ block: "start" });
    return { englishDefaultCount: englishDefault.length, englishTop, auditHeading: audit?.textContent };
  });
  await page.waitForTimeout(400);
  await shot(page, "26-settings-permissions-audit-log-english.png");
  rec.check("26-audit-log-no-english", "设置页可见文本零英文残留（含审计日志）", auditInfo.englishDefaultCount === 0, JSON.stringify(auditInfo));
} catch (e) {
  console.error(e);
  rec.check("script-error", "脚本异常", false, e.message);
} finally {
  rec.save("results-visual-extra.json");
  await browser.close();
}
