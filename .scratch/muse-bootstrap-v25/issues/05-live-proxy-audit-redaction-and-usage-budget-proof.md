# Ticket #05: Live Verification Expansion to 59 Checks (Sentinel Proxy Audit Redaction & Attachment Lifecycle + Live `UsageBudgetCard` & Feed Provenance)

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Spec:** `.scratch/muse-bootstrap-v25/spec.md`
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

Expand `scripts/verify-muse.mjs` from **57** to **59** real end-to-end checks (adding screenshots `56` and `57`) proving v25 Wave 1 & Wave 2 capabilities against the live isolated Control Plane + Sandbox + Playwright Chromium stack with zero page errors and zero console errors:

1. **Check 58 — `feature.proxy_audit_redaction_and_attachment_lifecycle` (`evidence.proxyAuditRedactionAndAttachmentLifecycle`, `screenshots/56-proxy-audit-redaction-and-attachments.png`)**:
   - Exercise real live Sentinel audit redaction + attachment lifecycle against the running Control Plane:
     - **Proxy audit redaction & `no-store`**: create a disposable Stand-in Token via `POST /api/sentinel/standin-tokens` bound to a non-matching host (so sending it to an unbound target like `127.0.0.1` is blocked/audited by `SentinelProxy`), or execute a live `sandbox_run_command` / `SentinelProxy` request carrying mixed sensitive headers (`Authorization: Bearer <standinToken> REAL_EXTRA_SECRET_V25`, `Cookie: session=REAL_COOKIE_SECRET_V25; tok=<standinToken>`, `X-CSRF-Token: REAL_CSRF_V25`) and URL userinfo (`http://user:REAL_URL_PASS_V25@127.0.0.1:.../?k=<standinToken>`).
     - Assert the proxy blocked JSON response emits `Cache-Control: no-store`, and query `GET /api/sentinel/audit` to confirm the recorded audit entry contains `"[stand-in-token]"` / `"[redacted]"` and **zero** occurrences of `REAL_EXTRA_SECRET_V25`, `REAL_COOKIE_SECRET_V25`, `REAL_CSRF_V25`, `REAL_URL_PASS_V25`, or the raw `<standinToken>` anywhere in serialized audit output (and never leak them into `report.json` — register them in `sensitiveVerifySecrets`!).
     - **Attachment upload + safe download + duplicate relink rejection**: create a disposable thread (`POST /api/threads`), upload an HTML/SVG attachment (`POST /api/threads/:threadId/attachments`) verifying `201` + `no-store`, fetch `GET /api/attachments/:id/raw` asserting `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, `Cache-Control: no-store`, and `Content-Disposition: attachment`, and verify clean teardown in `finally` (deleting the disposable Stand-in Token, disposable thread, and verifying 404/removal with bounded timeouts, surfacing any cleanup failure in `record(...)`).
     - Capture `screenshots/56-proxy-audit-redaction-and-attachments.png` on the Sentinel audit view showing the redacted entry cleanly.
2. **Check 59 — `feature.usage_budget_card_and_feed_provenance_live` (`evidence.usageBudgetCardAndFeedProvenanceLive`, `screenshots/57-usage-budget-and-feed-provenance.png`)**:
   - Navigate in real Chromium to **Settings -> General**, verify `UsageBudgetCard` (`[data-testid="usage-dashboard"]`, `usage-budget-today`, `usage-budget-month`, `usage-budget-form`) renders live overview data (and probe `GET /api/usage/overview` confirming `200` + `Cache-Control: no-store`).
   - Update `budget-daily` to a distinct valid value, submit `budget-save`, wait for the localized `"预算阈值已保存。"` / `"Budget thresholds saved."` notice inside `usage-notice`, verify persisted value via `GET /api/usage/overview`, and restore the original budget threshold in `finally` (verifying restoration status `200` and closing Settings cleanly with `settingsCloseOk === true`).
   - Create a disposable Feed post (`POST /api/feed`), probe `GET /api/feed/:postId/provenance`, assert `200`, `Cache-Control: no-store`, non-empty `explanation`, and **zero** occurrences of the forbidden non-standard term `"例程"`, then delete the disposable Feed post in `finally` (`deleteStatus === 204`).
   - Capture `screenshots/57-usage-budget-and-feed-provenance.png` showing the live Settings -> General `UsageBudgetCard` with the saved notice.
3. **Structural Guardrails & Bidirectional Doc Sync**:
   - Encode `[verify-proxy-redaction-and-attachments]` and `[verify-usage-budget-and-feed-provenance]` in `scripts/loop/check-guardrails.mjs` verifying all key probes, `sensitiveVerifySecrets` registration, `finally` teardown assertions, screenshots `56`–`57`, and zero error gates.
   - Synchronize `.agents/skills/verify-muse/SKILL.md`, `.agents/skills/verify-muse/features/{README,security-and-sentinel,settings-and-usage,visual-parity-audit}.md` (check exact existing feature-map filenames!), and `.agents/skills/muse-bootstrap-loop/SKILL.md` to **59 checks**, **45 evidence keys**, and **57 screenshots (`01`–`57`)** so `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]` pass.
   - Execute fresh `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm run verify:muse` proving **59/59** pass with `pageErrors = 0`, `consoleErrors = 0`, and zero secret leaks.

## Acceptance Criteria

- [x] `scripts/verify-muse.mjs` passes **59/59** live checks (including Checks 58 and 59 with screenshots `56` and `57`, `pageErrors = 0`, `consoleErrors = 0`, and zero `REDACTED_LEAK` entries).
- [x] `[verify-proxy-redaction-and-attachments]` and `[verify-usage-budget-and-feed-provenance]` are encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] All `.agents/skills/verify-muse/**/*.md` and `.agents/skills/muse-bootstrap-loop/SKILL.md` docs pass `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]`.
- [x] Full workspace `typecheck`, `build`, `test`, `test:browser`, `verify:muse`, `check:guardrails`, and `check:traceability` pass.

## Resolution
- [2026-12-30T08:15:52.159Z] Integrated at cf99b32 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
