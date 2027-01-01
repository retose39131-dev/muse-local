# Ticket #02: Cross-Package Four-Module Deep Decomposition (Browser Transfer, Self-Improvement Loops, Goal Subgoals & Space Protocol)

**Status:** resolved
**Blocked by:** 01
**Spec:** `.scratch/muse-bootstrap-v29/spec.md`
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Deeply decompose the remaining 4 v29 targets across Sandbox, Control Plane, and Web** while preserving 100% of public exports, zero circular ESM imports (`[esm-no-cycles]`), and zero cross-package relative imports (`[workspace-package-boundary]`):
   - `packages/sandbox/src/browser-transfer-actions.ts` (`457 -> <= 260` lines): split browser download execution/size-enforcement (`browser-download-actions.ts`) and upload/path-validation (`browser-upload-actions.ts`), keeping `browser-transfer-actions.ts` as the clean public facade with zero breaking exports.
   - `packages/control-plane/src/self-improvement/loops.ts` (`446 -> <= 250` lines): split memory-hygiene deduplication (`loops-memory.ts`) and skill/dossier audit (`loops-skills.ts`) helpers into cohesive sibling modules.
   - `packages/control-plane/src/goals/goal-subgoals-service.ts` (`415 -> <= 250` lines): extract subgoal/progress validation, percentage calculation, and DTO mapping into `packages/control-plane/src/goals/goal-subgoals-helpers.ts`.
   - `packages/web/src/lib/space-state-protocol.ts` (`442 -> <= 250` lines): split pure state canonicalization/serialization/queueing helpers into `packages/web/src/lib/space-state-codec.ts` while keeping `space-state-protocol.ts` pure (zero React or `components/` imports) and preserving `[space-state-protocol-isolation]` 100%.
2. **TDD Seam Tests & Ratchet Tightening**:
   - Add zero-`as` unit tests in `packages/control-plane/test/ticket02-v29-loops-and-goals.test.ts` (type-clean under `[control-plane-test-typecheck]`), `packages/sandbox/test/ticket02-v29-browser-transfer.test.ts`, and `packages/web/test/ticket02-v29-space-state-protocol.test.ts` (type-clean under `[web-test-typecheck]`).
   - Tighten `maxLines` and `targetLines` for all 4 targets in `scripts/loop/ratchet-limits.json` to exact new line counts.

## Acceptance Criteria

- [x] `browser-transfer-actions.ts <= 260`, `self-improvement/loops.ts <= 250`, `goal-subgoals-service.ts <= 250`, and `space-state-protocol.ts <= 250` lines with zero removed exports.
- [x] `[esm-no-cycles]`, `[workspace-package-boundary]`, `[space-state-protocol-isolation]`, `[control-plane-test-typecheck]`, and `[web-test-typecheck]` all pass cleanly.
- [x] All 3 new TDD suites pass alongside full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.
- [x] `scripts/loop/ratchet-limits.json` ceilings for the 4 targets are tightened to exact line counts.

## Resolution
- [2026-12-31T22:38:41.663Z] Integrated at 76f20cc via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
