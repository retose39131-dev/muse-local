# Ticket #05: Live Verification Expansion to 33 Checks (Policy Simulator + Bilingual Audit & Approval Time Proof)

**Status:** resolved
**Blocked by:** 01, 02, 03, 04
**Skills:** .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

The real-process verification harness `scripts/verify-muse.mjs` currently proves 31 checks. To prove the new v12 user-facing guarantees against a real running Control Plane, Sandbox, and Chromium browser without mocks, we must expand the live suite to **33 checks** covering the zero-side-effect Sentinel Policy Dry-Run Simulator and full English-locale Sentinel/approval-time bilingual parity.

## Implementation Scope

1. **Extend `scripts/verify-muse.mjs` to 33 Live Checks**
   - Add **Check 32 (`feature.sentinel_policy_simulator`)**:
     - On the live Sentinel view, record `auditTotalBefore` from `GET /api/sentinel/audit` and `approvalsBefore` from `GET /api/approvals?status=all`.
     - Using `sentinel-simulator-panel`, simulate a clean untainted `http` `GET` to `https://example.com/` (`target="example.com"`, `method="GET"`, `path="/"`, `taintMode="none"`) via `sentinel-simulate-submit` and assert `sentinel-simulate-result` shows `Allow` (`data-effect="allow"` or visible localized allow badge) and a non-empty localized reason.
     - Switch `sentinel-simulate-taint` to `"prompt_injection"` and click `sentinel-simulate-submit` again; assert the simulated decision flips to `Ask` (`data-effect="ask"`) with `prompt_injection_egress_requires_approval` localized reason text (not `tainted_egress_requires_approval`).
     - Re-query `GET /api/sentinel/audit` and `GET /api/approvals?status=all` and assert **exact zero side effects** (`auditTotalAfter === auditTotalBefore` and `approvalsAfter === approvalsBefore`).
     - Capture screenshot `29-sentinel-policy-simulator.png` and record structured proof under `evidence.sentinelPolicySimulator`.
   - Add **Check 33 (`feature.bilingual_audit_and_relative_time`)**:
     - Switch real locale to `en` (or chain cleanly with English locale verification, then restore `zh-CN` in a `finally` guard so subsequent checks or state stay clean):
       - On Sentinel view in `en` locale, wait for `audit-entry` and `approval-history-item` to render;
       - Assert every `<option>` label in `audit-filter-reason` is human-readable English (contains no raw `prompt_injection_detected` / `tainted_egress_requires_approval` `snake_case` text and no CJK characters);
       - Assert the live `prompt_injection_detected` audit entry's rendered reason contains no Chinese ideographic comma `"、"` (and when multiple categories appear, uses `", "`);
       - Assert visible `approval-history-item` entries render English relative time (`Just now` or `ago`) with zero Chinese relative-time characters (`刚刚`/`分钟前`/`小时前`/`天前`);
       - Capture screenshot `30-bilingual-sentinel-english.png`, switch back to `zh-CN`, verify Chinese labels and relative timestamps restore cleanly, and record structured proof under `evidence.bilingualSentinelAndTime`.
   - Preserve `runtime.no_page_errors` with strictly `pageErrors.length === 0 && consoleErrors.length === 0` across all 33 checks.
2. **Encode Structural Guardrails (`scripts/loop/check-guardrails.mjs`)**
   - Add `[verify-sentinel-simulator]` requiring `scripts/verify-muse.mjs` to exercise `feature.sentinel_policy_simulator`, `sentinel-simulator-panel`, `sentinel-simulate-submit`, `sentinel-simulate-taint`, `sentinel-simulate-result`, and `29-sentinel-policy-simulator.png`.
   - Add `[verify-bilingual-audit]` requiring `scripts/verify-muse.mjs` to exercise `feature.bilingual_audit_and_relative_time`, `approval-history-item`, `audit-filter-reason`, and `30-bilingual-sentinel-english.png`.
3. **Refresh Current-State Skill Documentation (`.agents/skills/verify-muse/`, `.agents/skills/muse-bootstrap-loop/SKILL.md`)**
   - Update `.agents/skills/verify-muse/SKILL.md` and relevant `.agents/skills/verify-muse/features/*.md` files to document the 33-check live suite, screenshots `01`–`30`, new selectors, and evidence keys in current-state phrasing (no ticket-changelog wording; must pass `[docs-current-state]`).
   - Update `.agents/skills/muse-bootstrap-loop/SKILL.md` Hard Guards to document `[verify-sentinel-simulator]`, `[verify-bilingual-audit]`, and the 33-check live suite (must pass `[guard-doc-sync]`).

## Acceptance Criteria

- [x] `pnpm build && pnpm run verify:muse` passes **33/33** checks with `pageErrors: []`, `consoleErrors: []`, `evidence.sentinelPolicySimulator` proving zero audit/approval mutation, `evidence.bilingualSentinelAndTime` proving English audit reason labels / delimiters / approval relative time, and screenshots `29-sentinel-policy-simulator.png` and `30-bilingual-sentinel-english.png`.
- [x] `[verify-sentinel-simulator]` and `[verify-bilingual-audit]` guards exist in `scripts/loop/check-guardrails.mjs` and are documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `.agents/skills/verify-muse/` docs match source and pass `[docs-current-state]` and `[guard-doc-sync]`.
- [x] All Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass.

## Resolution
- [2026-12-28T09:31:21.932Z] Integrated at 03b6e6a via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
