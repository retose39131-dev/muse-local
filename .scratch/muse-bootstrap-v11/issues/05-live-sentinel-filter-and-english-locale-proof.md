# Ticket #05: Live Verification Expansion to 31 Checks (Sentinel Security Filter & English Locale Parity Proof)

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

v11 introduces live Sentinel security-event filtering & SQL posture summary (Ticket #01), permanently eliminates all 65 remaining Chinese translation keys across Web UI (Ticket #02), and adds `document-word-stats` + active outline indication to `DocumentEditor` (Ticket #04). Per `.agents/skills/principle-prove-it-works/SKILL.md` and `.agents/skills/maintain-verification-skill/SKILL.md`, these user-facing journeys must be proven end-to-end against a real running Control Plane + Sandbox + Playwright Chromium instance with zero browser console or page errors.

## Implementation Scope

1. **Extend `scripts/verify-muse.mjs` from 29 to 31 Live Checks**
   - Add **`feature.sentinel_security_audit_filter`**:
     - After the real prompt-injection checks have written authentic `source: "security"` / `reasonCode: "prompt_injection_detected"` entries into SQLite, navigate to the Sentinel view (`Sentinel`).
     - Assert `sentinel-audit-summary` is visible and displays positive Security (`audit-summary-security`) and Prompt injection counts matching the live `GET /api/sentinel/audit` response `summary`.
     - Click `audit-summary-security` to activate one-click `source=security` filtering, assert `audit-filter-source` reflects `"security"` and every rendered `audit-entry` has `data-source="security"` with visible `audit-source-security-badge`.
     - Select `prompt_injection_detected` in `audit-filter-reason`, submit `audit-apply-filters`, assert the filtered list contains only `data-reason-code="prompt_injection_detected"` entries, then reset filters cleanly via `audit-reset-filters`.
     - Record structured proof under `evidence.sentinelSecurityFilter` and capture `screenshots/27-sentinel-security-filter.png`.
   - Add **`feature.english_locale_zero_cjk_leak`**:
     - Switch the real app locale to English (`en`) via localStorage/UI reload (`muse.locale = "en"`, verifying `document.documentElement.lang === "en"`).
     - Visit representative normalized surfaces (Main Chat, System Files Library, fullscreen `HEARTBEAT.md` DocumentEditor verifying `document-word-stats` is visible in English, and Sentinel view) and assert:
       1. Key English UI chrome headings/controls render in English (`Main Chat`, `System Files`, `Sentinel`, `Audit log`, `Saved`), and
       2. Visible UI chrome labels/buttons/headings on those surfaces contain zero leaked Chinese template strings (excluding user/fixture document body content).
     - Restore `zh-CN` locale afterward and verify `document.documentElement.lang === "zh-CN"` with zero `pageErrors` and zero `consoleErrors`.
     - Record structured proof under `evidence.englishLocaleParity` and capture `screenshots/28-english-locale-parity.png`.
2. **Encode Verification Guardrails (`scripts/loop/check-guardrails.mjs`, `.agents/skills/muse-bootstrap-loop/SKILL.md`)**
   - Add `[verify-sentinel-filter]` asserting `scripts/verify-muse.mjs` contains `feature.sentinel_security_audit_filter`, `sentinel-audit-summary`, `audit-summary-security`, `audit-filter-source`, `audit-filter-reason`, and `27-sentinel-security-filter.png`.
   - Add `[verify-en-locale]` asserting `scripts/verify-muse.mjs` contains `feature.english_locale_zero_cjk_leak`, `document-word-stats`, and `28-english-locale-parity.png`.
   - Document both new guard tags in `.agents/skills/muse-bootstrap-loop/SKILL.md` `## Hard Guards` (required by `[guard-doc-sync]`).
3. **Update Current-State Verification Skill Docs**
   - Update `.agents/skills/verify-muse/SKILL.md` and `.agents/skills/verify-muse/features/{README,main-chat-and-drawer,security-and-sentinel,visual-parity-audit}.md` in current-state language to describe the 31-check live suite, new selectors (`sentinel-audit-summary`, `audit-summary-security`, `audit-filter-source`, `audit-filter-reason`, `audit-source-security-badge`, `document-word-stats`), and screenshots `01`–`28` (must pass `[docs-current-state]`).

## Acceptance Criteria

- [x] `pnpm build && pnpm run verify:muse` passes **31/31** checks with `pageErrors = 0` and `consoleErrors = 0`.
- [x] `report.json` records `evidence.sentinelSecurityFilter` and `evidence.englishLocaleParity` plus screenshots `27-sentinel-security-filter.png` and `28-english-locale-parity.png`.
- [x] `scripts/loop/check-guardrails.mjs` enforces `[verify-sentinel-filter]` and `[verify-en-locale]` and `.agents/skills/muse-bootstrap-loop/SKILL.md` documents them under `## Hard Guards`.
- [x] `.agents/skills/verify-muse/` docs accurately reflect the 31-check live suite and pass `[docs-current-state]`.
- [x] All Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass.

## Resolution
- [2026-12-28T05:49:02.396Z] Integrated at 783b7ba via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
