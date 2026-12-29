# Ticket #01: Owner Multi-Device Session Security, Bulk Revocation & DevicesPanel Hardening

**Status:** resolved
**Blocked by:** None
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/principle-encode-lessons-in-structure/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

1. `GET /api/auth/sessions`, `GET /api/auth/me`, and `GET /api/auth/status` (`packages/control-plane/src/http/routes/auth-routes.ts`) omit `Cache-Control: no-store`, `DELETE /api/auth/sessions/:sessionId` does not clear the HTTP session cookie when revoking the caller's own session, and there is no endpoint to revoke all other signed-in devices in one action.
2. `useOwnerSessions` (`packages/web/src/hooks/use-owner-sessions.ts`) lacks `mountedRef`, `loadSeqRef`, and a synchronous `busyRef`, allowing same-tick double clicks to send duplicate `DELETE` requests, letting stale `GET /api/auth/sessions` responses resurrect revoked sessions, and risking post-unmount state updates or unexpected `window.location.reload()`.
3. `DevicesPanel` (`packages/web/src/components/settings/devices-wallet-panels.tsx`) lacks a `"Sign out other devices"` bulk action and renders plain `<p>` placeholders instead of `shadcn/ui` `<Skeleton />` and `<EmptyState />`.

## Scope & Implementation Plan

1. **Shared Contract & Control Plane Auth Session Hardening** (`packages/shared/src/auth.ts`, `packages/control-plane/src/auth/service.ts`, `packages/control-plane/src/http/routes/auth-routes.ts`):
   - Add `RevokeOtherSessionsResponse` (`{ revoked: number }`) to `@muse/shared` and export it cleanly.
   - Set `Cache-Control: no-store` on `GET /api/auth/status`, `GET /api/auth/me`, and `GET /api/auth/sessions`.
   - Clear `SESSION_COOKIE_NAME` via `deleteCookie(...)` when `DELETE /api/auth/sessions/:sessionId` revokes the caller's active session.
   - Implement `AuthService.revokeOtherSessions(currentToken: string): number` (deleting all Owner sessions whose `id !== hashSessionToken(currentToken)` and pruning `sessionUserAgents` entries, while keeping `packages/control-plane/src/auth/service.ts` within its `268`-line ratchet ceiling or tightening `ratchet-limits.json` if extracted/shrunk) and expose `DELETE /api/auth/sessions` returning HTTP 200 `{ revoked }`.
2. **Web API Client & `useOwnerSessions` Lifecycle Hardening** (`packages/web/src/lib/api/`, `packages/web/src/hooks/use-owner-sessions.ts`):
   - Wire `revokeOtherSessions(): Promise<RevokeOtherSessionsResponse>` in the auth API client (`DELETE /api/auth/sessions`).
   - Add StrictMode-safe `mountedRef`, `loadSeqRef` (incremented on `load()`, unmount, and successful `revoke()` / `revokeOthers()` so stale `GET` lists never overwrite revocations), and synchronous `busyRef` across `revoke(session)` and `revokeOthers()`. Expose `revokingOthers: boolean` and `revokeOthers: () => Promise<void>`.
3. **`DevicesPanel` `shadcn/ui` & Bulk Sign-Out Upgrade** (`packages/web/src/components/settings/devices-wallet-panels.tsx`, `packages/web/src/lib/i18n-zh-extra.ts`):
   - Render `"Sign out other devices"` (`data-testid="sessions-revoke-others"`, `variant="outline"`, `size="sm"`, `aria-busy={revokingOthers}`, `<Spinner data-icon="inline-start" />` while busy, disabled whenever any session revoke is in flight) when `sessions.some((s) => !s.current)`.
   - Replace raw `<p>` loading/empty states with `<Skeleton />` and `<EmptyState />`, keeping strict UI/business `[isolation]`, `[shadcn-button-icon]`, and `[i18n-keys]` (with complete zh-CN translations).
4. **Structural Guardrail** (`scripts/loop/check-guardrails.mjs` & `.agents/skills/muse-bootstrap-loop/SKILL.md`):
   - Encode `[auth-session-security]` verifying `Cache-Control: no-store` on auth session endpoints, `DELETE /api/auth/sessions` bulk revocation route, StrictMode `mountedRef`/`loadSeqRef`/`busyRef` in `use-owner-sessions.ts`, and `sessions-revoke-others` + `aria-busy` in `devices-wallet-panels.tsx`; document `[auth-session-security]` in `.agents/skills/muse-bootstrap-loop/SKILL.md`.

## Acceptance Criteria

- [x] `GET /api/auth/status`, `GET /api/auth/me`, and `GET /api/auth/sessions` return `Cache-Control: no-store`; revoking current session via `DELETE /api/auth/sessions/:id` clears the session cookie; `DELETE /api/auth/sessions` revokes all non-current sessions and leaves the current session valid.
- [x] `useOwnerSessions` enforces `mountedRef`, `loadSeqRef`, and synchronous `busyRef` across `load`, `revoke`, and `revokeOthers`, blocking same-tick duplicates and stale `GET` overwrites.
- [x] `DevicesPanel` renders `sessions-revoke-others` when other devices exist, uses `<Skeleton />` and `<EmptyState />`, passes `[shadcn-button-icon]` and `[i18n-keys]`, and preserves existing `data-testid`s.
- [x] `[auth-session-security]` is encoded in `scripts/loop/check-guardrails.mjs` and documented in `.agents/skills/muse-bootstrap-loop/SKILL.md`.
- [x] Behavior tests cover Control Plane session headers/cookie clearing/bulk revoke (`packages/control-plane/test/ticket01-v18-auth-sessions-security.test.ts`), Web hook concurrency/lifecycle (`packages/web/test/ticket01-v18-owner-sessions.test.ts`), and `@vitest/browser-playwright` DevicesPanel rendering/revocation (`packages/web/test/ticket01-v18-owner-sessions.browser.test.tsx`).
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-29T04:41:30.655Z] Integrated at 0e8e158 via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
