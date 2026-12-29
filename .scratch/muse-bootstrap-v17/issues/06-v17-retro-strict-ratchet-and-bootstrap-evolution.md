# Ticket #06: v17 Retrospective, Strict Ratchet Lock-In (110 Files) & v18 Target Onboarding

**Status:** resolved
**Blocked by:** 05
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

After completing Tickets #01–#05, v17 requires a thorough retrospective audit, structural encoding of any recurring mechanical lessons found across v17, exact `--strict-ratchet` lock-in across all 102 existing controlled files, onboarding of the next 8 largest unratcheted production source modules for v18 (110 controlled files total), current-state documentation alignment, and a fresh 43/43 live proof record.

## Scope & Implementation Plan

1. **Encode Mechanical Lessons in `scripts/loop/check-guardrails.mjs`**:
   - Review T01–T05 Brake 1 gate logs and Brake 2 reviews; encode any recurring mechanical/structural lesson discovered in v17 into `scripts/loop/check-guardrails.mjs` and document its `[guard-id]` in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
2. **Strict Ratchet Lock-In & v18 Onboarding (`scripts/loop/ratchet-limits.json`)**:
   - Lock exact `countLines()` ceilings (`maxLines` and completed `targetLines`) across all 102 existing controlled files so `node scripts/loop/check-guardrails.mjs --strict-ratchet` emits 0 violations and 0 shrink notices.
   - Onboard the next 8 largest unratcheted production source modules (excluding translation catalogs, E2E scripts, and Drizzle `schema.ts`) with `ownerTicket: "18"`, exact `maxLines`, and realistic `targetLines` (expected top-8 based on current measured counts; verify exact ranking after T01–T05 and document any shifts in `retro.md`):
     1. `packages/web/src/hooks/use-website-credentials.ts`
     2. `packages/control-plane/src/goals/service.ts`
     3. `packages/control-plane/src/http/routes/google-connector-routes.ts`
     4. `packages/sandbox/src/a11y-parser.ts`
     5. `packages/sandbox/src/a11y-sensitive.ts`
     6. `packages/control-plane/src/web/search-settings.ts`
     7. `packages/web/src/lib/markdown/parse.ts`
     8. `packages/control-plane/src/llm/model-route-store.ts`
3. **Audit v17 & Write `.scratch/muse-bootstrap-v17/retro.md`**:
   - Review all T01–T05 logs, Brake 2 reviews, commits, and `.agents/skills/verify-muse/` docs; author concise, portable-path (no host-specific absolute paths) `.scratch/muse-bootstrap-v17/retro.md` with Findings by severity, Lessons encoded in structure, and Audit trail check.
   - Refresh `.agents/skills/muse-bootstrap-loop/SKILL.md` with all 110 controlled files (exact completed v17 counts + onboarded v18 targets) and full Hard Guards inventory.
4. **Fresh Live Proof & Audit Trail**:
   - Run fresh `pnpm --filter @muse/shared build && pnpm build && pnpm run verify:muse` (43/43 checks, 0 pageErrors, 0 consoleErrors), log the retro row in `.scratch/muse-bootstrap-v17/decisions.tsv` via `scripts/loop/log-decision.sh`, and verify `node scripts/loop/check-guardrails.mjs --strict-ratchet` and `pnpm run check:traceability -- --feature muse-bootstrap-v17 --base main`.

## Acceptance Criteria

- [x] Any recurring mechanical lesson from v17 is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md` (`[guard-doc-sync]`).
- [x] `scripts/loop/ratchet-limits.json` locks all 110 controlled files (102 existing + 8 v18 targets) with exact `countLines()` ceilings and `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 shrink notices.
- [x] `.scratch/muse-bootstrap-v17/retro.md` is complete, factually accurate, uses portable repo-relative paths, and `.agents/skills/muse-bootstrap-loop/SKILL.md` stays synchronized (`[guard-doc-sync]`, `[docs-current-state]`).
- [x] Fresh `pnpm run verify:muse` passes **43/43** with 0 pageErrors & 0 consoleErrors and its `.cache/verify-muse/<runId>/report.json` path is logged in `.scratch/muse-bootstrap-v17/decisions.tsv`.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && node scripts/loop/check-guardrails.mjs --strict-ratchet && pnpm run check:traceability -- --feature muse-bootstrap-v17 --base main` all pass.

## Resolution
- [2026-12-29T03:47:38.285Z] Integrated at 756e66d via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
