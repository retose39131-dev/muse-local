import fs from "node:fs";
import { launch, newPage, gotoMain, openSettings, closeSettings, shot, makeRecorder, api } from "./lib.mjs";

const browser = await launch();
const rec = makeRecorder();
const logs = [];
const { context, page } = await newPage(browser, { width: 1440, height: 710 });
const ACCENTS = [
  ["blue", "#0064d4"], ["indigo", "#4F46E5"], ["violet", "#7C3AED"], ["emerald", "#059669"],
  ["rose", "#E11D48"], ["amber", "#D97706"], ["sand", "#8D6E4C"], ["charcoal", "#18181B"],
];
const WHITELIST_LINE = /(Muse|Phoenix|Gmail|Google|Calendar|Workspace|OAuth|MCP|HTTP|SSE|stdio|API|WebAuthn|Passkey|Cookie|Cookies|Cron|IANA|UTC|Asia\/|Europe\/|America\/|DuckDuckGo|Tavily|Brave|SearXNG|AES-256-GCM|Token|USD|Web Push|Webhooks|JSON|Markdown|ZIP|PDF|Space|Spaces|Side Chat|Main Chat|QR|App|Agent|Routine|Routines|Feed|Ideas|Goals|Library|Memory|SOUL|MEMORY|HEARTBEAT|AGENTS|IDENTITY|PROACTIVE_PREFERENCES|OpenAI|Anthropic|Gemini|OpenRouter|DeepSeek|REST|URL|URI|ID|iOS|macOS|Chrome|Chromium|Safari|Firefox|Edge|Python|Node|stdio|localhost|HTTP\/SSE|API Key|Client ID|Client Secret|Gmail API|Google Cloud Console|Gmail\.modify|gmail\.send|calendar\.readonly|calendar\.events|OAuth 2\.0|Sentinel|Vault|Sandbox|SQLite)/g;
const SUSPICIOUS = [];

