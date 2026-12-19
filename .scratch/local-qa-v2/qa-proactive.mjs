import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { launch, newPage, gotoMain, openSettings, closeSettings, openDrawer, shot, makeRecorder, api } from "./lib.mjs";

function db(sql) {
  const code = `const Database=require("/app/packages/control-plane/node_modules/better-sqlite3");const db=new Database("/data/muse.sqlite3",{readonly:true});console.log(JSON.stringify(db.prepare(${JSON.stringify(sql)}).all()));`;
  return JSON.parse(execFileSync("container", ["exec", "muse-control", "node", "-e", code], { encoding: "utf8" }).trim());
}

const browser = await launch();
const rec = makeRecorder();
const createdRoutineIds = [];
const { page } = await newPage(browser, { width: 1440, height: 710 });
try {
  await gotoMain(page);
  // snapshot before
  const snap = {
    owner_settings: db("select * from owner_settings"),
    heartbeat_settings: db("select * from heartbeat_settings"),
    notification_settings: db("select * from notification_settings"),
    feed_settings: db("select * from feed_settings"),
    routines: db("select * from routines"),
    goals: db("select * from goals"),
  };
  fs.writeFileSync(".scratch/local-qa-v2/pre-proactive.json", JSON.stringify(snap, null, 2));

  // ---- #32 Feed guidance ----
  await page.locator('[data-testid="rail-feed"]').click();
  await page.waitForSelector('[data-testid="feed-view"]');
  await page.waitForTimeout(700);
  const feedText = await page.locator('[data-testid="feed-view"]').innerText();
  rec.check("32-feed-no-banner", "Feed 无永久提示横幅/卡片", (await page.locator('[data-testid="feed-prompt-card"]').count()) === 0 && !feedText.includes("你的动态由以下提示词驱动") && !/Your feed is powered/.test(feedText), feedText.slice(0, 160).replace(/\n/g, " | "));
  await shot(page, "32-feed-empty.png");
  const origFeed = await api("/api/feed/settings");
  const origGuidance = origFeed.body.settings.guidance;
  await page.locator('[data-testid="feed-guidance-open"]').click();
  await page.waitForSelector('[data-testid="feed-guidance-dialog"]');
  const defaultGuidance = await page.locator('[data-testid="feed-prompt-input"]').inputValue();
  rec.check("32-feed-guidance-default-zh", "Feed 引导弹窗中文默认且提示词为中文", defaultGuidance === origGuidance && /[\u4e00-\u9fff]/.test(defaultGuidance) && (await page.locator('[data-testid="feed-guidance-dialog"]').innerText()).includes("动态版块说明"), defaultGuidance.slice(0, 80));
  const tempGuidance = "QA 临时动态提示词：关注本地优先与中文摘要。";
  await page.locator('[data-testid="feed-prompt-input"]').fill(tempGuidance);
  const saveFeedResp = page.waitForResponse((r) => r.url().endsWith("/api/feed/settings") && r.request().method() === "PUT");
  await page.locator('[data-testid="feed-prompt-save"]').click();
  await saveFeedResp;
  await page.waitForTimeout(600);
  const feedAfterSave = await api("/api/feed/settings");
  rec.check("32-feed-guidance-persisted", "Feed 提示词保存持久化到服务端", feedAfterSave.body.settings.guidance === tempGuidance && Boolean(feedAfterSave.body.settings.updatedAt), JSON.stringify(feedAfterSave.body.settings).slice(0, 200));
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="main-scroll"]');
  await page.waitForTimeout(700);
  await page.locator('[data-testid="rail-feed"]').click();
  await page.waitForTimeout(700);
  await page.locator('[data-testid="feed-guidance-open"]').click();
  await page.waitForSelector('[data-testid="feed-guidance-dialog"]');
  const reloadedGuidance = await page.locator('[data-testid="feed-prompt-input"]').inputValue();
  rec.check("32-feed-guidance-reload", "reload 后提示词仍为已保存值", reloadedGuidance === tempGuidance, reloadedGuidance);
  await shot(page, "32-feed-guidance-dialog.png");
  // restore original guidance
  await page.locator('[data-testid="feed-prompt-input"]').fill(origGuidance);
  const restoreFeedResp = page.waitForResponse((r) => r.url().endsWith("/api/feed/settings") && r.request().method() === "PUT");
  await page.locator('[data-testid="feed-prompt-save"]').click();
  await restoreFeedResp;
  await page.waitForTimeout(400);

  // ---- #32 Ideas ----
  const ideasApi = await api("/api/ideas");
  const apiIdeas = ideasApi.body.ideas;
  await page.locator('[data-testid="rail-ideas"]').click();
  await page.waitForSelector('[data-testid="idea-card"]');
  await page.waitForTimeout(600);
  const ideasDom = await page.evaluate(() => ({
    cards: [...document.querySelectorAll('[data-testid="idea-card"]')].map((c) => c.innerText.trim()),
    viewText: document.querySelector('[data-testid="ideas-view"]').innerText,
    width: document.querySelector('[data-testid="ideas-view"]').getBoundingClientRect().width,
    left: document.querySelector('[data-testid="ideas-view"]').getBoundingClientRect().left,
    right: 1440 - document.querySelector('[data-testid="ideas-view"]').getBoundingClientRect().right,
  }));
  const allTitlesPresent = apiIdeas.every((idea) => ideasDom.viewText.includes(idea.title));
  const hasChineseItems = apiIdeas.length > 0 && apiIdeas.every((idea) => /[\u4e00-\u9fff]/.test(idea.title));
  const ideaEnglish = ideasDom.cards.join("\n").split("\n").filter((line) => /[A-Za-z]{3,}\s+[A-Za-z]{3,}\s+[A-Za-z]{3,}/.test(line));
  rec.check("32-ideas-real-zh", "Ideas 展示来自后端的真实中文点子且无硬编码英文模板", apiIdeas.length > 0 && allTitlesPresent && hasChineseItems && ideaEnglish.length === 0, JSON.stringify({ apiCount: apiIdeas.length, allTitlesPresent, ideaEnglish: ideaEnglish.slice(0, 3), width: ideasDom.width }));
  rec.check("32-ideas-width", "Ideas 768px 布局在内容区居中（扣除 72px 左轨）", Math.abs(ideasDom.width - 768) <= 1 && Math.abs((ideasDom.left - 72) - ideasDom.right) <= 1, JSON.stringify({ width: ideasDom.width, left: ideasDom.left, right: ideasDom.right, contentCenterCheck: (ideasDom.left - 72) - ideasDom.right }));
  await shot(page, "32-ideas.png");

  // ---- #32 Goals ----
  await page.locator('[data-testid="rail-goals"]').click();
  await page.waitForSelector('[data-testid="goals-view"]');
  await page.waitForTimeout(600);
  const goalsGeom = await page.evaluate(() => {
    const v = document.querySelector('[data-testid="goals-view"]');
    const r = v.getBoundingClientRect();
    return { width: r.width, left: r.left, right: 1440 - r.right, text: v.innerText.slice(0, 200) };
  });
  rec.check("32-goals-layout-768", "Goals 768px 布局在内容区居中（扣除 72px 左轨）", Math.abs(goalsGeom.width - 768) <= 1 && Math.abs((goalsGeom.left - 72) - goalsGeom.right) <= 1 && goalsGeom.text.includes("创建目标"), JSON.stringify({ width: goalsGeom.width, left: goalsGeom.left, right: goalsGeom.right, contentCenterCheck: (goalsGeom.left - 72) - goalsGeom.right }));
  await page.getByText("健康", { exact: true }).first().click();
  await page.waitForSelector('[data-testid="goal-quick-start-dialog"]');
  await page.waitForTimeout(300);
  const quick = await page.evaluate(() => {
    const d = document.querySelector('[data-testid="goal-quick-start-dialog"]');
    const p = d.firstElementChild;
    const r = p.getBoundingClientRect();
    const submit = d.querySelector('[data-testid="goal-quick-submit"]');
    return { width: r.width, height: r.height, text: d.innerText, submitText: submit?.textContent.trim(), submitFs: submit ? getComputedStyle(submit).fontSize : null };
  });
  rec.check("32-goals-quick-420x210", "创建目标对话框 420×210 且按钮为“立即开始”", Math.abs(quick.width - 420) <= 1 && Math.abs(quick.height - 210) <= 1 && quick.submitText === "立即开始" && quick.text.includes("创建健康目标"), JSON.stringify({ w: quick.width, h: quick.height, submit: quick.submitText }));
  await shot(page, "32-goals-quick-start.png");
  await page.locator('[data-testid="goal-quick-cancel"]').click();
  await page.waitForTimeout(200);

  // ---- #33 Owner timezone ----
  await openSettings(page, "general");
  await page.waitForSelector('[data-testid="owner-timezone-card"]');
  const tzBefore = await page.locator('[data-testid="owner-timezone-current"]').innerText();
  await page.locator('[data-testid="owner-timezone-select"]').selectOption("Asia/Tokyo");
  const tzSaveResp = page.waitForResponse((r) => r.url().endsWith("/api/settings/owner") && r.request().method() === "PUT");
  await page.locator('[data-testid="owner-timezone-save"]').click();
  await tzSaveResp;
  await page.waitForTimeout(500);
  const tzApiTokyo = await api("/api/settings/owner");
  rec.check("33-timezone-save", "主人时区设置可保存（Asia/Shanghai → Asia/Tokyo）", tzBefore === "Asia/Shanghai" && tzApiTokyo.body.timezone === "Asia/Tokyo", `before=${tzBefore} after=${tzApiTokyo.body.timezone}`);
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="main-scroll"]');
  await page.waitForTimeout(700);
  await openSettings(page, "general");
  await page.waitForSelector('[data-testid="owner-timezone-card"]');
  const tzReloaded = await page.locator('[data-testid="owner-timezone-current"]').innerText();
  rec.check("33-timezone-reload", "reload 后主人时区仍为 Asia/Tokyo", tzReloaded === "Asia/Tokyo", tzReloaded);
  await shot(page, "33-settings-timezone.png");
  // restore Asia/Shanghai
  await page.locator('[data-testid="owner-timezone-select"]').selectOption("Asia/Shanghai");
  const tzRestoreResp = page.waitForResponse((r) => r.url().endsWith("/api/settings/owner") && r.request().method() === "PUT");
  await page.locator('[data-testid="owner-timezone-save"]').click();
  await tzRestoreResp;
  await page.waitForTimeout(400);
  const tzApiRestored = await api("/api/settings/owner");
  rec.check("33-timezone-restore", "主人时区已恢复 Asia/Shanghai", tzApiRestored.body.timezone === "Asia/Shanghai", tzApiRestored.body.timezone);

  // ---- #33 Routines: create cron + once ----
  await page.locator('[data-testid="settings-nav-notifications"]').click();
  await page.waitForSelector('[data-testid="settings-notifications-panel"]');
  await page.waitForSelector('[data-testid="routine-form"]');
  await page.waitForTimeout(800);
  const notifPanelText = await page.locator('[data-testid="settings-notifications-panel"]').innerText();
  rec.check("33-notif-settings-present", "消息渠道设置包含通知、防噪音、心跳与预定任务", notifPanelText.includes("静默时段") || notifPanelText.includes("防噪音") || notifPanelText.includes("Anti-noise") || notifPanelText.includes("静默"), notifPanelText.slice(0, 200).replace(/\n/g, " | "));

  // Create cron routine
  await page.locator('[data-testid="routine-name-input"]').fill("QA 周期例程");
  await page.locator('[data-testid="routine-cron-input"]').fill("0 8 * * *");
  await page.locator('[data-testid="routine-instruction-input"]').fill("QA 周期例程测试说明，不要运行。");
  const createCronRespP = page.waitForResponse((r) => r.url().endsWith("/api/routines") && r.request().method() === "POST");
  await page.locator('[data-testid="routine-submit"]').click();
  const createCronResp = await createCronRespP;
  const createdCron = (await createCronResp.json()).routine;
  createdRoutineIds.push(createdCron.id);
  await page.waitForSelector(`[data-testid="routine-card"][data-routine-id="${createdCron.id}"]`);

  // Create once reminder
  await page.locator('[data-testid="routine-type-once"]').click();
  await page.waitForSelector('[data-testid="routine-run-at-input"]');
  await page.locator('[data-testid="routine-name-input"]').fill("QA 一次性提醒");
  await page.locator('[data-testid="routine-run-at-input"]').fill("2026-12-25T09:30");
  await page.locator('[data-testid="routine-instruction-input"]').fill("QA 一次性提醒测试说明，不要运行。");
  const createOnceRespP = page.waitForResponse((r) => r.url().endsWith("/api/routines") && r.request().method() === "POST");
  await page.locator('[data-testid="routine-submit"]').click();
  const createOnceResp = await createOnceRespP;
  const createdOnce = (await createOnceResp.json()).routine;
  createdRoutineIds.push(createdOnce.id);
  await page.waitForSelector(`[data-testid="routine-card"][data-routine-id="${createdOnce.id}"]`);
  await page.waitForTimeout(500);

  const routineCards = await page.evaluate(() => [...document.querySelectorAll('[data-testid="routine-card"]')].map((c) => ({
    id: c.dataset.routineId,
    scheduleType: c.dataset.scheduleType,
    iconClass: c.querySelector('[data-testid="routine-schedule-icon"] svg')?.getAttribute("class") || "",
    cadence: c.querySelector('[data-testid="routine-cadence"]')?.textContent.trim(),
    name: c.querySelector('[data-testid="routine-name"]')?.textContent.trim(),
  })));
  const cronCard = routineCards.find((c) => c.id === createdCron.id);
  const onceCard = routineCards.find((c) => c.id === createdOnce.id);
  rec.check("33-routine-icons", "周期任务为时钟图标、一次性提醒为铃铛图标且节奏为中文", Boolean(cronCard && onceCard && cronCard.iconClass.includes("lucide-clock") && onceCard.iconClass.includes("lucide-bell") && onceCard.cadence === "一次" && /[\u4e00-\u9fff]/.test(cronCard.cadence || "")), JSON.stringify({ cronCard, onceCard }));
  await shot(page, "33-routines-two-types.png");

  // Drawer scheduled rows reflect real routines
  await closeSettings(page);
  await page.waitForTimeout(300);
  await page.locator('[data-testid="rail-chat"]').click();
  await page.waitForTimeout(600);
  await openDrawer(page);
  await page.waitForSelector('[data-testid="drawer-routines-list"]');
  await page.waitForTimeout(400);
  const drawerRows = await page.evaluate(() => [...document.querySelectorAll('[data-testid="drawer-routine-item"]')].map((r) => ({
    type: r.dataset.scheduleType,
    icon: r.querySelector("svg")?.getAttribute("class") || "",
    text: r.innerText.replace(/\n/g, " | "),
  })));
  await shot(page, "30-drawer-scheduled-rows.png");
  rec.check("30-drawer-routine-rows", "右侧抽屉预定任务显示真实周期/一次性条目与时钟/铃铛图标", drawerRows.length >= 2 && drawerRows.some((r) => r.type === "cron" && r.icon.includes("lucide-clock")) && drawerRows.some((r) => r.type === "once" && r.icon.includes("lucide-bell")), JSON.stringify(drawerRows));
  await page.locator('[data-testid="assistant-drawer-close"]').click();
  await page.waitForTimeout(300);

  // ---- #33 Anti-noise & Heartbeat settings ----
  await openSettings(page, "notifications");
  await page.waitForSelector('[data-testid="anti-noise-settings-card"]');
  await page.waitForSelector('[data-testid="heartbeat-settings-card"]');
  await page.waitForTimeout(800);
  const antiBefore = await page.evaluate(() => ({
    toggle: document.querySelector('[data-testid="anti-noise-enabled"]').getAttribute("aria-checked") || document.querySelector('[data-testid="anti-noise-enabled"]').dataset.state,
    start: document.querySelector('[data-testid="anti-noise-start"]').value,
    end: document.querySelector('[data-testid="anti-noise-end"]').value,
    dedup: document.querySelector('[data-testid="anti-noise-dedup"]').value,
  }));
  // enable quiet hours + change times
  if ((await page.locator('[data-testid="anti-noise-enabled"]').getAttribute("aria-checked")) !== "true") {
    await page.locator('[data-testid="anti-noise-enabled"]').click();
  }
  await page.locator('[data-testid="anti-noise-start"]').fill("22:30");
  await page.locator('[data-testid="anti-noise-end"]').fill("07:30");
  await page.locator('[data-testid="anti-noise-dedup"]').fill("10");
  const antiRespP = page.waitForResponse((r) => r.url().endsWith("/api/notifications/settings") && r.request().method() === "PUT");
  await page.locator('[data-testid="anti-noise-save"]').click();
  await antiRespP;
  await page.waitForTimeout(500);
  const notifApi = await api("/api/notifications/settings");
  const ns = notifApi.body.settings;
  rec.check("33-anti-noise-save", "防噪音静默时段与冷却保存到后端", ns.quietHoursEnabled === true && ns.quietStart === "22:30" && ns.quietEnd === "07:30" && ns.dedupWindowMinutes === 10 && Boolean(await page.locator('[data-testid="anti-noise-notice"]').innerText().catch(() => "")), JSON.stringify({ antiBefore, now: { q: ns.quietHoursEnabled, s: ns.quietStart, e: ns.quietEnd, d: ns.dedupWindowMinutes } }));
  await shot(page, "33-settings-notifications-anti-noise.png");

  // Heartbeat: disable + 45
  const hbBefore = await page.evaluate(() => ({
    toggle: document.querySelector('[data-testid="heartbeat-enabled-toggle"]').getAttribute("aria-checked"),
    interval: document.querySelector('[data-testid="heartbeat-interval-input"]').value,
  }));
  const hbToggleAria = await page.locator('[data-testid="heartbeat-enabled-toggle"]').getAttribute("aria-checked");
  if (hbToggleAria === "true") await page.locator('[data-testid="heartbeat-enabled-toggle"]').click();
  await page.locator('[data-testid="heartbeat-interval-input"]').fill("45");
  const hbRespP = page.waitForResponse((r) => r.url().includes("/api/heartbeat") && (r.request().method() === "PUT" || r.request().method() === "POST"));
  await page.locator('[data-testid="heartbeat-save"]').click();
  await hbRespP;
  await page.waitForTimeout(500);
  const hbApi = await api("/api/heartbeat/settings");
  rec.check("33-heartbeat-save", "心跳开关与间隔保存到后端", hbApi.body.enabled === false && hbApi.body.intervalMinutes === 45, JSON.stringify({ hbBefore, now: hbApi.body }));

  // reload verify persistence of both
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="main-scroll"]');
  await page.waitForTimeout(700);
  await openSettings(page, "notifications");
  await page.waitForSelector('[data-testid="anti-noise-settings-card"]');
  await page.waitForSelector('[data-testid="heartbeat-settings-card"]');
  await page.waitForTimeout(800);
  const persisted = await page.evaluate(() => ({
    antiToggle: document.querySelector('[data-testid="anti-noise-enabled"]').getAttribute("aria-checked"),
    start: document.querySelector('[data-testid="anti-noise-start"]').value,
    end: document.querySelector('[data-testid="anti-noise-end"]').value,
    dedup: document.querySelector('[data-testid="anti-noise-dedup"]').value,
    hbToggle: document.querySelector('[data-testid="heartbeat-enabled-toggle"]').getAttribute("aria-checked"),
    hbInterval: document.querySelector('[data-testid="heartbeat-interval-input"]').value,
  }));
  rec.check("33-anti-noise-heartbeat-reload", "reload 后防噪音与心跳设置保持持久化", persisted.antiToggle === "true" && persisted.start === "22:30" && persisted.end === "07:30" && persisted.dedup === "10" && persisted.hbToggle === "false" && persisted.hbInterval === "45", JSON.stringify(persisted));
  await shot(page, "33-settings-notifications-persisted.png");

  // Restore anti-noise original (quiet off, 23:00/08:00/5)
  await page.locator('[data-testid="anti-noise-enabled"]').click();
  await page.locator('[data-testid="anti-noise-start"]').fill("23:00");
  await page.locator('[data-testid="anti-noise-end"]').fill("08:00");
  await page.locator('[data-testid="anti-noise-dedup"]').fill("5");
  const antiRestoreP = page.waitForResponse((r) => r.url().endsWith("/api/notifications/settings") && r.request().method() === "PUT");
  await page.locator('[data-testid="anti-noise-save"]').click();
  await antiRestoreP;
  await page.waitForTimeout(300);
  // Restore heartbeat original (enabled true, 30)
  await page.locator('[data-testid="heartbeat-enabled-toggle"]').click();
  await page.locator('[data-testid="heartbeat-interval-input"]').fill("30");
  const hbRestoreP = page.waitForResponse((r) => r.url().includes("/api/heartbeat") && (r.request().method() === "PUT" || r.request().method() === "POST"));
  await page.locator('[data-testid="heartbeat-save"]').click();
  await hbRestoreP;
  await page.waitForTimeout(300);
  const restoredNotif = await api("/api/notifications/settings");
  const restoredHb = await api("/api/heartbeat/settings");
  rec.check("33-settings-restore", "防噪音与心跳设置已恢复原始值", restoredNotif.body.settings.quietHoursEnabled === false && restoredNotif.body.settings.quietStart === "23:00" && restoredNotif.body.settings.quietEnd === "08:00" && restoredNotif.body.settings.dedupWindowMinutes === 5 && restoredHb.body.enabled === true && restoredHb.body.intervalMinutes === 30, JSON.stringify({ notif: restoredNotif.body.settings, hb: restoredHb.body }));

  // Delete temp routines via UI
  for (const id of [...createdRoutineIds]) {
    const card = page.locator(`[data-testid="routine-card"][data-routine-id="${id}"]`);
    await card.scrollIntoViewIfNeeded();
    const delP = page.waitForResponse((r) => r.url().endsWith(`/api/routines/${id}`) && r.request().method() === "DELETE");
    await card.locator('[data-testid="routine-delete"]').click();
    await delP;
    await page.waitForFunction((rid) => !document.querySelector(`[data-testid="routine-card"][data-routine-id="${rid}"]`), id);
    const idx = createdRoutineIds.indexOf(id);
    if (idx >= 0) createdRoutineIds.splice(idx, 1);
  }
  const routinesEmpty = await api("/api/routines");
  rec.check("33-routines-cleanup", "删除两条临时预定任务后恢复空列表", routinesEmpty.body.routines.length === 0, JSON.stringify(routinesEmpty.body));
  await closeSettings(page);
} catch (e) {
  console.error("SCRIPT ERROR", e);
  rec.check("script-error", "脚本异常", false, e.message);
} finally {
  for (const id of createdRoutineIds) {
    try { const r = await api(`/api/routines/${id}`, { method: "DELETE" }); console.log("cleanup routine", id, r.status); } catch (e) { console.error(e); }
  }
  rec.save("results-proactive.json");
  await browser.close();
}
