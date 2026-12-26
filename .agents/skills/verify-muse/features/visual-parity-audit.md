# Visual Parity Audit

Verifies Muse Local desktop (`1440×710`), dark mode, and mobile (`390×844`) surfaces against `.scratch/muse-live-audit/MUSE_LIVE_AUDIT_SPEC.md` and `.scratch/muse-live-audit/screenshots/`.

## Sub-features

- `parity.tokens`: Light body `#fcfcfc`, Dark body `#111112`, zero untracked raw hex literals outside exact rawHexAllowlist caps.
- `parity.responsive`: Mobile `390×844` has `<= 1px` horizontal overflow and bottom navigation never overlaps the chat composer.
- `parity.docked_chat`: Feed / Ideas / Goals "讨论" opens a 378px docked chat pane (`position: static`, flex sibling) with `正在回复 Muse` reply context, structured quote title, ignore button, main content reflow, and `<= 1px` restore; report checks `parity.dock_feed`, `parity.dock_ideas`, `parity.dock_goals` and `computedStyles.surfaces.dock_*`.
- `parity.shadcn`: Overlays, menus, dialogs, tooltips, and switches use accessible Radix primitives configured via `packages/web/components.json` without manual overlay z-index.

## How to get to it (user POV)

- Switch across Main Chat, Feed, Ideas, Goals, Library, DocumentEditor, Right Status Drawer, Task Detail, and Settings in both Light and Dark themes and resize to `390×844`.
- In Feed, Ideas, or Goals click `讨论`, confirm the 378px left dock pane opens and the main content shifts right, then click `忽略引用` and confirm layout restores.

## Driving it with verify-muse and browser mode

Preconditions: `pnpm build` succeeded.

- Run `pnpm run check:guardrails` -> zero ratchet, event-contract, UI isolation, raw-hex, or shadcn violations.
- Run `pnpm test:browser` -> all `@vitest/browser-playwright` tests pass.
- Run `pnpm run verify:muse` -> inspect `parity.main_chat_desktop`, `parity.right_drawer_geometry`, `parity.dock_feed/ideas/goals`, `parity.mobile_no_horizontal_overflow`, and `parity.dark_mode_surface`; compare `.cache/verify-muse/<runId>/screenshots/` against `.scratch/muse-live-audit/screenshots/`.

## Gotchas

- Keep `±1px` tolerance on modal width/height and dock restore checks in Chromium to prevent sub-pixel rounding flakes (TODO F5).
- Always run live browser visual checks on the local machine before declaring visual parity done per `AGENTS.md`.
- The dark-mode surface check toggles `html.dark`; `verify-muse` reloads before the Sentinel audit drive so the modal screenshot stays on the light theme.
