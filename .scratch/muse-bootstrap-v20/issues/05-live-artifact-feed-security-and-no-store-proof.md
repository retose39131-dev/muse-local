# Ticket #05: Live Verification Expansion to 49 Checks (Artifact Sandbox, Feed URL Defense & Sensitive `no-store` Proof)

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Spec:** `.scratch/muse-bootstrap-v20/spec.md`
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md

## Scope & Requirements

1. **Expand `scripts/verify-muse.mjs` from 47 to 49 Live Checks (Screenshots `01`–`47`)**:
   - **Check 48 — `feature.artifact_sandbox_and_feed_url_security`** (evidence key `evidence.artifactSandboxAndFeedUrlSecurity`, screenshot `screenshots/46-feed-and-artifact-security.png`):
     - Against the live authenticated Control Plane, verify `POST /api/feed` rejects both `javascript:alert(1)` and `data:text/html,<script>alert(1)</script>` with HTTP `400` and error code `VALIDATION_ERROR`, and verify a valid `https://example.com/muse-v20-check` post is accepted (`201`), renders a real `<a data-testid="feed-post-link">` in `/feed` (capturing `46-feed-and-artifact-security.png`), and is cleanly deleted in `finally` with zero stray posts.
     - Exercise a live Sandbox active-content file (`.html` or `.svg` written and cleaned up in `finally` via `/api/sandbox/files/content`) through `GET /api/sandbox/files/raw` AND an active-content or live Artifact through `GET /api/artifacts/:artifactId/content`, asserting exact security headers: `x-content-type-options` includes `nosniff`, `content-security-policy` includes `sandbox` and `default-src 'none'`, `cache-control` includes `no-store`, and `.html`/`.svg` raw responses force `content-disposition` starting with `attachment` even without `?download=1`.
     - Assert `pageErrors: 0` and `consoleErrors: 0`.
   - **Check 49 — `feature.sensitive_routes_no_store_and_notifications_ui`** (evidence key `evidence.sensitiveNoStoreAndNotificationsUi`, screenshot `screenshots/47-sensitive-no-store-and-notifications.png`):
     - Probe live authenticated responses across `/api/auth/me`, `/api/settings/models`, `/api/settings/search`, `/api/connectors/mcp`, `/api/connectors/google`, and `/api/notifications/webhooks` (plus an invalid/missing-id `404` or `400` path such as `DELETE /api/connectors/mcp/nonexistent-v20-check` or `PUT /api/settings/search` invalid payload), asserting every response includes `Cache-Control: no-store`.
     - Navigate in the real browser to `Settings -> Notifications`, read the live Anti-noise settings, toggle/save a valid Anti-noise change (e.g. `dedupWindowMinutes`), wait for the persisted `PUT /api/notifications/settings` response and single-translated notice banner, reload and confirm persistence, capture `47-sensitive-no-store-and-notifications.png`, and restore the exact original Anti-noise settings in `finally` with verified `GET /api/notifications/settings` match and `pageErrors: 0` / `consoleErrors: 0`.
2. **Encode Structural Guardrails (`[verify-artifact-feed-security]` & `[verify-sensitive-no-store]`)**:
   - Add `[verify-artifact-feed-security]` and `[verify-sensitive-no-store]` in `scripts/loop/check-guardrails.mjs` asserting both new live checks, their evidence keys, screenshots `46` & `47`, `Cache-Control: no-store` / `nosniff` / `sandbox; default-src 'none'` / `attachment` / `VALIDATION_ERROR` assertions, and `finally` cleanup paths exist in `scripts/verify-muse.mjs`.
3. **Synchronize Current-State Verification & Loop Skill Docs**:
   - Update `.agents/skills/verify-muse/SKILL.md`, `.agents/skills/verify-muse/features/README.md`, `.agents/skills/verify-muse/features/security-and-sentinel.md`, `.agents/skills/verify-muse/features/main-chat-and-drawer.md`, and `.agents/skills/muse-bootstrap-loop/SKILL.md` so all 49 checks, 35 `evidence.*` keys, 47 screenshots (`01`–`47`), and new guard IDs stay 100% synchronized under `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]`.
4. **Live Proof Execution**:
   - Run `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm run verify:muse` end-to-end and verify 49/49 pass with `pageErrors: 0`, `consoleErrors: 0`, 0 `REDACTED_LEAK` matches, and all 47 non-empty screenshots.

## Acceptance Criteria

- [x] `scripts/verify-muse.mjs` passes **49/49** live checks with `pageErrors: 0`, `consoleErrors: 0`, 47 non-empty screenshots (`01`–`47`), and clean `finally` restoration.
- [x] `[verify-artifact-feed-security]` and `[verify-sensitive-no-store]` pass in `check-guardrails.mjs` and are documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]` all pass across `.agents/skills/verify-muse/` and `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T13:50:13.052Z] Integrated at cead0f4 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
