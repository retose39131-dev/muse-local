# Ticket #01: Control Plane Runtime Four-Module Deep Decomposition (Script Hooks, Background Sub-agents & Auto-Compaction)

**Status:** resolved
**Blocked by:** None
**Spec:** `.scratch/muse-bootstrap-v28/spec.md`
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Deeply decompose 4 Control Plane runtime v28 targets** while preserving 100% of existing public exports, all security/resilience invariants, and zero circular ESM imports (`[esm-no-cycles]`):
   - `packages/control-plane/src/event-hooks/script-runner.ts` (`607 -> <= 280` lines): extract protocol parsing, state size/JSON validation, and sandbox invocation helpers into cohesive sibling module(s) under `packages/control-plane/src/event-hooks/`.
   - `packages/control-plane/src/chat/background-subagent-service.ts` (`578 -> <= 280` lines): extract handoff/reaper/lifecycle orchestration helpers into cohesive sibling module(s) under `packages/control-plane/src/chat/`.
   - `packages/control-plane/src/chat/background-subagent-loop.ts` (`564 -> <= 280` lines): extract tool execution/sentinel gating and model-turn/prompt helpers into cohesive sibling module(s) under `packages/control-plane/src/chat/`.
   - `packages/control-plane/src/chat/auto-compaction.ts` (`564 -> <= 280` lines): extract message-window splitting, token estimation, and compaction summary execution helpers into cohesive sibling module(s) under `packages/control-plane/src/chat/`.
2. **TDD Seam Tests & Ratchet Tightening**:
   - Add zero-`as` public-seam unit tests in `packages/control-plane/test/ticket01-v28-runtime-decomposition.test.ts` (strictly type-clean under `[control-plane-test-typecheck]`) covering script-hook protocol/error seams, auto-compaction splitting & token estimation seams, and background sub-agent lifecycle/tool-denylist boundaries.
   - Tighten `maxLines` and `targetLines` for all 4 targets in `scripts/loop/ratchet-limits.json` to exact new line counts.

## Acceptance Criteria

- [x] `script-runner.ts <= 280`, `background-subagent-service.ts <= 280`, `background-subagent-loop.ts <= 280`, and `auto-compaction.ts <= 280` lines with zero removed exports.
- [x] `[esm-no-cycles]`, `[workspace-package-boundary]`, `[control-plane-test-typecheck]`, and all existing script-hook, background sub-agent, and auto-compaction tests pass cleanly.
- [x] `packages/control-plane/test/ticket01-v28-runtime-decomposition.test.ts` passes alongside full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.
- [x] `scripts/loop/ratchet-limits.json` ceilings for the 4 targets are tightened to exact line counts.

## Resolution
- [2026-12-31T18:56:42.851Z] Integrated at 3b80e73 via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
