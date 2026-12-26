# Main Chat and Right Status Drawer

Verifies first-run Owner setup, Main Chat layout, Right Status Drawer flex sibling geometry, identity card navigation, and ⌘K global search localization.

## Sub-features

- `auth.setup`: First-time Owner password initialization reaches Main Chat.
- `chat.geometry`: Main Chat renders cleanly at `1440×710` without horizontal overflow and with centered `768px` composer (`32px` radius, glass blur).
- `drawer.reflow`: Opening the Right Status Drawer renders a 360px flex sibling column (`position: static`) rather than obscuring content; header is 302px, avatar 128px, tabs equal width with sliding indicator.
- `identity.cards`: SOUL / MEMORY identity cards are square gradient surfaces; clicking SOUL opens the full-screen `SOUL.md` document editor.
- `cmdk.zh`: Opening ⌘K displays `主聊天` for the Main Chat thread rather than raw English `Main Chat`.

## How to get to it (user POV)

- Navigate to the local Control Plane URL, initialize Owner password, interact directly with the Main Chat composer, click the top floating Muse avatar to toggle the Right Status Drawer, open the identity tab to view SOUL/MEMORY cards, and press `⌘K` (or `Ctrl+K`) to open global search.

## Driving it with verify-muse

Preconditions: `pnpm build` has completed cleanly and Chromium is available in Playwright cache or system path.

- Run full automated baseline probe: `pnpm run verify:muse` -> exits 0 and writes `.cache/verify-muse/<runId>/report.json`.
- Inspect `doctor.health_and_fresh_auth`, `parity.main_chat_desktop`, `parity.right_drawer_geometry`, `parity.identity_card_to_editor`, and `feature.cmdk_zh_main_chat` in `report.json` -> all `pass: true`.
- Inspect `screenshots/02-main-chat-light.png`, `03-right-drawer-light.png`, `04-command-palette.png`, `06-main-chat-dark.png`, `10-drawer-identity.png`, and `11-soul-editor.png`.

## Gotchas

- `verify-muse` runs the browser context with `locale: "zh-CN"`; `feature.cmdk_zh_main_chat` asserts the localized title and the absence of raw English `Main Chat`.
- On Linux headless runners, `Meta+k` may not map to Cmd; the harness falls back to `Control+k`.
