# Visual Parity Audit

Verifies Muse Local desktop (`1440×710`), dark mode, and mobile (`390×844`) surfaces against `.scratch/muse-live-audit/MUSE_LIVE_AUDIT_SPEC.md` and `.scratch/muse-live-audit/screenshots/`.

## Sub-features

- `parity.tokens`: Light body `#fcfcfc`, Dark body `#111112`, zero untracked raw hex literals outside allowed token files.
- `parity.responsive`: Mobile `390×844` has `<= 1px` horizontal overflow and bottom navigation never overlaps the chat composer.
- `parity.docked_chat`: Feed / Ideas / Goals "讨论" opens a 378px docked chat pane with quote bar that reflows the main content column.
- `parity.shadcn`: Overlays, menus, dialogs, tooltips, and switches use accessible Radix primitives configured via `packages/web/components.json`.

## How to get to it (user POV)

- Switch across Main Chat, Feed, Ideas, Goals, Library, DocumentEditor, Right Status Drawer, Task Detail, and Settings in both Light and Dark themes and resize to `390×844`.

## Driving it with verify-muse and browser mode

Preconditions: `pnpm build` succeeded.

- Run `pnpm run check:guardrails` -> zero `shadcn` or UI isolation violations.
- Run `pnpm test:browser` -> all `@vitest/browser-playwright` tests pass.
- Run `pnpm run verify:muse` -> compare `.cache/verify-muse/<runId>/screenshots/` against `.scratch/muse-live-audit/screenshots/`.

## Gotchas

- Keep `±1px` tolerance on modal width/height checks in Chromium to prevent sub-pixel rounding flakes (TODO F5).
- Always run live browser visual checks on the local machine before declaring visual parity done per `AGENTS.md`.
