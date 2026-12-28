# Ticket #06: v13 Retrospective, Strict Ratchet Lock-In & v14 Target Onboarding

**Status:** resolved
**Blocked by:** 05
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Context

Every bootstrap wave finishes with a structural retrospective (`.agents/skills/retro/SKILL.md`) that turns concrete findings from T01–T05 into permanent mechanical guardrails, locks exact `scripts/loop/ratchet-limits.json` baselines under `--strict-ratchet`, refreshes current-state skill documentation, and onboards the next batch of large production modules so v14 starts strictly stronger.

## Implementation Scope

1. **Audit v13 Execution & Write `.scratch/muse-bootstrap-v13/retro.md`**
   - Inspect `.scratch/muse-bootstrap-v13/decisions.tsv`, Brake 1 gate logs, Brake 2 review outputs, commits across T01–T05, and a fresh live `pnpm build && pnpm run verify:muse` report.
   - Use portable repo-relative `.cache/...` paths (never host-specific `/root/muse-local/...` paths).
   - Document findings by severity (root cause, concrete evidence paths/commits, disposition), lessons encoded in structure, and an audit trail check, citing valid `.agents/skills/...` paths.
2. **Tighten Exact Ratchets & Onboard Next v14 Targets (`scripts/loop/ratchet-limits.json`)**
   - Set every existing entry's `maxLines` (and updated `targetLines` for completed v13 targets) in `scripts/loop/ratchet-limits.json` to its exact current `countLines()` value so `node scripts/loop/check-guardrails.mjs --strict-ratchet` passes with **zero violations and zero shrink notices**.
   - Onboard the next 8 largest unratcheted production source modules (`ownerTicket: "14"`) with exact current `maxLines` and realistic `targetLines`:
     - `packages/control-plane/src/chat/presentation.ts`
     - `packages/web/src/hooks/use-sentinel.ts`
     - `packages/web/src/components/views/system-files-workspace.tsx`
     - `packages/web/src/hooks/use-mcp-connectors.ts`
     - `packages/control-plane/src/artifacts/service.ts`
     - `packages/control-plane/src/artifacts/builtin-tools.ts`
     - `packages/control-plane/src/chat/takeover-controller.ts`
     - `packages/control-plane/src/memory/memory-distiller.ts`
3. **Refresh Structural Guardrails & Loop Skill Docs**
   - Encode any mechanical lesson discovered across T01–T05 in `scripts/loop/check-guardrails.mjs` (or `verify-traceability.mjs`).
   - Update `.agents/skills/muse-bootstrap-loop/SKILL.md` in current-state language to reflect `[sentinel-audit-export]`, `[verify-audit-replay-export]`, `[verify-provider-headers]`, the 35-check live suite, and all 78 controlled files including the 8 newly onboarded v14 targets (must pass `[docs-current-state]` and `[guard-doc-sync]`).
4. **Fresh Proof & Decision Log**
   - Run `pnpm build && pnpm run verify:muse` (confirm 35/35 pass, `pageErrors = 0`, `consoleErrors = 0`) and append a retro decision row via `scripts/loop/log-decision.sh` citing `.agents/skills/retro/SKILL.md`, `.agents/skills/verify-muse/SKILL.md`, `.scratch/muse-bootstrap-v13/retro.md`, and the exact `.cache/verify-muse/<runId>/report.json` path.

## Acceptance Criteria

- [x] `.scratch/muse-bootstrap-v13/retro.md` exists, uses portable relative evidence paths, cites real `.agents/skills/...` paths, and summarizes T01–T05 findings, encoded lessons, and audit trail checks.
- [x] `node scripts/loop/check-guardrails.mjs --strict-ratchet` passes with zero violations and zero shrink notices across all 78 controlled files (70 existing + 8 newly onboarded v14 targets).
- [x] `.agents/skills/muse-bootstrap-loop/SKILL.md` accurately describes current state and passes `[docs-current-state]` and `[guard-doc-sync]`.
- [x] Fresh `pnpm run verify:muse` passes 35/35 with zero console/page errors and is recorded in `.scratch/muse-bootstrap-v13/decisions.tsv`.
- [x] `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:browser`, `node scripts/loop/check-guardrails.mjs --strict-ratchet`, and `pnpm run check:traceability -- --feature muse-bootstrap-v13 --base <base>` all pass.

## Resolution
- [2026-12-28T13:18:18.539Z] Integrated at 8b308c3 via opencode-go/deepseek-v4.1-flash (max); Brake 1 gates & Brake 2 dual-axis review passed.
