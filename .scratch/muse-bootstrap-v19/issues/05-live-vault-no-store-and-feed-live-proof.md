# Ticket #05: Live Verification Expansion to 47 Checks (Vault `no-store` & Feed Guidance/Provenance Proof)

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Spec:** `.scratch/muse-bootstrap-v19/spec.md`
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Add Check 46 (`feature.vault_credentials_and_standin_no_store`) to `scripts/verify-muse.mjs`**:
   - Against the live isolated Control Plane + Sandbox + Playwright Chromium instance:
     - Verify `GET /api/credentials` and `GET /api/sentinel/standin-tokens` return HTTP 200 with `Cache-Control: no-store`.
     - Create a temporary encrypted Website Credential, call `POST /api/credentials/:id/reveal` verifying HTTP 200 with `Cache-Control: no-store` and expected password, then delete the temporary credential (tracking the synthetic password in `sensitiveVerifySecrets` / `secretLabelToCheckId` so zero plaintext leaks into `report.json` or DOM).
     - Verify `POST /api/sentinel/standin-tokens` rejects whitespace-only `label` with HTTP 400 `VALIDATION_ERROR`, and verify valid `POST /api/sentinel/standin-tokens` returns HTTP 201 with `Cache-Control: no-store` while tracking the returned one-time `token` in `sensitiveVerifySecrets`.
     - Open Settings -> Vault (`settings-nav-vault` / `vault-panel`), confirm the created Stand-in Token renders in `standin-token-row` with masked prefix and zero full-token DOM leaks, capture screenshot `44-vault-no-store-and-standin.png`, delete via `standin-delete`, and confirm zero stray credentials/tokens in `finally`.
   - Record structured `evidence.vaultNoStoreAndStandin` and assert `pageErrors === 0 && consoleErrors === 0`.
2. **Add Check 47 (`feature.feed_guidance_and_provenance_live`) to `scripts/verify-muse.mjs`**:
   - Snapshot initial `GET /api/feed/settings`, navigate to the Feed view (`feed-view`), open `feed-guidance-open`, save updated Feed guidance, reload the page, and prove the updated guidance persists across both `GET /api/feed/settings` and the reopened guidance dialog.
   - Ensure a real Feed post exists (reusing seeded/existing post or creating via the live feed API/fixture), toggle like on a `feed-card` and verify persistence across `GET /api/feed/posts` (then restore like state), open `feed-post-menu-why` -> verify `feed-why-dialog` and `feed-why-explanation` render cleanly with zero console/page errors, capture screenshot `45-feed-guidance-and-provenance.png`, and close `feed-why-close`.
   - Always restore the exact original Feed guidance (and clean up any temporary test post) in `finally`.
   - Record structured `evidence.feedGuidanceAndProvenance` and assert `pageErrors === 0 && consoleErrors === 0`.
3. **Structural Guards & Current-State Verification Docs**:
   - Encode `[verify-vault-no-store]` and `[verify-feed-live]` in `scripts/loop/check-guardrails.mjs`.
   - Update `.agents/skills/verify-muse/SKILL.md`, `.agents/skills/verify-muse/features/{README,main-chat-and-drawer,security-and-sentinel,visual-parity-audit}.md`, and `.agents/skills/muse-bootstrap-loop/SKILL.md` so all 47 check IDs, 33 `evidence.*` keys, 45 screenshots (`01`–`45`), and guard IDs stay bidirectionally synchronized under `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]`.
4. **Live Proof Execution**:
   - Run `pnpm run verify:muse` on the built workspace and confirm **47/47** checks pass with `pageErrors = 0`, `consoleErrors = 0`, and zero `REDACTED_LEAK` matches.

## Acceptance Criteria

- [x] `scripts/verify-muse.mjs` runs 47/47 checks passing with `pageErrors === 0`, `consoleErrors === 0`, and screenshots `44-vault-no-store-and-standin.png` and `45-feed-guidance-and-provenance.png`.
- [x] `[verify-vault-no-store]` and `[verify-feed-live]` are enforced in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] Bidirectional `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]` pass across all verification and loop skill docs.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails && pnpm run check:traceability -- --feature muse-bootstrap-v19 --base main` all pass.

## Resolution
- [2026-12-29T10:10:37.317Z] Integrated at 0ac5ab0 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
