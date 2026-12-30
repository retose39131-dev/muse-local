# Ticket #06: v24 Retrospective, `[no-raw-hook-notice-error]` AST Guardrail, Strict Ratchet Lock-In (166 Controlled Files) & v25 Target Onboarding

**Status:** resolved
**Blocked by:** 05
**Spec:** `.scratch/muse-bootstrap-v24/spec.md`
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **v24 Retrospective (`.scratch/muse-bootstrap-v24/retro.md`)**:
   - Inspect `.scratch/muse-bootstrap-v24/decisions.tsv`, Brake 1 gate logs, Brake 2 review logs, and commits for Tickets #01–#05.
   - Write `.scratch/muse-bootstrap-v24/retro.md` with portable repo-relative paths (zero host-specific absolute paths), documenting findings by severity, exact verified `countLines()` reductions for all 8 v24 targets, verification skill audit status, and lessons encoded in structure.
2. **Encode `[no-raw-hook-notice-error]` Repo-Wide Web Hook AST Guardrail**:
   - Encode `[no-raw-hook-notice-error]` in `scripts/loop/check-guardrails.mjs`: scan every hook module under `packages/web/src/hooks/*.ts` via TypeScript AST to forbid passing raw `errorMessage(...)` (or `error instanceof Error ? error.message : ...`) directly into `setNotice({ kind: "error", text: ... })` (or `{ kind: "error", text: ... }` notice objects) without wrapping in `translateError(...)` or `t(...)` or a helper backed by `translateError(...)`.
   - Fix any latent untranslated hook error notices surfaced across `packages/web/src/hooks/*.ts` (without violating any ratchet limit or breaking existing tests).
   - Include built-in in-memory valid and violation self-test fixtures (with exact issue counts and substrings) and document `[no-raw-hook-notice-error]` in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
3. **Strict Ratchet Lock-In & v25 Target Onboarding (166 Controlled Files Total)**:
   - Verify and tighten all 158 existing entries in `scripts/loop/ratchet-limits.json` to their exact current `countLines()` ceilings (`--strict-ratchet` with 0 violations and 0 notices).
   - Measure all remaining unratcheted production `.ts`/`.tsx` files under `packages/` (excluding tests, `.d.ts`, Drizzle `db/schema.ts`, `scripts/e2e-control-plane.ts`, and pure translation catalogs `i18n-zh-base.ts` / `i18n-zh-extra.ts`) and onboard the top 8 largest unratcheted production code modules with `maxLines: <exact countLines()>`, `targetLines: 260`, `ownerTicket: "25"`, bringing total controlled files to **166** (break any line-count ties deterministically by path ascending).
   - Keep `rawHexAllowlist` exact.
4. **Synchronize Current-State Docs & Fresh 57/57 Live Proof**:
   - Update `.agents/skills/muse-bootstrap-loop/SKILL.md` and `.agents/skills/verify-muse/SKILL.md` so all 166 controlled files, completed v24 line counts, onboarded v25 targets, 57 live checks, and all guard IDs stay synchronized under `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]`.
   - Run a fresh `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm run verify:muse` (57/57 pass, `pageErrors: 0`, `consoleErrors: 0`, 0 `REDACTED_LEAK` matches) and record the `retro` decision row via `scripts/loop/log-decision.sh`.

## Acceptance Criteria

- [x] `.scratch/muse-bootstrap-v24/retro.md` is complete, factually accurate, uses portable repo-relative paths, and records all T01–T05 findings and dispositions.
- [x] `[no-raw-hook-notice-error]` is encoded in `scripts/loop/check-guardrails.mjs` with built-in valid/violation self-test fixtures and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 notices across all **166** controlled files.
- [x] Fresh 57/57 live proof passes with 0 pageErrors/consoleErrors and is logged in `.scratch/muse-bootstrap-v24/decisions.tsv`.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails && pnpm run check:traceability -- --feature muse-bootstrap-v24 --base main` all pass.

## Resolution
- [2026-12-30T04:55:06.477Z] Integrated at 4c5b7bc via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
