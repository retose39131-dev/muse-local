# Ticket #04: Web Three-Module Settings Deep Decomposition & shadcn/ui Alignment (v15 Ratchet Targets)

**Status:** resolved
**Blocked by:** 03
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

Three Web settings modules onboarded in v14 Retro exceed 425 lines and combine unrelated sub-panels and forms:
1. `packages/web/src/components/settings/custom-providers-panel.tsx` (464 lines, target `<= 250`)
2. `packages/web/src/components/settings/info-panels.tsx` (431 lines, target `<= 200`)
3. `packages/web/src/components/settings/settings-panels.tsx` (427 lines, target `<= 180`)

## Scope & Implementation Plan

1. **`packages/web/src/components/settings/custom-providers-panel.tsx`** (`464 -> <= 250` lines):
   - Extract cohesive presentational components under `packages/web/src/components/settings/`:
     - `custom-provider-form.tsx` (Create/Edit custom provider form, saved Vault headers notice, `custom-provider-clear-headers` `<Checkbox>`, `aria-busy`, `<Spinner>`);
     - `custom-provider-list-card.tsx` (Configured custom provider cards with test/edit/delete actions and masked header badges).
   - Keep `CustomProvidersPanel` as the clean orchestrating view composing them, preserving all props and `data-testid`s.
   - Update `[provider-header-preservation]` in `scripts/loop/check-guardrails.mjs` to inspect `custom-provider-form.tsx` (comment-stripped) AND verify `custom-providers-panel.tsx` imports and renders `CustomProviderForm` (never weakening the guard!).
2. **`packages/web/src/components/settings/info-panels.tsx`** (`431 -> <= 200` lines):
   - Extract cohesive presentational panels under `packages/web/src/components/settings/`:
     - `devices-wallet-panels.tsx` (`DevicesPanel`, `WalletPanel`, and device/session formatting helpers);
     - `help-legal-panels.tsx` (`HelpPanel`, `LegalPanel`, `InfoModal`);
   - Clean up any raw `<button>` controls in the extracted panels into `shadcn/ui` `<Button>` primitives while preserving every `data-testid` and visual layout.
   - Re-export `DevicesPanel`, `WalletPanel`, `HelpPanel`, `LegalPanel` cleanly from `info-panels.tsx` so zero callers break.
3. **`packages/web/src/components/settings/settings-panels.tsx`** (`427 -> <= 180` lines):
   - Extract cohesive panels under `packages/web/src/components/settings/`:
     - `browser-settings-panel.tsx` (`BrowserSettingsPanel`);
     - `vault-settings-panel.tsx` (`VaultSettingsPanel`, including the `shadcn/ui` Stand-in Token form and stored credentials list from Ticket #02);
   - Re-export `BrowserSettingsPanel`, `VaultSettingsPanel`, and `NotificationsRoutinesPanel` from `settings-panels.tsx` with zero broken imports.
4. **Strict Isolation, i18n, Ratchet & Tests**:
   - Preserve strict `[isolation]` (zero `api.*`/`fetch` inside extracted components; hooks stay in container/hook layer) and zero-CJK `[i18n-keys]`.
   - Tighten `maxLines` (and `targetLines`) in `scripts/loop/ratchet-limits.json` to exact `countLines()` for all 3 targets.
   - Add `packages/web/test/ticket04-v15-web-settings-modules.test.ts` (unit tests for extracted pure helpers + acyclic Web settings import graph) and `packages/web/test/ticket04-v15-web-settings-modules.browser.test.tsx` (`@vitest/browser-playwright` tests covering `CustomProvidersPanel` create/edit/clear-headers/delete, `DevicesPanel`/`WalletPanel`/`HelpPanel`/`LegalPanel`, and `BrowserSettingsPanel`/`VaultSettingsPanel`).

## Acceptance Criteria

- [x] All 3 targets meet their line budgets (`custom-providers-panel.tsx <= 250`, `info-panels.tsx <= 200`, `settings-panels.tsx <= 180`) with exact tightened `scripts/loop/ratchet-limits.json` ceilings.
- [x] Zero removed public exports, zero circular imports, zero `[isolation]` violations, and zero `[i18n-keys]` violations.
- [x] `[provider-header-preservation]` remains strictly enforced against `custom-provider-form.tsx` + `custom-providers-panel.tsx`.
- [x] Unit + `@vitest/browser-playwright` tests in `ticket04-v15-web-settings-modules*.test.*` pass cleanly.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-28T20:21:17.893Z] Integrated at df6af6b via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
