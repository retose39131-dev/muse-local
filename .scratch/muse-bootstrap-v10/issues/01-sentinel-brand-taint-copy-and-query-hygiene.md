# Ticket #01: Sentinel Brand Consistency, Injection-Specific Egress Reason & Query Hygiene

**Status:** resolved
**Blocked by:** None
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

The v9 independent cross-model dual-axis review surfaced three concrete Sentinel/store quality and semantic precision gaps:
1. `packages/control-plane/src/sentinel/approval-presenter.ts` still hardcodes the legacy codename `"Phoenix 想要..."` in human descriptions while titles use `"Muse"`.
2. When a Run is tainted **only** by `prompt_injection_detected` (never touching `SOUL.md`, Memory, or Gmail), `evaluatePolicy()` still emits `tainted_egress_requires_approval` ("Run accessed sensitive data..."), which misleads the Owner about why outbound access requires approval.
3. `ApprovalService.list()` executes an N+1 query against `sentinel_policies` for every approval with a `policyId`, and `ThreadStore.markThreadRead()` computes `this.threadDto(updated)` twice in a row.

## Implementation Scope

1. **Brand Consistency & Guardrail (`approval-presenter.ts`, `check-guardrails.mjs`)**
   - Replace every `"Phoenix"` reference in `packages/control-plane/src/sentinel/approval-presenter.ts` with `"Muse"` (updating any tests that assert `"Phoenix"` if present, after verifying).
   - Add `[brand-consistency]` in `scripts/loop/check-guardrails.mjs` rejecting legacy `"Phoenix 想要"` / `"Phoenix wants"` user-facing strings in `packages/control-plane/src/` and `packages/web/src/`.
2. **Accurate Injection-Only vs Sensitive-Data Tainted Egress Reason**
   - In `packages/shared/src/sentinel.ts`, add `"prompt_injection_egress_requires_approval"` to `SENTINEL_REASON_CODES` and a **locale-neutral English** template to `SENTINEL_REASON_TEMPLATES`:
     - `prompt_injection_egress_requires_approval: "External input contained suspected indirect prompt injection; outbound access to {host} requires Owner approval"`
   - Add Simplified Chinese translation in `packages/web/src/lib/i18n-zh-extra.ts` and register any mapping in `packages/web/src/lib/sentinel-reason.ts`.
   - In `packages/control-plane/src/sentinel/policy-defaults.ts`, `policy.ts`, and `service.ts`:
     - Extend `EvaluatePolicyOptions` with optional `runTaintSources?: readonly string[]`.
     - In `SentinelService.evaluate()`, pass `runTaintSources` from `this.taint.sources(options.runId)`.
     - When `runTainted` downgrades an allowed outbound host to `ask`: if `runTaintSources` contains `"prompt_injection_detected"` and contains NO sensitive-data taint sources (`protected_system_file`, `private_memory`, `email_content`), return `reasonCode: "prompt_injection_egress_requires_approval"`; otherwise return `"tainted_egress_requires_approval"`.
   - Update existing `ticket01-v9-prompt-injection.test.ts` and `scripts/verify-muse.mjs` (`feature.prompt_injection_taint_guard` only) wherever an injection-only Run asserts the reasonCode/UI text so all existing suites and live probes match the accurate new reason code!
3. **Eliminate Approval N+1 & Duplicate `threadDto()` Query**
   - In `packages/control-plane/src/sentinel/approval-service.ts`, batch-fetch existing `policyId`s for all returned rows in `list()` with a single `inArray(sentinelPolicies.id, policyIds)` query instead of querying inside `.map()`.
   - In `packages/control-plane/src/chat/thread-store.ts`, call `const dto = this.threadDto(updated)` once in `markThreadRead()` and reuse it for both `broadcast` and return value.
4. **Tests & Strict Ratchets**
   - Add `packages/control-plane/test/ticket01-v10-sentinel-hygiene.test.ts` verifying:
     - `approvalHumanDescription` emits `"Muse"` and zero `"Phoenix"`.
     - Injection-only tainted Run emits `prompt_injection_egress_requires_approval` (and Chinese rendering via `sentinelReasonText`), while sensitive-data tainted Run (or mixed private-memory + injection Run) emits `tainted_egress_requires_approval`.
     - `ApprovalService.list()` correctly flags `policyRevoked` across multiple approvals with existing vs deleted policies in a single batched lookup, and `ThreadStore.markThreadRead()` returns the updated unread count cleanly.
   - Respect all existing ratchets in `scripts/loop/ratchet-limits.json` (`policy.ts <= 265`, `approval-service.ts <= 339`, `thread-store.ts <= 359`) and document `[brand-consistency]` in `.agents/skills/muse-bootstrap-loop/SKILL.md` (required by `[guard-doc-sync]`).

## Acceptance Criteria

- [x] Zero `"Phoenix 想要"` strings remain in `packages/control-plane/src/` or `packages/web/src/`, enforced by `[brand-consistency]` in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] Injection-only tainted Runs emit `prompt_injection_egress_requires_approval` (English template in `@muse/shared`, Chinese rendering in Web); private-data tainted Runs continue to emit `tainted_egress_requires_approval`.
- [x] `ApprovalService.list()` resolves revoked policy flags with a single batched `inArray` query (no per-row policy lookup); `ThreadStore.markThreadRead()` invokes `threadDto` once.
- [x] `packages/control-plane/test/ticket01-v10-sentinel-hygiene.test.ts` verifies all behaviors; `scripts/verify-muse.mjs` stays aligned with the accurate injection-only egress reason text.
- [x] All Brake 1 gates (`typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, `check:traceability`) pass without growing any ratcheted file.

## Resolution
- [2026-12-27T15:56:07.304Z] Integrated at 6da7fe7 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
