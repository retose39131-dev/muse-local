# Ticket #06: v20 Retrospective, Strict Ratchet Lock-In (134 Controlled Files) & v21 Target Onboarding

**Status:** resolved
**Blocked by:** 05
**Spec:** `.scratch/muse-bootstrap-v20/spec.md`
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **v20 Retrospective (`.scratch/muse-bootstrap-v20/retro.md`)**:
   - Inspect `.scratch/muse-bootstrap-v20/decisions.tsv`, Brake 1 gate logs, Brake 2 review logs, and commits for Tickets #01–#05.
   - Write `.scratch/muse-bootstrap-v20/retro.md` with portable repo-relative paths (zero host-specific absolute paths), documenting findings by severity, exact verified `countLines()` reductions for all 8 v20 targets, verification skill audit status, and lessons encoded in structure.
2. **Encode Recurring Mechanical Lessons into Guardrails**:
   - Review any recurring mechanical gaps or non-blocking Brake 2 review themes from T01–T05 and encode at least one high-leverage structural check (with built-in self-test) in `scripts/loop/check-guardrails.mjs` (or strengthen existing AST/security guards such as AST verification of `registerNoStorePaths` coverage across sensitive route modules) while keeping all guard IDs documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
3. **Strict Ratchet Lock-In & v21 Target Onboarding (134 Controlled Files Total)**:
   - Verify and tighten all 126 existing entries in `scripts/loop/ratchet-limits.json` to their exact current `countLines()` ceilings (`--strict-ratchet` with 0 violations and 0 notices).
   - Measure all remaining unratcheted production `.ts`/`.tsx` files under `packages/` (excluding tests, `.d.ts`, Drizzle `db/schema.ts`, `scripts/e2e-control-plane.ts`, and pure translation catalogs `i18n-zh-base.ts` / `i18n-zh-extra.ts`) and onboard the top 8 largest unratcheted production code modules with `maxLines: <exact countLines()>`, `targetLines: 260`, `ownerTicket: "21"`, bringing total controlled files to **134**.
   - Keep `rawHexAllowlist` exact.
4. **Synchronize Current-State Docs & Fresh 49/49 Live Proof**:
   - Update `.agents/skills/muse-bootstrap-loop/SKILL.md` and `.agents/skills/verify-muse/SKILL.md` so all 134 controlled files, completed v20 line counts, onboarded v21 targets, 49 live checks, and all guard IDs stay synchronized under `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]`.
   - Run a fresh `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm run verify:muse` (49/49 pass, `pageErrors: 0`, `consoleErrors: 0`, 0 `REDACTED_LEAK` matches) and record the `retro` decision row via `scripts/loop/log-decision.sh`.

## Acceptance Criteria

- [x] `.scratch/muse-bootstrap-v20/retro.md` is complete, factually accurate, uses portable repo-relative paths, and records all T01–T05 findings and dispositions.
- [x] `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 notices across all **134** controlled files.
- [x] Fresh 49/49 live proof passes with 0 pageErrors/consoleErrors and is logged in `.scratch/muse-bootstrap-v20/decisions.tsv`.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails && pnpm run check:traceability -- --feature muse-bootstrap-v20 --base main` all pass.

## Resolution
- [2026-12-29T14:20:03.919Z] Integrated at 5976067 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
