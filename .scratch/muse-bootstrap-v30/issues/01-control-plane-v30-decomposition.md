# Ticket #01: Control Plane Five-Module Deep Decomposition (Space DB Worker/Pool, Proxy Approval, Deep Research & Usage Window)

**Status:** resolved
**Blocked by:** None
**Spec:** `.scratch/muse-bootstrap-v30/spec.md`
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Deeply decompose 5 Control Plane v30 targets** while preserving 100% of public exports, all security invariants, and zero circular ESM imports (`[esm-no-cycles]`):
   - `packages/control-plane/src/artifacts/space-db-worker.ts` (`412 -> <= 200` lines) and `packages/control-plane/src/artifacts/space-db-pool.ts` (`382 -> <= 230` lines):
     - Deduplicate shared SQLite handle/size/WAL-checkpoint/LRU-eviction/pragma/`SQLITE_FULL` logic into `packages/control-plane/src/artifacts/space-db-sqlite-utils.ts`.
     - Extract worker SQL parameter normalization, row/cell serialization, `EXPLAIN` VDBE verification, error mapping, and request execution into `packages/control-plane/src/artifacts/space-db-worker-ops.ts`, leaving `space-db-worker.ts` as the lean `worker_threads` entrypoint plus exported worker request/response types.
     - Extract `SpaceDbWorkerPool` into `packages/control-plane/src/artifacts/space-db-worker-pool.ts` and re-export it from `space-db-pool.ts` so `space-db-pool.ts` focuses on `SpaceDbHandlePool` while preserving every existing export.
   - `packages/control-plane/src/sentinel/proxy-approval.ts` (`412 -> <= 250` lines): extract pure parameter building, redacted-header/body/URL restoration, edited-request Zod validation, payload identity, and coalesce-key derivation into `packages/control-plane/src/sentinel/proxy-approval-params.ts` (re-exporting `buildProxyApprovalParams` and `resolveEditedProxyRequest` from `proxy-approval.ts`), keeping `ProxyApprovalGate` focused on coalescing, cancellation, and realtime broadcasts.
   - `packages/control-plane/src/browser/deep-research-runner.ts` (`395 -> <= 240` lines): extract pure query derivation, search candidate extraction/canonicalization, fetched source parsing, excerpt bounding, `<untrusted_research_source>` XML fencing, prompt constants, and fallback brief synthesis into `packages/control-plane/src/browser/deep-research-helpers.ts`, keeping `runDeepResearch`, `BROWSER_DEEP_RESEARCH_ALLOWED_TOOLS`, and re-exported public types (`DeepResearchSourceItem`, `DeepResearchExecutionOutcome`) in `deep-research-runner.ts`.
   - `packages/control-plane/src/usage/usage-window.ts` (`389 -> <= 200` lines): extract DB-backed `buildThreadTokenStatus`, `estimateFallbackContextTokens`, and `ThreadTokenStatus` into `packages/control-plane/src/usage/thread-token-status.ts` and re-export them from `usage-window.ts`, keeping `usage-window.ts` focused on pure UTC window boundaries, micros/USD formatting, and totals/record DTO mappers.
2. **TDD Seam Tests & Ratchet Tightening**:
   - Add zero-`as` public-seam unit tests in `packages/control-plane/test/ticket01-v30-control-plane-decomposition.test.ts` (strictly type-clean under `[control-plane-test-typecheck]`) covering Space DB shared SQLite/worker/pool seams, Sentinel proxy approval parameter restoration and edited-request validation seams, deep research query/fencing/fallback seams, and usage window/thread token status seams.
   - Tighten `maxLines` and `targetLines` for all 5 targets in `scripts/loop/ratchet-limits.json` to exact new line counts.

## Acceptance Criteria

- [x] `space-db-worker.ts <= 200`, `space-db-pool.ts <= 230`, `proxy-approval.ts <= 250`, `deep-research-runner.ts <= 240`, and `usage-window.ts <= 200` lines with zero removed exports.
- [x] Shared SQLite file-size/WAL-checkpoint/LRU helpers are deduplicated across `space-db-worker.ts` and `space-db-pool.ts` via `space-db-sqlite-utils.ts`.
- [x] `[esm-no-cycles]`, `[workspace-package-boundary]`, `[control-plane-test-typecheck]`, and all existing tests pass cleanly.
- [x] `packages/control-plane/test/ticket01-v30-control-plane-decomposition.test.ts` passes alongside full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability`.
- [x] `scripts/loop/ratchet-limits.json` ceilings for all 5 targets are tightened to exact line counts.

## Resolution
- [2027-01-01T01:06:26.778Z] Integrated at abe3ebf via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
