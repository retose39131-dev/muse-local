# Muse Local Bootstrap v29: 8-Module Deep Decomposition (API Access, `muse_db` Guard, LLM Retry, Browser Runner/Transfer, Self-Improvement Loops, Goal Subgoals & Space Protocol), 70-Check Live Proof & `[web-lib-never-imports-components]` AST Guardrail

**Status:** ready-for-agent
**Branch:** `feat/bootstrap-v29` (branched from merged `main` at `7699d5a`)
**Skills:** .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/to-spec/SKILL.md, .agents/skills/to-tickets/SKILL.md, .agents/skills/software-factory/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/retro/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md

## 1. Strategic Objective

Build directly on merged `main` (`7699d5a`) as Loop 4 of the 5-loop consolidation campaign (`v26 -> v30`) to deeply decompose all 8 onboarded v29 ratchet targets (`415–457` lines each across Control Plane, Sandbox, and Web), expand real-browser live verification to **70 checks**, encode the repo-wide AST layering guardrail `[web-lib-never-imports-components]`, lock exact strict ratchets across **206 controlled files**, and onboard the final 8 targets for Loop 5 (`v30`):

1. **Security, LLM & Browser Control Plane Four-Module Deep Decomposition (Ticket #01)**
   - Deeply decompose `packages/control-plane/src/credentials/api-access-service.ts` (`457 -> <= 260`), `packages/control-plane/src/agent/muse-db-guard.ts` (`452 -> <= 260`, preserving `[sql-guard-single-tokenizer]`), `packages/control-plane/src/llm/retry.ts` (`444 -> <= 250`), and `packages/control-plane/src/browser/governed-tool-runner.ts` (`443 -> <= 260`).
   - Preserve 100% of public exports, zero circular ESM imports (`[esm-no-cycles]`), zero security regressions, zero-`as` TDD seam tests (`packages/control-plane/test/ticket01-v29-security-llm-browser-decomposition.test.ts`), and tightened `ratchet-limits.json` baselines.
2. **Cross-Package Four-Module Deep Decomposition (Browser Transfer, Self-Improvement Loops, Goal Subgoals & Space Protocol) (Ticket #02)**
   - Deeply decompose `packages/sandbox/src/browser-transfer-actions.ts` (`457 -> <= 260`), `packages/control-plane/src/self-improvement/loops.ts` (`446 -> <= 250`), `packages/control-plane/src/goals/goal-subgoals-service.ts` (`415 -> <= 250`), and `packages/web/src/lib/space-state-protocol.ts` (`442 -> <= 250`, preserving `[space-state-protocol-isolation]`).
   - Preserve 100% of public exports, zero circular ESM imports, zero cross-package relative imports (`[workspace-package-boundary]`), zero-`as` TDD seam tests across Control Plane, Sandbox, and Web, and tightened `ratchet-limits.json` baselines.
3. **Live Verification Expansion to 70 Checks (Goals Subgoals/Progress & Library Filter Live UI) (Ticket #03)**
   - Expand `scripts/verify-muse.mjs` with Check 70 (`feature.goals_subgoals_progress_and_library_filter_live`, screenshot `66-goals-subgoals-and-library-filter.png`) proving live Goals subgoal/progress UI & API (`Cache-Control: no-store`), Library view filter controls (`library-filter-documents` / All), and clean `finally` teardown with `pageErrors = 0, consoleErrors = 0`.
   - Encode `[verify-goals-subgoals-and-library-filter]` in `scripts/loop/check-guardrails.mjs` and synchronize `.agents/skills/verify-muse/**/*.md` & `.agents/skills/muse-bootstrap-loop/SKILL.md` under `[verify-doc-sync]` and `[guard-doc-sync]`.
4. **v29 Retrospective, `[web-lib-never-imports-components]` AST Guardrail, Strict Ratchet Lock-In (206 Controlled Files) & v30 Target Onboarding (Ticket #04)**
   - Audit `muse-bootstrap-v29` into `.scratch/muse-bootstrap-v29/retro.md` (portable repo-relative paths only).
   - Encode repo-wide TypeScript AST guardrail `[web-lib-never-imports-components]` in `scripts/loop/check-guardrails.mjs` scanning every non-test `.ts`/`.tsx` module under `packages/web/src/lib/` (fail-closed) to reject runtime imports/re-exports targeting `packages/web/src/components/` (`../components/...` or `@/components/...`), backed by >= 8 built-in in-memory valid/violation self-test fixtures.
   - Lock exact `--strict-ratchet` ceilings across all 198 existing controlled files and onboard the next 8 largest unratcheted production code modules (`ownerTicket: "30"`) for **206 controlled files total**, refresh skill docs, and record fresh 70/70 proof!

## 2. Wave Plan & Dependency Graph

- **Wave 1 (All 8 v29 Ratchet Targets Deeply Decomposed across Control Plane, Sandbox & Web)**: `01` -> `02`
- **Wave 2 (70-Check Live Proof + v29 Retro & Layering AST Guardrail Bootstrap)**: `03` (blocked by `02`) -> `04` (blocked by `03`)

## 3. Non-Negotiable Architecture & Process Contracts

- Strictly follow `AGENTS.md`, `GLOSSARY.md`, `.agents/skills/shadcn/SKILL.md`, `.agents/skills/poteto-tdd/SKILL.md`, and `.agents/skills/codebase-design/SKILL.md`.
- Every non-merge commit includes a valid `Skills:` trailer; every ticket clears remote Brake 1 + Brake 2 (`opencode-go/deepseek-v4.1-flash`, `xhigh` via Rex on `192.168.101.225`) and local macOS Brake 3 (`pnpm test:browser` + `pnpm run verify:muse`).
