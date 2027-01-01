# Ticket #02: Web Three-Module Component Reuse & Decoupling Decomposition (Library Toolbar, Setting Row & Command Palette Builders)

**Status:** resolved
**Blocked by:** 01
**Spec:** `.scratch/muse-bootstrap-v30/spec.md`
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Deeply decompose the 3 Web v30 targets** enforcing `AGENTS.md` reusable component extraction, strict UI/business logic separation (`[isolation]`), `shadcn/ui` composition, `[web-lib-never-imports-components]`, and zero circular ESM imports (`[esm-no-cycles]`):
   - `packages/web/src/components/library/library-toolbar.tsx` (`404 -> <= 220` lines):
     - Extract pure React-free catalog metadata and deterministic sorting (`LIBRARY_SECTIONS`, `LibraryViewMode`, `LibrarySortMode`, `SORT_OPTIONS`, `sortArtifacts`) into `packages/web/src/lib/library-sort.ts` (zero React or `components/` imports — strictly compliant with `[web-lib-never-imports-components]`).
     - Extract reusable presentational `LibrarySelectionHeader` (and `LibrarySelectionHeaderProps`) into `packages/web/src/components/library/library-selection-header.tsx` composing `shadcn/ui` `<Button>` and `<Spinner data-icon="inline-start" />`.
     - Keep `LibraryToolbar`, `emptyIconForFilter`, and re-exports of every existing symbol in `library-toolbar.tsx` for 100% backward compatibility.
   - `packages/web/src/components/common/setting-row.tsx` (`385 -> <= 220` lines):
     - Keep core layout/row primitives (`SettingRow`, `SettingRowProps`, `SettingsGroup`, `SettingsGroupProps`) in `setting-row.tsx` and extract reusable form-control & subpage primitives (`SettingsSelectOption`, `SettingsSelectRow`, `SettingsSelectRowProps`, `SettingsToggleRow`, `SettingsToggleRowProps`, `SettingsSubpageHeader`, `SettingsSubpageHeaderProps`) into `packages/web/src/components/common/settings-controls.tsx`, re-exporting them from `setting-row.tsx`.
     - Both modules must remain pure presentational (`props`-only, zero `hooks/`, `lib/api`, `components/views/`, or `components/settings/` runtime imports, composing `shadcn/ui` `FieldLabel`, `Select`, `Switch`, `Separator`, and `IconButton`).
   - `packages/web/src/lib/command-palette-builders.ts` (`404 -> <= 220` lines):
     - Extract palette result types, scoring/ranking, thread title resolution, recency sorting, and server-search thread merging (`PaletteResultKind`, `PaletteResult`, `PaletteResultGroup`, `CommandPaletteActions`, `BuildCommandPaletteResultsInput`, `resolveCommandPaletteThreadTitle`, `sortVisibleThreads`, `buildThreadPaletteResult`, `mergeSearchThreads`, `rankMatches`) into `packages/web/src/lib/command-palette-ranking.ts` (zero `components/` imports).
     - Keep `matchCommandPaletteDomains` and re-exports of every existing exported type/function in `command-palette-builders.ts`.
2. **TDD Seam Tests (Unit + `@vitest/browser-playwright`) & Ratchet Tightening**:
   - Add zero-`as` unit tests in `packages/web/test/ticket02-v30-web-decomposition.test.tsx` (strictly type-clean under `[web-test-typecheck]`) covering `sortArtifacts` (all sort modes and tie-breaking), `LIBRARY_SECTIONS`, and `matchCommandPaletteDomains`/`resolveCommandPaletteThreadTitle`/`sortVisibleThreads` ranking and server-search merge seams.
   - Add zero-`as` real-browser component tests in `packages/web/test/ticket02-v30-web-decomposition.browser.test.tsx` (`@vitest/browser-playwright`, strictly type-clean under `[web-test-typecheck]`) verifying `LibraryToolbar` sort/view menu interactions, `LibrarySelectionHeader` selection/delete controls, and `SettingRow`/`SettingsGroup`/`SettingsSelectRow`/`SettingsToggleRow`/`SettingsSubpageHeader` interactions.
   - Tighten `maxLines` and `targetLines` for all 3 targets in `scripts/loop/ratchet-limits.json` to exact new line counts.

## Acceptance Criteria

- [x] `library-toolbar.tsx <= 220`, `setting-row.tsx <= 220`, and `command-palette-builders.ts <= 220` lines with zero removed exports.
- [x] `[esm-no-cycles]`, `[workspace-package-boundary]`, `[isolation]`, `[web-lib-never-imports-components]`, `[shadcn-button-icon]`, and `[web-test-typecheck]` all pass cleanly.
- [x] Both `packages/web/test/ticket02-v30-web-decomposition.test.tsx` and `packages/web/test/ticket02-v30-web-decomposition.browser.test.tsx` pass alongside full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.
- [x] `scripts/loop/ratchet-limits.json` ceilings for all 3 targets are tightened to exact line counts.

## Resolution
- [2027-01-01T01:44:05.221Z] Integrated at ffa42fc via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
