# Ticket #02: Website Credentials Vault Hardening, Sentinel Passthrough Toggle & Passkey shadcn/ui Cleanup

**Status:** resolved
**Blocked by:** 01
**Skills:** .agents/skills/poteto-tdd/SKILL.md, .agents/skills/shadcn/SKILL.md, .agents/skills/codebase-design/SKILL.md, .agents/skills/implement-spec/SKILL.md, .agents/skills/code-review/SKILL.md

## Problem

1. `WebsiteCredentialService` (`packages/control-plane/src/credentials/service.ts`) trims `name` and `username` without rejecting whitespace-only values (`"   "`), allowing blank display names or usernames to persist.
2. `useWebsiteCredentials` (`packages/web/src/hooks/use-website-credentials.ts`) lacks `mountedRef` and synchronous `busyRef` guards (allowing duplicate creates on rapid clicks), leaves revealed plaintext passwords in DOM/memory indefinitely until the modal closes, and offers no clipboard copy helper; `SecureCredentialStorage` (`packages/web/src/components/settings/secure-credential-storage.tsx`) omits `data-editing`, `aria-busy`, and `<Spinner data-icon="inline-start" />`.
3. `PassthroughService` (`packages/control-plane/src/sentinel/passthrough-service.ts`) and `PUT /api/sentinel/passthrough/:passthroughId` already support toggling `enabled` and storing `description`, yet Web (`packages/web/src/lib/api/sentinel.ts`, `usePermissionsSettings`, `DirectNetworkDetail`) only supports add and delete—there is no `<Switch>` to pause/resume a passthrough domain without deleting it, nor optional description entry.
4. `PasskeySettingsPanel` (`packages/web/src/components/views/passkey-settings-panel.tsx`) still renders a custom bordered `<div>` instead of `<Card variant="glass">` and uses `<Spinner size="sm" />` / `<Fingerprint className="size-3.5" />` inside `<Button>` instead of `data-icon="inline-start"` + `aria-busy`.

## Scope & Implementation Plan

1. **Control Plane Website Credential Validation** (`packages/control-plane/src/credentials/service.ts`):
   - Enforce non-empty trimmed `name` and `username` on `create()` and `update()` (throwing `AppError(400, "VALIDATION_ERROR", ...)` if empty after trim), and reject empty/whitespace `password` on `create()`.
   - Preserve exact AES-256-GCM ciphertext when `password === undefined` on `update()` and re-seal when a non-empty `password` is supplied.
2. **Website Credentials Hook & UI Hardening** (`packages/web/src/hooks/use-website-credentials.ts`, `packages/web/src/components/settings/secure-credential-storage.tsx`, `packages/web/src/components/settings/vault-settings-panel.tsx`, `packages/web/src/lib/i18n-zh-extra.ts`):
   - Add `mountedRef`, synchronous `busyRef`, and `revealTimersRef` (auto-hiding revealed passwords after `revealTimeoutMs`, default `30_000`, clearing timers immediately on manual hide, edit, delete, or unmount).
   - Add `copyPassword(credential)` (copying already-revealed password or fetching via `api.revealWebsiteCredential(credential.id)` without leaving plaintext permanently visible, surfacing a localized notice).
   - Update `SecureCredentialStorage`:
     - Add `data-editing={editingId ? "true" : "false"}` and `aria-busy={busy}` on `website-credential-form`;
     - Render `<Spinner data-icon="inline-start" />` on `website-credential-submit` when `busy`;
     - Render optional copy action (`data-testid="website-credential-copy"`) when `onCopyPassword` is provided (keeping existing props backward-compatible), while preserving every existing `website-credential-*` and `secure-credential-*` `data-testid`.
