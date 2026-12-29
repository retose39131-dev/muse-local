# Ticket #06: v22 Retrospective, `[control-plane-test-typecheck]` Guardrail, Strict Ratchet Lock-In (150 Controlled Files) & v23 Target Onboarding

**Status:** resolved
**Blocked by:** 05
**Spec:** `.scratch/muse-bootstrap-v22/spec.md`
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **v22 Retrospective (`.scratch/muse-bootstrap-v22/retro.md`)**:
   - Inspect `.scratch/muse-bootstrap-v22/decisions.tsv`, Brake 1 gate logs, Brake 2 review logs, and commits for Tickets #01–#05.
   - Write `.scratch/muse-bootstrap-v22/retro.md` with portable repo-relative paths (zero host-specific absolute paths), documenting findings by severity, exact verified `countLines()` reductions for all 8 v22 targets, verification skill audit status, and lessons encoded in structure.
2. **Encode `[control-plane-test-typecheck]` & Recurring Mechanical Lessons into Guardrails**:
   - Encode `[control-plane-test-typecheck]` in `scripts/loop/check-guardrails.mjs` (parallel to `[web-test-typecheck]`): use the TypeScript Compiler API over `packages/control-plane/test/**/ticket*-v21+.test.ts` (including v21 and v22+ Control Plane test files) against live `@muse/shared` and Control Plane service/route contracts, backed by built-in in-memory valid and DTO/mock-drift self-test fixtures so Control Plane test drift is structurally impossible.
   - Fix any pre-existing TypeScript diagnostic surfaced in v21+ Control Plane tests (if any) without altering test intent.
   - Encode any other recurring mechanical lesson observed during T01–T05 and document every guard ID in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
3. **Strict Ratchet Lock-In & v23 Target Onboarding (150 Controlled Files Total)**:
   - Verify and tighten all 142 existing entries in `scripts/loop/ratchet-limits.json` to their exact current `countLines()` ceilings (`--strict-ratchet` with 0 violations and 0 notices).
   - Measure all remaining unratcheted production `.ts`/`.tsx` files under `packages/` (excluding tests, `.d.ts`, Drizzle `db/schema.ts`, `scripts/e2e-control-plane.ts`, and pure translation catalogs `i18n-zh-base.ts` / `i18n-zh-extra.ts`) and onboard the top 8 largest unratcheted production code modules with `maxLines: <exact countLines()>`, `targetLines: 260`, `ownerTicket: "23"`, bringing total controlled files to **150** (break any line-count ties deterministically by path ascending).
   - Keep `rawHexAllowlist` exact.
4. **Synchronize Current-State Docs & Fresh 53/53 Live Proof**:
   - Update `.agents/skills/muse-bootstrap-loop/SKILL.md` and `.agents/skills/verify-muse/SKILL.md` so all 150 controlled files, completed v22 line counts, onboarded v23 targets, 53 live checks, and all guard IDs stay synchronized under `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]`.
   - Run a fresh `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm run verify:muse` (53/53 pass, `pageErrors: 0`, `consoleErrors: 0`, 0 `REDACTED_LEAK` matches) and record the `retro` decision row via `scripts/loop/log-decision.sh`.

## Acceptance Criteria

- [x] `.scratch/muse-bootstrap-v22/retro.md` is complete, factually accurate, uses portable repo-relative paths, and records all T01–T05 findings and dispositions.
- [x] `[control-plane-test-typecheck]` is encoded in `scripts/loop/check-guardrails.mjs` with built-in valid/drift self-test fixtures and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 notices across all **150** controlled files.
- [x] Fresh 53/53 live proof passes with 0 pageErrors/consoleErrors and is logged in `.scratch/muse-bootstrap-v22/decisions.tsv`.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails && pnpm run check:traceability -- --feature muse-bootstrap-v22 --base main` all pass.

## Resolution
- [2026-12-29T21:46:40.197Z] Integrated at 99e7e7b via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
