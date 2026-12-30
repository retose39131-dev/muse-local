# Ticket #04: Web Four-Module Deep Decomposition & `shadcn/ui` Alignment (v24 Targets)

**Status:** resolved
**Blocked by:** 03
**Spec:** `.scratch/muse-bootstrap-v24/spec.md`
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

Decompose the 4 Web onboarded v24 ratchet targets into pure, reusable presentational components and focused hooks while reducing every target to `<= 260` lines (strictly enforcing `[isolation]`, `[shadcn-button-icon]`, `[shadcn-spinner]`, `[no-double-translated-notice]`, `[notifications-passkey-hygiene]`, `[auth-session-security]`, `[credentials-passthrough-hardening]`, `[html-to-markdown-and-paste-security]`, `[esm-no-cycles]`, and preserving every existing `data-testid` and exported symbol):

1. **`packages/web/src/components/views/passkey-settings-panel.tsx` (`308 -> <= 260` lines)**:
   - Extract the passkey credential row (rename inline editor + delete action + transport badge) into a pure presentational sibling component (e.g. `packages/web/src/components/settings/passkey-row.tsx`), keeping `PasskeySettingsPanel` exported and all guardrails (`[notifications-passkey-hygiene]`, `[credentials-passthrough-hardening]`) 100% green (update `scripts/loop/check-guardrails.mjs` and `.agents/skills/muse-bootstrap-loop/SKILL.md` if `passkey-rename-save` `<Spinner />`/`aria-busy` moves to `passkey-row.tsx`, asserting both composition and the sibling's busy hygiene).
2. **`packages/web/src/hooks/use-notification-webhooks.ts` (`308 -> <= 260` lines)**:
   - Extract pure/isolated webhook draft form state management (e.g. `packages/web/src/hooks/use-webhook-form-state.ts`) while keeping `NotificationNotice`, `UseNotificationWebhooksOptions`, and `useNotificationWebhooks` exported with identical behavior, `mountedRef`, `loadSeqRef`, `busyRef`, and `translateError()` localization.
3. **`packages/web/src/components/common/document-editor-header.tsx` (`306 -> <= 260` lines)**:
   - Extract the formatting toolbar or outline/action controls into a pure presentational sibling component (e.g. `packages/web/src/components/common/document-editor-toolbar.tsx`), keeping `DocumentEditorHeaderProps`, `DocumentEditorHeader`, all `data-testid`s (`document-word-stats`, `document-outline-item`, etc.), `shadcn/ui` `<Button>`/`<Spinner>`, and keyboard a11y intact.
4. **`packages/web/src/components/settings/devices-wallet-panels.tsx` (`305 -> <= 260` lines)**:
   - Split cleanly into dedicated pure presentational sibling files (e.g. `packages/web/src/components/settings/devices-panel.tsx` and/or `wallet-panel.tsx`, or extract session formatting + `SessionRow`) and re-export both `DevicesPanel` and `WalletPanel` from `devices-wallet-panels.tsx` so callers see zero breaking changes.
   - Keep `[auth-session-security]` 100% satisfied (if `sessions-revoke-others` moves into a sibling, update `scripts/loop/check-guardrails.mjs` and `.agents/skills/muse-bootstrap-loop/SKILL.md` to check both the re-export/composition and the sibling's `<Spinner data-icon="inline-start" />`, `aria-busy={revokingOthers}`, `<Skeleton />`, and `<EmptyState />`).
5. **Tighten Ratchet Limits & TDD Unit + Browser Tests**:
   - Update `scripts/loop/ratchet-limits.json` `maxLines` and `targetLines` for all 4 decomposed files to their exact new `countLines()` values (`<= 260`).
   - Add unit tests (`packages/web/test/ticket04-v24-web-modules.test.tsx`) and `@vitest/browser-playwright` tests (`packages/web/test/ticket04-v24-web-modules.browser.test.tsx`) — strictly type-clean under `[web-test-typecheck]` — verifying Passkey row rename/delete/busy states, `useNotificationWebhooks` create/edit/test/delete + localized error notices, `DocumentEditorHeader` formatting & outline interactions, and `DevicesPanel` / `WalletPanel` multi-session revocation & budget rendering.

## Acceptance Criteria

- [x] All 4 target files (`passkey-settings-panel.tsx`, `use-notification-webhooks.ts`, `document-editor-header.tsx`, `devices-wallet-panels.tsx`) are `<= 260` lines with zero removed public exports and tightened `scripts/loop/ratchet-limits.json` ceilings.
- [x] All extracted components are pure presentational (`[isolation]`), `shadcn/ui` compliant (`[shadcn-button-icon]`, `[shadcn-spinner]`, `[no-double-translated-notice]`), and zero circular ESM imports (`[esm-no-cycles]`).
- [x] Unit + `@vitest/browser-playwright` tests pass cleanly under `[web-test-typecheck]`, plus full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.

## Resolution
- [2026-12-30T03:43:57.667Z] Integrated at 41febdb via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
