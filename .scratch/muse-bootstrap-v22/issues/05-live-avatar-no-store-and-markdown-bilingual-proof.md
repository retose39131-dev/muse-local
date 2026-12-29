# Ticket #05: Live Verification Expansion to 53 Checks (Avatar Atomicity & Remaining `no-store` + Markdown Sanitization & Bilingual File Types)

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Spec:** `.scratch/muse-bootstrap-v22/spec.md`
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Expand `scripts/verify-muse.mjs` from 51 to 53 Live Checks (51 Screenshots `01`–`51`)**:
   - **Check 52 — `feature.avatar_atomicity_and_remaining_no_store`** (`50-avatar-atomicity-and-remaining-no-store.png`):
     - Verify authenticated `Cache-Control: no-store` across the remaining sensitive API endpoints: `GET /api/system/overview`, `GET /api/system/activity`, `GET /api/usage/overview`, `GET /api/usage/budgets`, `GET /api/usage/records`, `GET /api/settings/assistant`, `GET /api/assistant/profile`, `GET /api/assistant/soul`, `GET /api/settings/owner`, `GET /api/heartbeat/settings`, `GET /api/system-files`, and `GET /api/browser/state`;
     - Probe `4xx` error responses (`POST /api/data/reset` with invalid confirmation -> `400 VALIDATION_ERROR`; `GET /api/sandbox/files/content` without `path` -> `400 VALIDATION_ERROR`) and prove `Cache-Control: no-store` is still enforced on error paths;
     - Upload a valid custom PNG avatar via `PUT /api/settings/assistant`, verify `GET /api/assistant/avatar` returns `200` with exact PNG bytes, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, and `Cache-Control: no-store`;
     - Send an invalid replacement (`avatarDataUrl: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="`) -> assert `400 VALIDATION_ERROR`, then re-fetch `GET /api/assistant/avatar` and prove the previously stored custom PNG avatar is completely intact (not deleted on failure);
     - Open Settings -> Assistant (or General/Assistant profile header), assert the custom avatar renders cleanly, capture `50-avatar-atomicity-and-remaining-no-store.png`, and in `finally` restore the original preset/profile cleanly and verify restoration.
   - **Check 53 — `feature.markdown_url_sanitization_and_file_types_bilingual`** (`51-markdown-security-and-file-types-bilingual.png`):
     - Create a temporary live Markdown Artifact via `POST /api/artifacts` containing a safe `https://example.com/muse-v22-safe` link, a safe `mailto:owner@example.com` link, an unsafe `[bad-js](javascript:alert(1))` link, a control-character link, an unsafe `![bad-mailto-img](mailto:evil@example.com)` image, and clean prose; open it in the real Library Artifact preview UI and assert `[data-testid="markdown-link"]` renders only safe `https:`/`mailto:` `href`s, `[data-testid="markdown-unsafe-link"]` and `[data-testid="markdown-unsafe-image"]` render safely with zero `javascript:` `href`s and zero `mailto:` `<img>` tags;
     - Navigate to System Files Library, assert `[data-testid="system-file-type"]` renders `"文本"` for `SOUL.md` in `zh-CN` (no bare `"Text"`), switch locale to `en`, assert `[data-testid="system-file-type"]` renders `"Text"` with zero CJK characters across visible file-type cells, capture `51-markdown-security-and-file-types-bilingual.png`;
     - In `finally`, always restore `zh-CN` locale and delete the temporary Markdown Artifact, verifying zero stray Artifacts remain.
   - Record both checks' structured evidence under `report.evidence` and ensure `runtime.no_page_errors` stays at `pageErrors: 0, consoleErrors: 0`.
2. **Encode Verification Guardrails & Synchronize Current-State Docs**:
   - Add `[verify-avatar-no-store]` and `[verify-markdown-file-types]` in `scripts/loop/check-guardrails.mjs` asserting required routes, `4xx` no-store probes, invalid avatar preservation probe, Markdown unsafe link/image assertions, bilingual `system-file-type` assertions, screenshots `50` and `51`, and `finally` cleanup/restoration.
   - Synchronize `.agents/skills/verify-muse/SKILL.md`, `.agents/skills/verify-muse/references/checklist.md`, and `.agents/skills/muse-bootstrap-loop/SKILL.md` so check count (**53**), all 53 check IDs, all `evidence.*` keys, and all guard IDs stay bidirectionally synchronized under `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]` (strictly present-tense current-state phrasing, zero ticket-changelog prose).

## Acceptance Criteria

- [x] `pnpm run verify:muse` passes **53/53** checks with `pageErrors = 0`, `consoleErrors = 0`, screenshots `01`–`51`, and zero stray test artifacts or avatar mutations.
- [x] `[verify-avatar-no-store]` and `[verify-markdown-file-types]` are encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]` pass with 0 violations.
- [x] Full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability` pass.

## Resolution
- [2026-12-29T21:16:41.653Z] Integrated at 501e0bc via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
