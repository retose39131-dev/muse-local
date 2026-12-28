# Ticket #05: Live Verification Expansion to 39 Checks (Webhook Vault Header Preservation & Stand-in Token Lifecycle)

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/create-verification-skill/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

`scripts/verify-muse.mjs` currently verifies 37 live scenarios but does not yet prove end-to-end against a real running Control Plane + local HTTP receiver that:
1. Notification Webhooks created via Settings -> Notifications UI encrypt auth headers in the Vault, deliver them on live Test dispatch without leaking plaintext to the browser, preserve them across blank-header rename edits, and remove them on explicit `webhook-clear-headers` clearing;
2. Vault Stand-in Tokens created via the migrated `shadcn/ui` Settings -> Vault form persist, render masked token metadata, and delete cleanly with zero stray state.

## Scope & Implementation Plan

1. **Expand `scripts/verify-muse.mjs` from 37 to 39 live checks**:
   - **Check 38 (`feature.webhook_vault_header_preservation_and_test`)**:
     - Stand up an ephemeral local HTTP webhook receiver inside the harness capturing incoming headers & JSON payload (and clean up in `try/finally`).
     - Open Settings -> Notifications & Routines (`settings-notifications-panel`), create a webhook targeting the local receiver with an encrypted Vault header (`X-Verify-Webhook-Token: secret-webhook-value-42`).
     - Verify `GET /api/notifications/webhooks` returns `headerNames: ["X-Verify-Webhook-Token"]` with zero plaintext secret leak in API responses or DOM; click `webhook-test` and verify the local receiver captured `x-verify-webhook-token: secret-webhook-value-42` and the UI shows a delivery notice.
     - Click `webhook-edit`, verify saved Vault header notice + unchecked `webhook-clear-headers`, rename the webhook leaving `webhook-headers-input` blank, save, verify `headerNames` still contains `X-Verify-Webhook-Token`, and click `webhook-test` again confirming the receiver still receives the secret header. Capture screenshot `35-webhook-header-preservation.png`.
     - Click `webhook-edit` again, check `webhook-clear-headers`, save, verify `headerNames: []`, and click `webhook-test` confirming the receiver no longer receives `x-verify-webhook-token`.
     - Delete the test webhook in `finally` (with API fallback cleanup) and verify zero stray webhooks remain.
   - **Check 39 (`feature.vault_standin_token_lifecycle`)**:
     - Open Settings -> Vault (`vault-panel`), create a Stand-in Token via `standin-label-input`, `standin-hosts-input`, `standin-scope-input`, `standin-name-input`, and `standin-submit`.
     - Verify `GET /api/sentinel/standin-tokens` and the rendered `standin-token-row` display the masked token prefix, allowed host, and Vault scope/name with zero console/page errors. Capture screenshot `36-vault-standin-token.png`.
     - Click `standin-delete` (with `finally` cleanup fallback) and verify the Stand-in Token is removed cleanly.
   - Assert `runtime.no_page_errors` (`pageErrors === 0 && consoleErrors === 0`) across all 39 checks.
2. **Encode Structural Guardrails** (`scripts/loop/check-guardrails.mjs`):
   - Add `[verify-webhook-headers]` checking `feature.webhook_vault_header_preservation_and_test`, `webhook-edit`, `webhook-clear-headers`, `webhook-test`, and `35-webhook-header-preservation.png` in `scripts/verify-muse.mjs`.
   - Add `[verify-standin-tokens]` checking `feature.vault_standin_token_lifecycle`, `standin-token-form`, `standin-token-row`, `standin-delete`, and `36-vault-standin-token.png` in `scripts/verify-muse.mjs`.
3. **Refresh Current-State Docs** (no ticket-changelog phrasing, `[docs-current-state]` & `[guard-doc-sync]` clean):
   - Update `.agents/skills/verify-muse/SKILL.md` and `.agents/skills/verify-muse/features/{README,main-chat-and-drawer,security-and-sentinel,visual-parity-audit}.md` to reflect the 39-check suite and 36 screenshots (`01`–`36`).
   - Update `.agents/skills/muse-bootstrap-loop/SKILL.md` Hard Guards section with the 39-check suite, `[verify-webhook-headers]`, and `[verify-standin-tokens]`.

## Acceptance Criteria

- [x] `pnpm build && pnpm run verify:muse` passes all **39/39** checks with `pageErrors === 0`, `consoleErrors === 0`, and 36 screenshots (`01`–`36`).
- [x] `[verify-webhook-headers]` and `[verify-standin-tokens]` pass in `scripts/loop/check-guardrails.mjs` and are documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `.agents/skills/verify-muse/` docs stay current-state accurate and pass `[docs-current-state]`.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-28T20:49:18.780Z] Integrated at d4ed8d4 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
