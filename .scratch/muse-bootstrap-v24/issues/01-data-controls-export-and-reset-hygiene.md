# Ticket #01: Data Controls Export Feed URL Sanitization & Post-Reset Routine Rescheduling

**Status:** resolved
**Blocked by:** None
**Spec:** `.scratch/muse-bootstrap-v24/spec.md`
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Sanitize Legacy Persisted Feed URLs in `DataControlsService.exportFeed()` (`packages/control-plane/src/data-controls/service.ts`)**:
   - Currently `exportFeed()` reads `feed_posts` directly and emits `url: row.url` verbatim, bypassing `@muse/shared`'s `normalizeSafeFeedUrl()` applied by `FeedService.toDto()`. Any legacy persisted `javascript:`/`data:` URL in SQLite leaks straight into `GET /api/data/export`.
   - Import `normalizeSafeFeedUrl` from `@muse/shared` and emit `url: normalizeSafeFeedUrl(row.url)` inside `exportFeed()`.
2. **Clear In-Memory Routine Schedules After `DataControlsService.resetAll()` (`packages/control-plane/src/data-controls/service.ts`)**:
   - Currently `resetAll()` deletes all rows from `routines` in SQLite without calling `this.routines.rescheduleAll()`, leaving any previously armed routine schedule state unrefreshed until process restart.
   - Call `this.routines.rescheduleAll()` right after the SQLite deletion transaction completes in `resetAll()` (keeping `packages/control-plane/src/data-controls/service.ts <= 309` lines ahead of Wave 2 decomposition in Ticket #03).
3. **Structural Guardrail & TDD Tests**:
   - Encode `[data-controls-export-and-reset]` in `scripts/loop/check-guardrails.mjs`:
     - Verify `packages/control-plane/src/data-controls/service.ts` imports `normalizeSafeFeedUrl` from `@muse/shared` and calls `normalizeSafeFeedUrl(row.url)` inside `exportFeed()`;
     - Verify `resetAll()` invokes `this.routines.rescheduleAll()` after deleting `routines` inside `this.db.transaction(`.
   - Document `[data-controls-export-and-reset]` in `.agents/skills/muse-bootstrap-loop/SKILL.md` so `[guard-doc-sync]` passes.
   - Write TDD unit/HTTP integration tests in `packages/control-plane/test/ticket01-v24-data-controls-hygiene.test.ts` (strictly type-clean under `[control-plane-test-typecheck]`) proving:
     - Direct SQLite rows containing `javascript:alert(1)` and `data:text/html,<script>` are sanitized to `null` in both `dataControls.buildExport()` and `GET /api/data/export`, while valid `https://example.com/post` URLs are preserved;
     - `dataControls.resetAll()` invokes `routines.rescheduleAll()` after deleting all `routines` rows so zero routines remain scheduled.

## Acceptance Criteria

- [x] `DataControlsService.exportFeed()` sanitizes `row.url` via `normalizeSafeFeedUrl()` (`service.ts <= 309` lines).
- [x] `DataControlsService.resetAll()` calls `this.routines.rescheduleAll()` after the deletion transaction.
- [x] `[data-controls-export-and-reset]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `packages/control-plane/test/ticket01-v24-data-controls-hygiene.test.ts` passes cleanly under `[control-plane-test-typecheck]`, plus full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.

## Resolution
- [2026-12-30T02:05:46.813Z] Integrated at b275ed5 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
