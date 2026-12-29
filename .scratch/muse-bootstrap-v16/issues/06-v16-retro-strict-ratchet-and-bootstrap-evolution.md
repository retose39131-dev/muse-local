# Ticket #06: v16 Retrospective, Strict Ratchet Lock-In (102 Files) & v17 Target Onboarding

**Status:** resolved
**Blocked by:** 05
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

After completing Tickets #01–#05, v16 requires a thorough retrospective audit, structural encoding of any recurring mechanical lessons found across v16, exact `--strict-ratchet` lock-in across all 94 existing controlled files, onboarding of the next 8 largest unratcheted production source modules for v17 (102 controlled files total), current-state documentation alignment, and a fresh 41/41 live verification record.

## Scope & Implementation Plan

1. **Encode Mechanical Lessons in `scripts/loop/check-guardrails.mjs`**:
   - Review T01–T05 Brake 1 gate logs and Brake 2 reviews; encode any mechanical/structural lesson (for example, guarding against `<Spinner size=` or manual `size-*` icon overrides inside `<Button>` across settings components, or any parsing/hygiene defect discovered in v16) into `scripts/loop/check-guardrails.mjs` and document its `[guard-id]` in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
2. **Strict Ratchet Lock-In & v17 Onboarding (`scripts/loop/ratchet-limits.json`)**:
   - Lock exact `countLines()` ceilings (`maxLines` and completed `targetLines`) across all 94 existing controlled files so `node scripts/loop/check-guardrails.mjs --strict-ratchet` emits 0 violations and 0 shrink notices.
   - Onboard the next 8 largest unratcheted production source modules (excluding translation catalogs, E2E scripts, and Drizzle `schema.ts`) with `ownerTicket: "17"`, exact `maxLines`, and realistic `targetLines`:
     1. `packages/control-plane/src/memory/memory-embedding.ts`
     2. `packages/control-plane/src/ideas/service.ts`
     3. `packages/control-plane/src/auth/passkey-service.ts`
     4. `packages/control-plane/src/chat/thread-message-store.ts`
     5. `packages/control-plane/src/chat/run-model.ts`
     6. `packages/web/src/hooks/use-thread-actions.ts`
     7. `packages/sandbox/src/browser-actions.ts`
     8. `packages/control-plane/src/sentinel/prompt-injection.ts`
   - (If any file above changed size during T01–T05 and shifted out of top-8, adjust strictly by measured production line counts and explain the exact ranking in `retro.md`.)
3. **Audit v16 & Write `.scratch/muse-bootstrap-v16/retro.md`**:
   - Review all T01–T05 logs, Brake 2 reviews, commits, and `.agents/skills/verify-muse/` docs; author concise, portable-path (no host-specific absolute paths) `.scratch/muse-bootstrap-v16/retro.md` with Findings by severity, Lessons encoded in structure, and Audit trail check.
   - Refresh `.agents/skills/muse-bootstrap-loop/SKILL.md` with all 102 controlled files (exact completed v16 counts + onboarded v17 targets) and full Hard Guards inventory.
4. **Fresh Live Proof & Audit Trail**:
   - Run fresh `pnpm --filter @muse/shared build && pnpm build && pnpm run verify:muse` (41/41 checks, 0 pageErrors, 0 consoleErrors), log the retro row in `.scratch/muse-bootstrap-v16/decisions.tsv` via `scripts/loop/log-decision.sh`, and verify `node scripts/loop/check-guardrails.mjs --strict-ratchet` and `pnpm run check:traceability -- --feature muse-bootstrap-v16 --base main`.

## Acceptance Criteria

- [x] Any recurring mechanical lesson from v16 is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md` (`[guard-doc-sync]`).
- [x] `scripts/loop/ratchet-limits.json` locks all 102 controlled files (94 existing + 8 v17 targets) with exact `countLines()` ceilings and `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 shrink notices.
- [x] `.scratch/muse-bootstrap-v16/retro.md` is complete, factually accurate, uses portable repo-relative paths, and `.agents/skills/muse-bootstrap-loop/SKILL.md` stays synchronized (`[guard-doc-sync]`, `[docs-current-state]`).
- [x] Fresh `pnpm run verify:muse` passes **41/41** with 0 pageErrors & 0 consoleErrors and its `.cache/verify-muse/<runId>/report.json` path is logged in `.scratch/muse-bootstrap-v16/decisions.tsv`.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && node scripts/loop/check-guardrails.mjs --strict-ratchet && pnpm run check:traceability -- --feature muse-bootstrap-v16 --base main` all pass.

## Resolution
- [2026-12-29T00:43:16.721Z] Integrated at 726d379 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
