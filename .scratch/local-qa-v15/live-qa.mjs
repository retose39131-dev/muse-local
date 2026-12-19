import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const BASE = "http://127.0.0.1:8787";
const OUT = path.resolve(".scratch/local-qa-v15");
fs.mkdirSync(OUT, { recursive: true });
const TOKEN = fs.readFileSync("/tmp/muse-qa-token", "utf8").trim();

function findChromium() {
  if (process.env.MUSE_CHROMIUM_BIN && fs.existsSync(process.env.MUSE_CHROMIUM_BIN)) {
    return process.env.MUSE_CHROMIUM_BIN;
  }
  for (const root of [
    path.join(os.homedir(), "Library", "Caches", "ms-playwright"),
    path.join(os.homedir(), ".cache", "ms-playwright"),
  ]) {
    if (!fs.existsSync(root)) continue;
    const dirs = fs
      .readdirSync(root)
      .filter((name) => name.startsWith("chromium-"))
      .sort()
      .reverse();
    for (const dir of dirs) {
      for (const rel of [
        ["chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"],
        ["chrome-mac", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"],
        ["chrome-mac-arm64", "Chromium.app", "Contents", "MacOS", "Chromium"],
        ["chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"],
      ]) {
        const candidate = path.join(root, dir, ...rel);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  throw new Error("No Playwright Chromium executable found");
}

const results = [];
function record(name, pass, detail = null) {
  results.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail ? ` :: ${JSON.stringify(detail).slice(0, 500)}` : ""}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function api(pathname, { method = "GET", body } = {}) {
  const response = await fetch(`${BASE}${pathname}`, {
    method,
    headers: {
      cookie: `muse_session=${TOKEN}`,
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${method} ${pathname} -> ${response.status} ${text}`);
  }
  return text ? JSON.parse(text) : null;
}

async function waitRun(threadId, runId, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  let lastStatus = "unknown";
  while (Date.now() < deadline) {
    const state = await api(`/api/threads/${threadId}`);
    const latest = state.latestRun;
    if (latest?.id === runId) {
      lastStatus = latest.status;
      if (["completed", "failed", "cancelled", "budget_exceeded"].includes(latest.status)) {
        if (latest.status !== "completed") {
          throw new Error(`Run ${runId} ended ${latest.status}: ${latest.error ?? ""}`);
        }
        return { state, latest };
      }
    }
    await sleep(350);
  }
  throw new Error(`Timed out waiting for run ${runId} (last status ${lastStatus})`);
}

async function sendPrompt(threadId, content, timeoutMs = 90_000) {
  const sent = await api(`/api/threads/${threadId}/messages`, {
    method: "POST",
    body: { content },
  });
  const { latest } = await waitRun(threadId, sent.run.id, timeoutMs);
  return { sent, latest };
}

async function main() {
  const executablePath = findChromium();
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    locale: "zh-CN",
    colorScheme: "light",
  });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: BASE,
  });
  await context.addCookies([
    {
      name: "muse_session",
      value: TOKEN,
      url: BASE,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  const page = await context.newPage();
  page.on("pageerror", (error) => console.log("PAGEERROR", error.message));
  page.on("console", (message) => {
    if (message.type() === "error") console.log("CONSOLE_ERROR", message.text());
  });

  const baseline = {};
  let qaThreadId = null;
  let memorySettingsBefore = null;
  let browserClosed = false;

  const screenshot = async (name, locator = null) => {
    if (locator) {
      await locator.scrollIntoViewIfNeeded().catch(() => undefined);
      await page.waitForTimeout(250);
    }
    await page.screenshot({ path: path.join(OUT, name), fullPage: false });
  };

  const ensureSidebar = async () => {
    const sidebar = page.getByTestId("sidebar");
    if ((await sidebar.count()) === 0) return;
    if ((await sidebar.getAttribute("data-collapsed")) === "true") {
      await page.getByTestId("sidebar-toggle").click();
      await page.waitForFunction(
        () =>
          document
            .querySelector('[data-testid="sidebar"]')
            ?.getAttribute("data-collapsed") === "false",
      );
    }
  };

  try {
    // ---- Baseline state + safe QA setup ----
    const threadsBefore = await api("/api/threads");
    for (const thread of threadsBefore.threads) {
      if (thread.kind === "side" && thread.title === "QA-V15 旁聊") {
        await api(`/api/threads/${thread.id}`, { method: "DELETE" });
      }
    }

    memorySettingsBefore = await api("/api/settings/memory");
    await api("/api/settings/memory", {
      method: "PUT",
      body: { autoExtract: false },
    });

    baseline.threadIds = new Set((await api("/api/threads")).threads.map((t) => t.id));
    baseline.memoryIds = new Set((await api("/api/memories")).memories.map((m) => m.id));
    baseline.goalIds = new Set((await api("/api/goals")).goals.map((g) => g.id));
    baseline.feedIds = new Set((await api("/api/feed")).posts.map((p) => p.id));
    baseline.artifactIds = new Set((await api("/api/artifacts")).artifacts.map((a) => a.id));
    baseline.heartbeat = (
      await api("/api/system-files/content?path=HEARTBEAT.md")
    ).content;

    let threads = await api("/api/threads");
    let qaThread = threads.threads.find(
      (t) => t.kind === "side" && t.title === "QA-V15-临时验证",
    );
    if (!qaThread) {
      qaThread = (
        await api("/api/threads", {
          method: "POST",
          body: { title: "QA-V15-临时验证" },
        })
      ).thread;
    }
    qaThreadId = qaThread.id;

    const qaState = await api(`/api/threads/${qaThreadId}`);
    const hasGfm = qaState.messages.some(
      (m) =>
        m.role === "assistant" &&
        m.content.includes("以后都用中文回复你。") &&
        m.content.includes("| 项目 | 价格 |"),
    );
    if (!hasGfm) {
      await sendPrompt(
        qaThreadId,
        "请直接用简体中文回复一段 Markdown 测试内容，不要调用任何工具：1) 加粗一句 **以后都用中文回复你。**；2) 一个两列表格，表头为 项目/价格，包含两行数据；3) 一个带 ts 语言标记的代码块，内容 const answer = 42;",
      );
    }

    // ---- Load live UI ----
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.getByTestId("connection-status").waitFor({ timeout: 15_000 });
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="connection-status"]')
          ?.getAttribute("data-state") === "online",
      undefined,
      { timeout: 15_000 },
    );
    await ensureSidebar();
    const qaSideItem = page
      .getByTestId("side-chat-item")
      .filter({ hasText: "QA-V15-临时验证" })
      .first();
    await qaSideItem.waitFor({ timeout: 10_000 });
    await qaSideItem.click();
    await page.getByTestId("chat-messages").waitFor({ timeout: 10_000 });

    // ---- (b) GFM Markdown in real chat bubble ----
    await page.waitForFunction(
      () => {
        const bubbles = [
          ...document.querySelectorAll('[data-testid="chat-message"][data-role="assistant"]'),
        ];
        return bubbles.some(
          (b) =>
            b.querySelector('[data-testid="markdown-table"]') &&
            b.textContent?.includes("以后都用中文回复你。"),
        );
      },
      undefined,
      { timeout: 15_000 },
    );
    const gfmBubble = page
      .locator('[data-testid="chat-message"][data-role="assistant"]')
      .filter({ has: page.locator('[data-testid="markdown-table"]') })
      .first();
    const gfmInfo = await gfmBubble.evaluate((bubble) => {
      const table = bubble.querySelector('[data-testid="markdown-table"]');
      const scroll = bubble.querySelector('[data-testid="markdown-table-scroll"]');
      return {
        tableTag: table?.tagName ?? null,
        headerCells: [...(table?.querySelectorAll("thead th") ?? [])].map((n) =>
          n.textContent?.trim(),
        ),
        bodyRows: table?.querySelectorAll("tbody tr").length ?? 0,
        strongs: [...bubble.querySelectorAll("strong")].map((n) =>
          n.textContent?.trim(),
        ),
        codeLanguage: bubble
          .querySelector('[data-testid="markdown-code-language"]')
          ?.textContent?.trim(),
        hasCodeCopy:
          Boolean(bubble.querySelector('[data-testid="markdown-code-copy"]')),
        tableOverflowX: scroll ? getComputedStyle(scroll).overflowX : null,
      };
    });
    record(
      "GFM table + CJK strong + code block rendered in live chat bubble",
      gfmInfo.tableTag === "TABLE" &&
        gfmInfo.headerCells.length === 2 &&
        gfmInfo.bodyRows === 2 &&
        gfmInfo.strongs.includes("以后都用中文回复你。") &&
        gfmInfo.codeLanguage === "ts" &&
        gfmInfo.hasCodeCopy &&
        gfmInfo.tableOverflowX === "auto",
      gfmInfo,
    );
    let copyWorked = false;
    try {
      const copyBtn = gfmBubble
        .locator('[data-testid="markdown-code-copy"]')
        .first();
      await copyBtn.click();
      await page.waitForTimeout(350);
      copyWorked = (await copyBtn.innerText()).includes("已复制");
    } catch (error) {
      copyWorked = false;
    }
    record("Fenced code block copy button works in real browser", copyWorked);
    await gfmBubble.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await screenshot("01-chat-gfm-markdown.png");

    // ---- (a) & (c) Settings: contrast + Chinese coverage ----
    await page.getByTestId("rail-menu").click();
    await page.getByTestId("rail-menu-popover").waitFor();
    await page.getByTestId("rail-menu-settings").click();
    await page.getByTestId("settings-modal").waitFor();
    await page.getByTestId("settings-general-panel").waitFor();
    await page.getByTestId("search-settings-save").waitFor();
    await page.waitForTimeout(500);

    const settingsTexts = {};
    settingsTexts.general = await page.getByTestId("settings-modal").innerText();
    await screenshot("02-settings-general.png");

    const searchCard = page.getByTestId("search-settings-card");
    await searchCard.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const searchButtonStyle = await page
      .getByTestId("search-settings-save")
      .evaluate((el) => {
        const style = getComputedStyle(el);
        return { color: style.color, backgroundColor: style.backgroundColor, text: el.textContent?.trim() };
      });
    record(
      "Search settings Save button is crisp white on #005abf",
      searchButtonStyle.color === "rgb(255, 255, 255)" &&
        searchButtonStyle.backgroundColor === "rgb(0, 90, 191)",
      searchButtonStyle,
    );
    settingsTexts.search = await searchCard.innerText();
    await screenshot("03-settings-search.png");

    await page.getByTestId("settings-nav-models").click();
    const saveKeyButton = page
      .locator("button")
      .filter({ hasText: "保存密钥" })
      .first();
    await saveKeyButton.waitFor({ timeout: 10_000 });
    await saveKeyButton.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    const saveKeyStyle = await saveKeyButton.evaluate((el) => {
      const style = getComputedStyle(el);
      return { color: style.color, backgroundColor: style.backgroundColor, text: el.textContent?.trim(), height: getComputedStyle(el).height };
    });
    record(
      "Models Save key sm primary button is crisp white on #005abf",
      saveKeyStyle.color === "rgb(255, 255, 255)" &&
        saveKeyStyle.backgroundColor === "rgb(0, 90, 191)",
      saveKeyStyle,
    );
    settingsTexts.models = await page.getByTestId("settings-modal").innerText();
    await screenshot("04-settings-models-savekey.png");

    for (const [tab, filename, expected] of [
      ["help", "05-settings-help.png", "用于运行和排查"],
      ["devices", "06-settings-devices.png", "当前已登录此自托管"],
      ["legal", "07-settings-legal.png", "回复由 AI 生成"],
    ]) {
      await page.getByTestId(`settings-nav-${tab}`).click();
      await page.waitForFunction(
        (text) =>
          document
            .querySelector('[data-testid="settings-modal"]')
            ?.textContent?.includes(text) ?? false,
        expected,
      );
      await page.waitForTimeout(250);
      settingsTexts[tab] = await page.getByTestId("settings-modal").innerText();
      await page.screenshot({ path: path.join(OUT, filename), fullPage: false });
    }

    const forbiddenLeftovers = [
      "Devices currently signed in",
      "Payment methods are not required",
      "Resources for running",
      "Replies are generated by AI",
      "No purchases",
      "Restore",
      "Help & support",
      "Legal descriptions",
      "Email and tools",
      "Create space",
      "No Artifacts yet.",
      "Side chat options",
      "Skip back",
      "Skip forward",
      "Select all",
      "Play / pause",
      "New line",
    ];
    const foundForbidden = [];
    for (const [tab, text] of Object.entries(settingsTexts)) {
      for (const needle of forbiddenLeftovers) {
        if (text.includes(needle)) foundForbidden.push(`${tab}: ${needle}`);
      }
    }
    record(
      "Settings tabs have no known English leftovers",
      foundForbidden.length === 0,
      { foundForbidden, texts: settingsTexts },
    );

    await page.getByTestId("settings-close").click();
    await page.getByTestId("settings-modal").waitFor({ state: "detached" });

    // ---- (d) Assistant drawer Identity gradient cards at 360px ----
    await page.getByTestId("floating-assistant-avatar").click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="assistant-drawer"]')
          ?.getAttribute("data-open") === "true",
    );
    await page.getByTestId("assistant-tab-2").click();
    await page.getByTestId("identity-gradient-grid").waitFor();
    await page.waitForTimeout(700);
    const identity = await page.evaluate(() => {
      const rect = (selector) => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
      };
      const gridEl = document.querySelector('[data-testid="identity-gradient-grid"]');
      const drawerEl = document.querySelector('[data-testid="assistant-drawer"]');
      return {
        viewportWidth: window.innerWidth,
        docScrollWidth: document.documentElement.scrollWidth,
        drawer: rect('[data-testid="assistant-drawer"]'),
        grid: rect('[data-testid="identity-gradient-grid"]'),
        soul: rect('[data-testid="identity-soul-card"]'),
        memory: rect('[data-testid="identity-memory-card"]'),
        gridScrollWidth: gridEl?.scrollWidth ?? null,
        gridClientWidth: gridEl?.clientWidth ?? null,
        drawerScrollWidth: drawerEl?.scrollWidth ?? null,
        drawerClientWidth: drawerEl?.clientWidth ?? null,
      };
    });
    const identityOk =
      identity.drawer &&
      identity.grid &&
      identity.soul &&
      identity.memory &&
      Math.abs(identity.drawer.width - 360) <= 2 &&
      identity.soul.left >= identity.grid.left - 0.5 &&
      identity.soul.right <= identity.grid.right + 0.5 &&
      identity.memory.left >= identity.grid.left - 0.5 &&
      identity.memory.right <= identity.grid.right + 0.5 &&
      Math.abs(identity.soul.width - identity.memory.width) <= 1 &&
      identity.gridScrollWidth <= identity.gridClientWidth + 1 &&
      identity.memory.right <= identity.drawer.right + 0.5 &&
      identity.drawerScrollWidth <= identity.drawerClientWidth + 1 &&
      identity.docScrollWidth <= identity.viewportWidth;
    record("Identity gradient cards fit inside 360px drawer without clipping", identityOk, identity);
    await screenshot("08-drawer-identity-360.png");

    // Memory modal + primary sm "添加记忆" button contrast
    await page.getByTestId("identity-memory-card").click();
    await page.getByTestId("memory-modal").waitFor();
    await page.getByTestId("memory-create-submit").waitFor();
    await page.waitForTimeout(400);
    const memoryButtonStyle = await page
      .getByTestId("memory-create-submit")
      .evaluate((el) => {
        const style = getComputedStyle(el);
        return { color: style.color, backgroundColor: style.backgroundColor, text: el.textContent?.trim() };
      });
    record(
      "Memory 添加记忆 sm primary button is crisp white on #005abf",
      memoryButtonStyle.color === "rgb(255, 255, 255)" &&
        memoryButtonStyle.backgroundColor === "rgb(0, 90, 191)",
      memoryButtonStyle,
    );
    await screenshot("09-memory-modal.png");

    // ---- (f) Built-in tools live UI updates ----
    // 1) memory_save while Memory modal is open
    let memoryLive = false;
    let memoryToolError = null;
    try {
      const memoryPrompt =
        "请调用 memory_save 工具保存一条记忆：category 为 preference，content 为「QA-V15-MEM：主人偏好简洁的中文回复」，pinned 为 false。只调用这一个工具，不要做其他事。";
      const memoryRun = await sendPrompt(qaThreadId, memoryPrompt);
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll('[data-testid="memory-card"]')].some((card) =>
            card.textContent?.includes("QA-V15-MEM"),
          ),
        undefined,
        { timeout: 12_000 },
      );
      memoryLive = true;
      const memories = await api("/api/memories");
      const saved = memories.memories.find((m) => m.content.includes("QA-V15-MEM"));
      record("memory_save persists + updates open Memory modal live", Boolean(saved), { memoryLive, runId: memoryRun.latest.id });
    } catch (error) {
      memoryToolError = String(error);
      record("memory_save persists + updates open Memory modal live", false, memoryToolError);
    }
    await screenshot("14-memory-realtime.png");
    await page.getByTestId("memory-modal-close").click();
    await page.getByTestId("memory-modal").waitFor({ state: "detached" });
    await page.getByTestId("assistant-drawer-close").click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="assistant-drawer"]')
          ?.getAttribute("data-open") === "false",
    );

    // 2) create_side_chat while sidebar is visible
    try {
      await ensureSidebar();
      const sidePrompt =
        "请调用 create_side_chat 工具创建一个新的旁聊：title 为「QA-V15 旁聊」，pinned 为 false。只调用这一个工具，不要做其他事。";
      const sideRun = await sendPrompt(qaThreadId, sidePrompt);
      const newSideItem = page
        .getByTestId("side-chat-item")
        .filter({ hasText: "QA-V15 旁聊" })
        .first();
      await newSideItem.waitFor({ timeout: 12_000 });
      const threads = (await api("/api/threads")).threads;
      const created = threads.find((t) => t.title === "QA-V15 旁聊");
      record("create_side_chat persists + appears in sidebar live", Boolean(created), { runId: sideRun.latest.id, threadId: created?.id });
      await screenshot("10-realtime-side-chat.png");
    } catch (error) {
      record("create_side_chat persists + appears in sidebar live", false, String(error));
    }

    // 3) create_goal while Goals view is open
    try {
      await page.getByTestId("rail-goals").click();
      await page.getByTestId("goals-view").waitFor();
      await page.getByTestId("goals-tracking-section").waitFor();
      const goalPrompt =
        "请调用 create_goal 工具创建一个目标：title 为「QA-V15 目标」，description 为「验证内置目标工具」，kind 为 goal，category 为 productivity。只调用这一个工具，不要做其他事。";
      const goalRun = await sendPrompt(qaThreadId, goalPrompt);
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll('[data-testid="goal-item"]')].some((item) =>
            item.textContent?.includes("QA-V15 目标"),
          ),
        undefined,
        { timeout: 12_000 },
      );
      const goals = (await api("/api/goals")).goals;
      const created = goals.find((g) => g.title === "QA-V15 目标");
      record("create_goal persists + appears in Goals view live", Boolean(created), { runId: goalRun.latest.id, goalId: created?.id });
      await screenshot("15-goals-realtime.png");
    } catch (error) {
      record("create_goal persists + appears in Goals view live", false, String(error));
    }

    // 4) publish_feed_post while Feed view is open
    try {
      await page.getByTestId("rail-feed").click();
      await page.getByTestId("feed-view").waitFor();
      await page.waitForTimeout(400);
      const feedPrompt =
        "请调用 publish_feed_post 工具发布一条动态：title 为「QA-V15 动态」，content 为「这是由 QA 内置工具发布的动态」，summary 为「QA 动态摘要」。只调用这一个工具，不要做其他事。";
      const feedRun = await sendPrompt(qaThreadId, feedPrompt);
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll('[data-testid="feed-card"]')].some((card) =>
            card.textContent?.includes("QA-V15 动态"),
          ),
        undefined,
        { timeout: 12_000 },
      );
      const feed = (await api("/api/feed")).posts;
      const created = feed.find((p) => p.title === "QA-V15 动态");
      record("publish_feed_post persists + appears in Feed view live", Boolean(created), { runId: feedRun.latest.id, postId: created?.id });
      await screenshot("16-feed-realtime.png");
    } catch (error) {
      record("publish_feed_post persists + appears in Feed view live", false, String(error));
    }

    // 5) create_space while Library is open
    try {
      await page.getByTestId("rail-library").click();
      await page.getByTestId("library-view").waitFor();
      await ensureSidebar();
      await page.getByTestId("library-filter-web").click();
      await page.waitForTimeout(300);
      const spacePrompt =
        "请调用 create_space 工具发布一个空间：title 为「QA-V15 空间」，fileName 为「qa-v15-space.html」，html 为完整 HTML 单页应用，页面显示「QA-V15 空间」，并包含一个 id 为 counter 的按钮「点击 +1」和 id 为 value 的计数文本，用内联 script 实现点击递增。只调用这一个工具，不要做其他事。";
      const spaceRun = await sendPrompt(qaThreadId, spacePrompt);
      const spaceCard = page
        .locator('[data-testid="library-artifact-card"]')
        .filter({ hasText: "QA-V15 空间" })
        .first();
      await spaceCard.waitFor({ timeout: 15_000 });
      const cardFrame = spaceCard.getByTestId("library-artifact-card-iframe");
      await cardFrame.waitFor({ timeout: 12_000 });
      await page.waitForFunction(
        () => {
          const card = [...document.querySelectorAll('[data-testid="library-artifact-card"]')].find(
            (candidate) => candidate.textContent?.includes("QA-V15 空间"),
          );
          return (
            card
              ?.querySelector('[data-testid="library-artifact-card-iframe"]')
              ?.getAttribute("srcdoc")
              ?.includes("QA-V15 空间") ?? false
          );
        },
        undefined,
        { timeout: 12_000 },
      );
      const cardSandbox = await cardFrame.getAttribute("sandbox");
      const artifacts = (await api("/api/artifacts")).artifacts;
      const created = artifacts.find((a) => a.title === "QA-V15 空间");
      let spaceHtml = "";
      if (created) {
        spaceHtml = await fetch(`${BASE}/api/artifacts/${created.id}/content`, {
          headers: { cookie: `muse_session=${TOKEN}` },
        }).then((r) => r.text());
      }
      record(
        "create_space persists + renders live sandboxed iframe in Library",
        cardSandbox === "allow-scripts" && Boolean(created),
        { runId: spaceRun.latest.id, artifactId: created?.id, cardSandbox },
      );
      await screenshot("11-library-space-iframe.png");

      await spaceCard.getByTestId("library-artifact-card-open").click();
      await page.getByTestId("artifact-preview-modal").waitFor();
      const previewFrame = page.getByTestId("artifact-preview-html");
      await previewFrame.waitFor({ timeout: 10_000 });
      await page.waitForFunction(
        () => {
          const frame = document.querySelector('[data-testid="artifact-preview-html"]');
          return (frame?.getAttribute("srcdoc")?.includes("counter") ?? false);
        },
        undefined,
        { timeout: 10_000 },
      );
      const previewSandbox = await previewFrame.getAttribute("sandbox");
      const frameLocator = page.frameLocator('[data-testid="artifact-preview-html"]');
      await frameLocator.locator("#counter").waitFor({ timeout: 5_000 });
      await page.waitForTimeout(500);
      const beforeValue = await frameLocator.locator("#value").textContent();
      let clickError = null;
      try {
        await frameLocator.locator("#counter").click({ timeout: 5_000 });
      } catch (err) {
        clickError = String(err);
      }
      await page.waitForTimeout(400);
      const counterValue = await frameLocator.locator("#value").textContent();
      record(
        "Space preview modal runs sandboxed interactive HTML",
        previewSandbox === "allow-scripts" && counterValue?.trim() === "1",
        { previewSandbox, beforeValue, counterValue, clickError, htmlPreview: spaceHtml.slice(0, 2000) },
      );
      await screenshot("12-space-preview-interactive.png");
      await page.getByTestId("artifact-preview-close").click();
      await page.getByTestId("artifact-preview-modal").waitFor({ state: "detached" });
    } catch (error) {
      record("create_space persists + renders live sandboxed iframe in Library", false, String(error));
    }

    // 6) create_document while Library Documents filter is open
    try {
      await ensureSidebar();
      await page.getByTestId("library-filter-documents").click();
      await page.waitForTimeout(300);
      const docPrompt =
        "请调用 create_document 工具发布一份文档：title 为「QA-V15 文档」，fileName 为「qa-v15-doc.md」，content 为 Markdown 内容「# QA-V15 文档\\n\\n这是由内置工具创建的验证文档。」。只调用这一个工具，不要做其他事。";
      const docRun = await sendPrompt(qaThreadId, docPrompt);
      await page
        .locator('[data-testid="library-artifact-card"]')
        .filter({ hasText: "QA-V15 文档" })
        .first()
        .waitFor({ timeout: 15_000 });
      const artifacts = (await api("/api/artifacts")).artifacts;
      const created = artifacts.find((a) => a.title === "QA-V15 文档");
      record("create_document persists + appears in Library live", Boolean(created), { runId: docRun.latest.id, artifactId: created?.id, mimeType: created?.mimeType });
      await screenshot("17-library-document-realtime.png");
    } catch (error) {
      record("create_document persists + appears in Library live", false, String(error));
    }

    // 7) update_system_file HEARTBEAT.md while System Files browser is open
    try {
      await ensureSidebar();
      await page.getByTestId("library-system-files").click();
      await page.getByTestId("system-files-browser").waitFor();
      await page
        .locator('[data-testid="system-file-row"][data-path="HEARTBEAT.md"]')
        .waitFor({ timeout: 10_000 });
      const heartbeatRow = page.locator(
        '[data-testid="system-file-row"][data-path="HEARTBEAT.md"]',
      );
      const rowBefore = await heartbeatRow.innerText();
      const updatePrompt =
        "请调用 update_system_file 工具，向系统文件 HEARTBEAT.md 追加内容「- QA-V15 系统文件验证」，mode 为 append。只调用这一个工具，不要做其他事。";
      const updateRun = await sendPrompt(qaThreadId, updatePrompt);
      const heartbeatAfterApi = await api(
        "/api/system-files/content?path=HEARTBEAT.md",
      );
      const apiContains = heartbeatAfterApi.content.includes(
        "QA-V15 系统文件验证",
      );
      await page.waitForTimeout(1200);
      const rowAfterLive = await heartbeatRow.innerText();
      const liveRefreshed = rowAfterLive !== rowBefore;
      await page.getByTestId("system-files-refresh").click();
      await page.waitForTimeout(700);
      await page
        .locator('[data-testid="system-file-row"][data-path="HEARTBEAT.md"]')
        .click();
      await page.getByTestId("document-editor").waitFor({ timeout: 10_000 });
      const docText = await page.evaluate(() => {
        const editor = document.querySelector('[data-testid="document-editor"]');
        const textarea = editor?.querySelector("textarea");
        return textarea ? textarea.value : editor?.textContent ?? "";
      });
      const uiContains = docText.includes("QA-V15 系统文件验证");
      record(
        "update_system_file persists + visible in System Files UI",
        apiContains && uiContains && updateRun.latest.status === "completed",
        { runId: updateRun.latest.id, apiContains, uiContains, liveRefreshed },
      );
      await screenshot("18-system-file-heartbeat.png");
      await page.getByTestId("document-back").click();
      await page.getByTestId("system-files-browser").waitFor();
    } catch (error) {
      record("update_system_file persists + visible in System Files UI", false, String(error));
    }

    // 8) web_search with run timeline step visible in Task Detail
    try {
      await page.getByTestId("rail-chat").click();
      await page.getByTestId("chat-messages").waitFor();
      await ensureSidebar();
      const qaItemAgain = page
        .getByTestId("side-chat-item")
        .filter({ hasText: "QA-V15-临时验证" })
        .first();
      if ((await qaItemAgain.count()) > 0) await qaItemAgain.click();
      const searchPrompt =
        "请调用 web_search 工具搜索「Muse Local AI agent」，maxResults 为 3，然后用一句话告诉我前几条结果的标题。只调用 web_search 工具。";
      const searchRun = await sendPrompt(qaThreadId, searchPrompt, 120_000);
      const detail = await api(`/api/runs/${searchRun.sent.run.id}/detail`);
      const step = detail.mainSteps.find((s) => s.toolName === "web_search");
      const stepOk =
        step?.status === "completed" &&
        /找到 \d+ 个网页结果/.test(step?.detail ?? "");
      record(
        "web_search executes end-to-end with Chinese timeline summary",
        Boolean(stepOk),
        { runId: searchRun.sent.run.id, toolStep: step?.detail, status: step?.status, error: step?.error },
      );

      await page.getByTestId("floating-assistant-avatar").click();
      await page.waitForFunction(
        () =>
          document
            .querySelector('[data-testid="assistant-drawer"]')
            ?.getAttribute("data-open") === "true",
      );
      await page.getByTestId("assistant-tab-0").click();
      await page.getByTestId("drawer-activity-list").waitFor({ timeout: 10_000 });
      const cards = page.getByTestId("activity-card");
      await cards.first().waitFor({ timeout: 10_000 });
      const count = await cards.count();
      let targetIndex = -1;
      const cardTexts = [];
      for (let i = 0; i < count; i += 1) {
        const text = await cards.nth(i).innerText();
        cardTexts.push(text.slice(0, 120));
        if (/Muse Local AI agent|web_search|搜索网页|搜索「Muse Local/.test(text)) {
          targetIndex = i;
          break;
        }
      }
      if (targetIndex < 0) targetIndex = 0;
      await cards.nth(targetIndex).click();
      await page.getByTestId("task-detail-modal").waitFor({ timeout: 10_000 });
      const timelineSteps = page.getByTestId("task-timeline-step");
      await timelineSteps.first().waitFor({ timeout: 10_000 });
      const timelineCount = await timelineSteps.count();
      let webStepClicked = false;
      for (let i = 0; i < timelineCount; i += 1) {
        const stepEl = timelineSteps.nth(i);
        const text = await stepEl.innerText();
        const iconKind = await stepEl.getAttribute("data-icon-kind");
        if (text.includes("web_search") || iconKind === "search") {
          await stepEl.click();
          webStepClicked = true;
          break;
        }
      }
      if (!webStepClicked) await timelineSteps.first().click();
      await page.getByTestId("task-detail-pane").waitFor({ timeout: 10_000 });
      await page.waitForFunction(
        () =>
          /找到 \d+ 个网页结果/.test(
            document.querySelector('[data-testid="task-detail-pane"]')?.textContent ?? "",
          ),
        undefined,
        { timeout: 10_000 },
      );
      const modalHasStep = await page
        .getByTestId("task-detail-pane")
        .evaluate((el) => /找到 \d+ 个网页结果/.test(el.textContent ?? ""));
      record("Task Detail modal shows live web_search step", modalHasStep, { cardTexts, targetIndex, timelineCount, webStepClicked });
      await screenshot("19-web-search-step.png");
      await page.getByTestId("task-modal-close").click();
      await page.getByTestId("task-detail-modal").waitFor({ state: "detached" });
      await page.getByTestId("assistant-drawer-close").click();
      await page.waitForFunction(
        () =>
          document
            .querySelector('[data-testid="assistant-drawer"]')
            ?.getAttribute("data-open") === "false",
      );
    } catch (error) {
      record("web_search executes end-to-end with Chinese timeline summary", false, String(error));
    } finally {
      if ((await page.getByTestId("task-detail-modal").count()) > 0) {
        await page.getByTestId("task-modal-close").click().catch(() => undefined);
        await page.getByTestId("task-detail-modal").waitFor({ state: "detached" }).catch(() => undefined);
      }
      if ((await page.getByTestId("assistant-drawer").count()) > 0) {
        const open = await page.getByTestId("assistant-drawer").getAttribute("data-open").catch(() => "false");
        if (open === "true") {
          await page.getByTestId("assistant-drawer-close").click().catch(() => undefined);
          await page.waitForFunction(
            () => document.querySelector('[data-testid="assistant-drawer"]')?.getAttribute("data-open") === "false",
          ).catch(() => undefined);
        }
      }
      if ((await page.getByTestId("artifact-preview-modal").count()) > 0) {
        await page.getByTestId("artifact-preview-close").click().catch(() => undefined);
        await page.getByTestId("artifact-preview-modal").waitFor({ state: "detached" }).catch(() => undefined);
      }
    }

    // ---- (e) Library "+ 创建空间" clean Chinese prompt ----
    try {
      await page.getByTestId("rail-library").click();
      await page.getByTestId("library-view").waitFor();
      await ensureSidebar();
      await page.getByTestId("library-filter-web").click();
      await page.waitForTimeout(300);
      await screenshot("20-library-create-button.png");
      let captured = null;
      const handler = async (route) => {
        const request = route.request();
        if (
          request.method() === "POST" &&
          request.url().endsWith("/api/threads/main/messages")
        ) {
          captured = JSON.parse(request.postData() ?? "{}");
          await route.abort();
        } else {
          await route.continue();
        }
      };
      await page.route("**/api/threads/main/messages", handler);
      await page.getByTestId("library-create-button").click();
      await page.waitForTimeout(900);
      await page.unroute("**/api/threads/main/messages", handler);
      const prompt = captured?.content ?? "";
      record(
        "Library + 创建空间 sends clean Chinese create_space prompt",
        typeof prompt === "string" &&
          prompt.includes("请在我的产物库中创建一个新的空间（Space）") &&
          prompt.includes("create_space") &&
          !/Create a new 空间|Create a new spaces in my Library/i.test(prompt),
        { captured: prompt },
      );
    } catch (error) {
      record("Library + 创建空间 sends clean Chinese create_space prompt", false, String(error));
    }

    fs.writeFileSync(
      path.join(OUT, "live-qa-results.json"),
      JSON.stringify({ results, settingsTexts, gfmInfo, identity }, null, 2),
    );
  } finally {
    // ---- Cleanup QA-created live data ----
    try {
      const threadsNow = (await api("/api/threads")).threads;
      for (const thread of threadsNow) {
        if (thread.kind !== "side") continue;
        if (thread.id === qaThreadId) {
          await api(`/api/threads/${thread.id}`, { method: "DELETE" }).catch(() => undefined);
        } else if (!baseline.threadIds?.has(thread.id)) {
          await api(`/api/threads/${thread.id}`, { method: "DELETE" }).catch(() => undefined);
        }
      }
      const memoriesNow = (await api("/api/memories")).memories;
      for (const memory of memoriesNow) {
        if (!baseline.memoryIds?.has(memory.id) || memory.content.includes("QA-V15")) {
          await api(`/api/memories/${memory.id}`, { method: "DELETE" }).catch(() => undefined);
        }
      }
      const goalsNow = (await api("/api/goals")).goals;
      for (const goal of goalsNow) {
        if (!baseline.goalIds?.has(goal.id) || goal.title.includes("QA-V15")) {
          await api(`/api/goals/${goal.id}`, { method: "DELETE" }).catch(() => undefined);
        }
      }
      const feedNow = (await api("/api/feed")).posts;
      for (const post of feedNow) {
        if (!baseline.feedIds?.has(post.id) || post.title.includes("QA-V15")) {
          await api(`/api/feed/${post.id}`, { method: "DELETE" }).catch(() => undefined);
        }
      }
      const artifactsNow = (await api("/api/artifacts")).artifacts;
      for (const artifact of artifactsNow) {
        if (!baseline.artifactIds?.has(artifact.id) || artifact.title.includes("QA-V15")) {
          await api(`/api/artifacts/${artifact.id}`, { method: "DELETE" }).catch(() => undefined);
        }
      }
      if (typeof baseline.heartbeat === "string") {
        await api("/api/system-files/content", {
          method: "PUT",
          body: { path: "HEARTBEAT.md", content: baseline.heartbeat },
        }).catch(() => undefined);
      }
      if (memorySettingsBefore) {
        await api("/api/settings/memory", {
          method: "PUT",
          body: { autoExtract: memorySettingsBefore.autoExtract },
        }).catch(() => undefined);
      }
    } catch (error) {
      console.log("CLEANUP_ERROR", String(error));
    }
    if (!browserClosed) await browser.close().catch(() => undefined);
  }
}

main()
  .then(async () => {
    const failed = results.filter((item) => !item.pass);
    console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
    if (failed.length) {
      console.log("FAILED:", failed.map((item) => item.name));
      process.exitCode = 1;
    }
    await fetch(`${BASE}/api/auth/logout`, {
      method: "POST",
      headers: { cookie: `muse_session=${TOKEN}` },
    }).catch(() => undefined);
  })
  .catch((error) => {
    console.error("FATAL", error);
    process.exitCode = 1;
  });
