# Ticket #05: Live Verification Expansion to 43 Checks (Data Controls Export/Import & Heartbeat/Timezone Persistence)

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

`scripts/verify-muse.mjs` currently proves 41 live checks (`01`–`39` screenshots), but has no live end-to-end coverage for:
1. Settings -> Data Controls: secret-free `GET /api/data/export` (`Cache-Control: no-store`, `Content-Disposition: attachment`) and live Markdown Memory import via `data-memory-import-form` with clean deletion of the imported fixture;
2. Owner Timezone (`owner-timezone-card`) and Heartbeat (`heartbeat-settings-card`) end-to-end settings persistence, pause (`nextCheckAt === null`), resume (`nextCheckAt` recomputed), and clean restoration.

## Scope & Implementation Plan

1. **Check 42 — `feature.data_controls_export_and_memory_import` (`scripts/verify-muse.mjs`)**:
   - Open Settings -> Data Controls (`settings-data-panel`), verify `data-privacy-card`, `data-memory-card`, `data-export-card`, and `data-reset-card` render cleanly.
   - Fetch authenticated `GET /api/data/export`, asserting HTTP 200, `cache-control` includes `no-store`, `content-disposition` includes `attachment` and `muse-export.json`, JSON bundle includes `schemaVersion: 1`, `threads`, `memories`, `settings`, and **zero plaintext secrets** (neither Vault secrets nor Owner passphrase appear anywhere in the raw export text).
   - Click `data-memory-import-open`, enter a unique Markdown memory fixture in `data-memory-import-text`, submit `data-memory-import-submit`, assert `POST /api/memories/import` HTTP 200 (`imported >= 1`), `data-controls-notice` visible, and the imported memory exists in `GET /api/memories`; capture `screenshots/40-data-controls-export-import.png`.
   - In `finally`, delete the temporary imported memory via `DELETE /api/memories/:id`, assert `remainingTempCount === 0`, and close Settings cleanly.
2. **Check 43 — `feature.heartbeat_and_owner_timezone_persistence` (`scripts/verify-muse.mjs`)**:
   - Snapshot initial `GET /api/settings/owner` and `GET /api/heartbeat/settings`.
   - Open Settings -> General, change `owner-timezone-select` to a different valid IANA timezone (e.g. `Asia/Tokyo` if not already set, else `Europe/London`), click `owner-timezone-save`, assert `PUT /api/settings/owner` HTTP 200, `owner-timezone-notice` visible, and `GET /api/settings/owner` returns the updated timezone.
   - Navigate to Notifications tab (where `heartbeat-settings-card` lives), update `heartbeat-interval-input` to `45`, click `heartbeat-save`, assert `PUT /api/heartbeat/settings` HTTP 200 (`intervalMinutes: 45`, `enabled: true`, non-null `nextCheckAt`), capture `screenshots/41-heartbeat-and-timezone-settings.png`; toggle `heartbeat-enabled-toggle` off and click `heartbeat-save`, assert `enabled: false` and `nextCheckAt === null`, confirmed by `GET /api/heartbeat/settings`.
   - In `finally`, restore the exact initial Owner timezone and Heartbeat settings via `PUT /api/settings/owner` and `PUT /api/heartbeat/settings`, confirm restoration via `GET`, and close Settings cleanly.
   - Gate both checks on `pageErrors.length === 0 && consoleErrors.length === 0`.
3. **Structural Guardrails & Current-State Verification Docs**:
   - Encode `[verify-data-controls]` and `[verify-heartbeat-timezone]` in `scripts/loop/check-guardrails.mjs` asserting `verify-muse.mjs` retains both check IDs, screenshots `40`–`41`, and key selectors.
   - Update `.agents/skills/verify-muse/SKILL.md`, `.agents/skills/verify-muse/features/README.md`, `.agents/skills/verify-muse/features/security-and-sentinel.md`, `.agents/skills/verify-muse/features/visual-parity-audit.md`, and `.agents/skills/muse-bootstrap-loop/SKILL.md` in crisp current-state style (43 checks, screenshots `01`–`41`, zero ticket-changelog phrasing per `[docs-current-state]`).

## Acceptance Criteria

- [x] `scripts/verify-muse.mjs` runs **43 checks** and saves screenshots `01`–`41`, including `feature.data_controls_export_and_memory_import` (`40-data-controls-export-import.png`) and `feature.heartbeat_and_owner_timezone_persistence` (`41-heartbeat-and-timezone-settings.png`), with zero leaks and zero stray fixtures.
- [x] `[verify-data-controls]` and `[verify-heartbeat-timezone]` are encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `.agents/skills/verify-muse/` docs reflect all 43 checks and screenshots `01`–`41` cleanly (`[docs-current-state]`, `[guard-doc-sync]`).
- [x] Live `pnpm --filter @muse/shared build && pnpm build && pnpm run verify:muse` passes **43/43** with `pageErrors = 0`, `consoleErrors = 0`.
- [x] `pnpm typecheck && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T03:20:50.943Z] Integrated at aa5822d via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