try {
  await gotoMain(page);
  await shot(page, "26-main-light-1440x710");

  // 1. Button computed style from a real shared <Button> text component in Settings.
  await openSettings(page, "vault");
  await page.waitForSelector('[data-testid="website-credential-submit"]');
  const btnStyle = await page.locator('[data-testid="website-credential-submit"]').evaluate((el) => {
    const s = getComputedStyle(el);
    return { fontSize: s.fontSize, lineHeight: s.lineHeight, fontWeight: s.fontWeight, text: el.textContent.trim() };
  });
  logs.push({ btnStyle });
  rec.check("26-btn", "共享文本按钮基线为 14px/20px/500", btnStyle.fontSize === "14px" && btnStyle.lineHeight === "20px" && btnStyle.fontWeight === "500", JSON.stringify(btnStyle));
  await page.locator('[data-testid="settings-nav-general"]').click();
  await page.waitForSelector('[data-testid="settings-general-panel"]');
  await page.waitForTimeout(500);

  // 2. Accent swatches
  const swatchIds = await page.locator('[data-testid^="accent-"]').evaluateAll((els) => els.map((e) => e.dataset.testid));
  rec.check("26-swatch-count", "8 个强调色色块存在", swatchIds.length === 8, swatchIds.join(","));
  let accentOk = true;
  const accentDetails = [];
  for (const [id, mainColor] of ACCENTS) {
    await page.locator(`[data-testid="accent-${id}"]`).click();
    await page.waitForTimeout(120);
    const state = await page.evaluate(() => ({
      accent: document.documentElement.dataset.accent,
      colorAccent: getComputedStyle(document.documentElement).getPropertyValue("--color-accent").trim(),
      legacy: document.documentElement.style.getPropertyValue("--accent").trim(),
    }));
    const ok = state.accent === id && state.colorAccent.toLowerCase() === mainColor.toLowerCase() && state.legacy.toLowerCase() === mainColor.toLowerCase();
    if (!ok) accentOk = false;
    accentDetails.push({ id, ...state, ok });
  }
  rec.check("26-accent-sync", "强调色切换与 --color-accent 同步", accentOk, JSON.stringify(accentDetails));
  // restore blue
  await page.locator('[data-testid="accent-blue"]').click();
  await page.waitForTimeout(150);
  await shot(page, "26-settings-general-light-1440x710");

  // 3. Passkey Chinese warning and usage thread title
  const genText = await page.locator('[data-testid="settings-modal"]').innerText();
  rec.check("26-passkey-zh", "通行密钥 IP 告警为简体中文", genText.includes("通行密钥需要 localhost 等域名或 HTTPS 主机名；浏览器会拒绝 IP 地址形式的依赖方标识。") && !genText.includes("Passkeys need a domain name"), "ok");
  rec.check("26-usage-mainzh", "用量按对话显示主聊天而非 Main Chat", genText.includes("主聊天") && !/\bMain Chat\b/.test(genText), "");

  // 4. Settings tabs Chinese scan & screenshots
  const settingsTexts = { general: genText };
  const tabs = ["models", "browser", "connectors", "wallet", "vault", "permissions", "notifications", "devices", "data", "help", "legal"];
  for (const tab of tabs) {
    await page.locator(`[data-testid="settings-nav-${tab}"]`).click();
    await page.waitForTimeout(tab === "connectors" ? 900 : 500);
    settingsTexts[tab] = await page.locator('[data-testid="settings-modal"]').innerText();
    await shot(page, `26-settings-${tab}-light-1440x710`);
  }
  // Known old English leaks
  const allSettings = Object.values(settingsTexts).join("\n");
  const forbidden = [
    "Passkeys need a domain name", "browsers reject IP-address", "Your feed is powered by the instructions below",
    "Create a goal", "Main Chat", "Payment methods are not required", "Legal descriptions", "No purchases",
  ];
  const foundForbidden = forbidden.filter((s) => allSettings.includes(s));
  rec.check("26-known-english", "设置页无已知英文残留", foundForbidden.length === 0, foundForbidden.join(" | "));

  // 5. Terminology on Settings nav & labels
  rec.check("26-terminology-settings", "中文术语：消息渠道/安全存储/资源库等", genText.includes("模型与服务商") && settingsTexts.notifications.includes("消息渠道") && settingsTexts.vault.includes("安全存储"), "");

  // 6. Other views terminology + text extraction
  await closeSettings(page);
  const viewTexts = {};
  const railLabels = await page.locator('[data-testid="icon-rail"] button').evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  rec.check("26-rail-zh", "左侧栏术语：主聊天/搜索/动态/点子/目标/资源库", ["主聊天","搜索","动态","点子","目标","资源库"].every((l) => railLabels.includes(l)), railLabels.join(","));
  rec.check("26-side-zh", "主聊天侧栏含旁聊/新建旁聊", (await page.locator("body").innerText()).includes("旁聊") && (await page.locator("body").innerText()).includes("新建旁聊"), "");

  for (const [view, testid] of [["feed", "rail-feed"], ["ideas", "rail-ideas"], ["goals", "rail-goals"], ["library", "rail-library"]]) {
    await page.locator(`[data-testid="${testid}"]`).click();
    await page.waitForTimeout(900);
    viewTexts[view] = await page.locator("body").innerText();
    await shot(page, `26-${view}-light-1440x710`);
  }
  // library subterms
  const libText = viewTexts.library;
  rec.check("26-library-terms", "资源库含 影音内容/播客/系统文件", libText.includes("影音内容") && libText.includes("播客") && libText.includes("系统文件"), "");
  // goals categories
  const goalText = viewTexts.goals;
  const goalCats = ["健康","人际关系","金融","职业","兴趣","效率提升","其他"];
  const missingCats = goalCats.filter((c) => !goalText.includes(c));
  rec.check("26-goal-cats", "Goals 分类均为简体中文", missingCats.length === 0, `found=${goalCats.filter(c=>goalText.includes(c)).join(",")}`);

  // Feed guidance dialog Chinese
  await page.locator('[data-testid="rail-feed"]').click();
  await page.waitForTimeout(700);
  await page.locator('[data-testid="feed-guidance-open"]').click();
  await page.waitForSelector('[data-testid="feed-guidance-dialog"]');
  const feedDialogText = await page.locator('[data-testid="feed-guidance-dialog"]').innerText();
  const feedInput = await page.locator('[data-testid="feed-prompt-input"]').inputValue();
  await shot(page, "26-feed-guidance-dialog-zh");
  rec.check("26-feed-guidance-zh", "Feed 提示词弹窗中文且默认提示词中文", feedDialogText.includes("动态版块说明") && feedDialogText.includes("你的动态由以下提示词驱动") && /[\u4e00-\u9fff]/.test(feedInput) && !feedDialogText.includes("Your feed is powered"), `input=${feedInput.slice(0,60)}`);
  await page.locator('[data-testid="feed-prompt-cancel"]').click();

  // Create goal quick start Chinese + 420x210
  await page.locator('[data-testid="rail-goals"]').click();
  await page.waitForTimeout(700);
  await page.getByText("健康", { exact: true }).first().click();
  await page.waitForSelector('[data-testid="goal-quick-start-dialog"]');
  await page.waitForTimeout(300);
  const quick = await page.evaluate(() => {
    const d = document.querySelector('[data-testid="goal-quick-start-dialog"]');
    const p = d.firstElementChild;
    const r = p.getBoundingClientRect();
    return { text: d.innerText, width: r.width, height: r.height };
  });
  await shot(page, "26-goal-quick-start-420x210");
  rec.check("26-goal-quick-zh", "创建目标弹窗中文标题与 420×210 尺寸", quick.text.includes("创建健康目标") && Math.abs(quick.width - 420) <= 1.5 && Math.abs(quick.height - 210) <= 1.5, JSON.stringify({w: quick.width, h: quick.height}));
  await page.locator('[data-testid="goal-quick-cancel"]').click();

  // Individual visible-text scan for remaining English sentences
  const englishScan = { ...viewTexts };
  for (const [tab, text] of Object.entries(settingsTexts)) englishScan[`settings-${tab}`] = text;
  englishScan.main = await (async () => { await page.locator('[data-testid="rail-chat"]').click(); await page.waitForTimeout(700); return await page.locator("body").innerText(); })();
  for (const [where, text] of Object.entries(englishScan)) {
    for (const rawLine of text.split("\n")) {
      const line = rawLine.trim();
      if (!line) continue;
      const stripped = line.replace(WHITELIST_LINE, "");
      if (/[A-Za-z]{4,}(?:[ ,.'’-]+[A-Za-z]{2,}){2,}/.test(stripped)) {
        SUSPICIOUS.push(`${where}: ${line.slice(0, 200)}`);
      }
    }
  }
  const chromeSus = SUSPICIOUS.filter((l) => !l.startsWith("main:") && !l.startsWith("feed:") && !l.startsWith("ideas:") && !l.startsWith("goals:") && !l.startsWith("library:") && !l.startsWith("settings-permissions:") && !/iceman-contributor-free/.test(l) && !/title, body, deepLink/.test(l));
  rec.check("26-english-scan", "页面界面文案英文句子扫描（排除历史对话/技术标识；审计日志单独检查）", chromeSus.length === 0, `raw=${SUSPICIOUS.length} chrome=${chromeSus.length}`);
  fs.writeFileSync(".scratch/local-qa-v2/english-scan.txt", SUSPICIOUS.join("\n---\n"));
  fs.writeFileSync(".scratch/local-qa-v2/settings-texts.json", JSON.stringify(settingsTexts, null, 2));

  // 7. Dark mode: Main Chat, Settings, Task Detail
  await openSettings(page, "general");
  await page.waitForSelector('[data-testid="settings-theme-dark"]');
  await page.locator('[data-testid="settings-theme-dark"]').click();
  await page.waitForTimeout(500);
  const darkSettingsBg = await page.locator('[data-testid="settings-modal"]').evaluate((modal) => {
    const panel = modal.firstElementChild;
    return getComputedStyle(panel).backgroundColor;
  });
  await shot(page, "26-settings-dark-1440x710");
  await closeSettings(page);
  await page.waitForTimeout(400);
  const mainDark = await page.evaluate(() => {
    const html = document.documentElement;
    const body = document.body;
    const composer = document.querySelector('[data-testid="chat-composer-form"]');
    const chat = document.querySelector('[data-testid="chat-messages"]');
    return {
      isDark: html.classList.contains("dark"),
      bodyBg: getComputedStyle(body).backgroundColor,
      composerBg: composer ? getComputedStyle(composer).backgroundColor : null,
      chatBg: chat ? getComputedStyle(chat).backgroundColor : null,
      htmlBg: getComputedStyle(html).backgroundColor,
    };
  });
  await shot(page, "26-main-dark-1440x710");
  rec.check("26-dark-mainsettings", "深色模式主聊天与设置无白底回退", mainDark.isDark && mainDark.bodyBg !== "rgb(255, 255, 255)" && darkSettingsBg !== "rgb(255, 255, 255)", JSON.stringify({ mainDark, darkSettingsBg }));

  // keep dark for task detail test in another script; restore light before exit of this context (isolated anyway)
} catch (e) {
  console.error("SCRIPT ERROR", e);
  rec.check("script-error", "脚本执行异常", false, e.message);
} finally {
  rec.save("results-core.json");
  await browser.close();
}
