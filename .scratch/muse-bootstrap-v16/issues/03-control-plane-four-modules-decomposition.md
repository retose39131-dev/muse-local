# Ticket #03: Control Plane Four-Module Deep Decomposition

**Status:** resolved
**Blocked by:** 02
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

Four onboarded v16 Control Plane ratchet targets (`408–428` lines) blend orthogonal responsibilities inside single modules:
1. `packages/control-plane/src/artifacts/artifact-tool-helpers.ts` (`428` lines): mixes workspace path normalization & artifact publishing helpers with 6 AI tool factory definitions (`list`, `read`, `delete`, `createSpace`, `createDocument`, `update`).
2. `packages/control-plane/src/sentinel/policy-defaults.ts` (`410` lines): mixes HTTP header & loopback/tainted-egress helper predicates with the large `defaultDecision()` branch tree covering tools, connectors, browser actions, and HTTP requests.
3. `packages/control-plane/src/sandbox/browser-tool-handlers.ts` (`409` lines): packs Sentinel action normalization (`browserAction`) and every browser tool execution case (`navigate`, `read`, `snapshot`, `click`, `fill`, `screenshot`, `tabs`, `credential fill`, etc.) into one large `executeBrowserTool()` switch.
4. `packages/control-plane/src/sentinel/service.ts` (`408` lines): blends `SentinelService` lifecycle orchestration with dry-run simulation normalization/evaluation (`simulate()`) and task-scoped approval grant matching (`taskActionMatches`, `hasTaskGrant`).

## Scope & Implementation Plan

Decompose all 4 Control Plane v16 targets into cohesive, acyclic deep modules with zero breaking export removals and strict preservation of every Sentinel security invariant:

1. **`packages/control-plane/src/artifacts/artifact-tool-helpers.ts` (`428 → ≤300` lines)**:
   - Extract cohesive workspace/publishing utilities and/or read vs write tool factories into sibling modules (e.g. `artifact-workspace-publish.ts` and/or `artifact-write-tools.ts`), re-exporting all existing public exports from `artifact-tool-helpers.ts`.
2. **`packages/control-plane/src/sentinel/policy-defaults.ts` (`410 → ≤300` lines)**:
   - Extract cohesive domain decision helpers (e.g. `policy-default-helpers.ts` for header normalization, loopback IPv4 literal checking, telemetry & tainted-egress fail-safe helpers, or tool/connector vs HTTP default evaluation) while keeping `policy-defaults.ts` exporting every existing symbol (`PolicyDecision`, `EvaluatePolicyOptions`, `defaultDecision`, `isLoopbackIpv4Literal`, `isTrustedLoopbackHost`, `taintedEgressReasonCode`, `taintedEgressHostFor`).
   - Preserve fail-safe allowlist semantics on `taintedEgressReasonCode()` and strict IPv4 octet parsing on `isLoopbackIpv4Literal()`; synchronize `[sentinel-loopback]` in `scripts/loop/check-guardrails.mjs` only if the implementation moves to a sibling module (never weaken the guard).
3. **`packages/control-plane/src/sandbox/browser-tool-handlers.ts` (`409 → ≤300` lines)**:
   - Extract cohesive browser action builders and/or focused operation handlers (e.g. `browser-tool-actions.ts` / `browser-interaction-handlers.ts`) while keeping `BrowserToolExecutionDeps`, `browserAction`, and `executeBrowserTool` exported identically from `browser-tool-handlers.ts`.
4. **`packages/control-plane/src/sentinel/service.ts` (`408 → ≤300` lines)**:
   - Extract dry-run simulation normalization/evaluation (e.g. `sentinel-simulator.ts`) and task-scoped approval grant matching (e.g. `task-grant-matcher.ts`) so `SentinelService` stays a clean orchestrating facade with identical public methods and signatures.
   - Preserve `[sentinel-simulator]` strictly (zero side effects: `simulate()` never calls `audit.append()`, never creates approvals, never mutates Run taint) and synchronize `[sentinel-simulator]` path checks in `scripts/loop/check-guardrails.mjs` if simulator internals move to a sibling module without weakening any assertion.
5. **Ratchet & Acyclic Verification**:
   - Tighten `maxLines` and `targetLines` for all 4 modules in `scripts/loop/ratchet-limits.json` to exact post-decomposition `countLines()` values (`<= 300` each).
   - Add behavior-level unit tests (`packages/control-plane/test/ticket03-v16-control-plane-modules.test.ts`) covering all 4 decomposed module families plus an ESM static import-graph cycle assertion verifying zero circular imports across all extracted modules.

## Acceptance Criteria

- [x] All 4 Control Plane v16 targets drop cleanly to `<= 300` lines (`artifact-tool-helpers.ts`, `policy-defaults.ts`, `browser-tool-handlers.ts`, `sentinel/service.ts`) with exact ceilings tightened in `scripts/loop/ratchet-limits.json`.
- [x] Zero breaking export removals and zero circular ESM imports among extracted modules.
- [x] All Sentinel security invariants (`[sentinel-loopback]`, `[sentinel-simulator]`, fail-safe `taintedEgressReasonCode`, task-scoped edited-parameter grant matching) remain intact and guardrail-enforced.
- [x] Behavior unit tests in `packages/control-plane/test/ticket03-v16-control-plane-modules.test.ts` cover every extracted deep module and assert acyclic ESM imports.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-28T23:10:04.163Z] Integrated at 0aa631b via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