3. **Sentinel Direct Network Passthrough Toggle & Description** (`packages/web/src/lib/api/sentinel.ts`, `packages/web/src/hooks/use-passthrough-domains.ts`, `packages/web/src/hooks/use-settings-panels.ts`, `packages/web/src/components/settings/permissions/permissions-detail-types.ts`, `packages/web/src/components/settings/permissions/permissions-direct-network-detail.tsx`, `packages/web/src/components/views/permissions-view.tsx`):
   - Add `updatePassthroughDomain(passthroughId, body)` (`PUT /api/sentinel/passthrough/${encodeURIComponent(passthroughId)}`) to `packages/web/src/lib/api/sentinel.ts`.
   - Extract passthrough domain state/mutations (`domains`, `setDomains`, `domainDraft`, `setDomainDraft`, `domainDescriptionDraft`, `setDomainDescriptionDraft`, `addDomain`, `toggleDomain`, `deleteDomain`, with `mountedRef` and synchronous `busyRef`) into a focused hook `packages/web/src/hooks/use-passthrough-domains.ts` composed by `usePermissionsSettings` so `packages/web/src/hooks/use-settings-panels.ts` stays **strictly `<= 412` lines** (respecting its existing ratchet ceiling prior to Ticket #04).
   - Update `DirectNetworkDetail` to include an optional description `<Input data-testid="passthrough-domain-description" />` and a `<Switch data-testid="passthrough-domain-toggle" checked={domain.enabled} disabled={data.busy} onCheckedChange={(enabled) => callbacks.onToggleDomain(domain, enabled)} ... />` on each `passthrough-domain-row` (`data-domain-id={domain.id}`, `data-enabled={domain.enabled ? "true" : "false"}`), visually indicating paused domains cleanly via semantic tokens/badges.
4. **`PasskeySettingsPanel` `shadcn/ui` Cleanup** (`packages/web/src/components/views/passkey-settings-panel.tsx`):
   - Wrap the main card container in `<Card variant="glass" className="mt-3 p-4">` and `<Badge>` for `passkey-count` where appropriate while keeping all existing `passkey-*` `data-testid`s intact.
   - Replace `<Spinner size="sm" />` and `<Fingerprint className="size-3.5" />` / icon sizing overrides inside `<Button>` with `data-icon="inline-start"` and `aria-busy={registering}` / `aria-busy={deleting}`.
   - Ensure zero CJK keys (`[i18n-keys]`) and full `zh-CN` coverage in `packages/web/src/lib/i18n-zh-extra.ts`.

## Acceptance Criteria

- [x] `WebsiteCredentialService.create()` and `update()` reject whitespace-only `name`/`username` (and empty create `password`) with HTTP 400 `VALIDATION_ERROR`, while omitting `password` on update preserves the stored ciphertext.
- [x] `useWebsiteCredentials` enforces `mountedRef`, synchronous `busyRef`, auto-hides revealed passwords after timeout (clearing timers on hide/edit/delete/unmount), and supports `copyPassword`.
- [x] `DirectNetworkDetail` supports adding optional description and toggling `enabled` live via `PUT /api/sentinel/passthrough/:id` (`passthrough-domain-toggle`), while `packages/web/src/hooks/use-settings-panels.ts` remains `<= 412` lines.
- [x] `PasskeySettingsPanel` uses `<Card variant="glass">`, `aria-busy`, and `data-icon="inline-start"` without manual sizing classes on button icons/spinners, preserving all existing `passkey-*` selectors.
- [x] Behavior tests cover Control Plane validation (`packages/control-plane/test/ticket02-v16-credentials-and-passthrough.test.ts`), Web hook unit tests including reveal auto-expiry & busy guard (`packages/web/test/ticket02-v16-credentials-and-passthrough.test.ts`), and `@vitest/browser-playwright` tests for `SecureCredentialStorage`, `DirectNetworkDetail` toggle, and `PasskeySettingsPanel` (`packages/web/test/ticket02-v16-credentials-and-passthrough.browser.test.tsx`).
- [x] `pnpm --filter @muse/shared build && pnpm typecheck && pnpm build && pnpm test && pnpm test:browser && pnpm run check:guardrails` all pass.

## Resolution
- [2026-12-28T22:40:22.507Z] Integrated at ec83dfc via antigravity-acp-cli/gemini-pro-orchestrator-neon (max); Brake 1 gates & Brake 2 dual-axis review passed.
