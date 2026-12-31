# Ticket #02: Event Hooks, Background Sub-agents & Forget Service Four-Module Deep Decomposition

**Status:** resolved
**Blocked by:** 01
**Spec:** `.scratch/muse-bootstrap-v27/spec.md`
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Deeply decompose the remaining 4 giant v27 Control Plane targets** while preserving 100% of existing public exports, all security invariants, and zero circular ESM imports (`[esm-no-cycles]`):
   - `packages/control-plane/src/event-hooks/runner.ts` (`1178 -> <= 320` lines): split backoff/state helpers, HTTP/scripted check execution & SSRF/Sentinel approval coordination, and trigger delivery/notification dispatch into cohesive sibling modules under `packages/control-plane/src/event-hooks/`.
   - `packages/control-plane/src/event-hooks/service.ts` (`751 -> <= 300` lines): split validation/normalization/DTO mapping and event-history queries into cohesive sibling modules under `packages/control-plane/src/event-hooks/`.
   - `packages/control-plane/src/chat/background-subagent-store.ts` (`706 -> <= 300` lines): split constants/DTO serialization/denylist helpers and query/state-transition persistence helpers into cohesive sibling modules under `packages/control-plane/src/chat/`.
   - `packages/control-plane/src/data-controls/forget-service.ts` (`659 -> <= 300` lines): split cross-domain candidate collection/matching (preserving `MAIN_THREAD_ID` and core `SYSTEM_FILE_NAMES` protection) and plan execution/cleanup into cohesive sibling modules under `packages/control-plane/src/data-controls/`.
2. **TDD Seam Tests & Ratchet Tightening**:
   - Add zero-`as` public-seam unit tests in `packages/control-plane/test/ticket02-v27-hooks-subagents-forget-decomposition.test.ts` (strictly type-clean under `[control-plane-test-typecheck]`) verifying Event Hook backoff/validation/SSRF boundaries, Background Sub-agent store denylist & DTO/status transitions, and ForgetService main-thread/core-file protection + plan TTL expiration.
   - Tighten `maxLines` and `targetLines` for all 4 targets in `scripts/loop/ratchet-limits.json` to exact new line counts.

## Acceptance Criteria

- [x] `event-hooks/runner.ts <= 320`, `event-hooks/service.ts <= 300`, `background-subagent-store.ts <= 300`, and `forget-service.ts <= 300` lines with zero removed exports.
- [x] `[esm-no-cycles]`, `[workspace-package-boundary]`, `[control-plane-test-typecheck]`, and all existing Event Hooks, Background Sub-agent, and Forget tests pass cleanly.
- [x] `packages/control-plane/test/ticket02-v27-hooks-subagents-forget-decomposition.test.ts` passes alongside full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.
- [x] `scripts/loop/ratchet-limits.json` ceilings for the 4 targets are tightened to exact line counts.

## Resolution
- [2026-12-31T16:44:36.212Z] Integrated at c33832b via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
