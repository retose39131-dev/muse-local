# Ticket #03: Control Plane Memory, Ideas, Passkey & Prompt-Injection Four-Module Deep Decomposition

**Status:** resolved
**Blocked by:** 02
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

Four onboarded v17 Control Plane ratchet targets (`386–405` lines) blend orthogonal responsibilities inside single modules:
1. `packages/control-plane/src/memory/memory-embedding.ts` (`405` lines): mixes pure vector similarity & hybrid FTS5/vector scoring math with embedding provider invocation and SQLite `MemoryEmbeddingIndex` orchestration.
2. `packages/control-plane/src/ideas/service.ts` (`403` lines): mixes starter-idea seed data and LLM JSON generation/extraction with `IdeasService` SQLite CRUD.
3. `packages/control-plane/src/auth/passkey-service.ts` (`400` lines): mixes ephemeral challenge storage/pruning and transport/DTO formatting with WebAuthn registration & login verification.
4. `packages/control-plane/src/sentinel/prompt-injection.ts` (`386` lines): mixes signal rule tables, JSON segment extraction, and negated-exfil heuristics with `detectPromptInjection()` and `wrapUntrustedToolOutput()` boundary fencing.

## Scope & Implementation Plan

Decompose all 4 Control Plane v17 targets into cohesive, acyclic deep modules with zero breaking export removals and strict preservation of all security invariants:

1. **`packages/control-plane/src/memory/memory-embedding.ts` (`405 → ≤260` lines)**:
   - Extract pure hybrid scoring & vector math (e.g. `packages/control-plane/src/memory/memory-hybrid-ranking.ts`: `parseEmbedding`, `cosineSimilarity`, `buildFtsRankMap`, `scoreHybridMemory`, `rankHybridCandidates`, `HybridCandidate`), re-exporting every existing public symbol from `memory-embedding.ts`.
2. **`packages/control-plane/src/ideas/service.ts` (`403 → ≤260` lines)**:
   - Extract starter seeds and LLM idea generation / JSON extraction (e.g. `packages/control-plane/src/ideas/ideas-generator.ts`), keeping `IdeasService` focused on CRUD and orchestration with zero export removals.
3. **`packages/control-plane/src/auth/passkey-service.ts` (`400 → ≤260` lines)**:
   - Extract challenge persistence/expiry and row-to-DTO helpers (e.g. `packages/control-plane/src/auth/passkey-challenges.ts`) while keeping `PasskeyService` and all exported interfaces/methods intact and acyclic.
4. **`packages/control-plane/src/sentinel/prompt-injection.ts` (`386 → ≤260` lines)**:
   - Extract signal rule definitions and JSON/text segment extraction (e.g. `packages/control-plane/src/sentinel/prompt-injection-rules.ts`), **preserving every `[sentinel-prompt-injection]` invariant verbatim** (`isUntrustedOutputTool`, `detectPromptInjection`, and unconditional `<untrusted_tool_output>` escaping to `&lt;` in `wrapUntrustedToolOutput` with zero early-return bypass). Update guardrail paths in `scripts/loop/check-guardrails.mjs` only if needed without weakening any check.
5. **Ratchet & Tests**:
   - Tighten `maxLines` and `targetLines` for all 4 modules in `scripts/loop/ratchet-limits.json` to exact post-decomposition `countLines()` values (`<= 260` each).
   - Add comprehensive behavior tests (`packages/control-plane/test/ticket03-v17-control-plane-modules.test.ts`) covering all 4 decomposed module families (including adversarial prompt-injection boundary tag escaping, hybrid ranking math, challenge expiry/consumption, and idea JSON extraction) plus an ESM static import-graph cycle assertion verifying zero circular imports.

## Acceptance Criteria

- [x] All 4 Control Plane v17 targets drop to `<= 260` lines (`memory-embedding.ts`, `ideas/service.ts`, `passkey-service.ts`, `prompt-injection.ts`) with exact ceilings tightened in `scripts/loop/ratchet-limits.json`.
- [x] Zero breaking export removals and zero circular ESM imports among extracted modules.
- [x] `[sentinel-prompt-injection]` and all existing security tests continue passing with zero weakening.
- [x] Behavior tests and acyclic ESM import assertions pass in `packages/control-plane/test/ticket03-v17-control-plane-modules.test.ts`.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T02:25:13.924Z] Integrated at f479918 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
