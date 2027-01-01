# Ticket #04: v30 Retrospective, `[web-ui-primitives-no-business-coupling]` AST Guardrail, Strict Ratchet Lock-In (214 Controlled Files) & v31 Target Onboarding

**Status:** resolved
**Blocked by:** 03
**Spec:** `.scratch/muse-bootstrap-v30/spec.md`
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Retrospective Audit (`.scratch/muse-bootstrap-v30/retro.md`)**:
   - Inspect `.scratch/muse-bootstrap-v30/decisions.tsv`, Brake 1 gate logs, Brake 2 dual-axis review reports, commits from `c524c64` through Ticket #03, and the fresh 71/71 `verify:muse` run.
   - Record findings by severity, encoded lessons, campaign consolidation outcomes (`v26` -> `v30`), and audit trail checks using portable repo-relative paths only.
2. **Encode Repo-Wide AST UI-Isolation Guardrail `[web-ui-primitives-no-business-coupling]`**:
   - Add `scanWebUiPrimitiveBusinessCoupling()` in `scripts/loop/check-guardrails.mjs` using TypeScript AST parsing across every non-test `.ts`/`.tsx` module under `packages/web/src/components/ui/` (fail-closed if `< 30` files discovered) plus reusable settings primitives `packages/web/src/components/common/setting-row.tsx` and `packages/web/src/components/common/settings-controls.tsx`:
     - Reject any runtime `import`, `export ... from`, or static dynamic `import(...)` targeting `packages/web/src/hooks/`, `packages/web/src/lib/api`, `packages/web/src/components/views/`, or `packages/web/src/components/settings/` (resolved via relative paths or `@/` aliases); allow strictly type-only `import type`/`export type` declarations, and ignore comments/strings.
     - Validate >= 10 built-in in-memory valid/violation self-test fixtures (covering runtime hook import, `@/hooks/` alias import, `lib/api` import, view component import, settings component import, namespace/side-effect import, runtime re-export, dynamic `import()`, mixed `{ type X }` runtime import, allowed strictly type-only `import type`/`export type`, and allowed `./` + `lib/utils` + comment/string immunity) with exact issue counts and substrings.
   - Document `[web-ui-primitives-no-business-coupling]` in `.agents/skills/muse-bootstrap-loop/SKILL.md` and cross-reference in `.agents/skills/verify-muse/SKILL.md`.
3. **Strict Ratchet Lock-In (214 Controlled Files) & v31 Target Onboarding**:
   - Lock exact `countLines()` ceilings for all 206 existing controlled files in `scripts/loop/ratchet-limits.json`.
   - Scan all non-test, non-`.d.ts` `.ts`/`.tsx` production files under `packages/` (excluding the 4 intentional catalog/schema/E2E files: `i18n-zh-extra.ts`, `e2e-control-plane.ts`, `db/schema.ts`, `i18n-zh-base.ts`, with deterministic ascending-path tie-breaking) and onboard the next **8** largest unratcheted production code modules with `ownerTicket: "31"` (`214` controlled files total).
   - Verify `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 notices.
4. **Skill Doc Sync & Fresh 71/71 Proof**:
   - Refresh `.agents/skills/muse-bootstrap-loop/SKILL.md` with completed v30 targets (exact line counts), 214 controlled files, onboarded v31 targets, and `[web-ui-primitives-no-business-coupling]`.
   - Verify `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && node scripts/loop/check-guardrails.mjs --strict-ratchet && pnpm run check:traceability -- --feature muse-bootstrap-v30 --base main`, run fresh `pnpm run verify:muse` (71/71 pass, 0 page/console errors), and log the `retro` decision row via `scripts/loop/log-decision.sh`.

## Acceptance Criteria

- [x] `.scratch/muse-bootstrap-v30/retro.md` captures severity-ordered findings, encoded lessons, and portable repo-relative paths.
- [x] `[web-ui-primitives-no-business-coupling]` AST guardrail with >= 10 self-test fixtures is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `scripts/loop/ratchet-limits.json` locks exact ceilings across all **214** controlled files (206 existing + 8 v31 targets) and `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 notices.
- [x] Fresh 71/71 `verify:muse` passes with `pageErrors = 0`, `consoleErrors = 0`, and full `check:traceability` passes.

## Resolution
- [2027-01-01T03:08:41.294Z] Integrated at 8ac411a via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
