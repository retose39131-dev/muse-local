# Ticket #01: Data Controls Export Security Headers, Synchronous Concurrency Guards & shadcn/ui Busy Hygiene

**Status:** resolved
**Blocked by:** None
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

1. `GET /api/data/export` (`packages/control-plane/src/http/routes/data-controls-routes.ts`) returns a full Owner privacy bundle without `Cache-Control: no-store` or `Content-Disposition: attachment; filename="muse-export.json"` headers (unlike `GET /api/sentinel/audit/export`).
2. `useDataControls` (`packages/web/src/hooks/use-data-controls.ts`) and `useSandboxReset` (`packages/web/src/hooks/use-sandbox-reset.ts`) rely solely on React state `busy` without `mountedRef` or a synchronous `busyRef`, allowing rapid double clicks to fire duplicate exports, Markdown imports, or destructive resets and risking post-unmount state updates.
3. `DataControlsPanel` (`packages/web/src/components/settings/data-controls-panel.tsx`) action buttons (`data-memory-export`, `data-memory-import-submit`, `data-export-all`, `data-reset-submit`) omit `aria-busy` and `<Spinner data-icon="inline-start" />` during in-flight async operations.

## Scope & Implementation Plan

1. **Control Plane Export Security Headers** (`packages/control-plane/src/http/routes/data-controls-routes.ts`):
   - Set `Cache-Control: no-store` and `Content-Disposition: attachment; filename="muse-export.json"` on `GET /api/data/export` responses while keeping `Content-Type: application/json; charset=utf-8` (via `c.json(body, 200)` with headers set on `c.header(...)`).
   - Verify via Control Plane integration tests that exported bundles contain zero plaintext Vault secrets (provider API keys, search API keys, webhook auth headers, MCP secrets, website credential passwords) while preserving Threads, Memories, Goals, Routines, Artifacts, System Files, and non-secret settings.
2. **Synchronous Hook Concurrency & Unmount Safety** (`packages/web/src/hooks/use-data-controls.ts`, `packages/web/src/hooks/use-sandbox-reset.ts`):
   - Add `mountedRef` and synchronous `busyRef` to `useDataControls` (gating `exportAll`, `resetMuse`, `exportMemory`, `importMemory`) and `useSandboxReset` (gating `handleReset`) so duplicate same-tick clicks are blocked synchronously and post-unmount settlement never calls `setState` or triggers downloads/events.
3. **Presentational `shadcn/ui` Busy Hygiene** (`packages/web/src/components/settings/data-controls-panel.tsx`):
   - Add `aria-busy={busy === "..."}` and inline `<Spinner data-icon="inline-start" />` (swapping the action icon while busy) on `data-memory-export`, `data-memory-import-submit`, `data-export-all`, and `data-reset-submit`; disable `data-memory-import-text` while `busy !== null`; preserve every existing `data-testid` and strict UI/business `[isolation]`.
   - Keep `packages/web/src/components/settings/data-controls-panel.tsx` strictly compliant with `[shadcn-button-icon]` and `[i18n-keys]`.
4. **Structural Guardrail** (`scripts/loop/check-guardrails.mjs` & `.agents/skills/muse-bootstrap-loop/SKILL.md`):
   - Encode `[data-export-security]` checking that `data-controls-routes.ts` sets `Cache-Control` `no-store` and `Content-Disposition` `attachment` on `/api/data/export` and `use-data-controls.ts` guards async actions with `mountedRef` and `busyRef`.
   - Document `[data-export-security]` in `.agents/skills/muse-bootstrap-loop/SKILL.md`.

## Acceptance Criteria

- [x] `GET /api/data/export` returns `Cache-Control: no-store`, `Content-Disposition: attachment; filename="muse-export.json"`, HTTP 200 JSON, and leaks zero Vault secrets.
- [x] `useDataControls` and `useSandboxReset` enforce `mountedRef` and synchronous `busyRef` concurrency guards across all async mutations.
- [x] `DataControlsPanel` renders `aria-busy` and `<Spinner data-icon="inline-start" />` on all 4 async action buttons while preserving all `data-testid`s and passing `[shadcn-button-icon]`.
- [x] `[data-export-security]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] Behavior tests cover Control Plane export headers & zero-secret leakage (`packages/control-plane/test/ticket01-v17-data-controls-export-security.test.ts`), Web hook concurrency/unmount safety (`packages/web/test/ticket01-v17-data-controls-and-sandbox-reset.test.ts`), and `@vitest/browser-playwright` UI busy states (`packages/web/test/ticket01-v17-data-controls-and-sandbox-reset.browser.test.tsx`).
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T01:31:10.698Z] Integrated at 67f5490 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
