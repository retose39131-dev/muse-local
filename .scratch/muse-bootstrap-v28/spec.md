# Muse Local Bootstrap v28: 8-Module Deep Decomposition (Sub-agents, Auto-Compaction, Script Hooks, Self-Improvement, Space Bootstrap/State, Shared Event Hooks), 69-Check Live Proof & Retro Bootstrap

**Status:** ready-for-agent
**Branch:** `feat/bootstrap-v28` (branched from merged `main` at `61a439b`)
**Skills:** .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/to-spec/SKILL.md, .agents/skills/to-tickets/SKILL.md, .agents/skills/software-factory/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/retro/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md

## 1. Strategic Objective

Build directly on merged `main` (`61a439b`) as Loop 3 of the 5-loop consolidation campaign (`v26 -> v30`) to deeply decompose all 8 onboarded v28 ratchet targets (`476–607` lines each across Control Plane, Web, and Shared), expand real-browser live verification to **69 checks** proving per-thread browser state isolation and Skills catalog API hygiene, encode a structural Space-state/bootstrap guardrail, lock exact strict ratchets across **198 controlled files**, and onboard the next 8 largest unratcheted modules for `v29`:

1. **Control Plane Runtime Four-Module Deep Decomposition (Script Hooks, Background Sub-agents & Auto-Compaction) (Ticket #01)**
   - Deeply decompose `packages/control-plane/src/event-hooks/script-runner.ts` (`607 -> <= 280`), `packages/control-plane/src/chat/background-subagent-service.ts` (`578 -> <= 280`), `packages/control-plane/src/chat/background-subagent-loop.ts` (`564 -> <= 280`), and `packages/control-plane/src/chat/auto-compaction.ts` (`564 -> <= 280`).
   - Preserve 100% of public exports, zero circular ESM imports (`[esm-no-cycles]`), all security invariants (script hook path/state limits, prompt-injection fencing, proxy auth revocation, taint propagation), zero-`as` TDD seam tests (`packages/control-plane/test/ticket01-v28-runtime-decomposition.test.ts`), and tightened `ratchet-limits.json` baselines.
2. **Cross-Package Four-Module Deep Decomposition (Self-Improvement, Space Bootstrap, Shared Event Hooks & `useSpaceState`) (Ticket #02)**
   - Deeply decompose `packages/control-plane/src/self-improvement/service.ts` (`486 -> <= 260`), `packages/control-plane/src/artifacts/space-action-bootstrap.ts` (`481 -> <= 240`), `packages/shared/src/event-hooks.ts` (`476 -> <= 250`), and `packages/web/src/hooks/use-space-state.ts` (`489 -> <= 260`).
   - Preserve 100% of public exports, identical hardened bootstrap runtime script semantics, StrictMode-safe unmount cleanup under `[no-unguarded-hook-async-effect]`, zero circular ESM imports, zero cross-package relative imports (`[workspace-package-boundary]`), zero-`as` TDD tests (`packages/control-plane/test/ticket02-v28-self-improvement-and-bootstrap.test.ts` and `packages/web/test/ticket02-v28-space-state.test.tsx`), and tightened `ratchet-limits.json` baselines.
3. **Live Verification Expansion to 69 Checks (Per-Thread Browser Isolation & Skills Catalog) (Ticket #03)**
   - Expand `scripts/verify-muse.mjs` with Check 69 (`feature.browser_thread_isolation_and_skills_catalog_live`, screenshot `65-browser-thread-isolation-and-skills.png`) proving per-thread `GET /api/browser/state?threadId=...` isolation (switching to a disposable side Thread never leaks Main Chat's active browser state or floating browser card) and authenticated Skills/workspace catalog verification (`Cache-Control: no-store`, built-in skills present, clean `finally` teardown, `pageErrors = 0, consoleErrors = 0`).
   - Encode `[verify-browser-isolation-and-skills]` in `scripts/loop/check-guardrails.mjs` and synchronize `.agents/skills/verify-muse/**/*.md` & `.agents/skills/muse-bootstrap-loop/SKILL.md` under `[verify-doc-sync]` and `[guard-doc-sync]`.
4. **v28 Retrospective, `[space-state-protocol-isolation]` Guardrail, Strict Ratchet Lock-In (198 Controlled Files) & v29 Target Onboarding (Ticket #04)**
   - Audit `muse-bootstrap-v28` into `.scratch/muse-bootstrap-v28/retro.md` (portable repo-relative paths only).
   - Encode `[space-state-protocol-isolation]` in `scripts/loop/check-guardrails.mjs` enforcing that `packages/web/src/hooks/use-space-state.ts` delegates state canonicalization/serialization to `packages/web/src/lib/space-state-protocol.ts` and `packages/control-plane/src/artifacts/space-action-bootstrap.ts` assembles its hardened sandbox/RPC sections without regressing `--disable-proto=throw`/prototype-isolation guards.
   - Lock exact `--strict-ratchet` ceilings across all 190 existing controlled files and onboard the next 8 largest unratcheted production code modules (`ownerTicket: "29"`) for **198 controlled files total**, refresh skill docs, and record fresh 69/69 proof!

## 2. Wave Plan & Dependency Graph

- **Wave 1 (All 8 v28 Ratchet Targets Deeply Decomposed across Control Plane, Shared & Web)**: `01` -> `02`
- **Wave 2 (69-Check Live Proof + v28 Retro & Structural Guardrail Bootstrap)**: `03` (blocked by `02`) -> `04` (blocked by `03`)

## 3. Non-Negotiable Architecture & Process Contracts

- Strictly follow `AGENTS.md`, `GLOSSARY.md`, `.agents/skills/shadcn/SKILL.md`, `.agents/skills/poteto-tdd/SKILL.md`, and `.agents/skills/codebase-design/SKILL.md`.
- Every non-merge commit includes a valid `Skills:` trailer; every ticket clears remote Brake 1 + Brake 2 (`opencode-go/deepseek-v4.1-flash`, `xhigh` via Rex on `192.168.101.225`) and local macOS Brake 3 (`pnpm test:browser` + `pnpm run verify:muse`).
