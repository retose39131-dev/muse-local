# Ticket #04: Web Four-Module Deep Decomposition & GeneralSettingsPanel shadcn/ui Overhaul

**Status:** resolved
**Blocked by:** 03
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

Four onboarded v16 Web ratchet targets (`412–417` lines) mix multiple domains and include legacy non-`shadcn/ui` form controls:
1. `packages/web/src/components/settings/general-settings-panel.tsx` (`417` lines): combines Owner jump card, Usage & Budget dashboard/form (with 4 raw `<label><input>` fields and a raw `<button type="submit">`), Language toggle (raw `<button>` pair instead of `<SegmentedControl>`), Appearance controls, Owner Timezone, Search Settings, and Passkeys.
2. `packages/web/src/hooks/use-system-files.ts` (`415` lines): blends directory/file loading, editor content/save/revert state, and file/folder create/rename/delete mutations in one monolithic hook.
3. `packages/web/src/hooks/use-settings-panels.ts` (`412` lines): bundles three completely unrelated settings hooks (`useBrowserSettings`, `useVaultSettings`, `usePermissionsSettings`) into one file.
4. `packages/web/src/lib/markdown-editor.ts` (`412` lines): combines single-source `escapeHtml`, inline Markdown rendering, table parsing/rendering, block Markdown -> HTML rendering, and DOM HTML -> Markdown serialization in one module.

## Scope & Implementation Plan

Decompose all 4 Web v16 targets into cohesive, acyclic deep modules under strict `[isolation]`, `[i18n-keys]`, `[escape-html]`, and `shadcn/ui` rules:

1. **`packages/web/src/components/settings/general-settings-panel.tsx` (`417 → ≤240` lines)**:
   - Extract pure presentational subcomponents (zero `api.*` imports):
     - `packages/web/src/components/settings/usage-budget-card.tsx` (Usage progress, day/model/thread summaries, and the budget threshold form using `shadcn/ui` `<Card variant="grouped">`, `<FieldGroup columns={2}>`, `<FormField>`, `<Input>`, `<Button aria-busy={saving}>` with `<Spinner data-icon="inline-start" />` / `<Save data-icon="inline-start" />`, and `<AlertBanner>`);
     - `packages/web/src/components/settings/appearance-language-card.tsx` (Language selector upgraded to `<SegmentedControl>` preserving `settings-language-zh` / `settings-language-en` `data-testid`s and `aria-pressed` semantics, plus Appearance mode `<SegmentedControl>` and `<ColorSwatchPicker>`).
   - Upgrade the Owner account jump card in `general-settings-panel.tsx` to `<Card variant="grouped">` + `<Button variant="ghost">` (zero raw `<input>` / `<button>` / `<label>` left in `general-settings-panel.tsx`), preserving every existing `data-testid` (`settings-general-panel`, `usage-dashboard`, `usage-budget-today`, `usage-budget-month`, `usage-by-day-row`, `usage-by-model-row`, `usage-by-thread`, `usage-by-thread-row`, `usage-budget-form`, `budget-max-steps`, `budget-max-cost-run`, `budget-daily`, `budget-monthly`, `budget-save`, `usage-notice`, `settings-language-zh`, `settings-language-en`, `settings-theme-*`, `accent-*`).
2. **`packages/web/src/hooks/use-system-files.ts` (`415 → ≤260` lines)**:
   - Extract a cohesive sibling module (e.g. `packages/web/src/hooks/use-system-file-mutations.ts` or pure tree/path helpers + mutation hook) handling create/rename/delete/confirm workflows while keeping `sortEntries`, `DeleteSystemFileTarget`, `SystemFilesController`, and `useSystemFiles` exported identically from `use-system-files.ts` with `mountedRef` / stale-request safety intact.
3. **`packages/web/src/hooks/use-settings-panels.ts` (`412 → ≤120` lines)**:
   - Split cleanly into three dedicated domain hooks:
     - `packages/web/src/hooks/use-browser-settings.ts` (`useBrowserSettings`)
     - `packages/web/src/hooks/use-vault-settings.ts` (`useVaultSettings`)
     - `packages/web/src/hooks/use-permissions-settings.ts` (`usePermissionsSettings`, composing `usePassthroughDomains`)
   - Keep `packages/web/src/hooks/use-settings-panels.ts` as a thin barrel re-exporting all three hooks so zero existing callers break.
4. **`packages/web/src/lib/markdown-editor.ts` (`412 → ≤260` lines)**:
   - Extract cohesive sibling modules (e.g. `packages/web/src/lib/markdown-table.ts` for table parsing/rendering and `packages/web/src/lib/html-to-markdown.ts` for DOM-to-Markdown serialization) while **keeping the single canonical `export function escapeHtml` definition in `packages/web/src/lib/markdown-editor.ts`** (`[escape-html]`) and re-exporting all existing public symbols (`escapeHtml`, `sanitizeMarkdownUrl`, `markdownToHtml`, `htmlToMarkdown`, etc.) with zero circular ESM imports.
5. **Ratchet & Tests**:
   - Tighten `maxLines` and `targetLines` for all 4 Web v16 modules in `scripts/loop/ratchet-limits.json` to exact post-decomposition `countLines()` values (`general-settings-panel.tsx <= 240`, `use-system-files.ts <= 260`, `use-settings-panels.ts <= 120`, `markdown-editor.ts <= 260`).
   - Add pure unit tests (`packages/web/test/ticket04-v16-web-modules.test.ts`, including Markdown round-trip/table/XSS/escapeHtml tests + ESM acyclic import check) and `@vitest/browser-playwright` tests (`packages/web/test/ticket04-v16-web-modules.browser.test.tsx`, verifying `GeneralSettingsPanel` `shadcn/ui` budget form/language switch/usage rows in `en` and `zh-CN` with zero CJK leaks in `en`, plus split settings hooks and `useSystemFiles`).

## Acceptance Criteria

- [x] All 4 Web v16 targets drop cleanly to their budgets (`general-settings-panel.tsx <= 240`, `use-system-files.ts <= 260`, `use-settings-panels.ts <= 120`, `markdown-editor.ts <= 260`) with exact ceilings tightened in `scripts/loop/ratchet-limits.json`.
- [x] `GeneralSettingsPanel` and its extracted cards render zero raw `<input>` / `<button>` / `<label>` elements, preserve all existing `data-testid`s, and satisfy `[isolation]`, `[i18n-keys]`, and `shadcn/ui` rules.
- [x] `escapeHtml` remains uniquely defined in `packages/web/src/lib/markdown-editor.ts` (`[escape-html]`), with zero breaking export removals and zero circular ESM imports across all extracted modules.
- [x] Unit tests (`packages/web/test/ticket04-v16-web-modules.test.ts`) and browser tests (`packages/web/test/ticket04-v16-web-modules.browser.test.tsx`) pass cleanly.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-28T23:41:44.109Z] Integrated at 0a42f7f via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
