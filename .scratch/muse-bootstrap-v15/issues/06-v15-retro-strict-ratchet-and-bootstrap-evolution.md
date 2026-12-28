# Ticket #06: v15 Retrospective, Regex-Aware Guardrail Hardening, Strict Ratchet Lock-In & v16 Target Onboarding

**Status:** resolved
**Blocked by:** 05
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

After completing Tickets #01–#05, v15 needs a rigorous retrospective audit, hardening of the `extractMethodBody()` parser in `scripts/loop/check-guardrails.mjs` (so JS regex literals containing `{`, `}`, `'`, `"`, or `` ` `` can never break brace/quote counting), exact `--strict-ratchet` lock-in across all 86 existing controlled files, onboarding of the next 8 largest unratcheted production modules for v16 (94 controlled files total), and a fresh 39/39 live proof record.

## Scope & Implementation Plan

1. **Harden `extractMethodBody()` in `scripts/loop/check-guardrails.mjs`**:
   - Teach `extractMethodBody()` to skip JavaScript regex literals (`/pattern/flags`, including character classes `[...]`) cleanly so any guarded method containing regexes with quotes or braces is parsed accurately without miscounting braces.
2. **Strict Ratchet Lock-In & v16 Onboarding (`scripts/loop/ratchet-limits.json`)**:
   - Lock exact `countLines()` ceilings (`maxLines` and completed `targetLines`) across all 86 existing controlled files so `node scripts/loop/check-guardrails.mjs --strict-ratchet` emits 0 violations and 0 shrink notices.
   - Onboard the next 8 largest unratcheted production source modules (excluding translation catalogs, E2E scripts, and Drizzle `schema.ts`) with `ownerTicket: "16"`, exact `maxLines`, and realistic `targetLines`:
     1. `packages/control-plane/src/artifacts/artifact-tool-helpers.ts`
     2. `packages/web/src/components/settings/general-settings-panel.tsx`
     3. `packages/web/src/hooks/use-system-files.ts`
     4. `packages/web/src/hooks/use-settings-panels.ts`
     5. `packages/web/src/lib/markdown-editor.ts`
     6. `packages/control-plane/src/sentinel/policy-defaults.ts`
     7. `packages/control-plane/src/sandbox/browser-tool-handlers.ts`
     8. `packages/control-plane/src/sentinel/service.ts`
   - (If any file above was modified during T01–T05 and shifted out of top-8, adjust strictly by actual measured production line counts and document the exact rationale in `retro.md`.)
3. **Audit v15 & Write `.scratch/muse-bootstrap-v15/retro.md`**:
   - Review all T01–T05 logs, Brake 2 reviews, commits, and verification skill docs; write concise, portable-path (no host-specific absolute paths) `.scratch/muse-bootstrap-v15/retro.md` with Findings by severity, Lessons encoded in structure, and Audit trail check.
   - Refresh `.agents/skills/muse-bootstrap-loop/SKILL.md` with the 94 controlled files (completed v15 + onboarded v16 targets) and hardened guardrail inventory.
4. **Fresh Live Proof & Audit Trail**:
   - Run fresh `pnpm build && pnpm run verify:muse` (39/39 checks, 0 pageErrors, 0 consoleErrors), record the retro row in `.scratch/muse-bootstrap-v15/decisions.tsv` via `scripts/loop/log-decision.sh`, and verify `node scripts/loop/check-guardrails.mjs --strict-ratchet` and `pnpm run check:traceability -- --feature muse-bootstrap-v15 --base main`.

## Acceptance Criteria

- [x] `extractMethodBody()` in `scripts/loop/check-guardrails.mjs` safely handles JS regex literals without brace/quote miscounting.
- [x] `scripts/loop/ratchet-limits.json` locks all 94 controlled files (86 existing + 8 v16 targets) with exact `countLines()` ceilings and `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 shrink notices.
- [x] `.scratch/muse-bootstrap-v15/retro.md` is complete, factually accurate, uses portable repo-relative paths, and `.agents/skills/muse-bootstrap-loop/SKILL.md` stays synchronized (`[guard-doc-sync]`, `[docs-current-state]`).
- [x] Fresh `pnpm run verify:muse` passes 39/39 with 0 pageErrors & 0 consoleErrors and its `.cache/verify-muse/<runId>/report.json` path is logged in `.scratch/muse-bootstrap-v15/decisions.tsv`.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && node scripts/loop/check-guardrails.mjs --strict-ratchet && pnpm run check:traceability -- --feature muse-bootstrap-v15 --base main` all pass.

## Resolution
- [2026-12-28T21:17:14.964Z] Integrated at 8b1ce76 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
