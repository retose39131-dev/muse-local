# Ticket #06: v23 Retrospective, `[all-authenticated-routes-no-store]` Meta-Guardrail, Strict Ratchet Lock-In (158 Controlled Files) & v24 Target Onboarding

**Status:** resolved
**Blocked by:** 05
**Spec:** `.scratch/muse-bootstrap-v23/spec.md`
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **v23 Retrospective (`.scratch/muse-bootstrap-v23/retro.md`)**:
   - Inspect `.scratch/muse-bootstrap-v23/decisions.tsv`, Brake 1 gate logs, Brake 2 review logs, and commits for Tickets #01–#05.
   - Write `.scratch/muse-bootstrap-v23/retro.md` with portable repo-relative paths (zero host-specific absolute paths), documenting findings by severity, exact verified `countLines()` reductions for all 8 v23 targets, verification skill audit status, and lessons encoded in structure.
2. **Encode `[all-authenticated-routes-no-store]` Repo-Wide AST Meta-Guardrail**:
   - Encode `[all-authenticated-routes-no-store]` in `scripts/loop/check-guardrails.mjs`: scan every route file under `packages/control-plane/src/http/routes/*.ts` via TypeScript AST, find every registered HTTP route (`app.get`/`post`/`put`/`patch`/`delete`/`all` with an `/api/*` path literal) except the explicit public health probe `GET /api/health`, and assert that a preceding `registerNoStorePaths()` registration in the same file (or its documented enclosing registrar) covers that route path.
   - Include built-in in-memory valid and unprotected-route self-test fixtures so any future Control Plane route missing `Cache-Control: no-store` fails CI immediately.
   - Document `[all-authenticated-routes-no-store]` and any other encoded guard IDs in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
3. **Strict Ratchet Lock-In & v24 Target Onboarding (158 Controlled Files Total)**:
   - Verify and tighten all 150 existing entries in `scripts/loop/ratchet-limits.json` to their exact current `countLines()` ceilings (`--strict-ratchet` with 0 violations and 0 notices).
   - Measure all remaining unratcheted production `.ts`/`.tsx` files under `packages/` (excluding tests, `.d.ts`, Drizzle `db/schema.ts`, `scripts/e2e-control-plane.ts`, and pure translation catalogs `i18n-zh-base.ts` / `i18n-zh-extra.ts`) and onboard the top 8 largest unratcheted production code modules with `maxLines: <exact countLines()>`, `targetLines: 260`, `ownerTicket: "24"`, bringing total controlled files to **158** (break any line-count ties deterministically by path ascending).
   - Keep `rawHexAllowlist` exact.
4. **Synchronize Current-State Docs & Fresh 55/55 Live Proof**:
   - Update `.agents/skills/muse-bootstrap-loop/SKILL.md` and `.agents/skills/verify-muse/SKILL.md` so all 158 controlled files, completed v23 line counts, onboarded v24 targets, 55 live checks, and all guard IDs stay synchronized under `[verify-doc-sync]`, `[guard-doc-sync]`, and `[docs-current-state]`.
   - Run a fresh `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm run verify:muse` (55/55 pass, `pageErrors: 0`, `consoleErrors: 0`, 0 `REDACTED_LEAK` matches) and record the `retro` decision row via `scripts/loop/log-decision.sh`.

## Acceptance Criteria

- [x] `.scratch/muse-bootstrap-v23/retro.md` is complete, factually accurate, uses portable repo-relative paths, and records all T01–T05 findings and dispositions.
- [x] `[all-authenticated-routes-no-store]` is encoded in `scripts/loop/check-guardrails.mjs` with built-in valid/unprotected self-test fixtures and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `node scripts/loop/check-guardrails.mjs --strict-ratchet` exits 0 with 0 violations and 0 notices across all **158** controlled files.
- [x] Fresh 55/55 live proof passes with 0 pageErrors/consoleErrors and is logged in `.scratch/muse-bootstrap-v23/decisions.tsv`.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails && pnpm run check:traceability -- --feature muse-bootstrap-v23 --base main` all pass.

## Resolution
- [2026-12-30T01:20:10.588Z] Integrated at ef8e0f7 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
