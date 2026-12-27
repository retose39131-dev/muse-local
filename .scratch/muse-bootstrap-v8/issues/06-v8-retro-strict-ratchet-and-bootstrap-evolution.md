# Ticket #06: v8 Retrospective, Strict Ratchet Lock-In & v9 Target Onboarding

**Status:** resolved
**Blocked by:** 05
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

This closing ticket completes the v8 self-bootstrapping loop: harvest all operational, security, and review lessons from Tickets #01–#05, encode every mechanical invariant into deterministic repository guards, lock exact file-line ceilings with `--strict-ratchet`, onboard the next generation (v9) 600–800 line modules, and refresh current-state verification & loop skills.

## Execution Scope

1. **Audit v8 Execution Evidence & Author `.scratch/muse-bootstrap-v8/retro.md`**
   - Inspect `.scratch/muse-bootstrap-v8/decisions.tsv`, Brake 1 gate logs and Brake 2 reviews under `.cache/loop/muse-bootstrap-v8/` (if present), commit history on `feat/bootstrap-v8`, and the latest `verify:muse` report.
   - Author `.scratch/muse-bootstrap-v8/retro.md` with skill citations (`.agents/skills/...`), findings ranked by severity, root causes, and concrete disposition (encoded guardrail vs documented judgement call).
2. **Encode Mechanical Lessons into Repository Guardrails**
   - Review every Brake 1 failure or Brake 2 review finding from Tickets #01–#05 and encode mechanical invariants into `scripts/loop/check-guardrails.mjs` or `scripts/loop/verify-traceability.mjs` (avoiding flaky heuristics or false positives).
3. **Lock Strict Ratchets & Onboard v9 Targets (`scripts/loop/ratchet-limits.json`)**
   - Tighten EVERY existing entry in `scripts/loop/ratchet-limits.json` to match exact current `countLines()` values so `node scripts/loop/check-guardrails.mjs --strict-ratchet` passes with 0 notices and 0 violations.
   - Onboard the next batch of 600–800 line core modules (`ownerTicket: "09"`) with exact current ceilings and sensible decomposition targets:
     - `packages/control-plane/src/connectors/service.ts`
     - `packages/control-plane/src/llm/settings.ts`
     - `packages/web/src/components/connectors/mcp-connector-panel.tsx`
     - `packages/web/src/components/views/routines-view.tsx`
     - `packages/control-plane/src/sentinel/approval-service.ts`
     - `packages/web/src/components/artifact-preview.tsx`
     - `packages/control-plane/src/chat/thread-store.ts`
     - `packages/control-plane/src/connectors/google-api.ts`
4. **Refresh Skill Docs (Current-State Only) & Live Proof**
   - Update `.agents/skills/muse-bootstrap-loop/SKILL.md` and `.agents/skills/verify-muse/SKILL.md` to reflect all current guardrails (including `[shadcn-checkbox]`, fail-closed proxy default, real Control-Plane `SentinelProxy` + `sandbox_run_command` live proof, and sanitized Gmail full-body reader), strictly avoiding ticket-changelog wording (`[docs-current-state]`).
   - Run `pnpm build && pnpm run verify:muse` and append a retro decision row via `scripts/loop/log-decision.sh muse-bootstrap-v8 ...` citing `.agents/skills/retro/SKILL.md`, `.agents/skills/verify-muse/SKILL.md`, and the fresh `.cache/verify-muse/<runId>/report.json` path.

## Acceptance Criteria

- [x] `.scratch/muse-bootstrap-v8/retro.md` exists, cites real `.agents/skills/...` paths, and classifies every T01–T05 finding with disposition.
- [x] Every mechanical lesson discovered during v8 is encoded in `scripts/loop/check-guardrails.mjs` or `scripts/loop/verify-traceability.mjs`.
- [x] `node scripts/loop/check-guardrails.mjs --strict-ratchet` passes with zero violations and zero ratchet shrink notices, with the 8 v9 target files onboarded into `scripts/loop/ratchet-limits.json`.
- [x] `.agents/skills/muse-bootstrap-loop/SKILL.md` and `.agents/skills/verify-muse/` accurately reflect current state and pass `[docs-current-state]`.
- [x] Fresh `pnpm build && pnpm run verify:muse` passes all 25/25 live checks (`pageErrors = 0`, `consoleErrors = 0`) and is logged in `.scratch/muse-bootstrap-v8/decisions.tsv`.
- [x] Full `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:browser`, `node scripts/loop/check-guardrails.mjs --strict-ratchet`, and `pnpm run check:traceability -- --feature muse-bootstrap-v8` pass cleanly.

## Resolution
- [2026-12-27T11:30:25.046Z] Integrated at 9e52a87 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
