import { launch, newPage, gotoMain, openSettings, closeSettings, shot, makeRecorder } from "./lib.mjs";
const browser = await launch();
const rec = makeRecorder();
try {
  const { page } = await newPage(browser, { width: 390, height: 844 });
  await gotoMain(page);
  await page.waitForSelector('[data-testid="mobile-bottom-nav"]');
  await page.waitForTimeout(700);
  await shot(page, "26-mobile-main-390x844");
  const geom = await page.evaluate(() => {
    const composer = document.querySelector('[data-testid="chat-composer-form"]').getBoundingClientRect();
    const nav = document.querySelector('[data-testid="mobile-bottom-nav"]').getBoundingClientRect();
    const dock = document.querySelector('[data-testid="composer-dock"]');
    return { composerBottom: composer.bottom, navTop: nav.top, navBottom: nav.bottom, navH: nav.height, dockPaddingBottom: getComputedStyle(dock).paddingBottom, vh: innerHeight };
  });
  rec.check("26-mobile-composer-nav", "移动端 390×844 底部导航胶囊不遮挡 ChatComposer", geom.composerBottom <= geom.navTop - 6, JSON.stringify(geom));

  // Library mobile
  await page.locator('[data-testid="mobile-nav-library"]').click();
  await page.waitForTimeout(900);
  await shot(page, "26-mobile-library-390x844");
  const lib = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="library-view"]');
    const heading = [...document.querySelectorAll("h1")].find((e) => e.textContent.trim() === "空间");
    const create = document.querySelector('[data-testid="library-create-button"]');
    const r = create?.getBoundingClientRect();
    return {
      docScroll: document.documentElement.scrollWidth,
      docClient: document.documentElement.clientWidth,
      rootScroll: root?.scrollWidth,
      rootClient: root?.clientWidth,
      headingText: heading?.textContent,
      createRight: r?.right,
      createLeft: r?.left,
      bodyText: root?.innerText.slice(0, 400),
    };
  });
  rec.check("26-mobile-library-overflow", "移动端资源库头部无横向溢出", lib.docScroll <= lib.docClient + 1 && lib.rootScroll <= lib.rootClient + 1 && lib.createRight <= 391 && lib.createLeft >= 0, JSON.stringify(lib));

  // mobile settings data 4 cards no horizontal overflow (optional ticket34)
  await page.locator('[data-testid="mobile-more-button"]').click().catch(() => {});
  await page.waitForTimeout(200);
  const settingsBtn = page.locator('[data-testid="mobile-settings-button"]');
  if (await settingsBtn.count()) {
    await settingsBtn.click();
    await page.waitForSelector('[data-testid="settings-modal"]');
    await page.locator('[data-testid="settings-mobile-tab-data"]').click();
    await page.waitForTimeout(500);
    await shot(page, "34-mobile-settings-data-390x844");
    const dataOverflow = await page.evaluate(() => ({
      docScroll: document.documentElement.scrollWidth,
      docClient: document.documentElement.clientWidth,
      cards: ["data-privacy-card","data-memory-card","data-export-card","data-reset-card"].filter(id => document.querySelector(`[data-testid="${id}"]`)).length,
    }));
    rec.check("34-mobile-data", "移动端数据控制 4 张卡片无横向溢出", dataOverflow.cards === 4 && dataOverflow.docScroll <= dataOverflow.docClient + 1, JSON.stringify(dataOverflow));
  } else {
    rec.check("34-mobile-data", "移动端数据控制入口", false, "mobile settings button not found");
  }

  // desktop shared Button baseline in vault
  const { page: p2 } = await newPage(browser, { width: 1440, height: 710 });
  await gotoMain(p2);
  await openSettings(p2, "vault");
  await p2.waitForSelector('[data-testid="website-credential-submit"]');
  const b = await p2.locator('[data-testid="website-credential-submit"]').evaluate((el) => {
    const s = getComputedStyle(el);
    return { fontSize: s.fontSize, lineHeight: s.lineHeight, fontWeight: s.fontWeight, text: el.textContent.trim() };
  });
  rec.check("26-btn-shared", "共享 Button 默认文本基线 14px/20px/500", b.fontSize === "14px" && b.lineHeight === "20px" && b.fontWeight === "500", JSON.stringify(b));
} catch (e) {
  console.error(e);
  rec.check("script-error", "移动端脚本异常", false, e.message);
} finally {
  rec.save("results-mobile.json");
  await browser.close();
}
