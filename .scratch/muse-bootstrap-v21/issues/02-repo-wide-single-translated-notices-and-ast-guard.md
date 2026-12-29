# Ticket #02: Repo-Wide Double-Translated Notice Elimination (11 Components) & TSX AST Guardrail

**Status:** resolved
**Blocked by:** 01
**Spec:** `.scratch/muse-bootstrap-v21/spec.md`
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md

## Scope & Requirements

1. **Eliminate Every Remaining `{t(notice.text)}` / `{t(notice?.text)}` Double-Translation Across All 11 Web Components**:
   - Inspect each of the 11 remaining component files and their paired hooks/containers:
     1. `packages/web/src/components/connectors/mcp-connector-panel.tsx` (`use-mcp-connectors.ts`)
     2. `packages/web/src/components/settings/permissions/permissions-detail-page.tsx` (`use-permissions-settings.ts` / `use-passthrough-domains.ts`)
     3. `packages/web/src/components/settings/permissions/permissions-overview.tsx` (`use-permissions-settings.ts`)
     4. `packages/web/src/components/settings/secure-credential-storage.tsx` (`use-website-credentials.ts`)
     5. `packages/web/src/components/views/connectors-view.tsx` (`use-connectors.ts`)
     6. `packages/web/src/components/views/memory-settings-panel.tsx` (`use-memory-settings.ts`)
     7. `packages/web/src/components/views/memory-view.tsx` (`use-memory.ts`)
     8. `packages/web/src/components/views/routines-view.tsx` (`use-routines.ts`)
     9. `packages/web/src/components/views/sandbox-reset-panel.tsx` (`use-sandbox-reset.ts`)
     10. `packages/web/src/components/views/sentinel-view.tsx` (`use-sentinel.ts`)
     11. `packages/web/src/components/views/usage-view.tsx` (`use-usage.ts`)
   - Ensure every hook translates every success and error `notice.text` **exactly once** at the hook boundary (using `t(...)` for static/interpolated keys and `errorMessage(error)` which calls `translateError` for thrown errors, and verifying every key is present in `i18n-zh-base.ts` / `i18n-zh-extra.ts` so `i18n-coverage.test.ts` stays 100% green).
   - Update all 11 components to render `{notice.text}` directly (e.g. `{notice?.text ?? t("Unable to load usage overview.")}` in `usage-view.tsx`), keeping every ratcheted file strictly within its ceiling in `scripts/loop/ratchet-limits.json` (and do not break `[isolation]` or `[shadcn-button-icon]`).
2. **Repo-Wide TypeScript TSX AST Guardrail (`[no-double-translated-notice]`)**:
   - Add `scanDoubleTranslatedNotices()` in `scripts/loop/check-guardrails.mjs` using TypeScript TSX AST parsing across all `packages/web/src/components/**/*.tsx` (excluding tests), flagging any call `t(notice.text)`, `t(notice?.text)`, `tr(notice.text)`, or `tr(notice?.text)` (including arbitrary `<x>Notice.text` property accesses passed to `t`/`tr`), backed by a built-in 6-fixture self-test (catching `t(notice.text)`, `t(notice?.text)`, `tr(antiNoiseNotice.text)`, ignoring comments, strings, and valid `{notice.text}` / `t("Literal key")`).
   - Document `[no-double-translated-notice]` in `.agents/skills/muse-bootstrap-loop/SKILL.md` (`[guard-doc-sync]`).
3. **TDD Unit & `@vitest/browser-playwright` Bilingual Regression Tests**:
   - Add unit tests verifying hook-boundary single translation in both `zh-CN` and `en` across updated hooks (especially interpolated success messages and dynamic API errors so no untranslated English leaks in `zh-CN` and no key lookup corruption occurs).
   - Add `@vitest/browser-playwright` tests proving updated panels render single-translated notices cleanly in both `zh-CN` and `en` (using accurate `@muse/shared` DTO shapes — zero Mock Drift).

## Acceptance Criteria

- [x] Zero `{t(notice.text)}` / `{t(notice?.text)}` calls remain anywhere under `packages/web/src/components/**/*.tsx`.
- [x] Every hook backing the 11 updated components translates all success and error notices once at the hook boundary, and `i18n-coverage.test.ts` passes with zero missing Chinese keys.
- [x] `[no-double-translated-notice]` TSX AST guardrail (with 6-fixture built-in self-test) passes and is documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] All existing ratchet ceilings remain satisfied, and `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T15:49:20.648Z] Integrated at 5370e7c via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
