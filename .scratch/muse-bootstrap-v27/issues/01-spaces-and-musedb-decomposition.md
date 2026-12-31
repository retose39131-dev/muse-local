# Ticket #01: Spaces Runtime & `muse_db` Four-Module Deep Decomposition + Shared SQL Tokenizer

**Status:** resolved
**Blocked by:** None
**Spec:** `.scratch/muse-bootstrap-v27/spec.md`
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Extract Single Shared SQL Tokenizer (`packages/control-plane/src/db/sql-guard-helpers.ts`)**:
   - Deduplicate `SqlToken` and SQL lexing/comment/identifier/string tokenization shared between `packages/control-plane/src/artifacts/space-db.ts` and `packages/control-plane/src/agent/muse-db-tool.ts` into a pure leaf module `packages/control-plane/src/db/sql-guard-helpers.ts` with zero circular dependencies.
   - Both `space-db.ts` (or its extracted SQL validator sibling) and `muse-db-tool.ts` must consume `sql-guard-helpers.ts` without defining local `type SqlToken` duplicates.
2. **Deeply decompose 4 giant v27 Control Plane targets** while preserving 100% of existing public exports, all security invariants, and zero circular ESM imports (`[esm-no-cycles]`):
   - `packages/control-plane/src/artifacts/space-db.ts` (`1189 -> <= 320` lines): split SQL validation/DDL-DML safety analysis, SQLite handle/worker pool management, and schema/query execution helpers into cohesive sibling modules under `packages/control-plane/src/artifacts/` (e.g. `space-db-sql-guard.ts`, `space-db-pool.ts`, `space-db-queries.ts`).
   - `packages/control-plane/src/artifacts/space-action-runner.ts` (`993 -> <= 320` lines): split action sandbox process spawning/IPC framing, RPC dispatch (`ctx.db`, `ctx.state`, `ctx.tool`, `ctx.inference`), and concurrency/budget accounting into cohesive sibling modules under `packages/control-plane/src/artifacts/`.
   - `packages/control-plane/src/artifacts/space-runtime.ts` (`830 -> <= 320` lines): split definition/action persistence & DTO serialization and execution/event orchestration into cohesive sibling modules under `packages/control-plane/src/artifacts/`.
   - `packages/control-plane/src/agent/muse-db-tool.ts` (`743 -> <= 300` lines): split SQL read-only AST/VDBE validation and result formatting helpers into cohesive sibling module(s) under `packages/control-plane/src/agent/` while keeping `muse_db` VDBE allowlist, read-only guards, and row/byte bounds 100% intact.
3. **TDD Seam Tests & Ratchet Tightening**:
   - Add zero-`as` public-seam unit tests in `packages/control-plane/test/ticket01-v27-spaces-and-musedb-decomposition.test.ts` (strictly type-clean under `[control-plane-test-typecheck]`) covering the shared SQL tokenizer (comments, quoted identifiers, strings, multi-statement rejection), `space-db` safety & query seams, `space-action-runner` constants/RPC guardrails, `space-runtime` public seams, and `muse_db` allowlist/VDBE read-only enforcement.
   - Tighten `maxLines` and `targetLines` for all 4 targets in `scripts/loop/ratchet-limits.json` to exact new line counts.

## Acceptance Criteria

- [x] `packages/control-plane/src/db/sql-guard-helpers.ts` is the sole SQL tokenizer consumed by both Spaces DB and `muse_db` (zero duplicate `type SqlToken`).
- [x] `space-db.ts <= 320`, `space-action-runner.ts <= 320`, `space-runtime.ts <= 320`, and `muse-db-tool.ts <= 300` lines with zero removed exports.
- [x] `[esm-no-cycles]`, `[workspace-package-boundary]`, `[control-plane-test-typecheck]`, and all existing M1/M2 Space & `muse_db` tests pass cleanly.
- [x] `packages/control-plane/test/ticket01-v27-spaces-and-musedb-decomposition.test.ts` passes alongside full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.
- [x] `scripts/loop/ratchet-limits.json` ceilings for the 4 targets are tightened to exact line counts.

## Resolution
- [2026-12-31T15:58:06.031Z] Integrated at 92d7cd0 via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
