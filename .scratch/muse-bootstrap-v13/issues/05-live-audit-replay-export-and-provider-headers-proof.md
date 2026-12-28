# Ticket #05: Live Verification Expansion to 35 Checks (Audit Replay/Export + Custom Provider Header Preservation Proof)

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

`scripts/verify-muse.mjs` currently proves 33 checks against a real running Control Plane, Sandbox, and Chromium browser. We must expand the live suite to **35 checks** proving the new v13 Sentinel Audit replay/export workflow and Custom Provider Vault header preservation end-to-end with zero mocks and zero console/page errors.

## Implementation Scope

1. **Extend `scripts/verify-muse.mjs` to 35 Live Checks**
   - Add **Check 34 (`feature.sentinel_audit_replay_and_export`)**:
     - On the live Sentinel view, record `auditTotalBefore` from `GET /api/sentinel/audit`.
     - Locate a live `audit-entry` (such as a `prompt_injection_egress_requires_approval` or `prompt_injection_detected` entry) and click its `audit-entry-simulate` button: assert `POST /api/sentinel/simulate` returns HTTP 200, `sentinel-simulate-result` updates with a valid effect badge and localized reason, and `GET /api/sentinel/audit` total remains strictly unchanged (zero side effects).
     - Click `audit-entry-create-policy` on an `audit-entry`: assert `policy-name-input` is populated with a non-empty prefilled rule name and receives focus (do not submit a stray rule, or reset the form cleanly).
     - Verify `audit-export-json` and `audit-export-csv` buttons are visible, and call live authenticated `GET /api/sentinel/audit/export?format=json` and `GET /api/sentinel/audit/export?format=csv` (plus invalid `format=xml` returning HTTP 400 `VALIDATION_ERROR`): assert 200 status, `Content-Disposition: attachment`, `Cache-Control: no-store`, JSON `total === auditTotalBefore`, and CSV header line + matching row data.
     - Capture screenshot `31-sentinel-audit-replay-export.png`, close Settings cleanly, and record structured proof under `evidence.sentinelAuditReplayAndExport`.
   - Add **Check 35 (`feature.custom_provider_header_preservation`)**:
     - Open Settings -> Models (Custom Providers panel), create a temporary custom provider (`Verify Header Preserve`, `https://headers.example.invalid/v1`, dummy API key, custom header `X-Verify-Token: secret-v13`) and assert `GET /api/settings/models` reports `headerNames: ["X-Verify-Token"]`.
     - Click Edit on that provider, verify the saved header note and `custom-provider-clear-headers` checkbox are visible, rename it to `Verify Header Preserved` while leaving Headers blank and `custom-provider-clear-headers` unchecked, save, and assert `GET /api/settings/models` STILL reports `headerNames: ["X-Verify-Token"]` (not wiped!).
     - Click Edit again, check `custom-provider-clear-headers`, save, and assert `GET /api/settings/models` now reports `headerNames: []`.
     - Capture screenshot `32-custom-provider-headers-preserved.png`, delete the temporary custom provider in a `finally` cleanup guard (leaving zero stray providers), close Settings, and record structured proof under `evidence.customProviderHeaderPreservation`.
   - Preserve `runtime.no_page_errors` with strictly `pageErrors.length === 0 && consoleErrors.length === 0` across all 35 checks.
2. **Encode Structural Guardrails (`scripts/loop/check-guardrails.mjs`)**
   - Add `[verify-audit-replay-export]` requiring `scripts/verify-muse.mjs` to exercise `feature.sentinel_audit_replay_and_export`, `audit-entry-simulate`, `audit-entry-create-policy`, `audit-export-json`, `audit-export-csv`, `/api/sentinel/audit/export`, and `31-sentinel-audit-replay-export.png`.
   - Add `[verify-provider-headers]` requiring `scripts/verify-muse.mjs` to exercise `feature.custom_provider_header_preservation`, `custom-provider-clear-headers`, and `32-custom-provider-headers-preserved.png`.
3. **Refresh Current-State Skill Documentation (`.agents/skills/verify-muse/`, `.agents/skills/muse-bootstrap-loop/SKILL.md`)**
   - Update `.agents/skills/verify-muse/SKILL.md` and `.agents/skills/verify-muse/features/*.md` to document the 35-check live suite, screenshots `01`–`32`, new selectors, and evidence keys in current-state phrasing (must pass `[docs-current-state]`).
   - Update `.agents/skills/muse-bootstrap-loop/SKILL.md` Hard Guards to document `[verify-audit-replay-export]`, `[verify-provider-headers]`, and the 35-check live suite (must pass `[guard-doc-sync]`).

## Acceptance Criteria

- [x] `pnpm build && pnpm run verify:muse` passes **35/35** checks with `pageErrors: []`, `consoleErrors: []`, `evidence.sentinelAuditReplayAndExport`, `evidence.customProviderHeaderPreservation`, and screenshots `31-sentinel-audit-replay-export.png` and `32-custom-provider-headers-preserved.png`.
- [x] `[verify-audit-replay-export]` and `[verify-provider-headers]` guards exist in `scripts/loop/check-guardrails.mjs` and are documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `.agents/skills/verify-muse/` docs match source and pass `[docs-current-state]` and `[guard-doc-sync]`.
- [x] All Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass.

## Resolution
- [2026-12-28T12:53:23.136Z] Integrated at 5ca56c0 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
