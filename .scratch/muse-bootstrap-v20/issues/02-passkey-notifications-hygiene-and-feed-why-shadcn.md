# Ticket #02: Passkey & Notification Single-Translation Cleanup, `useNotifications` Concurrency & `shadcn/ui` Loading Hygiene

**Status:** resolved
**Blocked by:** 01
**Spec:** `.scratch/muse-bootstrap-v20/spec.md`
**Skills:** .agents/skills/shadcn/SKILL.md, .agents/skills/poteto-tdd/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/code-review/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/muse-bootstrap-loop/SKILL.md

## Scope & Requirements

1. **Passkey Single-Translation & Rename Busy Indicator**:
   - In `packages/web/src/hooks/use-passkeys.ts`, pass `t` into `passkeyErrorMessage(error, t)` so `SecurityError`, `NotAllowedError`/`AbortError`, `InvalidStateError`, unsupported-browser errors, and fallback errors are translated once at the hook boundary (matching keys already in `i18n-zh-extra.ts`).
   - In `packages/web/src/components/views/passkey-settings-panel.tsx`, render `{notice.text}` directly (eliminating redundant `{t(notice.text)}` double-translation) and render `<Spinner />` (with no `size=`/`w-*`/`h-*` props per `[shadcn-button-icon]`) inside `passkey-rename-save` while `renaming` is true.
2. **`useNotifications` Concurrency & Sequence Hardening (`<= 228` lines)**:
   - Harden `packages/web/src/hooks/use-notifications.ts` (staying `<= 228` lines per `ratchet-limits.json`, extracting a small pure helper module only if needed):
     - Add StrictMode-safe `mountedRef`, `loadSeqRef`, `settingsSeqRef`, and `logsSeqRef` refs, incrementing all three sequence refs in the unmount cleanup alongside `mountedRef.current = false`.
     - Guard `load()` so `settings` + `antiNoiseDraft` only commit when `settingsReq === settingsSeqRef.current`, `logs` only commit when `logsReq === logsSeqRef.current`, and `currentEndpoint` only commits when `loadReq === loadSeqRef.current`.
     - Increment `settingsSeqRef.current += 1` inside successful `updateSettings()` and `handleSaveAntiNoise()` so a slower in-flight initial `load()` can never overwrite saved notification settings or the Owner's edited `antiNoiseDraft`.
     - Guard `refreshLogs()` with `++logsSeqRef.current` so out-of-order log refreshes never overwrite fresher delivery logs.
     - Ensure all notices stored in `useNotifications` (including `updateSettings` `successText` passed from `DeliveryPreferencesCard` or translated internally) are already translated once before rendering.
3. **`NotificationSettingsPanel` & `FeedWhyDialog` `shadcn/ui` Hygiene**:
   - In `packages/web/src/components/views/notification-settings-panel.tsx` (staying `<= 139` lines per `ratchet-limits.json`):
     - Render `{notice.text}` directly without `{t(notice.text)}` double-translation (in both the `!settings` error state and the main `notifications-notice` banner; check `delivery-preferences-card.tsx` so any `successText` it passes is already `t(...)` translated).
     - Replace the raw text loading fallback `<section className="mt-10 text-xs text-text-tertiary">{t("Loading notification settings…")}</section>` with semantic `<Skeleton />` placeholders inside an `aria-busy="true"` loading region (`data-testid="notifications-loading"`).
   - In `packages/web/src/components/common/feed-why-dialog.tsx`:
     - Replace raw `<p>{t("Loading…")}</p>` with semantic `<Skeleton />` placeholders (`data-testid="feed-why-loading"`, `aria-busy="true"`).
     - Remove the manual `className="h-9"` height override on the close `<Button>`, using standard `size="sm"`.
4. **Structural Guardrail (`[notifications-passkey-hygiene]`) & TDD Unit + Browser Tests**:
   - Add `[notifications-passkey-hygiene]` in `scripts/loop/check-guardrails.mjs` (enforcing single-translated `{notice.text}` in `passkey-settings-panel.tsx` and `notification-settings-panel.tsx`, `passkeyErrorMessage(..., t)` in `use-passkeys.ts`, `loadSeqRef`/`settingsSeqRef`/`logsSeqRef` + `mountedRef` cleanup in `use-notifications.ts`, and `<Skeleton` in `notification-settings-panel.tsx` and `feed-why-dialog.tsx` with zero `className="h-9"` on `FeedWhyDialog` buttons) and document `[notifications-passkey-hygiene]` in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
   - Write TDD unit tests for `useNotifications` (slow initial `load()` resolving after `handleSaveAntiNoise()`/`updateSettings()` does not clobber saved state; out-of-order `refreshLogs()` drops stale payloads; StrictMode remount cleanup) and `usePasskeys` (`DOMException` localized once in `zh-CN` and `en`), plus `@vitest/browser-playwright` tests proving `PasskeySettingsPanel`, `NotificationSettingsPanel`, and `FeedWhyDialog` render `<Skeleton />`, rename `<Spinner />`, and single-translated notices without double-translation.

## Acceptance Criteria

- [x] `usePasskeys` localizes `DOMException` errors once via `t(...)`; `PasskeySettingsPanel` renders `{notice.text}` without `{t(notice.text)}` and displays `<Spinner />` on `passkey-rename-save` while renaming.
- [x] `useNotifications` (`<= 228` lines) enforces `loadSeqRef`, `settingsSeqRef`, `logsSeqRef`, and StrictMode-safe `mountedRef` cleanup with zero stale-load overwrites.
- [x] `NotificationSettingsPanel` (`<= 139` lines) eliminates `{t(notice.text)}` double-translation and uses `<Skeleton />` for loading; `FeedWhyDialog` uses `<Skeleton />` for loading and drops manual `className="h-9"` on its close `<Button>`.
- [x] `[notifications-passkey-hygiene]` guardrail passes and is documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T12:02:17.905Z] Integrated at a44a702 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
