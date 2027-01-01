# Ticket #04: v29 Retrospective, `[web-lib-never-imports-components]` AST Guardrail, Strict Ratchet Lock-In (206 Controlled Files) & v30 Target Onboarding

**Status:** resolved
**Blocked by:** 03
**Spec:** `.scratch/muse-bootstrap-v29/spec.md`
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Retrospective Audit (`.scratch/muse-bootstrap-v29/retro.md`)**:
   - Inspect `.scratch/muse-bootstrap-v29/decisions.tsv`, Brake 1 gate logs, Brake 2 dual-axis review reports, commits from `7699d5a` through Ticket #03, and the fresh 70/70 `verify:muse` run.
   - Record findings by severity, encoded lessons, and audit trail checks using portable repo-relative paths only.
2. **Encode Repo-Wide AST Layering Guardrail `[web-lib-never-imports-components]`**:
   - Add `scanWebLibComponentImports()` in `scripts/loop/check-guardrails.mjs` using TypeScript AST parsing across every non-test `.ts`/`.tsx` module under `packages/web/src/lib/` (fail-closed if `< 30` files discovered):
     - Reject any runtime `import`, `export ... from`, or dynamic `import(...)` targeting `packages/web/src/components/` (resolved via relative paths like `../components/...` or `@/components/...`); allow pure `import type` / `export type` only if strictly type-only, and ignore comments/strings.
     - Validate >= 8 built-in in-memory valid/violation self-test fixtures (covering named runtime import, namespace import, side-effect import, re-export, dynamic `import()`, `@/components/` alias import, allowed `import type`, and allowed `./` or `@muse/shared` imports) with exact issue counts and substrings.
   - Fix any surfaced upward imports under `packages/web/src/lib/` if any exist.
   - Document `[web-lib-never-imports-components]` in `.agents/skills/muse-bootstrap-loop/SKILL.md` and cross-reference in `.agents/skills/verify-muse/SKILL.md`.
3. **Strict Ratchet Lock-In (206 Controlled Files) & v30 Target Onboarding**:
   - Lock exact `countLines()` ceilings for all 198 existing controlled files in `scripts/loop/ratchet-limits.json`.
   - Scan all non-test, non-`.d.ts` `.ts`/`.tsx` production files under `packages/` (excluding the 4 intentional catalog/schema/E2E files: `i18n-zh-extra.ts`, `e2e-control-plane.ts`, `db/schema.ts`, `i18n-zh-base.ts`, with deterministic ascending-path tie-breaking) and onboard the next **8** largest unratcheted production code modules with `ownerTicket: "30"` (`206` controlled files total).
   - Verify `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 notices.
4. **Skill Doc Sync & Fresh 70/70 Proof**:
   - Refresh `.agents/skills/muse-bootstrap-loop/SKILL.md` with completed v29 targets (exact line counts), 206 controlled files, onboarded v30 targets, and `[web-lib-never-imports-components]`.
   - Verify `pnpm build && pnpm typecheck && pnpm test && pnpm test:browser && node scripts/loop/check-guardrails.mjs --strict-ratchet && pnpm run check:traceability -- --feature muse-bootstrap-v29 --base main` and log the `retro` decision row via `scripts/loop/log-decision.sh`.

## Acceptance Criteria

- [x] `.scratch/muse-bootstrap-v29/retro.md` captures severity-ordered findings, encoded lessons, and portable repo-relative paths.
- [x] `[web-lib-never-imports-components]` AST guardrail with >= 8 self-test fixtures is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `scripts/loop/ratchet-limits.json` locks exact ceilings across all **206** controlled files (198 existing + 8 v30 targets) and `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 notices.
- [x] Fresh 70/70 `verify:muse` passes with `pageErrors = 0`, `consoleErrors = 0`, and full `check:traceability` passes.

## Resolution
- [2027-01-01T00:09:13.339Z] Integrated at 24849e5 via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
