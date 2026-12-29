# Ticket #02: Settings Hooks Lifecycle Hardening & Global Button-Icon Hygiene

**Status:** resolved
**Blocked by:** 01
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

1. `useHeartbeatSettings` (`packages/web/src/hooks/use-heartbeat-settings.ts`), `useOwnerSettings` (`packages/web/src/hooks/use-owner-settings.ts`), and `useMemorySettings` (`packages/web/src/hooks/use-memory-settings.ts`) lack `mountedRef`, `loadSeqRef` (a late initial `GET` can overwrite a newly saved setting or strand `loading: true`), and synchronous `busyRef` concurrency locks.
2. `use-owner-settings.ts:55` still emits `"Owner timezone saved. Cron schedules now use {timezone}."`, violating `GLOSSARY.md` (`Routine`, avoid `Cron`).
3. Two non-settings components still render legacy `<Spinner size="sm" />` / manual icon sizing inside `<Button>`:
   - `packages/web/src/components/assistant/assistant-profile-header.tsx:136-152` (`assistant-profile-save` uses `<Spinner size="sm" />` and `<Check className="size-3.5" />` without `aria-busy` or `data-icon`);
   - `packages/web/src/components/connectors/google-oauth-card.tsx:319-330` (`google-save-credentials` uses `<Spinner size="sm" />` without `aria-busy` or `data-icon`).

## Scope & Implementation Plan

1. **Settings Hook Lifecycle & Concurrency Hardening**:
   - Update `packages/web/src/hooks/use-heartbeat-settings.ts`, `packages/web/src/hooks/use-owner-settings.ts`, and `packages/web/src/hooks/use-memory-settings.ts`:
     - Add `mountedRef` (cleaned up on unmount so late responses never call `setState`);
     - Add `loadSeqRef` incremented on each `load()` and on every successful save/mutation (calling `setLoading(false)` cleanly when a mutation supersedes initial load);
     - Add synchronous `busyRef` preventing duplicate same-tick `handleSave` / `handleToggleAuto` / `handleSaveEmbedding` calls.
   - Update `use-owner-settings.ts` saved notice key to `"Owner timezone saved. Routine schedules now use {timezone}."` and add its Simplified Chinese translation `"主人时区已保存，常规任务计划现按 {timezone} 计算。"` to `packages/web/src/lib/i18n-zh-extra.ts` (keep existing translation entry if referenced elsewhere).
2. **Global `<Button>` Icon & Spinner Hygiene Cleanup**:
   - Update `packages/web/src/components/assistant/assistant-profile-header.tsx`: on `assistant-profile-save`, add `aria-busy={profileBusy}` and replace `<Spinner size="sm" />` / `<Check className="size-3.5" />` with `<Spinner data-icon="inline-start" />` / `<Check data-icon="inline-start" />`.
   - Update `packages/web/src/components/connectors/google-oauth-card.tsx`: on `google-save-credentials`, add `aria-busy={busy === "credentials"}` and replace `<Spinner size="sm" />` with `<Spinner data-icon="inline-start" />`.
   - Expand `STRICT_BUTTON_ICON_FILES` (or enable `checkButtonSpinner` across `packages/web/src/components/assistant/assistant-profile-header.tsx` and `packages/web/src/components/connectors/google-oauth-card.tsx`, or repo-wide if all other components already pass) in `scripts/loop/check-guardrails.mjs` and sync `.agents/skills/muse-bootstrap-loop/SKILL.md`.
3. **Behavior Tests**:
   - Add Web hook unit tests (`packages/web/test/ticket02-v17-settings-hooks-and-button-icons.test.ts`) verifying stale initial `GET` suppression, synchronous `busyRef` locking, unmount safety, and `Routine schedules` wording across `useHeartbeatSettings`, `useOwnerSettings`, and `useMemorySettings`.
   - Add `@vitest/browser-playwright` tests (`packages/web/test/ticket02-v17-settings-hooks-and-button-icons.browser.test.tsx`) verifying `AssistantProfileHeader` and `GoogleOAuthCard` `aria-busy` + `data-icon="inline-start"` spinner states and zero CJK leaks in `en`.

## Acceptance Criteria

- [x] `useHeartbeatSettings`, `useOwnerSettings`, and `useMemorySettings` all enforce `mountedRef`, `loadSeqRef` (superseding stale initial loads cleanly without stranding `loading`), and synchronous `busyRef`.
- [x] `useOwnerSettings` uses `GLOSSARY.md`-compliant `"Routine schedules"` copy with full `zh-CN` coverage.
- [x] `AssistantProfileHeader` and `GoogleOAuthCard` render `aria-busy` + `<Spinner data-icon="inline-start" />` + `data-icon="inline-start"` icons without manual size overrides, locked by `[shadcn-button-icon]` in `scripts/loop/check-guardrails.mjs`.
- [x] Unit tests (`packages/web/test/ticket02-v17-settings-hooks-and-button-icons.test.ts`) and browser tests (`packages/web/test/ticket02-v17-settings-hooks-and-button-icons.browser.test.tsx`) pass cleanly.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T01:55:33.431Z] Integrated at a1b7d87 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
