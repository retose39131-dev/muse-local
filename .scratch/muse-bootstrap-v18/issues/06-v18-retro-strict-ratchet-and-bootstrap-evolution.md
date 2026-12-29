# Ticket #06: v18 Retrospective, Strict Ratchet Lock-In (118 Controlled Files) & v19 Target Onboarding

**Status:** resolved
**Blocked by:** 05
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

After completing Tickets #01–#05, v18 needs a grounded retrospective capturing real friction/lessons from Brake 1 logs, Brake 2 reviews, and live runs, encoding any recurring mechanical lessons into structure, locking exact `--strict-ratchet` ceilings across all 110 existing controlled files, onboarding the next 8 largest unratcheted production modules for v19, and leaving current-state docs and a fresh 45/45 proof report ready for final review and merge.

## Scope & Implementation Plan

1. **Retrospective Audit** (`.scratch/muse-bootstrap-v18/retro.md`):
   - Inspect `.scratch/muse-bootstrap-v18/decisions.tsv`, `.cache/loop/muse-bootstrap-v18/logs/`, `.cache/loop/muse-bootstrap-v18/reviews/`, git history since `main` (`3893080`), and a fresh `pnpm run verify:muse` run.
   - Write `.scratch/muse-bootstrap-v18/retro.md` with portable repo-relative paths only (no host-specific absolute paths), grounded severity table, structural lessons, and audit trail check.
2. **Encode Mechanical Lessons & Audit Verification Skill**:
   - Encode any recurring mechanical lesson observed in T01–T05 into `scripts/loop/check-guardrails.mjs` (TDD Red -> Green, documenting every emitted guard tag in `.agents/skills/muse-bootstrap-loop/SKILL.md` so `[guard-doc-sync]` passes).
   - Audit `.agents/skills/verify-muse/` against `scripts/verify-muse.mjs` and the fresh 45/45 run per `.agents/skills/maintain-verification-skill/SKILL.md`.
3. **Strict Ratchet Lock-In & v19 Top-8 Onboarding** (`scripts/loop/ratchet-limits.json`, `.agents/skills/muse-bootstrap-loop/SKILL.md`):
   - Lock exact `countLines()` ceilings on all 110 existing controlled files (including all 8 completed v18 targets at `<= 260` lines).
   - Measure all unratcheted production `.ts`/`.tsx` files under `packages/` (excluding tests, `.d.ts`, `i18n-zh-extra.ts`, `e2e-control-plane.ts`, and `db/schema.ts`) using exact `countLines()` and onboard the top 8 (`ownerTicket: "19"`, `targetLines: 260`, expected candidates: `browser-tool-schemas.ts`, `mcp/protocol.ts`, `sentinel-audit-panel.tsx`, `sandbox-routes.ts`, `sandbox-rpc-schemas.ts`, `web/tools.ts`, `feed-view.tsx`, `use-custom-model-providers.ts` — verify exact live ranks before writing) to bring total controlled files to **118**.
   - Update `.agents/skills/muse-bootstrap-loop/SKILL.md` in current-state phrasing with the exact 118 controlled files, completed v18 counts, onboarded v19 targets, and all guard IDs.
4. **Fresh Live Proof & Audit Trail**:
   - Run `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run verify:muse && node scripts/loop/check-guardrails.mjs --strict-ratchet`.
   - Record the `retro` row in `.scratch/muse-bootstrap-v18/decisions.tsv` via `scripts/loop/log-decision.sh` referencing the fresh `.cache/verify-muse/<runId>/report.json` and run `pnpm run check:traceability -- --feature muse-bootstrap-v18 --base main`.

## Acceptance Criteria

- [x] `.scratch/muse-bootstrap-v18/retro.md` is complete, factually accurate, uses portable repo-relative paths, and records all T01–T05 findings and dispositions.
- [x] `scripts/loop/ratchet-limits.json` locks exact ceilings across all 118 controlled files (110 existing + exact top-8 unratcheted v19 targets) and `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 notices.
- [x] `.agents/skills/muse-bootstrap-loop/SKILL.md` and `.agents/skills/verify-muse/` stay current-state synced with `[docs-current-state]` and `[guard-doc-sync]` passing.
- [x] Fresh `verify:muse` run passes 45/45 with `pageErrors === 0`, `consoleErrors === 0`, and its report path is logged in `.scratch/muse-bootstrap-v18/decisions.tsv`.
- [x] `pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && node scripts/loop/check-guardrails.mjs --strict-ratchet && pnpm run check:traceability -- --feature muse-bootstrap-v18 --base main` all pass.

## Resolution
- [2026-12-29T07:16:27.143Z] Integrated at d660126 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
