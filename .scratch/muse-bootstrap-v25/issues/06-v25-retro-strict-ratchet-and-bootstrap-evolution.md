# Ticket #06: v25 Retrospective, `[no-unguarded-hook-async-effect]` AST Guardrail, Strict Ratchet Lock-In (174 Controlled Files) & v26 Target Onboarding

**Status:** resolved
**Blocked by:** 05
**Spec:** `.scratch/muse-bootstrap-v25/spec.md`
**Skills:** .agents/skills/retro/SKILL.md, .agents/skills/maintain-verification-skill/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/show-me-your-work/SKILL.md, .agents/skills/writing-for-agents/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Retrospective Audit (`.scratch/muse-bootstrap-v25/retro.md`)**:
   - Inspect `.scratch/muse-bootstrap-v25/decisions.tsv`, Brake 1 gate logs, Brake 2 dual-axis review reports, commits from `73b198d` through Ticket #05, and a fresh 59/59 `verify:muse` run.
   - Record concrete findings by severity, encoded structural lessons, and audit trail checks using **portable repo-relative paths only** (zero host-specific absolute paths).
2. **Repo-Wide Web Hook Async-Effect Unmount-Guard AST Meta-Guardrail (`[no-unguarded-hook-async-effect]`)**:
   - Encode `scanUnguardedHookAsyncEffects()` in `scripts/loop/check-guardrails.mjs` using TypeScript AST scanning across every non-test hook module under `packages/web/src/hooks/*.ts{,x}` (fail-closed if `< 40` files discovered):
     - Identify hooks that invoke async `api.*` calls (either directly inside `useEffect(...)` or via a local helper/callback invoked inside `useEffect(...)`) and commit React state (`set*`) across an `await` or `.then(...)` / `.catch(...)` boundary.
     - Require an explicit unmount cleanup guard wired into a `useEffect` cleanup return (`return () => { ... }`): either a StrictMode-safe `mountedRef` (`mountedRef.current = true` on effect entry, `mountedRef.current = false` on cleanup, checked before state commits), a scoped `cancelled`/`active` boolean toggled in cleanup and checked before state commits, or an `AbortController` aborted in cleanup (`controller.abort()` + `signal.aborted` guard).
     - Validate >= 10 built-in in-memory valid/violation self-test fixtures (covering direct `useEffect` async IIFE, `.then()` chain, `useCallback` invoked from `useEffect`, missing cleanup return, cleanup return present without checking guard before `setState`, StrictMode-safe `mountedRef`, local `cancelled` flag, `AbortController`, non-`api` effects, and comments/strings ignored) with exact issue counts and substring assertions.
   - **Close every latent unguarded hook surfaced across the repository** (such as `use-approval-alerts.ts`, `use-approval-history.ts`, `use-browser-thumbnail.ts`, `use-connectors.ts`, `use-docked-discussion.ts`, `use-library.ts`, `use-sentinel-simulator.ts`, etc.) with clean StrictMode-safe unmount guards while keeping every controlled file within its ratchet ceiling, and add zero-`as`, zero-mock-drift Red→Green TDD regression tests in `packages/web/test/ticket06-v25-hook-unmount-cleanup.test.tsx` (strictly type-clean under `[web-test-typecheck]`).
3. **Strict Ratchet Lock-In (174 Controlled Files) & v26 Target Onboarding**:
   - Run `node scripts/loop/check-guardrails.mjs --strict-ratchet` and tighten every controlled file in `scripts/loop/ratchet-limits.json` to its exact `countLines()` value (0 violations, 0 shrink notices).
   - Scan all non-test, non-`.d.ts` `.ts`/`.tsx` production files under `packages/` (excluding the 4 intentional large catalogs/schemas/E2E script: `i18n-zh-extra.ts`, `e2e-control-plane.ts`, `db/schema.ts`, `i18n-zh-base.ts`), select the top **8** largest unratcheted production code modules (deterministic ascending-path tie-breaking), and onboard them into `scripts/loop/ratchet-limits.json` with `ownerTicket: "26"` and `targetLines: 260` (bringing total controlled files from `166` to `174`).
4. **Skill Doc Synchronization & Fresh 59/59 Live Proof**:
   - Update `.agents/skills/muse-bootstrap-loop/SKILL.md` (document `[no-unguarded-hook-async-effect]`, completed v25 targets with exact line counts, 174 controlled files, and the 8 onboarded v26 targets) and audit `.agents/skills/verify-muse/` (`SKILL.md` + `features/*.md`) per `.agents/skills/maintain-verification-skill/SKILL.md`.
   - Run fresh `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run verify:muse && node scripts/loop/check-guardrails.mjs --strict-ratchet && pnpm run check:traceability -- --feature muse-bootstrap-v25 --base main` and log the `retro` decision row via `scripts/loop/log-decision.sh`.

## Acceptance Criteria

- [x] `.scratch/muse-bootstrap-v25/retro.md` captures concrete evidence, findings, lessons, and audit trail checks with zero host-specific absolute paths.
- [x] `[no-unguarded-hook-async-effect]` AST guardrail with >= 10 self-test fixtures is encoded in `scripts/loop/check-guardrails.mjs`, documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`, and all surfaced unguarded hooks are fixed and verified in `packages/web/test/ticket06-v25-hook-unmount-cleanup.test.tsx`.
- [x] `scripts/loop/ratchet-limits.json` locks exact ceilings across all **174** controlled files (166 existing + 8 onboarded v26 targets) with `node scripts/loop/check-guardrails.mjs --strict-ratchet` exiting 0 with 0 violations and 0 notices.
- [x] Fresh **59/59** `verify:muse` passes with `pageErrors = 0`, `consoleErrors = 0`, zero secret leaks, and full `check:traceability` passes.

## Resolution
- [2026-12-30T08:53:55.527Z] Integrated at b0018c2 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
