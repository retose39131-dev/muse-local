# Ticket #02: Cross-Package Four-Module Deep Decomposition (Self-Improvement, Space Bootstrap, Shared Event Hooks & `useSpaceState`)

**Status:** resolved
**Blocked by:** 01
**Spec:** `.scratch/muse-bootstrap-v28/spec.md`
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Deeply decompose the remaining 4 v28 targets across Control Plane, Shared, and Web** while preserving 100% of public exports, zero circular ESM imports (`[esm-no-cycles]`), and zero cross-package relative imports (`[workspace-package-boundary]`):
   - `packages/control-plane/src/self-improvement/service.ts` (`486 -> <= 260` lines): extract persistence/DTO mapping and scheduling/sweep helpers into cohesive sibling module(s) under `packages/control-plane/src/self-improvement/`.
   - `packages/control-plane/src/artifacts/space-action-bootstrap.ts` (`481 -> <= 240` lines): split the hardened child-process bootstrap script into cohesive composable script-fragment modules (e.g. `space-action-bootstrap-sandbox.ts` and `space-action-bootstrap-rpc.ts`) assembled into `SPACE_ACTION_BOOTSTRAP_SCRIPT` while keeping the runtime sandbox protections and RPC contract 100% identical.
   - `packages/shared/src/event-hooks.ts` (`476 -> <= 250` lines): split constants/validators and Zod request/response schemas cleanly into `packages/shared/src/event-hooks-schemas.ts` (re-exported by `packages/shared/src/event-hooks.ts` so every `@muse/shared` export stays intact).
   - `packages/web/src/hooks/use-space-state.ts` (`489 -> <= 260` lines): extract pure state canonicalization, serialization, invocation deduplication, message queue bounding, and keepalive persistence helpers into `packages/web/src/lib/space-state-protocol.ts`, keeping `use-space-state.ts` StrictMode-safe under `[no-unguarded-hook-async-effect]`.
2. **TDD Seam Tests & Ratchet Tightening**:
   - Add zero-`as` tests in `packages/control-plane/test/ticket02-v28-self-improvement-and-bootstrap.test.ts` (type-clean under `[control-plane-test-typecheck]`) verifying `SPACE_ACTION_BOOTSTRAP_SCRIPT` integrity (valid JavaScript syntax + hardened sandbox/RPC sections) and `SelfImprovementService` settings/schedule seams.
   - Add zero-`as` tests in `packages/web/test/ticket02-v28-space-state.test.tsx` (type-clean under `[web-test-typecheck]`) verifying `space-state-protocol.ts` canonicalization/dedup/queue helpers and `useSpaceState` unmount cleanup.
   - Tighten `maxLines` and `targetLines` for all 4 targets in `scripts/loop/ratchet-limits.json` to exact new line counts.

## Acceptance Criteria

- [x] `self-improvement/service.ts <= 260`, `space-action-bootstrap.ts <= 240`, `packages/shared/src/event-hooks.ts <= 250`, and `use-space-state.ts <= 260` lines with zero removed exports.
- [x] `[esm-no-cycles]`, `[workspace-package-boundary]`, `[no-unguarded-hook-async-effect]`, `[control-plane-test-typecheck]`, and `[web-test-typecheck]` all pass cleanly.
- [x] Both new TDD suites pass alongside full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.
- [x] `scripts/loop/ratchet-limits.json` ceilings for the 4 targets are tightened to exact line counts.

## Resolution
- [2026-12-31T19:36:36.959Z] Integrated at 132459f via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
