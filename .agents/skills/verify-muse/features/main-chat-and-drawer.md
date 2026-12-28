# Main Chat and Right Status Drawer

Verifies first-run Owner setup, Main Chat layout, Right Status Drawer flex sibling geometry, identity card navigation, and ⌘K global search localization.

## Sub-features

- `auth.setup`: First-time Owner password initialization reaches Main Chat.
- `chat.geometry`: Main Chat renders cleanly at `1440×710` without horizontal overflow and with centered `768px` composer (`32px` radius, glass blur).
- `drawer.reflow`: Opening the Right Status Drawer renders a 360px flex sibling column (`position: static`) rather than obscuring content; header is 302px, avatar 128px, tabs equal width with sliding indicator.
- `identity.cards`: SOUL / MEMORY identity cards are square gradient surfaces; clicking SOUL opens the full-screen `SOUL.md` document editor.
- `drawer.tabs_a11y` (`feature.drawer_tabs_a11y`): all four Assistant drawer `assistant-tab-0..3` Radix triggers have `aria-controls` pointing to existing `role="tabpanel"` elements (`aria-labelledby` matches the trigger), and clicking each tab shows exactly one visible panel with the matching `assistant-activities-panel` / `assistant-sentinel-panel` / `assistant-identity-panel` / `assistant-email-panel` content.
- `cmdk.zh`: Opening ⌘K displays `主聊天` for the Main Chat thread rather than raw English `Main Chat`.
- `drawer.email_detail` (`feature.drawer_email_detail_view`): the Email tab renders `email-inbox-disconnected` with refresh/settings controls when Gmail is disconnected; with seeded inbox and full message-detail responses it opens `email-inbox-detail` showing sender, time, subject, the full sanitized body (`email-detail-body`), the redaction notice (`email-detail-redacted-notice`), Back (`email-detail-back`), Discuss (`email-detail-discuss`) and Draft reply (`email-detail-draft-reply`), returns to the list on Back, and proves Discuss and Draft reply prompts carry the full sanitized body text.
- `drawer.calendar_agenda` (`feature.drawer_calendar_agenda_view`): Tab 3 keeps the Email/Inbox view as the default and switches to Calendar through the top `SegmentedControl` (`drawer-tools-tab-calendar`), renders `calendar-agenda-disconnected` with its Connect CTA when disconnected, then with intercepted `**/api/connectors/calendar/events*` shows agenda items, opens `calendar-agenda-detail` with `calendar-detail-description`, `calendar-detail-redacted-notice`, attendees and location, returns to the list via `calendar-detail-back`, and proves `calendar-detail-discuss` and `calendar-detail-prepare` dispatch their prompts to `/api/threads/main/messages`.
- `document.outline` (`feature.document_editor_outline_navigation`): fullscreen `/?file=HEARTBEAT.md` exposes `document-toggle-outline` (`aria-label="文档大纲"`); clicking it opens `document-outline-popover` containing `document-outline-item` entries for H1–H3 headings only (fenced code lines such as `# fake-code-comment` are excluded), and selecting `Verification` closes the popover, focuses the matching `h2` heading (`tabindex="-1"`) and scrolls it into view inside `main-scroll`.
- `document.word_stats` (`feature.english_locale_zero_cjk_leak`): fullscreen `HEARTBEAT.md` renders `document-word-stats` (`{words} words · {characters} chars · {minutes} min read` in English) beside `document-save-status` (`Saved`), while the real `en` locale switch from `muse.locale` verifies English chrome across Main Chat (`Main Chat`), System Files Library (`System files`; command-palette group `System Files`), DocumentEditor, and Sentinel (`Sentinel`, `Audit log`) with zero leaked CJK template strings, then restores `zh-CN` and records `evidence.englishLocaleParity`.

## How to get to it (user POV)

- Navigate to the local Control Plane URL, initialize Owner password, interact directly with the Main Chat composer, click the top floating Muse avatar to toggle the Right Status Drawer, open the identity tab to view SOUL/MEMORY cards, and press `⌘K` (or `Ctrl+K`) to open global search.

## Driving it with verify-muse

Preconditions: `pnpm build` has completed cleanly and Chromium is available in Playwright cache or system path.

- Run full automated baseline probe: `pnpm run verify:muse` -> exits 0 and writes `.cache/verify-muse/<runId>/report.json`.
- Inspect `doctor.health_and_fresh_auth`, `parity.main_chat_desktop`, `parity.right_drawer_geometry`, `parity.identity_card_to_editor`, `feature.cmdk_zh_main_chat`, `feature.drawer_tabs_a11y`, `feature.drawer_email_detail_view`, `feature.drawer_calendar_agenda_view`, `feature.document_editor_outline_navigation`, and `feature.english_locale_zero_cjk_leak` in the 31-check `report.json` -> all `pass: true`.
- Inspect `screenshots/02-main-chat-light.png`, `03-right-drawer-light.png`, `04-command-palette.png`, `06-main-chat-dark.png`, `10-drawer-identity.png`, `11-soul-editor.png`, `15-drawer-tabs-a11y.png`, `22-drawer-email-detail.png`, `24-drawer-calendar-agenda.png`, `26-document-editor-outline.png`, `27-sentinel-security-filter.png`, and `28-english-locale-parity.png`.

## Gotchas

- `verify-muse` runs the browser context with `locale: "zh-CN"` by default; `feature.cmdk_zh_main_chat` asserts the localized title and the absence of raw English `Main Chat`.
- `feature.english_locale_zero_cjk_leak` temporarily sets `muse.locale = "en"`, reloads, and asserts `document.documentElement.lang === "en"` before restoring `zh-CN` and asserting `document.documentElement.lang === "zh-CN"`; its CJK scan excludes user/fixture content roots (chat messages, side-chat titles, approval cards, audit entries, document body/about metadata, and command-palette result rows) while checking headings, buttons, labels, options and `view-title`/`document-word-stats`/`document-save-status`.
- On Linux headless runners, `Meta+k` may not map to Cmd; the harness falls back to `Control+k`.
- `feature.drawer_tabs_a11y` also asserts `runtime.no_page_errors` stays 0 pageErrors / 0 consoleErrors after all four tab switches; never drop the `consoleErrors.length === 0` gate.
- `feature.drawer_email_detail_view` intercepts `**/api/connectors/gmail/inbox*` and `**/api/connectors/gmail/messages/*` via Playwright route interception only after proving the real disconnected Gmail empty state, and always unroutes in cleanup; its full-body message detail response sets `redacted: true` with a `redactionNotice`, and clicks of Discuss and Draft reply must produce 201 `/api/threads/main/messages` responses whose prompts include the full sanitized body text (including the `[已由 Sentinel 隐藏]` marker).
- `feature.drawer_calendar_agenda_view` proves the real disconnected Calendar state before routing `**/api/connectors/calendar/events*`, seeds one `redacted: true` event with a `redactionNotice` plus one clean event, and always unroutes in cleanup; Discuss closes the drawer and dispatches to main chat, so the probe reopens Tab 3 and reopens the event detail before clicking Prepare agenda. Both prompts must stay in Chinese (`讨论` / `准备会议议程`) with the event summary, description, location and attendees.
- `feature.document_editor_outline_navigation` writes its Markdown fixture through `PUT /api/system-files/content` for `HEARTBEAT.md` before deep-linking to `/?file=HEARTBEAT.md`, restores the previous `HEARTBEAT.md` content in `finally`, and waits until the selected `h2` heading is scrolled into the `main-scroll` viewport after clicking `Verification` because `scrollIntoView({ behavior: "smooth" })` is asynchronous and scrolls `main-scroll` rather than `window`.
