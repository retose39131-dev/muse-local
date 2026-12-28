# Ticket #04: Web Four-Module Deep Decomposition & shadcn/ui Alignment (v12 Ratchet Targets)

**Status:** resolved
**Blocked by:** 03
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

`scripts/loop/ratchet-limits.json` tracks 4 onboarded Web v12 targets (`ownerTicket: "12"`, 468–490 lines each):
1. `packages/web/src/hooks/use-model-providers.ts` (490 -> target <= 340)
2. `packages/web/src/components/settings/permissions/permissions-detail-pages.tsx` (489 -> target <= 340)
3. `packages/web/src/components/views/goals-view.tsx` (477 -> target <= 320)
4. `packages/web/src/hooks/use-routines.ts` (468 -> target <= 320)

Decomposing these four modules into pure draft/form helpers, focused sub-hooks, and clean `shadcn/ui` presentational components completes the entire 8-file v12 ratchet wave while strictly enforcing `AGENTS.md` UI/business isolation and zero-CJK `[i18n-keys]`.

## Implementation Scope

1. **Decompose `packages/web/src/hooks/use-model-providers.ts` (target `<= 335` lines)**
   - Extract pure draft, header JSON parsing, route serialization, and validation helpers into `packages/web/src/lib/model-providers-draft.ts`.
   - Extract custom provider CRUD/test mutation logic into a focused sibling hook (e.g. `packages/web/src/hooks/use-custom-model-providers.ts`) if helpful so `useModelProviders()` remains concise while returning the exact same `ModelProvidersController` contract with zero breaking changes.
2. **Decompose `packages/web/src/components/settings/permissions/permissions-detail-pages.tsx` (target `<= 240` lines)**
   - Split the 5 inline sub-pages (`ConnectorsDetail`, `WebsitesDetail`, `SpacesDetail`, `RoutinesDetail`, `DirectNetworkDetail`) into cohesive presentational component files under `packages/web/src/components/settings/permissions/` (keeping `PermissionsDetailView`, `PermissionsDetailData`, and `PermissionsDetailCallbacks` exported from `permissions-detail-pages.tsx`).
   - Align extracted cards, badges, empty states, and buttons with `shadcn/ui` primitives (`<Card variant="glass">`, `<Badge>`, `<Button>`, `<EmptyState>`, `<Spinner />`) with zero direct `api.*` calls, zero `space-y-*`, and proper accessible labels.
3. **Decompose `packages/web/src/components/views/goals-view.tsx` (target `<= 310` lines)**
   - Extract pure Goal category metadata, check-in formatting, dialog label builders, and menu item builders into `packages/web/src/components/goals/goal-view-meta.ts` (or `goal-sections.tsx` / `goal-row-list.tsx` presentational sub-components) while keeping all data/API mutations in `useGoals()` and preserving `GoalsView`'s props, test IDs, docked discussion, and all 7 Goal categories (per `TODO.md` F4 — do NOT drop categories).
   - Ensure reactive `locale` is passed through to date formatting and zero Chinese translation keys exist.
4. **Decompose `packages/web/src/hooks/use-routines.ts` (target `<= 315` lines)**
   - Extract pure Routine form/schedule draft normalization, cron preset helpers, and submission payload builders into `packages/web/src/lib/routine-draft.ts` (and optional focused run-history helper hook if needed), keeping `useRoutines()` exported contract 100% compatible.
5. **Tighten Ratchet Limits (`scripts/loop/ratchet-limits.json`)**
   - Update `maxLines` to exact current `countLines()` values for all 4 decomposed Web files, each at or below its `targetLines` ceiling (`340`, `340`, `320`, `320`).
6. **Tests (TDD Red -> Green)**
   - Add `packages/web/test/ticket04-v12-web-drafts.test.ts` testing extracted pure draft/helper modules (`model-providers-draft.ts`, `routine-draft.ts`, and goal meta/formatting helpers) across edge cases (malformed headers JSON, route defaults, routine schedule serialization, bilingual check-in formatting).
   - Add `packages/web/test/ticket04-v12-web-modules.browser.test.tsx` (`@vitest/browser-playwright`) verifying `PermissionsDetailView` (connectors/websites/spaces/routines/direct-network subpages + callbacks) and `GoalsView` (tracking/long-term sections, 7 categories, quick-start dialog, context menu actions) under both `zh-CN` and `en` locales with zero UI/API coupling.

## Acceptance Criteria

- [x] All 4 target Web modules are decomposed with zero breaking export removals and meet exact line targets: `use-model-providers.ts <= 340`, `permissions-detail-pages.tsx <= 340`, `goals-view.tsx <= 320`, `use-routines.ts <= 320`.
- [x] All extracted Web components stay strictly presentational (zero `api.*`/`fetch` imports), follow `shadcn/ui` primitives, preserve all 7 Goal categories, and pass `[isolation]` and `[i18n-keys]`.
- [x] `scripts/loop/ratchet-limits.json` `maxLines` entries for the 4 files are tightened and `pnpm run check:guardrails` passes cleanly.
- [x] New unit tests and `@vitest/browser-playwright` browser tests pass alongside all Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`).

## Resolution
- [2026-12-28T08:51:03.421Z] Integrated at 15bef76 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
