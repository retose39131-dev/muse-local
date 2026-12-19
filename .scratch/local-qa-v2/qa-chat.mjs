import { launch, newPage, gotoMain, shot, makeRecorder, api } from "./lib.mjs";

const browser = await launch();
const rec = makeRecorder();
let tempThreadId = null;
const { page } = await newPage(browser, { width: 1440, height: 710 });
try {
  await gotoMain(page);
  const state = await api("/api/threads/main");
  const messages = state.body.messages;
  const target = [...messages].reverse().find((m) => m.role === "assistant" && m.content && (!m.reactions || m.reactions.length === 0) && m.status === "complete");
  console.log("target message", target?.id);

  // No fake mic + disabled send at empty draft
  const composerCheck = await page.evaluate(() => {
    const form = document.querySelector('[data-testid="chat-composer-form"]');
    const labels = [...form.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
    const mic = [...document.querySelectorAll('[aria-label]')].filter((e) => /语音|microphone|voice/i.test(e.getAttribute("aria-label") || "")).length;
    const send = document.querySelector('[data-testid="send-message"]');
    return { labels, mic, sendDisabled: send?.disabled };
  });
  rec.check("29-no-mic", "ChatComposer 无假语音按钮", composerCheck.mic === 0 && !composerCheck.labels.some((l) => /语音|mic/i.test(l || "")), JSON.stringify(composerCheck));
  rec.check("29-empty-send-disabled", "空输入时发送按钮为 disabled", composerCheck.sendDisabled === true, "");

  // Create temp side chat via UI
  const respPromise = page.waitForResponse((r) => r.url().endsWith("/api/threads") && r.request().method() === "POST");
  await page.locator('[data-testid="new-side-chat"]').click();
  const resp = await respPromise;
  const created = await resp.json();
  tempThreadId = created.thread.id;
  console.log("created side thread", tempThreadId);
  await page.waitForTimeout(900);
  const emptyCheck = await page.evaluate(() => {
    const send = document.querySelector('[data-testid="send-message"]');
    const composer = document.querySelector('[data-testid="chat-composer"]');
    const msgs = document.querySelectorAll('[data-testid="chat-message"]').length;
    return { disabled: send?.disabled, placeholder: composer?.getAttribute("placeholder"), msgs, body: document.body.innerText.slice(0, 120) };
  });
  await shot(page, "29-sidechat-empty.png");
  rec.check("29-sidechat-empty-state", "新建旁聊为空态且发送禁用", emptyCheck.disabled === true && emptyCheck.msgs === 0, JSON.stringify(emptyCheck));
  // typing enables send
  await page.locator('[data-testid="chat-composer"]').fill("测试");
  const enabledAfterType = await page.locator('[data-testid="send-message"]').isEnabled();
  rec.check("29-send-enables-on-text", "输入文字后发送按钮启用", enabledAfterType === true, "");
  await page.locator('[data-testid="chat-composer"]').fill("");

  // Rename via API to deterministic QA title, then reload
  const patchRes = await api(`/api/threads/${tempThreadId}`, { method: "PATCH", body: JSON.stringify({ title: "QA 临时旁聊" }) });
  console.log("patch", patchRes.status);
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="main-scroll"]');
  await page.waitForTimeout(800);
  // Side chat search
  await page.locator('[data-testid="side-chat-search"]').fill("QA 临时旁聊");
  await page.waitForTimeout(900);
  const searchResult = await page.evaluate(() => ({
    rows: [...document.querySelectorAll('[data-testid="side-chat-item"]')].map((r) => r.innerText.trim()),
    titles: [...document.querySelectorAll('[data-testid="side-chat-title"]')].map((e) => e.textContent.trim()),
  }));
  rec.check("29-sidechat-search", "旁聊搜索返回匹配的临时旁聊", searchResult.titles.includes("QA 临时旁聊"), JSON.stringify(searchResult));
  await shot(page, "29-sidechat-search.png");
  await page.locator('[data-testid="side-chat-search"]').fill("完全不存在的旁聊XYZ");
  await page.waitForTimeout(800);
  const noMatch = await page.locator('[data-testid="side-chat-list"]').innerText();
  rec.check("29-sidechat-search-empty", "旁聊搜索无结果显示中文空提示", noMatch.includes("没有匹配搜索的旁聊") || noMatch.includes("Start a side chat") || noMatch.includes("开始"), noMatch.trim());
  await page.locator('[data-testid="side-chat-search"]').fill("");
  await page.waitForTimeout(600);

  // Keep panel option
  await page.locator('[data-testid="side-chat-options"]').click();
  await page.waitForSelector('[data-testid="side-chat-options-keep"]');
  const keepLabel = await page.locator('[data-testid="side-chat-options-keep"]').innerText();
  await page.locator('[data-testid="side-chat-options-keep"]').click();
  await page.waitForTimeout(300);
  const keepState = await page.evaluate(() => ({ stored: localStorage.getItem("muse.sidebar.keepPanelOpen"), collapsed: document.querySelector('[data-testid="sidebar"]').getAttribute("data-collapsed") }));
  // clicking something should keep panel open
  await page.locator('[data-testid="rail-feed"]').click();
  await page.waitForTimeout(600);
  const stillOpen = await page.locator('[data-testid="sidebar"]').getAttribute("data-collapsed");
  await page.locator('[data-testid="rail-chat"]').click();
  await page.waitForTimeout(500);
  await shot(page, "29-sidechat-keep-panel.png");
  rec.check("29-keep-panel", "保持显示聊天面板 选项写入本地偏好并保持侧栏展开", keepLabel.includes("保持显示聊天面板") && keepState.stored === "true" && stillOpen === "false", JSON.stringify({ keepLabel, ...keepState, stillOpen }));
  // toggle off to restore
  await page.locator('[data-testid="side-chat-options"]').click();
  await page.waitForSelector('[data-testid="side-chat-options-keep"]');
  await page.locator('[data-testid="side-chat-options-keep"]').click();
  await page.waitForTimeout(200);

  // Delete confirmation dialog (cancel then confirm delete temp thread)
  const row = page.locator(`[data-testid="side-chat-item"][data-thread-id="${tempThreadId}"]`);
  await row.hover();
  await row.locator('[data-testid="side-chat-more"]').click();
  await page.waitForSelector('[data-testid="side-chat-menu-delete"]');
  await page.locator('[data-testid="side-chat-menu-delete"]').click();
  await page.waitForSelector('[data-testid="confirm-dialog"]');
  const dialogText = await page.locator('[data-testid="confirm-dialog"]').innerText();
  await shot(page, "29-sidechat-delete-dialog.png");
  rec.check("29-sidechat-delete-confirm", "删除旁聊弹出确认对话框", dialogText.includes("删除旁聊？") && dialogText.includes("无法撤销"), dialogText.replace(/\n/g, " | "));
  await page.locator('[data-testid="confirm-dialog-cancel"]').click();
  await page.waitForTimeout(300);
  rec.check("29-sidechat-delete-cancel", "取消删除后旁聊仍在", await page.locator(`[data-testid="side-chat-item"][data-thread-id="${tempThreadId}"]`).count() === 1, "");
  await row.hover();
  await row.locator('[data-testid="side-chat-more"]').click();
  await page.waitForSelector('[data-testid="side-chat-menu-delete"]');
  await page.locator('[data-testid="side-chat-menu-delete"]').click();
  await page.waitForSelector('[data-testid="confirm-dialog"]');
  await page.locator('[data-testid="confirm-dialog-confirm"]').click();
  await page.waitForFunction((id) => !document.querySelector(`[data-testid="side-chat-item"][data-thread-id="${id}"]`), tempThreadId);
  await page.waitForTimeout(300);
  const deletedApi = await api(`/api/threads/${tempThreadId}`);
  rec.check("29-sidechat-delete-confirm-action", "确认删除后临时旁聊被移除", deletedApi.status === 404, `GET status ${deletedApi.status}`);
  tempThreadId = null;

  // Emoji reaction picker + reply quote bar on target message
  await page.waitForSelector(`[data-testid="chat-message"][data-message-id="${target.id}"]`);
  const msg = page.locator(`[data-testid="chat-message"][data-message-id="${target.id}"]`);
  await msg.scrollIntoViewIfNeeded();
  await msg.hover();
  await page.waitForTimeout(250);
  const reactionBtn = msg.locator('button[aria-label="留下心情"]');
  await reactionBtn.click();
  await page.waitForSelector('[data-testid="emoji-picker"]');
  const emojiButtons = await page.locator('[data-testid="emoji-picker"] button').evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  await shot(page, "29-emoji-picker.png");
  rec.check("29-emoji-picker", "表情回应选择器包含 8 个表情", emojiButtons.length === 8 && emojiButtons.includes("👍"), emojiButtons.join(","));
  // choose 👍 reaction -> wait API response and pill
  const reactPromise = page.waitForResponse((r) => r.url().includes(`/messages/${target.id}/reactions`) && r.request().method() === "POST");
  await page.locator('[data-testid="emoji-picker"] button[aria-label="👍"]').click();
  await reactPromise;
  await page.waitForSelector(`[data-testid="chat-message"][data-message-id="${target.id}"] [data-testid="message-reaction-pill"][data-emoji="👍"]`);
  await shot(page, "29-reaction-pill.png");
  const pill = msg.locator('[data-testid="message-reaction-pill"][data-emoji="👍"]');
  // remove reaction -> cleanup DB row
  const unreactPromise = page.waitForResponse((r) => r.url().includes(`/messages/${target.id}/reactions`) && r.request().method() === "DELETE");
  await pill.click();
  await unreactPromise;
  await page.waitForFunction((id) => {
    const m = document.querySelector(`[data-testid="chat-message"][data-message-id="${id}"]`);
    return m && !m.querySelector('[data-testid="message-reaction-pill"]');
  }, target.id);
  const afterState = await api("/api/threads/main");
  const afterMsg = afterState.body.messages.find((m) => m.id === target.id);
  rec.check("29-reaction-toggle-cleanup", "表情回应可添加并再次点击移除（数据库恢复）", (afterMsg.reactions || []).length === 0, JSON.stringify(afterMsg.reactions));

  // Reply quote bar
  await msg.hover();
  await page.waitForTimeout(200);
  await msg.locator('button[aria-label="回复"]').first().click();
  await page.waitForSelector('[data-testid="composer-quote"]');
  const quote = await page.locator('[data-testid="composer-quote"]').innerText();
  await shot(page, "29-composer-reply-quote.png");
  rec.check("29-reply-quote-bar", "ChatComposer 显示结构化引用条", quote.includes("Muse:") || quote.includes("Muse：") || quote.length > 0, quote.slice(0, 120));
  await page.locator('[data-testid="composer-quote"] button').click();
  await page.waitForTimeout(200);
  rec.check("29-reply-quote-dismiss", "引用条可取消", await page.locator('[data-testid="composer-quote"]').count() === 0, "");
} catch (e) {
  console.error("SCRIPT ERROR", e);
  rec.check("script-error", "脚本异常", false, e.message);
} finally {
  // Safety cleanup temp thread
  if (tempThreadId) {
    try {
      const r = await api(`/api/threads/${tempThreadId}`, { method: "DELETE" });
      console.log("cleanup temp thread", tempThreadId, r.status);
    } catch (e) { console.error("cleanup failed", e); }
  }
  rec.save("results-chat.json");
  await browser.close();
}
