# Ticket #01: Transactional Assistant Avatar Updates & Remaining Sensitive API `Cache-Control: no-store` Coverage

**Status:** resolved
**Blocked by:** None
**Spec:** `.scratch/muse-bootstrap-v22/spec.md`
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Transactional Write-Before-Delete Assistant Avatar Updates (`packages/control-plane/src/assistant/assistant-avatar.ts` & `packages/control-plane/src/assistant/service.ts`)**:
   - Currently `resolveAssistantAvatarUpdate()` calls `removeAvatarFile(dataDir, current.avatarFile)` *before* writing the new avatar file and *before* `AssistantService.updateProfile()` executes the SQLite `UPDATE`. Any disk write error or SQLite failure destroys the existing avatar while the DB row still points to the deleted filename.
   - Refactor `assistant-avatar.ts` to expose a clean transactional seam (e.g. `prepareAssistantAvatarUpdate()` + `applyTransactionalAvatarUpdate()` + `removeAvatarFile()`):
     - For `avatarDataUrl !== undefined`: decode & validate first, generate a unique filename, write the new avatar file *without* deleting `current.avatarFile`, run the DB commit callback, and only delete `current.avatarFile` (best-effort, guarded so `obsoleteFile !== fields.avatarFile`) *after* the DB commit succeeds. If the DB commit throws, roll back by deleting the newly written file and rethrow so the previous avatar file and DB pointer stay completely intact.
     - For `avatarPreset !== undefined`: validate preset first, run the DB commit callback first, and delete `current.avatarFile` only *after* the DB commit succeeds. If DB commit throws, leave `current.avatarFile` untouched.
   - Keep `packages/control-plane/src/assistant/service.ts <= 179` lines (exact existing ratchet limit).
2. **Close Remaining Sensitive Route `Cache-Control: no-store` Gaps (Including Error Paths)**:
   - Register shared `registerNoStorePaths()` from `packages/control-plane/src/http/no-store.ts` *before* matching route handlers in:
     - `packages/control-plane/src/http/routes/data-controls-routes.ts`: `["/api/data/*"]` (keep existing `GET /api/data/export` explicit `c.header("Cache-Control", "no-store")` and `Content-Disposition: attachment` so `[data-export-security]` stays green);
     - `packages/control-plane/src/http/routes/usage-routes.ts`: `["/api/usage/*", "/api/runs/:runId/budget/relax"]`;
     - `packages/control-plane/src/http/routes/system-routes.ts`: `["/api/system/*"]`;
     - `packages/control-plane/src/http/routes/assistant-settings-routes.ts`: expand `registerNoStorePaths(app, ...)` from `["/api/assistant/avatar"]` to `["/api/settings/assistant", "/api/assistant/*"]` (keep existing `GET /api/assistant/avatar` explicit `404` `no-store` and `buildSafeDownloadHeaders()` so `[attachment-avatar-and-api-no-store]` stays green);
     - `packages/control-plane/src/http/routes/owner-settings-routes.ts`: expand `registerNoStorePaths(app, ...)` to `["/api/settings/search", "/api/settings/search/*", "/api/settings/owner", "/api/heartbeat/settings"]`;
     - `packages/control-plane/src/http/routes/sandbox-file-routes.ts`: `["/api/sandbox/*", "/api/system-files", "/api/system-files/*"]`;
     - `packages/control-plane/src/http/routes/sandbox-routes.ts` (keep `<= 173` lines): `["/api/browser/*"]`, and route `GET /api/browser/thumbnail` `200` headers through `buildSafeDownloadHeaders()` (`nosniff`, `sandbox; default-src 'none'`, `no-store`, forced `attachment` for active MIME) while preserving `"x-browser-url": thumbnail.url`.
3. **Structural Guardrail & TDD Tests**:
   - Encode `[avatar-atomicity-and-remaining-no-store]` in `scripts/loop/check-guardrails.mjs`:
     - Verify `assistant-avatar.ts` writes the new avatar file before removing any obsolete avatar file and cleans up the newly created file when the DB commit throws, and verify `assistant/service.ts` invokes the transactional seam inside `updateProfile()`;
     - Verify via AST `checkSharedNoStoreRegistration()` that all 7 route files above register `registerNoStorePaths()` for the required path patterns before their routes, and verify `sandbox-routes.ts` wires `GET /api/browser/thumbnail` through `buildSafeDownloadHeaders()`.
   - Document `[avatar-atomicity-and-remaining-no-store]` in `.agents/skills/muse-bootstrap-loop/SKILL.md` so `[guard-doc-sync]` passes.
   - Write TDD unit/HTTP integration tests in `packages/control-plane/test/ticket01-v22-avatar-atomicity-and-no-store.test.ts` proving:
     - Replacing an existing custom avatar when DB update throws rolls back the new file on disk and keeps the original avatar file readable via `assistant.getAvatar()`;
     - Switching from custom avatar to preset when DB update throws keeps the original avatar file intact;
     - Successful replacement writes new avatar, updates DB, and deletes the old file (zero orphaned files);
     - All 7 route groups emit `Cache-Control: no-store` on both `200` responses and `400`/`404`/`503` error responses, and `GET /api/browser/thumbnail` returns `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, `Cache-Control: no-store`, and `x-browser-url`.

## Acceptance Criteria

- [x] `assistant-avatar.ts` + `assistant/service.ts` perform transactional write-before-delete avatar updates with rollback cleanup on DB failure and post-commit obsolete deletion (`assistant/service.ts <= 179` lines).
- [x] All 7 remaining sensitive route files register shared `registerNoStorePaths()` before matching handlers, and `GET /api/browser/thumbnail` uses `buildSafeDownloadHeaders()` while preserving `x-browser-url` (`sandbox-routes.ts <= 173` lines).
- [x] `[avatar-atomicity-and-remaining-no-store]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] New TDD tests in `packages/control-plane/test/ticket01-v22-avatar-atomicity-and-no-store.test.ts` pass, plus full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.

## Resolution
- [2026-12-29T19:12:32.166Z] Integrated at 39db3ab via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
