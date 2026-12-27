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

## How to get to it (user POV)

- Navigate to the local Control Plane URL, initialize Owner password, interact directly with the Main Chat composer, click the top floating Muse avatar to toggle the Right Status Drawer, open the identity tab to view SOUL/MEMORY cards, and press `⌘K` (or `Ctrl+K`) to open global search.

## Driving it with verify-muse

Preconditions: `pnpm build` has completed cleanly and Chromium is available in Playwright cache or system path.

- Run full automated baseline probe: `pnpm run verify:muse` -> exits 0 and writes `.cache/verify-muse/<runId>/report.json`.
- Inspect `doctor.health_and_fresh_auth`, `parity.main_chat_desktop`, `parity.right_drawer_geometry`, `parity.identity_card_to_editor`, `feature.cmdk_zh_main_chat`, `feature.drawer_tabs_a11y`, and `feature.drawer_email_detail_view` in `report.json` -> all `pass: true`.
- Inspect `screenshots/02-main-chat-light.png`, `03-right-drawer-light.png`, `04-command-palette.png`, `06-main-chat-dark.png`, `10-drawer-identity.png`, `11-soul-editor.png`, `15-drawer-tabs-a11y.png`, and `22-drawer-email-detail.png`.

## Gotchas

- `verify-muse` runs the browser context with `locale: "zh-CN"`; `feature.cmdk_zh_main_chat` asserts the localized title and the absence of raw English `Main Chat`.
- On Linux headless runners, `Meta+k` may not map to Cmd; the harness falls back to `Control+k`.
- `feature.drawer_tabs_a11y` also asserts `runtime.no_page_errors` stays 0 pageErrors / 0 consoleErrors after all four tab switches; never drop the `consoleErrors.length === 0` gate.
- `feature.drawer_email_detail_view` intercepts `**/api/connectors/gmail/inbox*` and `**/api/connectors/gmail/messages/*` via Playwright route interception only after proving the real disconnected Gmail empty state, and always unroutes in cleanup; its full-body message detail response sets `redacted: true` with a `redactionNotice`, and clicks of Discuss and Draft reply must produce 201 `/api/threads/main/messages` responses whose prompts include the full sanitized body text (including the `[已由 Sentinel 隐藏]` marker).
