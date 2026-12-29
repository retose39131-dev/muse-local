# Visual Parity Audit

Verifies Muse Local desktop (`1440×710`), dark mode, and mobile (`390×844`) surfaces against `.scratch/muse-live-audit/MUSE_LIVE_AUDIT_SPEC.md` and `.scratch/muse-live-audit/screenshots/`.

## Sub-features

- `parity.tokens`: Light body `#fcfcfc`, Dark body `#111112`, zero untracked raw hex literals outside exact rawHexAllowlist caps.
- `parity.responsive`: Mobile `390×844` has `<= 1px` horizontal overflow and bottom navigation never overlaps the chat composer.
- `parity.docked_chat`: Feed / Ideas / Goals "讨论" opens a 378px docked chat pane (`position: static`, flex sibling) with `正在回复 Muse` reply context, structured quote title, ignore button, main content reflow, and `<= 1px` restore; report checks `parity.dock_feed`, `parity.dock_ideas`, `parity.dock_goals` and `computedStyles.surfaces.dock_*`.
- `docked_discussion.ignore_quote` (`feature.docked_discussion_ignore_quote`): clicking `忽略引用` in the live Feed dock removes `dock-reply-context` while `chat-dock-pane` stays open at 378px and its composer textarea remains enabled/editable.
- `document_editor.fullscreen` (`feature.document_editor_fullscreen`): opening `/?file=HEARTBEAT.md` renders the 60px `document-editor-header`, `document-toggle-side-chat` (`aria-label="打开并排聊天"`) opens a 378px static `chat-dock-pane` quoting `HEARTBEAT.md`, the editor stays mounted, toggling closes the pane, and `document-more-menu` exposes `document-menu-source` / `save` / `download`. The `EditorToolbar` exposes blockquote, inline code, code block and horizontal rule actions (`document-toolbar-quote`, `document-toolbar-code`, `document-toolbar-codeBlock`, `document-toolbar-hr`), and `DocumentEditor` handles `⌘S`/`Ctrl+S` save plus selection quoting.
- `document_editor.selection_discuss` (`feature.document_editor_selection_discuss`): selecting real text inside `[data-testid="document-editor-content"]` surfaces `[data-testid="document-selection-discuss"]` (`与 Muse 讨论选中内容`); clicking it opens the 378px docked discussion with `HEARTBEAT.md` and the selected excerpt in the quote banner, and the first sent turn carries the quoted context.
- `document_editor.outline` (`feature.document_editor_outline_navigation`): `document-toggle-outline` (`文档大纲`) opens `document-outline-popover` listing H1–H3 `document-outline-item` entries (levels `1,2,3,2`) while excluding fenced code lines (`# fake-code-comment`, `## fake nested comment`); selecting `Verification` closes the popover, focuses the matching `h2` (`tabindex="-1"`) and scrolls it into view inside `main-scroll`, with zero page/console errors.
- `document_editor.word_stats` and `locale.english_parity` (`feature.english_locale_zero_cjk_leak`): the fullscreen `HEARTBEAT.md` DocumentEditor renders `document-word-stats` in English with zero CJK leakage in chrome labels/buttons/headings; switching `muse.locale` to `en` also verifies Main Chat, System Files Library, and Sentinel chrome (`Main Chat`, `System Files`, `Sentinel`, `Audit log`, `Saved`) before restoring `zh-CN`, with screenshot `28-english-locale-parity.png`.
- `parity.shadcn`: Overlays, menus, dialogs, tooltips, and switches use accessible Radix primitives configured via `packages/web/components.json` without manual overlay z-index.

## How to get to it (user POV)

- Switch across Main Chat, Feed, Ideas, Goals, Library, DocumentEditor, Right Status Drawer, Task Detail, and Settings in both Light and Dark themes and resize to `390×844`.
- In Feed, Ideas, or Goals click `讨论`, confirm the 378px left dock pane opens and the main content shifts right, then click `忽略引用` and confirm the pane stays open with a usable composer; closing restores the layout.
- In Library/System Files open `HEARTBEAT.md` (or deep link `/?file=HEARTBEAT.md`) to verify the 60px fullscreen editor header, `打开并排聊天` toggle producing a 378px side chat quote, the more-actions menu, toolbar block formatting, and selecting a passage to click `与 Muse 讨论选中内容`.

