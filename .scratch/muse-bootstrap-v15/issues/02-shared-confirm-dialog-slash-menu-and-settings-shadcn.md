# Ticket #02: Shared ConfirmDialog Upgrade, SlashCommandMenu Hover-Flake Fix & SettingsPanels shadcn/ui Cleanup

**Status:** resolved
**Blocked by:** 01
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

1. `packages/web/src/components/ui/confirm-dialog.tsx` lacks `aria-busy`, `<Spinner data-icon="inline-start" />`, optional `confirmIcon` / `confirmDisabled`, and `busy` dismissal blocking, which forced `SystemFileDeleteDialog` (`packages/web/src/components/system-files/system-file-dialogs.tsx`) to re-implement the entire confirmation modal from scratch.
2. `packages/web/src/components/common/slash-command-menu.tsx` triggers `onHover(index)` on raw `onMouseEnter`, which intermittently fires in real Chromium when the stationary cursor already overlaps a menu item the instant the slash popup renders—causing real UX highlight jumps and flaky browser tests (`ticket04-slash-commands.browser.test.tsx`).
3. `packages/web/src/components/settings/settings-panels.tsx` still contains raw `<button>` and `<input>` elements (`settings-open-browser`, `standin-label-input`, `standin-hosts-input`, `standin-scope-input`, `standin-name-input`, `standin-submit`, `standin-delete`) and renders `vault-notice` without `t(notice.text)`.

## Scope & Implementation Plan

1. **Upgrade Shared `<ConfirmDialog>` & Reuse in `SystemFileDeleteDialog`**:
   - Update `packages/web/src/components/ui/confirm-dialog.tsx`:
     - Block `ModalDialog` `onClose` while `busy === true`;
     - Add optional `confirmIcon?: ReactNode` and `confirmDisabled?: boolean`;
     - Set `aria-busy={busy}` on the confirm `<Button>`, disable when `busy || confirmDisabled`, and render `<Spinner data-icon="inline-start" />` while `busy` (or `confirmIcon` when idle).
   - Refactor `SystemFileDeleteDialog` in `packages/web/src/components/system-files/system-file-dialogs.tsx` to compose `<ConfirmDialog>` directly while keeping identical `data-testid`s (`system-file-delete-dialog`, `system-file-delete-cancel`, `system-file-delete-confirm`), core-file guard (`confirmDisabled={target.isCore}`), `aria-busy`, `<Spinner>`, and `Trash2` icon.
2. **Eliminate `SlashCommandMenu` Resting-Pointer Hover Flake**:
   - Update `packages/web/src/components/common/slash-command-menu.tsx`:
     - Track a `pointerMovedRef` that resets to `false` whenever `open` transitions to `false` or opens fresh;
     - Flip `pointerMovedRef.current = true` only on real pointer motion (`onPointerMove` / `onMouseMove` with non-zero movement or distinct coordinates from initial open) and invoke `onHover?.(index)` on `onPointerMove` / `onMouseEnter` only after genuine pointer movement (while preserving normal interactive hover selection when the Owner actually moves the mouse across options).
3. **Migrate `SettingsPanels` to `shadcn/ui` Primitives**:
   - In `packages/web/src/components/settings/settings-panels.tsx` (staying `<= 427` lines, preserving all `data-testid`s and behaviors):
     - Replace raw `<button data-testid="settings-open-browser">` with `<Button type="button" size="sm" ...>`;
     - Replace the 4 raw `<input>` controls in `standin-token-form` with `<FieldGroup columns={2}>` + `<FormField>` + `<Input>` (`standin-label-input`, `standin-hosts-input`, `standin-scope-input`, `standin-name-input`);
     - Replace raw `<button data-testid="standin-submit">` with `<Button type="submit" size="sm" aria-busy={busy} disabled={busy}>` + `<Spinner data-icon="inline-start" />` / `<Plus data-icon="inline-start" />`;
     - Replace raw `<button data-testid="standin-delete">` with `<Button type="button" variant="ghost-destructive" size="icon-sm" aria-label={t("Delete")}>`;
     - Localize `vault-notice` via `{t(notice.text)}` and add any missing Simplified Chinese keys to `packages/web/src/lib/i18n-zh-extra.ts`.

## Acceptance Criteria

- [x] `ConfirmDialog` supports `aria-busy`, `<Spinner data-icon="inline-start" />`, `confirmIcon`, `confirmDisabled`, and blocks dismissal while `busy`; `SystemFileDeleteDialog` composes `<ConfirmDialog>` directly with all existing tests passing.
- [x] `SlashCommandMenu` ignores synthetic/resting-pointer `mouseEnter` right after opening and still updates active item immediately upon real pointer movement across items.
- [x] `BrowserSettingsPanel` and `VaultSettingsPanel` in `settings-panels.tsx` render zero raw `<button>`/`<input>` elements, localize `vault-notice`, stay `<= 427` lines, and preserve every `data-testid`.
- [x] Add `packages/web/test/ticket02-v15-confirm-slash-and-settings-shadcn.browser.test.tsx` (`@vitest/browser-playwright`) testing upgraded `ConfirmDialog` (busy spinner + Escape block + `confirmDisabled`), `SlashCommandMenu` (no resting-pointer steal on open + normal hover after pointer move), and `VaultSettingsPanel`/`BrowserSettingsPanel` `shadcn/ui` form/delete interactions.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-28T19:18:22.029Z] Integrated at e40a676 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
