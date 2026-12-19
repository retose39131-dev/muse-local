import { launch, newPage, gotoMain, openSettings, closeSettings, openDrawer, shot, makeRecorder, api } from "./lib.mjs";

const browser = await launch();
const rec = makeRecorder();
const { page } = await newPage(browser, { width: 1440, height: 710 });
try {
  await gotoMain(page);
  const activitiesRes = await api("/api/activities");
  const groups = activitiesRes.body.groups;
  const allActivities = groups.flatMap((g) => g.activities);
  const withSummary = allActivities.filter((a) => a.activitySummary && a.activitySummary.trim());
  console.log("activities", allActivities.length, "withSummary", withSummary.length);

  await openDrawer(page);
  await page.waitForSelector('[data-testid="assistant-activities-panel"]');
  await page.waitForTimeout(700);
  await shot(page, "30-drawer-activity-light.png");

  const before = await page.evaluate(() => {
    const toggle = document.querySelector('[data-testid="drawer-routines-toggle"]');
    const viewAll = document.querySelector('[data-testid="drawer-view-all-routines"]');
    const group = document.querySelector('[data-testid="drawer-activity-group"]');
    const card = document.querySelector('[data-testid="activity-card"]');
    return {
      toggleText: toggle?.innerText.trim(),
      toggleExpanded: toggle?.getAttribute("aria-expanded"),
      viewAllText: viewAll?.innerText.trim(),
      viewAllRadius: viewAll ? parseFloat(getComputedStyle(viewAll).borderTopLeftRadius) : 0,
      viewAllBg: viewAll ? getComputedStyle(viewAll).backgroundColor : null,
      groupDate: group?.getAttribute("data-date"),
      groupText: group?.innerText.trim(),
      cardTitle: card?.innerText.trim(),
      cardHtmlLen: card?.innerText.length,
      cards: document.querySelectorAll('[data-testid="activity-card"]').length,
    };
  });
  rec.check("30-routines-collapsed-header", "活动 Tab 显示可折叠预定任务区，下面紧接查看所有预定任务胶囊按钮", before.toggleText.includes("项预定任务") && before.viewAllText === "查看所有预定任务" && before.viewAllRadius >= 16 && before.viewAllBg !== "rgba(0, 0, 0, 0)", JSON.stringify(before));
  // Ensure expanded (default may be expanded)
  if (before.toggleExpanded !== "true") {
    await page.locator('[data-testid="drawer-routines-toggle"]').click();
  }
  await page.waitForSelector('[data-testid="drawer-routines-list"]');
  await page.waitForTimeout(200);
  // Verify collapse works
  await page.locator('[data-testid="drawer-routines-toggle"]').click();
  await page.waitForTimeout(200);
  const collapsedRoutines = await page.evaluate(() => ({
    expanded: document.querySelector('[data-testid="drawer-routines-toggle"]').getAttribute("aria-expanded"),
    listPresent: Boolean(document.querySelector('[data-testid="drawer-routines-list"]')),
  }));
  await page.locator('[data-testid="drawer-routines-toggle"]').click();
  await page.waitForSelector('[data-testid="drawer-routines-list"]');
  await page.waitForTimeout(200);
  rec.check("30-routines-collapsible", "预定任务区可折叠并保持查看所有按钮可见", collapsedRoutines.expanded === "false" && !collapsedRoutines.listPresent, JSON.stringify(collapsedRoutines));
  const routineGeom = await page.evaluate(() => {
    const list = document.querySelector('[data-testid="drawer-routines-list"]').getBoundingClientRect();
    const viewAll = document.querySelector('[data-testid="drawer-view-all-routines"]').getBoundingClientRect();
    const group = document.querySelector('[data-testid="drawer-activity-group"]').getBoundingClientRect();
    return { listBottom: list.bottom, viewAllTop: viewAll.top, gap: viewAll.top - list.bottom, viewAllBottom: viewAll.bottom, groupTop: group.top, listText: document.querySelector('[data-testid="drawer-routines-list"]').innerText.trim() };
  });
  rec.check("30-routines-viewall-layout", "展开后查看所有预定任务紧贴在预定任务列表下方且在活动组上方", routineGeom.viewAllTop >= routineGeom.listBottom - 1 && routineGeom.gap < 20 && routineGeom.groupTop > routineGeom.viewAllTop && routineGeom.listText.includes("预定任务"), JSON.stringify(routineGeom));
  await shot(page, "30-drawer-routines-expanded.png");
  // Open scheduled tasks dialog
  await page.locator('[data-testid="drawer-view-all-routines"]').click();
  await page.waitForSelector('[data-testid="scheduled-tasks-dialog"]');
  const schedText = await page.locator('[data-testid="scheduled-tasks-dialog"]').innerText();
  await shot(page, "30-scheduled-tasks-dialog-empty.png");
  rec.check("30-scheduled-tasks-dialog", "查看所有预定任务打开预定任务弹窗", schedText.includes("预定任务"), schedText.slice(0, 120));
  await page.locator('[data-testid="scheduled-tasks-close"]').click();
  await page.waitForTimeout(200);

  // Date group collapse/expand
  const groupLabel = before.groupText;
  const groupCount = before.cards;
  await page.locator('[data-testid="drawer-activity-toggle"]').click();
  await page.waitForTimeout(200);
  const collapsedCount = await page.locator('[data-testid="activity-card"]').count();
  await page.locator('[data-testid="drawer-activity-toggle"]').click();
  await page.waitForTimeout(200);
  const expandedCount = await page.locator('[data-testid="activity-card"]').count();
  rec.check("30-activity-date-collapse", "日期分组可折叠/展开", collapsedCount === 0 && expandedCount === groupCount && groupCount > 0, JSON.stringify({ groupCount, collapsedCount, expandedCount, groupLabel: groupLabel.split("\n")[0] }));
  rec.check("30-activity-group-label", "日期分组标题为今天/昨天/中文日期", /今天|昨天|\d+月\d+日/.test(groupLabel), groupLabel.split("\n")[0]);

  // Activity row content: concise title + outcome summary?
  const rowAnalysis = await page.locator('[data-testid="activity-card"]').first().evaluate((card) => {
    // ActivityRow uses spans; pull text nodes lines
    return { text: card.innerText, lines: card.innerText.split("\n") };
  });
  const apiOk = withSummary.length === allActivities.length;
  rec.check("30-activity-ai-summary", "活动条目显示简洁任务标题 + AI 结果摘要（非原始截断）", apiOk && rowAnalysis.lines[0]?.length <= 60, `apiWithSummary=${withSummary.length}/${allActivities.length}; lines=${JSON.stringify(rowAnalysis.lines.map(l => l.slice(0, 90)))}`);

  // Open first activity -> TaskDetailModal
  await page.locator('[data-testid="activity-card"]').first().click();
  await page.waitForSelector('[data-testid="task-detail-modal"]');
  await page.waitForSelector('[data-testid="task-detail-summary-markdown"]');
  await page.waitForTimeout(700);
  const modalGeom = await page.evaluate(() => {
    const modal = document.querySelector('[data-testid="task-detail-modal"]');
    const panel = modal.firstElementChild;
    const r = panel.getBoundingClientRect();
    const pane = document.querySelector('[data-testid="task-detail-pane"]');
    const timeline = document.querySelector('[data-testid="task-timeline"]');
    const summary = document.querySelector('[data-testid="task-detail-summary-markdown"]');
    return {
      width: r.width, height: r.height, radius: parseFloat(getComputedStyle(panel).borderTopLeftRadius),
      paneBg: getComputedStyle(pane).backgroundColor,
      timelineBg: getComputedStyle(timeline).backgroundColor,
      panelBg: getComputedStyle(panel).backgroundColor,
      summaryTextLen: summary?.innerText.length,
      summaryText: summary?.innerText.slice(0, 160),
      modalText: modal.innerText.slice(0, 300),
    };
  });
  await shot(page, "30-task-detail-light-1440x710.png");
  rec.check("30-taskdetail-geometry", "TaskDetailModal 宽度约 960px（未被钳制到 512px），圆角 32", Math.abs(modalGeom.width - 960) <= 2 && modalGeom.radius === 32, JSON.stringify({ width: modalGeom.width, height: modalGeom.height, radius: modalGeom.radius }));
  rec.check("30-taskdetail-content", "TaskDetailModal 显示摘要 Markdown 与时间线", modalGeom.summaryTextLen > 20, JSON.stringify({ len: modalGeom.summaryTextLen, text: modalGeom.summaryText }));

  // Close modal & drawer, enable dark mode via Settings UI
  await page.locator('[data-testid="task-modal-close"]').click();
  await page.waitForTimeout(300);
  await page.locator('[data-testid="assistant-drawer-close"]').click();
  await page.waitForTimeout(400);
  await openSettings(page, "general");
  await page.locator('[data-testid="settings-theme-dark"]').click();
  await page.waitForTimeout(400);
  await closeSettings(page);
  await page.waitForTimeout(400);
  await openDrawer(page);
  await page.waitForSelector('[data-testid="activity-card"]');
  await page.locator('[data-testid="activity-card"]').first().click();
  await page.waitForSelector('[data-testid="task-detail-modal"]');
  await page.waitForSelector('[data-testid="task-detail-summary-markdown"]');
  await page.waitForTimeout(600);
  const darkGeom = await page.evaluate(() => {
    const modal = document.querySelector('[data-testid="task-detail-modal"]');
    const panel = modal.firstElementChild;
    const pane = document.querySelector('[data-testid="task-detail-pane"]');
    const timeline = document.querySelector('[data-testid="task-timeline"]');
    const drawer = document.querySelector('[data-testid="assistant-drawer"]');
    return {
      isDark: document.documentElement.classList.contains("dark"),
      panelBg: getComputedStyle(panel).backgroundColor,
      paneBg: getComputedStyle(pane).backgroundColor,
      timelineBg: getComputedStyle(timeline).backgroundColor,
      drawerBg: getComputedStyle(drawer).backgroundColor,
    };
  });
  await shot(page, "30-task-detail-dark-1440x710.png");
  const notWhite = (c) => c !== "rgb(255, 255, 255)" && c !== "rgb(250, 250, 250)";
  rec.check("30-taskdetail-dark", "深色模式 TaskDetail 无白底回退", darkGeom.isDark && notWhite(darkGeom.panelBg) && notWhite(darkGeom.paneBg) && notWhite(darkGeom.timelineBg) && notWhite(darkGeom.drawerBg), JSON.stringify(darkGeom));
} catch (e) {
  console.error("SCRIPT ERROR", e);
  rec.check("script-error", "脚本异常", false, e.message);
} finally {
  rec.save("results-activity.json");
  await browser.close();
}
