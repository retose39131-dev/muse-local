import { launch, newPage, gotoMain, shot, makeRecorder, api } from "./lib.mjs";

const browser = await launch();
const rec = makeRecorder();
const { page } = await newPage(browser, { width: 1440, height: 710 });
try {
  await gotoMain(page);
  const artifactsRes = await api("/api/artifacts");
  const artifacts = artifactsRes.body.artifacts;
  console.log("artifacts", artifacts.length, artifacts.map(a => a.title));
  await page.locator('[data-testid="rail-library"]').click();
  await page.waitForTimeout(900);
  const def = await page.evaluate(() => {
    const h = document.querySelector("h1");
    const sb = document.querySelector('[data-testid="sidebar"]');
    return {
      title: h?.textContent.trim(),
      activeFilter: [...document.querySelectorAll('[data-testid^="library-filter-"]')].find(e => e.className.includes("bg-fill-secondary-elevated"))?.textContent.trim(),
      empty: document.querySelector('[data-testid="library-empty"]')?.innerText.trim(),
      sidebarW: sb.getBoundingClientRect().width,
      body: document.querySelector('[data-testid="library-view"]').innerText.slice(0, 300),
    };
  });
  await shot(page, "31-library-default-spaces.png");
  rec.check("31-library-default-match", "资源库默认筛选为空间且标题/空态一致无矛盾", def.title === "空间" && def.activeFilter === "空间" && (def.empty || "").includes("还没有空间"), JSON.stringify(def));

  // Switch to all artifacts
  await page.locator('[data-testid="library-filter-all"]').click();
  await page.waitForTimeout(700);
  const all = await page.evaluate(() => ({
    title: document.querySelector("h1")?.textContent.trim(),
    cards: [...document.querySelectorAll('[data-testid="library-artifact-card"]')].map(c => ({ id: c.dataset.artifactId, title: c.innerText.split("\n")[0] })),
    cardCount: document.querySelectorAll('[data-testid="library-artifact-card"]').length,
  }));
  rec.check("31-library-all", "全部产物筛选显示真实后端产物", all.title === "全部产物" && all.cardCount === artifacts.length && all.cardCount >= 1, JSON.stringify(all));
  await shot(page, "31-library-all.png");

  // Search filtering
  const sampleTitle = artifacts[0].title;
  const needle = sampleTitle.slice(0, 2);
  await page.locator('[data-testid="library-sidebar-search"]').fill(needle);
  await page.waitForTimeout(600);
  const searchHit = await page.evaluate(() => ({
    cards: [...document.querySelectorAll('[data-testid="library-artifact-card"]')].map(c => c.innerText.split("\n")[0]),
    count: document.querySelectorAll('[data-testid="library-artifact-card"]').length,
  }));
  await shot(page, "31-library-search-hit.png");
  rec.check("31-library-search-hit", "侧栏搜索可过滤真实产物", searchHit.count === artifacts.filter(a => `${a.title} ${a.fileName}`.includes(needle)).length && searchHit.count >= 1, JSON.stringify({ needle, searchHit }));
  await page.locator('[data-testid="library-sidebar-search"]').fill("不存在产物XYZ");
  await page.waitForTimeout(600);
  const searchMiss = await page.evaluate(() => ({
    empty: document.querySelector('[data-testid="library-empty"]')?.innerText.trim(),
    count: document.querySelectorAll('[data-testid="library-artifact-card"]').length,
  }));
  await shot(page, "31-library-search-empty.png");
  rec.check("31-library-search-empty", "侧栏搜索无结果显示中文空态", searchMiss.count === 0 && /没有符合|没有匹配/.test(searchMiss.empty || ""), JSON.stringify(searchMiss));
  await page.locator('[data-testid="library-sidebar-search"]').fill("");
  await page.waitForTimeout(600);

  // Sort dropdown menu
  await page.locator('[data-testid="library-sort"]').click();
  await page.waitForSelector('[data-testid="library-sort-menu"]');
  const sortMenu = await page.locator('[data-testid="library-sort-menu"]').innerText();
  const sortItems = await page.locator('[data-testid="library-sort-menu"] [role="menuitem"]').allInnerTexts();
  await shot(page, "31-library-sort-menu.png");
  rec.check("31-library-sort-menu", "排序下拉菜单包含 5 个中文选项", sortItems.length === 5 && sortItems.every(s => /[\u4e00-\u9fff]/.test(s)), JSON.stringify(sortItems));
  await page.locator('[data-testid="library-sort-size"]').click();
  await page.waitForTimeout(300);
  const menuClosed = await page.locator('[data-testid="library-sort-menu"]').count();
  rec.check("31-library-sort-select", "选择文件大小排序后菜单关闭", menuClosed === 0, `menuCount=${menuClosed}`);
  // restore default newest sort
  await page.locator('[data-testid="library-sort"]').click();
  await page.waitForSelector('[data-testid="library-sort-newest"]');
  await page.locator('[data-testid="library-sort-newest"]').click();
  await page.waitForTimeout(200);

  // Multi-select
  await page.locator('[data-testid="library-select-toggle"]').click();
  await page.waitForSelector('[data-testid="library-batch-bar"]');
  await page.waitForSelector('[data-testid="library-artifact-checkbox"]');
  const checkboxes = await page.locator('[data-testid="library-artifact-checkbox"]').count();
  const initialBar = await page.locator('[data-testid="library-batch-bar"]').innerText();
  await shot(page, "31-library-multiselect-empty.png");
  rec.check("31-library-multiselect-enter", "选择模式显示复选框与批量工具栏", checkboxes === artifacts.length && initialBar.includes("已选 0 项"), JSON.stringify({ checkboxes, initialBar: initialBar.replace(/\n/g, " | ") }));
  // click first card body to toggle
  await page.locator('[data-testid="library-artifact-card"]').first().click({ position: { x: 40, y: 40 } });
  await page.waitForTimeout(300);
  const afterOne = await page.locator('[data-testid="library-batch-bar"]').innerText();
  const cardSelected = await page.locator('[data-testid="library-artifact-card"]').first().getAttribute("data-selected");
  await shot(page, "31-library-multiselect-one.png");
  rec.check("31-library-multiselect-toggle", "点击卡片进入多选并更新已选计数", afterOne.includes("已选 1 项") && cardSelected === "true", JSON.stringify({ afterOne: afterOne.replace(/\n/g, " | "), cardSelected }));
  // delete button opens confirm dialog, cancel
  await page.locator('[data-testid="library-batch-bar-delete"]').click();
  await page.waitForSelector('[data-testid="library-batch-delete-dialog"]');
  const delDialog = await page.locator('[data-testid="library-batch-delete-dialog"]').innerText();
  await shot(page, "31-library-batch-delete-dialog.png");
  rec.check("31-library-batch-delete-dialog", "批量删除弹出确认对话框（取消不删除真实产物）", delDialog.includes("删除 1 个产物") && delDialog.includes("无法撤销"), delDialog.replace(/\n/g, " | "));
  await page.locator('[data-testid="library-batch-delete-dialog-cancel"]').click();
  await page.waitForTimeout(300);
  // exit selection
  await page.locator('[data-testid="library-select-toggle"]').click();
  await page.waitForTimeout(300);
  const afterExit = await page.evaluate(() => ({
    bar: Boolean(document.querySelector('[data-testid="library-batch-bar"]')),
    checkboxes: document.querySelectorAll('[data-testid="library-artifact-checkbox"]').length,
    cards: document.querySelectorAll('[data-testid="library-artifact-card"]').length,
    rootOverflow: document.querySelector('[data-testid="library-view"]').scrollWidth <= document.querySelector('[data-testid="library-view"]').clientWidth + 1,
  }));
  rec.check("31-library-exit-select", "退出选择模式恢复卡片且无横向溢出", !afterExit.bar && afterExit.checkboxes === 0 && afterExit.cards === artifacts.length && afterExit.rootOverflow, JSON.stringify(afterExit));

  // System Files nav from library sidebar
  await page.locator('[data-testid="library-system-files"]').click();
  await page.waitForSelector('[data-testid="system-files-browser"]');
  await page.waitForSelector('[data-testid="system-file-row"]', { timeout: 10000 });
  await page.waitForTimeout(400);
  const sysText = await page.locator('[data-testid="library-view"]').innerText();
  rec.check("31-library-system-files", "资源库侧栏可切到系统文件（真实 8 个文件表格）", sysText.includes("系统文件") && (await page.locator('[data-testid="system-file-row"]').count()) >= 7, `rows=${await page.locator('[data-testid="system-file-row"]').count()}`);
  await shot(page, "31-library-system-files.png");
} catch (e) {
  console.error("SCRIPT ERROR", e);
  rec.check("script-error", "脚本异常", false, e.message);
} finally {
  rec.save("results-library.json");
  await browser.close();
}
