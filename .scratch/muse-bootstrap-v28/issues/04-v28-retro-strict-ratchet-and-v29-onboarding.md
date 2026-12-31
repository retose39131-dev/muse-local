# Ticket #04: v28 Retrospective, `[space-state-protocol-isolation]` Guardrail, Strict Ratchet Lock-In (198 Controlled Files) & v29 Target Onboarding

**Status:** resolved
**Blocked by:** 03
**Spec:** `.scratch/muse-bootstrap-v28/spec.md`
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Retrospective Audit (`.scratch/muse-bootstrap-v28/retro.md`)**:
   - Inspect `.scratch/muse-bootstrap-v28/decisions.tsv`, Brake 1 gate logs, Brake 2 dual-axis review reports, commits from `61a439b` through Ticket #03, and the fresh 69/69 `verify:muse` run.
   - Record findings by severity, encoded lessons, and audit trail checks using portable repo-relative paths only.
2. **Encode Structural Guardrail `[space-state-protocol-isolation]`**:
   - Add `[space-state-protocol-isolation]` in `scripts/loop/check-guardrails.mjs` enforcing:
     - `packages/web/src/hooks/use-space-state.ts` imports pure protocol helpers from `../lib/space-state-protocol` instead of duplicating inline canonicalization/queue helpers inside the React hook;
     - `packages/web/src/lib/space-state-protocol.ts` remains a pure `lib/` module with zero React or `components/` imports;
     - `packages/control-plane/src/artifacts/space-action-bootstrap.ts` retains composed hardened sandbox/RPC assembly for `SPACE_ACTION_BOOTSTRAP_SCRIPT`.
   - Document `[space-state-protocol-isolation]` in `.agents/skills/muse-bootstrap-loop/SKILL.md` and cross-reference in `.agents/skills/verify-muse/SKILL.md`.
3. **Strict Ratchet Lock-In (198 Controlled Files) & v29 Target Onboarding**:
   - Lock exact `countLines()` ceilings for all 190 existing controlled files in `scripts/loop/ratchet-limits.json`.
   - Scan all non-test, non-`.d.ts` `.ts`/`.tsx` production files under `packages/` (excluding the 4 intentional catalog/schema/E2E files: `i18n-zh-extra.ts`, `e2e-control-plane.ts`, `db/schema.ts`, `i18n-zh-base.ts`, with deterministic ascending-path tie-breaking) and onboard the next **8** largest unratcheted production code modules with `ownerTicket: "29"` (`198` controlled files total).
   - Verify `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 notices.
4. **Skill Doc Sync & Fresh 69/69 Proof**:
   - Refresh `.agents/skills/muse-bootstrap-loop/SKILL.md` with completed v28 targets (exact line counts), 198 controlled files, onboarded v29 targets, and `[space-state-protocol-isolation]`.
   - Verify `pnpm build && pnpm typecheck && pnpm test && pnpm test:browser && node scripts/loop/check-guardrails.mjs --strict-ratchet && pnpm run check:traceability -- --feature muse-bootstrap-v28 --base main` and log the `retro` decision row via `scripts/loop/log-decision.sh`.

## Acceptance Criteria

- [x] `.scratch/muse-bootstrap-v28/retro.md` captures severity-ordered findings, encoded lessons, and portable repo-relative paths.
- [x] `[space-state-protocol-isolation]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `scripts/loop/ratchet-limits.json` locks exact ceilings across all **198** controlled files (190 existing + 8 v29 targets) and `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 notices.
- [x] Fresh 69/69 `verify:muse` passes with `pageErrors = 0`, `consoleErrors = 0`, and full `check:traceability` passes.

## Resolution
- [2026-12-31T21:10:34.598Z] Integrated at e5d2afd via opencode-go/deepseek-v4.1-flash (xhigh); Brake 1 gates & Brake 2 dual-axis review passed.
