# Ticket #02: `useUsage` Concurrency/Unmount Guards, `UsageBudgetCard` `<Skeleton />`/Failure Recovery & `FeedService` Hygiene

**Status:** resolved
**Blocked by:** 01
**Spec:** `.scratch/muse-bootstrap-v25/spec.md`
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md, .agents/skills/code-review/SKILL.md

## Scope & Requirements

1. **Harden `useUsage` Concurrency, Sequence & Unmount Lifecycle (`packages/web/src/hooks/use-usage.ts`)**:
   - Add StrictMode-safe `mountedRef`, `loadSeqRef`, and synchronous `busyRef` locking:
     - Reset `mountedRef.current = true` inside the mount `useEffect` and set `mountedRef.current = false; loadSeqRef.current += 1;` on cleanup.
     - Guard `load()` state updates (`setOverview`, `setDraft`, `setNotice`, `setLoading`) with `mountedRef.current && requestId === loadSeqRef.current` so late or out-of-order responses never clobber fresher data or update unmounted state.
     - Return `Promise<boolean>` from `load()` (`true` on success, `false` on error or stale/unmounted abort).
     - Guard `handleSaveBudgets()` with synchronous `if (!draft || busyRef.current) return;` (`busyRef.current = true` before `await`, released in `finally`), keep `translateError(errorMessage(error))` on errors, and **only** emit `"Budget thresholds saved."` when `const reloaded = await load();` returns `true` and `mountedRef.current` is still true — never clobbering a reload error notice with a false success banner.
2. **Align `UsageBudgetCard` Loading/Failure States with `shadcn/ui` (`packages/web/src/components/settings/usage-budget-card.tsx`)**:
   - Note: `packages/web/src/components/settings/usage-budget-card.tsx` is an onboarded v25 ratchet file (`maxLines: 295`). Keep `usage-budget-card.tsx <= 295` lines (Wave 2 Ticket #04 will decompose it to `<= 260`).
   - Replace the `<p><Spinner /> Loading usage and budgets…</p>` placeholder when `loading` is true with a `<div role="status" aria-busy="true" aria-label={t("Loading usage and budgets…")} data-testid="usage-budget-loading" className="flex flex-col gap-3">` containing `<Skeleton />` blocks.
   - Split `!loading && !overview` into `<EmptyState testId="usage-budget-unavailable" description={t("Unable to load usage overview.")} />` so failed loads never spin forever on "Loading usage and budgets…".
   - Move `{notice ? <AlertBanner tone={notice.kind} testId="usage-notice">{notice.text}</AlertBanner> : null}` outside the `loading` / `!overview` branch so error notices remain visible when `overview` fails to load.
3. **Harden `FeedService.updateSettings()` Atomicity & `GLOSSARY.md` Provenance Copy (`packages/control-plane/src/feed/service.ts`)**:
   - Note: `packages/control-plane/src/feed/service.ts` is an onboarded v25 ratchet file (`maxLines: 294`). Keep `feed/service.ts <= 294` lines (Wave 2 Ticket #03 will decompose it to `<= 260`).
   - Replace the non-atomic `select -> if (existing) update else insert` in `updateSettings()` with a single atomic Drizzle `.insert(feedSettings).values({ id: 1, guidance, updatedAt: now }).onConflictDoUpdate({ target: feedSettings.id, set: { guidance, updatedAt: now } }).run()`.
   - Replace the non-standard Chinese Routine term `"由例程「${routine.name}」自动生成并发布"` in `provenance()` with canonical `GLOSSARY.md` terminology `"由常规任务「${routine.name}」自动生成并发布"`.
4. **Structural Guardrail & TDD Tests**:
   - Encode `[usage-hook-and-budget-card-hygiene]` in `scripts/loop/check-guardrails.mjs` verifying:
     - `packages/web/src/hooks/use-usage.ts` enforces StrictMode-safe `mountedRef`, `loadSeqRef`, synchronous `busyRef`, and guards post-save success notice on reload success;
     - `packages/web/src/components/settings/usage-budget-card.tsx` renders `<Skeleton />` (`data-testid="usage-budget-loading"`, `aria-busy="true"`), `<EmptyState testId="usage-budget-unavailable"` on `!overview`, and renders `usage-notice` `<AlertBanner>` outside the `overview`-only branch;
     - `packages/control-plane/src/feed/service.ts` uses `onConflictDoUpdate` in `updateSettings()` and contains no forbidden `"例程"` string.
   - Document `[usage-hook-and-budget-card-hygiene]` in `.agents/skills/muse-bootstrap-loop/SKILL.md` so `[guard-doc-sync]` passes.
   - Write zero-`as` TDD tests (strictly clean under `[web-test-typecheck]`, zero mock drift — mock only the network/API boundary, never internal `errorMessage`):
     - `packages/web/test/ticket02-v25-usage-concurrency-and-card.test.tsx`: `useUsage` stale out-of-order `load()` rejection, unmount safety, double-submit `busyRef` locking, reload-failure not overwritten by success notice, bilingual error localization, plus `UsageBudgetCard` loading `<Skeleton />` / failed-load `<AlertBanner>` + `<EmptyState>` rendering;
     - `packages/web/test/ticket02-v25-usage-concurrency-and-card.browser.test.tsx`: Chromium browser verification of `UsageBudgetCard` loading skeleton -> failure recovery (`usage-notice` + `usage-budget-unavailable`) and loaded -> save threshold roundtrip (`aria-busy` + `<Spinner />`).

## Acceptance Criteria

- [x] `useUsage` enforces `mountedRef`, `loadSeqRef`, `busyRef`, and reload-guarded save notices without regressing existing `useUsage` tests.
- [x] `UsageBudgetCard` renders `<Skeleton />` while loading, `<EmptyState testId="usage-budget-unavailable">` when `!overview`, and shows `usage-notice` even on load failure (`usage-budget-card.tsx <= 295` lines).
- [x] `FeedService.updateSettings()` uses atomic `onConflictDoUpdate` and `provenance()` uses canonical `"常规任务"` copy (`feed/service.ts <= 294` lines).
- [x] `[usage-hook-and-budget-card-hygiene]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] Unit + `@vitest/browser-playwright` tests and full workspace `typecheck`, `build`, `test`, `test:browser`, `check:guardrails`, and `check:traceability` pass.

## Resolution
- [2026-12-30T06:23:42.277Z] Integrated at 1d05d1f via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
