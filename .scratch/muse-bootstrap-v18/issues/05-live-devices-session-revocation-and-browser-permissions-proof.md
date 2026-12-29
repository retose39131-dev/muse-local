# Ticket #05: Live Verification Expansion to 45 Checks (Devices Multi-Session Revocation & Browser Permissions/Cookies Proof)

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

The live verification suite (`scripts/verify-muse.mjs`, currently 43 checks / 41 screenshots) does not yet prove two real Owner security & privacy surfaces introduced/hardened in Wave 1:
1. Multi-device Owner session visibility, `Cache-Control: no-store` on `/api/auth/sessions`, single-session revocation, and `"Sign out other devices"` bulk revocation (`DELETE /api/auth/sessions`) with live HTTP 401 enforcement against revoked session cookies.
2. Live Browser permission matrix editing/persistence across reloads and the cookie-cleanup confirmation bar flow in Settings -> Browser.

## Scope & Implementation Plan

1. **Expand `scripts/verify-muse.mjs` to 45 Checks & 43 Screenshots**:
   - **Check 44 — `feature.devices_multi_session_revocation`** (`screenshots/42-devices-multi-session-revoke.png`):
     - Use independent Node `fetch` calls to `POST /api/auth/login` with distinct `User-Agent` headers to create two extra real Owner sessions (`sessionB`, `sessionC`) and verify both initially return HTTP `200` on `GET /api/auth/me` (with `Cache-Control: no-store`).
     - Open Settings -> Devices (`settings-devices-panel`), verify authenticated `GET /api/auth/sessions` returns `Cache-Control: no-store` and 3 active sessions, and verify the DOM renders 3 `session-row` elements (1 `data-current="true"`, 2 `data-current="false"`) plus visible `sessions-revoke-others`; capture `screenshots/42-devices-multi-session-revoke.png`.
     - Click `session-revoke` on one non-current row, verify `DELETE /api/auth/sessions/:id` returns `204`, that session disappears from UI, and using its cookie against `GET /api/auth/me` immediately returns HTTP `401`.
     - Click `sessions-revoke-others`, verify `DELETE /api/auth/sessions` returns HTTP `200` with `revoked >= 1`, only the `data-current="true"` row remains, the third session cookie now fails `GET /api/auth/me` with HTTP `401`, and the main Playwright browser session still returns `200` on `/api/auth/me`. Ensure `finally` revokes any leftover extra sessions cleanly.
   - **Check 45 — `feature.browser_permissions_and_cookies`** (`screenshots/43-browser-permissions-and-cookies.png`):
     - Read initial `GET /api/sentinel/browser-permissions` snapshot for exact restoration.
     - Open Settings -> Browser (`settings-browser-panel`), update `browser-permission-visit` to `"allow"` and `browser-permission-download` to `"deny"`, verify `PUT /api/sentinel/browser-permissions` returns HTTP `200` and persists via `GET /api/sentinel/browser-permissions`; capture `screenshots/43-browser-permissions-and-cookies.png`.
     - Click `browser-clear-cookies`, confirm inside `browser-clear-cookies-confirm`, verify `POST /api/browser/cookies/clear` returns HTTP `200` and `browser-settings-notice` renders cleanly.
     - Restore the exact initial browser permissions in `finally` and assert persistence with zero leftover mutations.
2. **Guardrails & Verification Skill Docs**:
   - Encode `[verify-devices-sessions]` and `[verify-browser-permissions]` in `scripts/loop/check-guardrails.mjs` and document both in `.agents/skills/muse-bootstrap-loop/SKILL.md` (and update total check count to 45).
   - Update `.agents/skills/verify-muse/SKILL.md` and `.agents/skills/verify-muse/features/{README,security-and-sentinel,visual-parity-audit}.md` in current-state phrasing (no ticket-changelog prose, passing `[docs-current-state]`).

## Acceptance Criteria

- [x] `pnpm --filter @muse/shared build && pnpm build && pnpm run verify:muse` passes **45/45** checks with `pageErrors === 0`, `consoleErrors === 0`, and non-empty `screenshots/42-devices-multi-session-revoke.png` & `screenshots/43-browser-permissions-and-cookies.png`.
- [x] `[verify-devices-sessions]` and `[verify-browser-permissions]` are encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `.agents/skills/verify-muse/` docs stay current-state aligned across all 45 checks and 43 screenshots with `[docs-current-state]` and `[guard-doc-sync]` passing.
- [x] `pnpm typecheck && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T06:47:31.640Z] Integrated at d8dfa3c via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
