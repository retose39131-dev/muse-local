# Ticket #04: v27 Retrospective, `[sql-guard-single-tokenizer]` Guardrail, Strict Ratchet Lock-In (190 Controlled Files) & v28 Target Onboarding

**Status:** resolved
**Blocked by:** 03
**Spec:** `.scratch/muse-bootstrap-v27/spec.md`
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Retrospective Audit (`.scratch/muse-bootstrap-v27/retro.md`)**:
   - Inspect `.scratch/muse-bootstrap-v27/decisions.tsv`, Brake 1 gate logs, Brake 2 dual-axis review reports, commits from `5b0a824` through Ticket #03, and the fresh 68/68 `verify:muse` run.
   - Record findings by severity, encoded lessons, and audit trail checks using portable repo-relative paths only.
2. **Encode Structural Guardrail `[sql-guard-single-tokenizer]`**:
   - Add `[sql-guard-single-tokenizer]` in `scripts/loop/check-guardrails.mjs` enforcing:
     - `packages/control-plane/src/db/sql-guard-helpers.ts` is the sole definition of `SqlToken` / shared SQL tokenization under `packages/control-plane/src/`;
     - Neither `packages/control-plane/src/artifacts/space-db*.ts` nor `packages/control-plane/src/agent/muse-db-*.ts` redefines a local `type SqlToken`, and both domains import from `../db/sql-guard-helpers.js`.
   - Document `[sql-guard-single-tokenizer]` in `.agents/skills/muse-bootstrap-loop/SKILL.md` and cross-reference in `.agents/skills/verify-muse/SKILL.md`.
3. **Strict Ratchet Lock-In (190 Controlled Files) & v28 Target Onboarding**:
   - Lock exact `countLines()` ceilings for all 182 existing controlled files in `scripts/loop/ratchet-limits.json`.
   - Scan all non-test, non-`.d.ts` `.ts`/`.tsx` production files under `packages/` (excluding the 4 intentional catalog/schema/E2E files: `i18n-zh-extra.ts`, `e2e-control-plane.ts`, `db/schema.ts`, `i18n-zh-base.ts`, with deterministic ascending-path tie-breaking) and onboard the next **8** largest unratcheted production code modules with `ownerTicket: "28"` (`190` controlled files total).
   - Verify `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 notices.
4. **Skill Doc Sync & Fresh 68/68 Proof**:
   - Refresh `.agents/skills/muse-bootstrap-loop/SKILL.md` with completed v27 targets (exact line counts), 190 controlled files, onboarded v28 targets, and `[sql-guard-single-tokenizer]`.
   - Verify `pnpm build && pnpm typecheck && pnpm test && pnpm test:browser && node scripts/loop/check-guardrails.mjs --strict-ratchet && pnpm run check:traceability -- --feature muse-bootstrap-v27 --base main` and log the `retro` decision row via `scripts/loop/log-decision.sh`.

## Acceptance Criteria

- [x] `.scratch/muse-bootstrap-v27/retro.md` captures severity-ordered findings, encoded lessons, and portable repo-relative paths.
- [x] `[sql-guard-single-tokenizer]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `scripts/loop/ratchet-limits.json` locks exact ceilings across all **190** controlled files (182 existing + 8 v28 targets) and `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 notices.
- [x] Fresh 68/68 `verify:muse` passes with `pageErrors = 0`, `consoleErrors = 0`, and full `check:traceability` passes.

## Resolution
- [2026-12-31T18:12:59.289Z] Integrated at f2de47d via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
