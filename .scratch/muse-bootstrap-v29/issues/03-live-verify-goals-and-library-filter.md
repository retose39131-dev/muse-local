# Ticket #03: Live Verification Expansion to 70 Checks (Goals Subgoals/Progress & Library Filter Live UI)

**Status:** resolved
**Blocked by:** 02
**Spec:** `.scratch/muse-bootstrap-v29/spec.md`
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Add Check 70 (`feature.goals_subgoals_progress_and_library_filter_live`) to `scripts/verify-muse.mjs`**:
   - Create a disposable Goal with 2 subgoals and a dated progress entry via authenticated Goals APIs (asserting `Cache-Control: no-store` on create/list/subgoal/progress responses);
   - Navigate to the live Goals view (`/?view=goals` or rail navigation) verifying the Goal card renders cleanly with its progress percentage and subgoal indicators, and capture screenshot `screenshots/66-goals-subgoals-and-library-filter.png`;
   - Navigate to the live Library view and verify switching filter controls (e.g. `library-filter-documents` and back to All) works cleanly with zero page/console errors;
   - Clean up the disposable Goal in `finally` (`DELETE /api/goals/:id` returning `204`, verified gone) and record `evidence.goalsSubgoalsAndLibraryFilter` in `report.json` with `pageErrors === 0 && consoleErrors === 0`.
2. **Guardrail & Bidirectional Skill Doc Synchronization**:
   - Encode `[verify-goals-subgoals-and-library-filter]` in `scripts/loop/check-guardrails.mjs` verifying `scripts/verify-muse.mjs` defines `feature.goals_subgoals_progress_and_library_filter_live`, records `evidence.goalsSubgoalsAndLibraryFilter`, asserts `no-store` and `library-filter-documents`, and captures `66-goals-subgoals-and-library-filter.png`.
   - Synchronize `.agents/skills/verify-muse/SKILL.md`, `.agents/skills/verify-muse/features/*.md`, and `.agents/skills/muse-bootstrap-loop/SKILL.md` so `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]` all pass with 70 live checks documented accurately.

## Acceptance Criteria

- [x] `scripts/verify-muse.mjs` implements Check 70 (`feature.goals_subgoals_progress_and_library_filter_live`), records `evidence.goalsSubgoalsAndLibraryFilter`, captures `screenshots/66-goals-subgoals-and-library-filter.png`, and cleans up the disposable Goal in `finally`.
- [x] `[verify-goals-subgoals-and-library-filter]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `.agents/skills/verify-muse/SKILL.md` and `.agents/skills/muse-bootstrap-loop/SKILL.md` pass `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]`.
- [x] Full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability` pass cleanly.

## Resolution
- [2026-12-31T23:26:59.383Z] Integrated at 3e34394 via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
