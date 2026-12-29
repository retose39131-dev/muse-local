# Ticket #03: Shared & Control Plane Four-Module Deep Decomposition (v23 Targets)

**Status:** resolved
**Blocked by:** 02
**Spec:** `.scratch/muse-bootstrap-v23/spec.md`
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

Decompose the 4 Shared & Control Plane onboarded v23 ratchet targets into deep, cohesive, independently testable modules while reducing every target to `<= 260` lines (zero breaking export removals, zero circular ESM imports under `[esm-no-cycles]`, zero cross-package relative imports under `[workspace-package-boundary]`, and full preservation of `[sentinel-prompt-injection]` and all existing guardrails):

1. **`packages/shared/src/sentinel-types.ts` (`315 -> <= 260` lines)**:
   - Split cleanly along domain boundaries (e.g. extract Approval DTO/request/status schemas into `packages/shared/src/sentinel-approval-types.ts` or Policy/Passthrough/Stand-in token types into a dedicated sibling) and re-export every existing type, constant, and Zod schema from `packages/shared/src/sentinel-types.ts` (and `packages/shared/src/index.ts` indirectly via `sentinel.ts`) so `@muse/shared` public exports remain 100% identical.
2. **`packages/control-plane/src/chat/takeover-browser-ops.ts` (`310 -> <= 260` lines)**:
   - Extract pure takeover snapshot/error/formatting helpers (`TakeoverPageSnapshot`, `TakeoverSyncPayload`, `TakeoverActivation`, `mapBrowserRpcError`, `formatTakeoverHandbackContent`, `buildTakeoverSyncPayload`, `toTakeoverPageSnapshot`) into a focused sibling module (e.g. `packages/control-plane/src/chat/takeover-browser-helpers.ts`) and re-export them from `takeover-browser-ops.ts`.
   - Keep `[sentinel-prompt-injection]` 100% green without weakening any assertion (if any guardrail token moves to the sibling, update `scripts/loop/check-guardrails.mjs` and `.agents/skills/muse-bootstrap-loop/SKILL.md` cleanly to assert both the composer and helper).
3. **`packages/control-plane/src/chat/thread-tools.ts` (`310 -> <= 260` lines)**:
   - Extract cohesive tool definition groups (e.g. routine/goal/memory/idea tool builders or shared parameter schemas/helpers) into a focused sibling module (e.g. `packages/control-plane/src/chat/thread-tool-builders.ts`) while keeping `createThreadAgentTools` and all exported symbols intact in `thread-tools.ts`.
4. **`packages/control-plane/src/sentinel/policy-service.ts` (`310 -> <= 260` lines)**:
   - Extract pure constraint normalization, validation, row-to-DTO mapping, and site/action allow-policy matching builders (`normalizeNullable`, `normalizeConstraintFields`, `hasConstraint`, `toPolicyDto`, `buildRememberedPolicySpec`) into a focused sibling module (e.g. `packages/control-plane/src/sentinel/policy-helpers.ts`) while keeping `PolicyService` and all exported symbols intact in `policy-service.ts`.
5. **Tighten Ratchet Limits & TDD Public-Seam Tests**:
   - Update `scripts/loop/ratchet-limits.json` `maxLines` and `targetLines` for all 4 decomposed files to their exact new `countLines()` values (`<= 260`).
   - Add public-seam unit tests in `packages/control-plane/test/ticket03-v23-backend-modules.test.ts` (strictly type-clean under `[control-plane-test-typecheck]`) and `packages/shared/test/ticket03-v23-sentinel-types.test.ts` covering Shared sentinel schemas/types, takeover snapshot fencing & error mapping, thread tool execution contracts, and `PolicyService` create/update/reorder/remember-allow semantics.

## Acceptance Criteria

- [x] All 4 target files (`sentinel-types.ts`, `takeover-browser-ops.ts`, `thread-tools.ts`, `policy-service.ts`) are `<= 260` lines with zero removed public exports and tightened `scripts/loop/ratchet-limits.json` ceilings.
- [x] Zero circular ESM imports (`[esm-no-cycles]`), zero cross-package relative imports (`[workspace-package-boundary]`), and zero Control Plane test TS diagnostics (`[control-plane-test-typecheck]`).
- [x] New Shared & Control Plane unit tests pass, plus full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.

## Resolution
- [2026-12-29T23:39:06.939Z] Integrated at 836b81d via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
