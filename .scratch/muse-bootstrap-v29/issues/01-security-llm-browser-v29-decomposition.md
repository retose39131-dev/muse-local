# Ticket #01: Security, LLM & Browser Control Plane Four-Module Deep Decomposition (v29 Targets)

**Status:** ready-for-agent
**Blocked by:** None
**Spec:** `.scratch/muse-bootstrap-v29/spec.md`
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Deeply decompose 4 Control Plane v29 targets** while preserving 100% of public exports, all security invariants, and zero circular ESM imports (`[esm-no-cycles]`):
   - `packages/control-plane/src/credentials/api-access-service.ts` (`457 -> <= 260` lines): extract request/DTO normalization, secret masking, and Vault/Stand-in Token binding helpers into cohesive sibling module(s) under `packages/control-plane/src/credentials/`.
   - `packages/control-plane/src/agent/muse-db-guard.ts` (`452 -> <= 260` lines): split VDBE opcode allowlist verification from SQL clause/table/CTE structural analysis (e.g. `muse-db-vdbe.ts`), keeping `[sql-guard-single-tokenizer]` 100% green (both modules consume `../db/sql-guard-helpers.js` with zero local `type SqlToken`).
   - `packages/control-plane/src/llm/retry.ts` (`444 -> <= 250` lines): split HTTP status, Retry-After header parsing, and error-chain classification into `packages/control-plane/src/llm/retry-classify.ts`, keeping `retry.ts` focused on retry policy, backoff timing, and retry loop execution.
   - `packages/control-plane/src/browser/governed-tool-runner.ts` (`443 -> <= 260` lines): extract tool-governance/taint execution and metered model-turn helpers into cohesive sibling module(s) under `packages/control-plane/src/browser/`.
2. **TDD Seam Tests & Ratchet Tightening**:
   - Add zero-`as` public-seam unit tests in `packages/control-plane/test/ticket01-v29-security-llm-browser-decomposition.test.ts` (strictly type-clean under `[control-plane-test-typecheck]`) covering API access helpers, `muse_db` VDBE/SQL guard seams, LLM retry classification/backoff, and governed browser tool runner seams.
   - Tighten `maxLines` and `targetLines` for all 4 targets in `scripts/loop/ratchet-limits.json` to exact new line counts.

## Acceptance Criteria

- [ ] `api-access-service.ts <= 260`, `muse-db-guard.ts <= 260`, `llm/retry.ts <= 250`, and `governed-tool-runner.ts <= 260` lines with zero removed exports.
- [ ] `[esm-no-cycles]`, `[workspace-package-boundary]`, `[sql-guard-single-tokenizer]`, `[control-plane-test-typecheck]`, and all existing tests pass cleanly.
- [ ] `packages/control-plane/test/ticket01-v29-security-llm-browser-decomposition.test.ts` passes alongside full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.
- [ ] `scripts/loop/ratchet-limits.json` ceilings for the 4 targets are tightened to exact line counts.
