# Ticket #05: Live Verification Expansion to 41 Checks (Search Vault Key Preservation & Website Credentials / Passthrough Lifecycle)

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

`scripts/verify-muse.mjs` currently proves 39 live checks (`01`–`36` screenshots), but has zero end-to-end live coverage for:
1. Web Search Vault API key tri-state lifecycle (save Tavily Vault key -> masked metadata with zero plaintext secret leak -> blank re-save preserves Vault key -> explicit `search-clear-api-key` clears Vault key -> clean restore to `duckduckgo`);
2. Website Credentials encrypted lifecycle (create, zero-plaintext listing, blank-password edit preservation, reveal/hide toggle, UI delete with zero leaks/strays) and Sentinel Direct Network Passthrough domain management (add with description, live `<Switch>` disable/enable persistence via `PUT /api/sentinel/passthrough/:id`, UI delete with zero strays).

## Scope & Implementation Plan

1. **Check 40 — `feature.search_vault_key_preservation_and_clear` (`scripts/verify-muse.mjs`)**:
   - Open Settings -> General, locate `search-settings-card`, snapshot initial `/api/settings/search` state.
   - Select `tavily` in `search-provider`, fill a synthetic unique secret in `search-api-key` (never echoed in report), click `search-settings-save`, wait for `PUT /api/settings/search` HTTP 200, and assert:
     - API response has `provider: "tavily"`, `configured: true`, `hasApiKey: true`, masked `apiKeyMasked` ending in last 4 chars, and **zero raw secret leak** in API response text, DOM text, and final `report.json`;
     - Capture screenshot `screenshots/37-search-vault-key-preservation.png` showing the configured Vault key badge/mask and visible `search-clear-api-key` `<Checkbox>`.
   - Re-save with `search-api-key` left blank and `search-clear-api-key` unchecked; assert `PUT /api/settings/search` omits `tavilyApiKey` and preserves `configured: true`, `hasApiKey: true`, and the same `apiKeyMasked`.
   - Check `search-clear-api-key` and click `search-settings-save`; assert `PUT /api/settings/search` clears the key (`keys.tavily.configured === false`, `apiKeyMasked === null`, `hasApiKey === false`, `search-clear-api-key` unmounts).
   - In `finally`, always restore `provider: "duckduckgo"` (and ensure `tavilyApiKey: null` if needed) and close Settings modal cleanly so subsequent checks start clean.
2. **Check 41 — `feature.website_credentials_and_passthrough_lifecycle` (`scripts/verify-muse.mjs`)**:
   - Part A (Website Credentials in Settings -> Vault):
     - Create a temporary credential via `website-credential-form` (`url`, `name`, `username`, unique `password`), verify `POST /api/credentials` HTTP 201, row visible in `website-credential-list` with zero plaintext password in `/api/credentials` JSON or DOM;
     - Edit via `website-credential-edit` renaming `name` while leaving `website-credential-password` blank; save (`PUT /api/credentials/:id` HTTP 200) and click `website-credential-reveal` to prove `POST /api/credentials/:id/reveal` still returns the preserved original password and renders `website-credential-revealed-password`; capture `screenshots/38-website-credentials-lifecycle.png`; click `website-credential-reveal` again to confirm password hides cleanly;
     - Delete via UI `website-credential-delete` (HTTP 204 + row detached), with API fallback cleanup in `finally` asserting zero stray credentials and zero raw password leaked in `report.json`.
   - Part B (Direct Network Passthrough in Settings -> Permissions -> Direct network):
     - Navigate to Permissions -> Direct network detail (`permissions-detail-direct-network`);
     - Add a temporary passthrough domain (with description) via `passthrough-domain-input` + `passthrough-domain-description` + `passthrough-domain-add` (`POST /api/sentinel/passthrough` HTTP 201);
     - Toggle `passthrough-domain-toggle` off (`PUT /api/sentinel/passthrough/:id` HTTP 200, `enabled: false`, `data-enabled="false"`), capture `screenshots/39-passthrough-domain-toggle.png`, then toggle back on (`enabled: true`, `data-enabled="true"`) and confirm via `GET /api/sentinel/passthrough`;
     - Delete via UI `passthrough-domain-delete` (HTTP 204 + row detached), with API fallback cleanup in `finally` asserting zero stray passthrough domains.
   - Gate both checks on `pageErrors.length === 0 && consoleErrors.length === 0` and verify zero plaintext secrets appear anywhere in `report.json`.
3. **Structural Guardrails & Current-State Verification Docs**:
   - Add `[verify-search-keys]` and `[verify-credentials-passthrough]` to `scripts/loop/check-guardrails.mjs` asserting `verify-muse.mjs` retains both check IDs, screenshots `37`–`39`, and key selectors.
   - Update `.agents/skills/verify-muse/SKILL.md`, `.agents/skills/verify-muse/features/README.md`, `.agents/skills/verify-muse/features/security-and-sentinel.md`, `.agents/skills/verify-muse/features/visual-parity-audit.md`, and `.agents/skills/muse-bootstrap-loop/SKILL.md` in crisp current-state style (41 checks, screenshots `01`–`39`, zero ticket-changelog phrasing per `[docs-current-state]`).

## Acceptance Criteria

- [x] `scripts/verify-muse.mjs` runs **41 checks** and saves screenshots `01`–`39`, including `feature.search_vault_key_preservation_and_clear` (`37-search-vault-key-preservation.png`) and `feature.website_credentials_and_passthrough_lifecycle` (`38-website-credentials-lifecycle.png`, `39-passthrough-domain-toggle.png`), with zero secret leaks and zero stray fixtures.
- [x] `[verify-search-keys]` and `[verify-credentials-passthrough]` are encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `.agents/skills/verify-muse/` docs reflect all 41 checks and screenshots `01`–`39` cleanly (`[docs-current-state]`, `[guard-doc-sync]`).
- [x] Live `pnpm --filter @muse/shared build && pnpm build && pnpm run verify:muse` passes **41/41** with `pageErrors = 0`, `consoleErrors = 0`.
- [x] `pnpm typecheck && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T00:16:13.107Z] Integrated at c3f15ad via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
