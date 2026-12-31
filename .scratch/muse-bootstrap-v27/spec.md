# Muse Local Bootstrap v27: 8-Giant-Module Deep Decomposition (Spaces, Event Hooks, `muse_db`, Sub-agents, Forget), Shared SQL Tokenizer, 68-Check Live Proof & Retro Bootstrap

**Status:** ready-for-agent
**Branch:** `feat/bootstrap-v27` (branched from merged `main` at `5b0a824`)
**Skills:** .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/to-spec/SKILL.md, .agents/skills/to-tickets/SKILL.md, .agents/skills/software-factory/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/verify-muse/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/retro/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/principle-prove-it-works/SKILL.md

## 1. Strategic Objective

Build directly on merged `main` (`5b0a824`) as Loop 2 of the 5-loop consolidation campaign (`v26 -> v30`) to deeply decompose all 8 giant onboarded v27 Control Plane ratchet targets (`659–1,189` lines each, `6,949` total lines), eliminate duplicate SQL tokenizer implementations across `space-db.ts` and `muse-db-tool.ts`, expand real-browser live verification to **68 checks** proving composer focus retention and cross-thread Chinese shared memory/rules, encode a structural SQL-tokenizer single-source guardrail, lock exact strict ratchets, and onboard the next 8 largest production modules for `v28`:

1. **Spaces Runtime & `muse_db` Four-Module Deep Decomposition + Shared SQL Tokenizer (Ticket #01)**
   - Extract the duplicated SQL lexer/tokenizer shared by `space-db.ts` and `muse-db-tool.ts` into a single pure leaf module `packages/control-plane/src/db/sql-guard-helpers.ts` (`SqlToken`, `tokenizeSql`, etc.).
   - Deeply decompose `packages/control-plane/src/artifacts/space-db.ts` (`1189 -> <= 320`), `packages/control-plane/src/artifacts/space-action-runner.ts` (`993 -> <= 320`), `packages/control-plane/src/artifacts/space-runtime.ts` (`830 -> <= 320`), and `packages/control-plane/src/agent/muse-db-tool.ts` (`743 -> <= 300`) into cohesive, well-named deep modules with zero breaking exports, zero circular ESM imports (`[esm-no-cycles]`), zero security regressions (VDBE allowlist, off-thread SQLite, `ctx.tool` allowlist/taint), zero-`as` TDD tests (`packages/control-plane/test/ticket01-v27-spaces-and-musedb-decomposition.test.ts`), and tightened `ratchet-limits.json` baselines.
2. **Event Hooks, Background Sub-agents & Forget Service Four-Module Deep Decomposition (Ticket #02)**
   - Deeply decompose `packages/control-plane/src/event-hooks/runner.ts` (`1178 -> <= 320`), `packages/control-plane/src/event-hooks/service.ts` (`751 -> <= 300`), `packages/control-plane/src/chat/background-subagent-store.ts` (`706 -> <= 300`), and `packages/control-plane/src/data-controls/forget-service.ts` (`659 -> <= 300`) into cohesive sibling modules with zero breaking exports, zero circular ESM imports, zero security regressions (SSRF, `tool.hooks` gating, TOCTOU, prompt-injection fencing, main thread / core system file protection), zero-`as` TDD tests (`packages/control-plane/test/ticket02-v27-hooks-subagents-forget-decomposition.test.ts`), and tightened `ratchet-limits.json` baselines.
3. **Live Verification Expansion to 68 Checks (Composer Focus Retention & Cross-Thread Shared CJK Memory) (Ticket #03)**
   - Expand `scripts/verify-muse.mjs` with Check 68 (`feature.composer_focus_and_cross_thread_memory_live`, screenshot `64-composer-focus-and-shared-memory.png`) proving:
     - Sending a message/command in the composer keeps focus inside `[data-testid="chat-composer"]` (`document.activeElement` stays on the composer textarea) without losing focus;
     - Creating a Chinese `rule` memory and querying/sending in a fresh disposable side Thread shares the standing rule and CJK memory context across threads with clean `finally` teardown (`pageErrors = 0, consoleErrors = 0`).
   - Encode `[verify-composer-focus-and-shared-memory]` in `scripts/loop/check-guardrails.mjs` and synchronize `.agents/skills/verify-muse/**/*.md` & `.agents/skills/muse-bootstrap-loop/SKILL.md` under `[verify-doc-sync]` and `[guard-doc-sync]`.
4. **v27 Retrospective, `[sql-guard-single-tokenizer]` Guardrail, Strict Ratchet Lock-In (190 Controlled Files) & v28 Target Onboarding (Ticket #04)**
   - Audit `muse-bootstrap-v27` into `.scratch/muse-bootstrap-v27/retro.md` (portable repo-relative paths only).
   - Encode `[sql-guard-single-tokenizer]` in `scripts/loop/check-guardrails.mjs` ensuring `space-db.ts` and `muse-db-tool.ts` both import SQL tokenization from `../db/sql-guard-helpers.js` without defining duplicate `type SqlToken` lexers.
   - Lock exact `--strict-ratchet` ceilings across all 182 existing controlled files and onboard the next 8 largest unratcheted production code modules (`ownerTicket: "28"`) for **190 controlled files total**, sync skill docs, and record fresh 68/68 proof!

## 2. Wave Plan & Dependency Graph

- **Wave 1 (All 8 Giant v27 Control Plane Modules Deeply Decomposed)**: `01` -> `02`
- **Wave 2 (68-Check Live Proof + v27 Retro & Structural Guardrail Bootstrap)**: `03` (blocked by `02`) -> `04` (blocked by `03`)

## 3. Non-Negotiable Architecture & Process Contracts

- Strictly follow `AGENTS.md`, `GLOSSARY.md`, `.agents/skills/shadcn/SKILL.md`, `.agents/skills/poteto-tdd/SKILL.md`, and `.agents/skills/codebase-design/SKILL.md`.
- Every non-merge commit includes a valid `Skills:` trailer; every ticket clears remote Brake 1 + Brake 2 (`opencode-go/deepseek-v4.1-flash`, `xhigh` via Rex on `192.168.101.225`) and local macOS Brake 3 (`pnpm test:browser` + `pnpm run verify:muse`).
