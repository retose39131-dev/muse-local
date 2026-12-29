# Ticket #02: Browser Permissions Matrix, Permissions Presets & Help Diagnostics Concurrency/Tone Hardening

**Status:** resolved
**Blocked by:** 01
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

1. `useBrowserSettings` (`packages/web/src/hooks/use-browser-settings.ts`) overwrites the entire `values` object with `result.permissions` on each `setPermission(key, value)` response without per-key sequence guards (`permSeqRef`) or `loadSeqRef`. Concurrent changes to two different browser permissions (e.g. `visit` then `download`), or a slow initial `GET /api/sentinel/browser-permissions` settling after a save, can silently clobber newer permission updates or roll back the wrong value; `BrowserSettingsPanel` (`packages/web/src/components/settings/browser-settings-panel.tsx`) also omits `aria-busy` and `<Spinner data-icon="inline-start" />` on `browser-clear-cookies`.
2. `usePermissionsSettings` (`packages/web/src/hooks/use-permissions-settings.ts`) lacks `loadSeqRef` linking its initial `Promise.all` fetch with `setConnector`, `setNetwork`, and `resetDefaults`, and `resetDefaults()` does not invalidate in-flight `connectorSeqRef`/`networkSeqRef` updates.
3. `useHelpDiagnostics` (`packages/web/src/hooks/use-help-diagnostics.ts`) lacks `mountedRef` and synchronous `busyRef` guards on `copyDiagnostics()`, and `HelpPanel` (`packages/web/src/components/settings/help-legal-panels.tsx`) hardcodes `<AlertBanner tone="ok" testId="help-notice">` even when clipboard copying fails.

## Scope & Implementation Plan

1. **`useBrowserSettings` & `BrowserSettingsPanel` Hardening** (`packages/web/src/hooks/use-browser-settings.ts`, `packages/web/src/components/settings/browser-settings-panel.tsx`):
   - Track per-key mutation sequence (`permSeqRef: Record<BrowserPermissionKey, number>`), initial-load sequence (`loadSeqRef`), and StrictMode-safe `mountedRef`.
   - When `setPermission(key, value)` resolves, merge only `[key]: result.permissions[key]` (if `seq === permSeqRef.current[key]`) so sibling in-flight/newer key updates are never clobbered; on failure, roll back only `[key]: previous` when `seq === permSeqRef.current[key]`; ignore stale initial `GET` results for keys already mutated (`permSeqRef.current[key] > 0`) or superseded loads.
   - Update `BrowserSettingsPanel` `browser-clear-cookies` button with `aria-busy={clearing}` and inline `<Spinner data-icon="inline-start" />` while clearing, keeping `[shadcn-button-icon]` compliance.
2. **`usePermissionsSettings` Lifecycle & Reset Race Hardening** (`packages/web/src/hooks/use-permissions-settings.ts`):
   - Add `loadSeqRef` incremented on initial load, unmount, `setConnector`, `setNetwork`, and `resetDefaults` (and bump `connectorSeqRef` + `networkSeqRef` in `resetDefaults`) so late initial loads or in-flight preset mutations never overwrite newer saves or reset defaults.
3. **`useHelpDiagnostics` & `HelpPanel` Tone/Concurrency Fix** (`packages/web/src/hooks/use-help-diagnostics.ts`, `packages/web/src/components/settings/help-legal-panels.tsx`):
   - Add StrictMode-safe `mountedRef` and synchronous `busyRef` to `copyDiagnostics()`; change `notice` to `{ kind: "ok" | "error"; text: string } | null` and wire `<AlertBanner tone={notice.kind} testId="help-notice">{notice.text}</AlertBanner>` in `HelpPanel`.
4. **Structural Guardrail** (`scripts/loop/check-guardrails.mjs` & `.agents/skills/muse-bootstrap-loop/SKILL.md`):
   - Encode `[browser-permissions-hardening]` enforcing `permSeqRef`/`loadSeqRef`/`mountedRef` in `use-browser-settings.ts`, `aria-busy` + `<Spinner data-icon="inline-start"` in `browser-settings-panel.tsx`, `loadSeqRef` in `use-permissions-settings.ts`, and `mountedRef`/`busyRef`/`tone={notice.kind}` across `use-help-diagnostics.ts` & `help-legal-panels.tsx`; document `[browser-permissions-hardening]` in `.agents/skills/muse-bootstrap-loop/SKILL.md`.

## Acceptance Criteria

- [x] `useBrowserSettings` merges concurrent per-key `setPermission` updates without clobbering sibling keys, protects against stale initial `GET` overwrites, and rolls back only the failing key when no newer mutation superseded it.
- [x] `BrowserSettingsPanel` renders `aria-busy` and `<Spinner data-icon="inline-start" />` on `browser-clear-cookies` while clearing and passes `[shadcn-button-icon]`.
- [x] `usePermissionsSettings` prevents stale initial loads and in-flight preset updates from overwriting `setConnector`, `setNetwork`, or `resetDefaults`.
- [x] `useHelpDiagnostics` guards `copyDiagnostics()` with `mountedRef` and `busyRef` and surfaces `kind: "error"` so `HelpPanel` renders `AlertBanner` with `tone="error"` on failure and `tone="ok"` on success.
- [x] `[browser-permissions-hardening]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] Behavior tests cover all 3 hooks (`packages/web/test/ticket02-v18-browser-permissions-and-help.test.ts`) and real-browser UI (`packages/web/test/ticket02-v18-browser-permissions-and-help.browser.test.tsx`).
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T05:07:23.996Z] Integrated at 8c8c029 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
