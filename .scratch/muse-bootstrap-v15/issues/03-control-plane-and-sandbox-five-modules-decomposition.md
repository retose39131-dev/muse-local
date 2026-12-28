# Ticket #03: Control Plane & Sandbox Five-Module Deep Decomposition (v15 Ratchet Targets)

**Status:** resolved
**Blocked by:** 02
**Skills:** .agents/skills/codebase-design/SKILL.md, .agents/skills/improve-codebase-architecture/SKILL.md, .agents/skills/principle-minimize-reader-load/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

Five backend/sandbox production modules onboarded in v14 Retro exceed 420 lines and bundle multiple distinct responsibilities:
1. `packages/control-plane/src/http/routes/sentinel-routes.ts` (503 lines, target `<= 260`)
2. `packages/control-plane/src/sentinel/email-filter.ts` (432 lines, target `<= 270`)
3. `packages/sandbox/src/app.ts` (425 lines, target `<= 260`)
4. `packages/control-plane/src/routines/routine-schedule.ts` (421 lines, target `<= 260`)
5. `packages/control-plane/src/usage/usage-budget.ts` (420 lines, target `<= 260`)

## Scope & Implementation Plan

Decompose each module along cohesive deep-module seams with **zero breaking export removals**, **zero circular ESM imports**, and **no thin 25-line pass-through shims**:

1. **`packages/control-plane/src/http/routes/sentinel-routes.ts`** (`503 -> <= 260` lines):
   - Extract cohesive route registration sub-modules under `packages/control-plane/src/http/routes/`:
     - `sentinel-audit-routes.ts` (audit query parsing, `GET /api/sentinel/audit`, `GET /api/sentinel/audit/export`, `POST /api/sentinel/simulate`);
     - `sentinel-security-routes.ts` (passthrough domains, stand-in tokens, website credentials, browser permissions, permission presets, permissions overview/reset);
   - Keep `registerSentinelRoutes(app, deps)` in `sentinel-routes.ts` owning approvals + policies and mounting the extracted sub-routers.
   - Update `scripts/loop/check-guardrails.mjs` so `[sentinel-audit-filter]`, `[sentinel-audit-export]`, and `[sentinel-simulator]` inspect the actual route file(s) AND verify `sentinel-routes.ts` mounts them (never weakening any guard!).
2. **`packages/control-plane/src/sentinel/email-filter.ts`** (`432 -> <= 270` lines):
   - Extract `packages/control-plane/src/sentinel/email-redaction-rules.ts` owning HTML entity decoding, HTML-to-text normalization, sensitive URL classification/redaction, and monetary/OTP redaction rules.
   - Keep `email-filter.ts` owning summary/detail/calendar redaction orchestration (`sanitizeEmailText`, `sanitizeGmailSummary`, `sanitizeGmailDetail`, `sanitizeCalendarEvent`, `aggregateEmailRedactions`) and preserve all existing exports and `[gmail-sanitize]` / `[calendar-agenda]` invariants.
3. **`packages/sandbox/src/app.ts`** (`425 -> <= 260` lines):
   - Extract `packages/sandbox/src/rpc-router.ts` owning typed `POST /rpc` method dispatch and error mapping cleanly decoupled from Express/Hono app bootstrap & runtime wiring in `app.ts`.
   - Keep `createSandboxRuntime` and `createSandboxApp` exported identically from `packages/sandbox/src/app.ts`.
4. **`packages/control-plane/src/routines/routine-schedule.ts`** (`421 -> <= 260` lines):
   - Extract `packages/control-plane/src/routines/routine-schedule-planner.ts` owning `planRoutineCreate` / `planRoutineUpdate` (and `RoutineScheduleContext`, `RoutineCreatePlan`, `RoutineUpdatePlan`) while `routine-schedule.ts` owns timezone/next-run calculation, DTO mapping, and re-exports all moved symbols for compatibility.
5. **`packages/control-plane/src/usage/usage-budget.ts`** (`420 -> <= 260` lines):
   - Extract `packages/control-plane/src/usage/usage-budget-evaluator.ts` owning pure limit merging, budget evaluation, and override relaxation (`mergeBudgetLimits`, `evaluateBudgetLimits`, `resolveRelaxedOverride`, and pure types) while `usage-budget.ts` owns `UsageBudgetLedger` SQLite queries and re-exports all moved symbols.
6. **Ratchet & Tests**:
   - Tighten `maxLines` (and `targetLines`) in `scripts/loop/ratchet-limits.json` to exact post-split `countLines()` values for all 5 targets.
   - Add behavior-level unit tests in `packages/control-plane/test/ticket03-v15-backend-modules.test.ts` and `packages/sandbox/test/ticket03-v15-rpc-router.test.ts` verifying every extracted deep module, re-export compatibility, and an acyclic ESM import graph across both `packages/control-plane/src` and `packages/sandbox/src`.

## Acceptance Criteria

- [x] All 5 target files meet their line budgets (`sentinel-routes.ts <= 260`, `email-filter.ts <= 270`, `sandbox/src/app.ts <= 260`, `routine-schedule.ts <= 260`, `usage-budget.ts <= 260`) with exact tightened `scripts/loop/ratchet-limits.json` ceilings.
- [x] Zero removed public exports and zero circular ESM imports in `packages/control-plane/src` and `packages/sandbox/src`.
- [x] `[sentinel-audit-filter]`, `[sentinel-audit-export]`, `[sentinel-simulator]`, `[gmail-sanitize]`, and `[calendar-agenda]` remain strictly enforced in `scripts/loop/check-guardrails.mjs` against the split modules.
- [x] Behavior unit tests in `packages/control-plane/test/ticket03-v15-backend-modules.test.ts` and `packages/sandbox/test/ticket03-v15-rpc-router.test.ts` cover every extracted seam and pass.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-28T19:52:37.081Z] Integrated at 6c3a6be via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
