# Main Chat and Right Status Drawer

Verifies first-run Owner setup, Main Chat layout, Right Status Drawer flex sibling geometry, and ⌘K global search localization.

## Sub-features

- `auth.setup`: First-time Owner password initialization reaches Main Chat.
- `chat.geometry`: Main Chat renders cleanly at `1440×710` without horizontal overflow and with centered composer.
- `drawer.reflow`: Opening the Right Status Drawer renders a ~360px flex sibling column rather than obscuring content.
- `cmdk.zh`: Opening ⌘K displays `主聊天` for the Main Chat thread rather than raw English `Main Chat`.

## How to get to it (user POV)

- Navigate to the local Control Plane URL, initialize Owner password, interact directly with the Main Chat composer, click the top floating Muse avatar to toggle the Right Status Drawer, and press `⌘K` (or `Ctrl+K`) to open global search.

## Driving it with verify-muse

Preconditions: `pnpm build` has completed cleanly and Chromium is available in Playwright cache or system path.

- Run full automated baseline probe: `pnpm run verify:muse` -> exits 0 and writes `.cache/verify-muse/<runId>/report.json`.
- Inspect `doctor.health_and_fresh_auth`, `parity.main_chat_desktop`, `parity.right_drawer_geometry`, and `feature.cmdk_zh_main_chat` in `report.json` -> all `pass: true`.
- Inspect `screenshots/02-main-chat-light.png`, `03-right-drawer-light.png`, `04-command-palette.png`, and `06-main-chat-dark.png`.

## Gotchas

- Before Ticket #01 lands, `feature.cmdk_zh_main_chat` intentionally fails on the raw English `Main Chat` string (TODO F2); treat that failure as a real product defect, never weaken the check.
- On Linux headless runners, `Meta+k` may not map to Cmd; the harness falls back to `Control+k`.
