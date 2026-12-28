# Ticket #04: Web Three-Module Deep Decomposition & i18n Catalog Split (v13 Ratchet Targets)

**Status:** resolved
**Blocked by:** 03
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

`scripts/loop/ratchet-limits.json` tracks 3 onboarded Web v13 targets (`ownerTicket: "13"`, 461–464 lines each):
1. `packages/web/src/hooks/use-task-detail.ts` (464 -> target <= 340)
2. `packages/web/src/hooks/use-assistant-drawer.ts` (462 -> target <= 340)
3. `packages/web/src/lib/i18n.tsx` (461 -> target <= 340)

Extracting pure step/timeline parsers, Gmail drawer state management, and the inline base Chinese translation dictionary completes all 8 v13 ratchet targets with clean seams and zero regressions.

## Implementation Scope

1. **Decompose `packages/web/src/hooks/use-task-detail.ts` (target `<= 320` lines)**
   - Extract pure step/timeline parsing & merge helpers (`TimelineItem`, `parseModelDetail`, `parseBrowserSnapshot`, `enrichStep`, `mergeStepDetail`, `mergeSteps`, `upsertSubagent`) into `packages/web/src/lib/task-detail-parser.ts` (re-exporting `TimelineItem` from `use-task-detail.ts` for compatibility).
   - Keep `useTaskDetail` focused on loading, SSE live updates, unmount/race guards, and selection state with identical return contract.
2. **Decompose `packages/web/src/hooks/use-assistant-drawer.ts` (target `<= 320` lines)**
   - Extract the Gmail inbox/detail loading, caching, race protection, and Discuss/Draft-Reply prompt composition logic into a focused sibling hook `packages/web/src/hooks/use-drawer-email.ts` (or cohesive drawer activity/email sub-hooks), keeping `useAssistantDrawer` clean, unmount-safe, and 100% compatible with `AssistantDrawerOptions` and its return type.
3. **Decompose `packages/web/src/lib/i18n.tsx` (target `<= 200` lines)**
   - Move the ~340-line inline base Chinese dictionary object out of `packages/web/src/lib/i18n.tsx` into `packages/web/src/lib/i18n-zh-base.ts`, leaving `i18n.tsx` as a concise, crystal-clear i18n runtime (`Locale`, `translateText`, `tr`, `getLocale`, `setCurrentLocale`, `LocaleProvider`, `useI18n`, `useT`, `localeCode`, `translateError`).
   - Update `packages/web/test/i18n-coverage.test.ts` (line ~750 `TRANSLATION_CATALOG_FILES` / dictionary file list) and `scripts/loop/check-guardrails.mjs` (if `[i18n-keys]` skips catalog files) to recognize `packages/web/src/lib/i18n-zh-base.ts` alongside `i18n-zh-extra.ts` so AST coverage and zero-CJK key guards remain 100% strict!
4. **Tighten Ratchet Limits (`scripts/loop/ratchet-limits.json`)**
   - Update `maxLines` to exact current `countLines()` values for all 3 decomposed Web files, each strictly at or below its `targetLines` (`340`, `340`, `340`).
5. **Tests (TDD Red -> Green)**
   - Add `packages/web/test/ticket04-v13-web-modules.test.ts` testing `task-detail-parser.ts` (`parseModelDetail`, `parseBrowserSnapshot`, `enrichStep`, `mergeSteps`, `upsertSubagent`) and verifying `i18n-zh-base.ts` + `i18n.tsx` parity across `en` and `zh-CN` (`translateText`, `translateError`, `localeCode`, variable interpolation).
   - Add `packages/web/test/ticket04-v13-web-modules.browser.test.tsx` (`@vitest/browser-playwright`) exercising `useDrawerEmail` / `useAssistantDrawer` Gmail inbox loading, detail cache + redaction notice, Discuss/Draft-Reply callbacks, and unmount race safety.

## Acceptance Criteria

- [x] All 3 target Web modules are decomposed with zero breaking export removals and meet exact targets: `use-task-detail.ts <= 340`, `use-assistant-drawer.ts <= 340`, `i18n.tsx <= 340`.
- [x] `i18n-coverage.test.ts` and `[i18n-keys]` cover `i18n-zh-base.ts` cleanly with zero weakened checks.
- [x] `scripts/loop/ratchet-limits.json` `maxLines` entries for all 3 files are tightened and `pnpm run check:guardrails` passes cleanly.
- [x] New unit tests and `@vitest/browser-playwright` browser tests pass alongside all Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`).

## Resolution
- [2026-12-28T12:09:13.247Z] Integrated at 45d4cd6 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