## Driving it with verify-muse and browser mode

Preconditions: `pnpm build` succeeded.

- Run `pnpm run check:guardrails` -> zero ratchet, event-contract, UI isolation, raw-hex, or shadcn violations.
- Run `pnpm test:browser` -> all `@vitest/browser-playwright` tests pass.
- Run `pnpm run verify:muse` -> inspect `parity.main_chat_desktop`, `parity.right_drawer_geometry`, `parity.dock_feed/ideas/goals`, `feature.docked_discussion_ignore_quote`, `feature.document_editor_fullscreen`, `feature.document_editor_selection_discuss`, `feature.document_editor_outline_navigation`, `feature.sentinel_security_audit_filter`, `feature.sentinel_policy_simulator`, `feature.bilingual_audit_and_relative_time`, `feature.sentinel_audit_replay_and_export`, `feature.custom_provider_header_preservation`, `feature.mcp_vault_secret_preservation`, `feature.sentinel_approval_history_filter_and_run_jump`, `feature.webhook_vault_header_preservation_and_test`, `feature.vault_standin_token_lifecycle`, `feature.search_vault_key_preservation_and_clear`, `feature.website_credentials_and_passthrough_lifecycle`, `feature.english_locale_zero_cjk_leak`, `parity.mobile_no_horizontal_overflow`, and `parity.dark_mode_surface` in the 41-check `report.json`; compare `.cache/verify-muse/<runId>/screenshots/` against `.scratch/muse-live-audit/screenshots/` and inspect `16-docked-ignore-quote.png`, `17-document-editor-fullscreen.png`, `18-document-editor-side-chat.png`, `19-document-editor-more-menu.png`, `21-document-editor-selection-discuss.png`, `26-document-editor-outline.png`, `27-sentinel-security-filter.png`, `28-english-locale-parity.png`, `29-sentinel-policy-simulator.png`, `30-bilingual-sentinel-english.png`, `31-sentinel-audit-replay-export.png`, `32-custom-provider-headers-preserved.png`, `33-mcp-secret-preservation.png`, `34-sentinel-approval-history-filter.png`, `35-webhook-header-preservation.png`, `36-vault-standin-token.png`, `37-search-vault-key-preservation.png`, `38-website-credentials-lifecycle.png`, and `39-passthrough-domain-toggle.png`.

## Gotchas

- Keep `±1px` tolerance on modal width/height and dock restore checks in Chromium to prevent sub-pixel rounding flakes (TODO F5).
- Always run live browser visual checks on the local machine before declaring visual parity done per `AGENTS.md`.
- The dark-mode surface check toggles `html.dark`; `verify-muse` reloads before the Sentinel audit drive so the modal screenshot stays on the light theme.
- The docked side-chat width animation (`muse-dock-width-in`, 320ms) means live probes and browser tests must wait for `getBoundingClientRect().width === 378` instead of sampling immediately after click.
- Selection probes must dispatch DOM `selectionchange` / `mouseup` after creating the `Range` so `document-selection-discuss` surfaces, and the docked discussion quote banner normalizes whitespace and truncates its visible snippet to 160 characters while the full excerpt is sent in the first turn.
- `feature.document_editor_outline_navigation` writes its fixture Markdown through `PUT /api/system-files/content`, restores the original `HEARTBEAT.md` content in `finally`, and waits for the selected heading to enter the `main-scroll` viewport after selecting it because the editor scrolls inside `main-scroll` (`scrollIntoView({ behavior: "smooth" })`), not `window`.
- `feature.english_locale_zero_cjk_leak` temporarily switches `muse.locale` to `en` and back to `zh-CN`; its CJK scan checks visible chrome labels/buttons/headings/options across Main Chat, System Files Library, DocumentEditor, and Sentinel while excluding fixture/user content roots (chat messages, side-chat titles, approvals, audit entries, document body/about metadata, and command-palette results). Screenshot `28-english-locale-parity.png` captures the clean English System Files Library surface.
