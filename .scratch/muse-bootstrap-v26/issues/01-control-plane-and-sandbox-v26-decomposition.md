# Ticket #01: Control Plane & Sandbox Five-Module Deep Decomposition (v26 Targets)

**Status:** resolved
**Blocked by:** None
**Spec:** `.scratch/muse-bootstrap-v26/spec.md`
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Deeply decompose the 4 Control Plane + 1 Sandbox onboarded v26 ratchet targets** while preserving every existing public export and zero circular ESM imports (`[esm-no-cycles]`):
   - `packages/control-plane/src/connectors/mcp/stdio-transport.ts` (`291 -> <= 240` lines): extract pure stdio framing / process-env / graceful-shutdown helpers into a cohesive sibling module (e.g. `stdio-process-helpers.ts`) so `StdioTransport` focuses cleanly on lifecycle and JSON-RPC request/notification routing.
   - `packages/control-plane/src/assistant/assistant-avatar.ts` (`290 -> <= 240` lines): extract pure data-URL decoding, MIME validation, and Assistant profile DTO / normalization helpers into a cohesive sibling module (e.g. `assistant-avatar-codec.ts`), keeping `removeAvatarFile`, `prepareAssistantAvatarUpdate`, `applyTransactionalAvatarUpdate`, and `readStoredAssistantAvatar` exported from `assistant-avatar.ts` with 100% `[avatar-atomicity-and-remaining-no-store]` compliance.
   - `packages/control-plane/src/web/providers.ts` (`285 -> <= 240` lines): extract DuckDuckGo HTML / attribute parsing & JSON result normalization into a cohesive sibling module (e.g. `provider-parsers.ts`), keeping `buildSearchRequest`, `executeSearchRequest`, `SearchProviderError`, and existing types cleanly exported from `providers.ts`.
   - `packages/sandbox/src/a11y-sensitive-eval.ts` (`285 -> <= 250` lines): extract exported types (`EvalElement`, `EvalRoot`, `RawSensitivePageEntry`) into `packages/sandbox/src/a11y-sensitive-types.ts` (re-exported by `a11y-sensitive-eval.ts`) and tighten `evaluateSensitivePageFields` internals while keeping the evaluated function 100% self-contained with zero outer-scope captures so `[sandbox-page-evaluate]` passes cleanly.
   - `packages/control-plane/src/sentinel/security-overview-helpers.ts` (`219` lines): audit and keep `<= 219` lines with clean cohesive exports and seam test coverage.
2. **TDD Seam Tests & Ratchet Tightening**:
   - Add zero-`as` public-seam unit tests in `packages/control-plane/test/ticket01-v26-control-plane-modules.test.ts` (strictly type-clean under `[control-plane-test-typecheck]`) covering `assistant-avatar` decoding/transactional rollback, `web/providers` request building + DuckDuckGo/JSON parsing, `stdio-transport` framing/error handling, and `security-overview-helpers` builders.
   - Add public-seam unit tests in `packages/sandbox/test/ticket01-v26-a11y-sensitive-eval.test.ts` exercising `evaluateSensitivePageFields` redaction behavior.
   - Tighten `maxLines` and `targetLines` for all 5 targets in `scripts/loop/ratchet-limits.json` to match their new exact line counts (`check-guardrails.mjs` passes with 0 violations).

## Acceptance Criteria

- [x] `stdio-transport.ts <= 240`, `assistant-avatar.ts <= 240`, `web/providers.ts <= 240`, `a11y-sensitive-eval.ts <= 250`, and `security-overview-helpers.ts <= 219` lines with zero removed exports.
- [x] `[esm-no-cycles]`, `[workspace-package-boundary]`, `[avatar-atomicity-and-remaining-no-store]`, `[sandbox-page-evaluate]`, and `[control-plane-test-typecheck]` all pass cleanly.
- [x] `packages/control-plane/test/ticket01-v26-control-plane-modules.test.ts` and `packages/sandbox/test/ticket01-v26-a11y-sensitive-eval.test.ts` pass alongside full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.
- [x] `scripts/loop/ratchet-limits.json` ceilings for the 5 targets are tightened to exact line counts.

## Resolution
- [2026-12-31T12:56:01.679Z] Integrated at b950f94 via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
