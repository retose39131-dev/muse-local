# Ticket #06: v7 Retrospective, Strict Ratchet Lock-In & Bootstrap Loop Evolution

**Status:** resolved
**Blocked by:** 05
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

This closing ticket completes the v7 self-bootstrapping loop: harvest every lesson from Tickets #01–#05 (Brake 1 gate logs, Brake 2 dual-axis reviews, and live `verify:muse` runs), encode mechanical findings directly into deterministic repository guards, lock exact file-size ratchets with `--strict-ratchet`, and prepare the next v8 architectural targets.

## Execution Scope

1. **Audit v7 Execution Evidence & Author `.scratch/muse-bootstrap-v7/retro.md`**
   - Inspect `.scratch/muse-bootstrap-v7/decisions.tsv`, Brake 1 gate logs and Brake 2 reviews under `.cache/loop/muse-bootstrap-v7/` (if present), commit history of `feat/bootstrap-v7`, and the latest `verify:muse` report.
   - Author `.scratch/muse-bootstrap-v7/retro.md` with clear skill citations (`.agents/skills/...`), findings ranked by severity, root causes, and concrete disposition (encoded guardrail vs documented judgement call).
2. **Encode Mechanical Lessons into Repository Guardrails**
   - Review every Brake 1 failure or Brake 2 review finding from Tickets #01–#05. Any mechanical invariant not yet guarded must be encoded into `scripts/loop/check-guardrails.mjs` or `scripts/loop/verify-traceability.mjs` (avoiding flaky heuristics or false positives).
3. **Lock Strict Ratchets & Onboard v8 Targets (`scripts/loop/ratchet-limits.json`)**
   - Tighten EVERY existing entry in `scripts/loop/ratchet-limits.json` to match exact current `countLines()` values (so `node scripts/loop/check-guardrails.mjs --strict-ratchet` passes with 0 notices and 0 violations).
   - Onboard the next batch of 800+ line core modules (`ownerTicket: "08"`) with exact current ceilings and sensible decomposition targets:
     - `packages/control-plane/src/connectors/mcp/service.ts`
     - `packages/sandbox/src/workspace.ts`
     - `packages/control-plane/src/memory/service.ts`
     - `packages/control-plane/src/routines/service.ts`
     - `packages/control-plane/src/sandbox/client.ts`
     - `packages/sandbox/src/browser.ts`
     - `packages/control-plane/src/sentinel/policy.ts`
     - `packages/control-plane/src/usage/service.ts`
4. **Refresh Skill Docs (Current-State Only) & Live Proof**
   - Update `.agents/skills/muse-bootstrap-loop/SKILL.md` and `.agents/skills/verify-muse/SKILL.md` to reflect all current guardrails (`[sentinel-per-run-proxy]`, `[shadcn-spinner]`, `[shadcn-backdrop]`, etc.) and the 25-check live verification suite, strictly avoiding ticket-changelog wording (`[docs-current-state]`).
   - Run `pnpm build && pnpm run verify:muse` and append a retro decision row via `scripts/loop/log-decision.sh muse-bootstrap-v7 ...` citing `.agents/skills/retro/SKILL.md`, `.agents/skills/verify-muse/SKILL.md`, and the fresh `.cache/verify-muse/<runId>/report.json` path.

## Acceptance Criteria

- [x] `.scratch/muse-bootstrap-v7/retro.md` exists, cites real `.agents/skills/...` paths, and classifies every T01–T05 finding with disposition.
- [x] Every mechanical lesson discovered during v7 is encoded in `scripts/loop/check-guardrails.mjs` or `scripts/loop/verify-traceability.mjs`.
- [x] `node scripts/loop/check-guardrails.mjs --strict-ratchet` passes with zero violations and zero ratchet shrink notices, with the 8 v8 target files onboarded into `scripts/loop/ratchet-limits.json`.
- [x] `.agents/skills/muse-bootstrap-loop/SKILL.md` and `.agents/skills/verify-muse/` accurately reflect current state and pass `[docs-current-state]`.
- [x] Fresh `pnpm build && pnpm run verify:muse` passes all 25/25 live checks (`pageErrors = 0`, `consoleErrors = 0`) and is logged in `.scratch/muse-bootstrap-v7/decisions.tsv`.
- [x] Full `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:browser`, `node scripts/loop/check-guardrails.mjs --strict-ratchet`, and `pnpm run check:traceability -- --feature muse-bootstrap-v7` pass cleanly.

## Resolution
- [2026-12-27T08:00:14.751Z] Integrated at 19e2c2f via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
